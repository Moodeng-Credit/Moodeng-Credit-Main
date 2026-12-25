import { toNumber } from '@/utils/decimalHelpers';

import { getIncomeNextLimit } from '@/config/creditTiers';
import { countsFromAt, evaluateCreditProgression, getEffectiveCreditLimit } from '@/lib/creditLeveling';
import type { RepayStreak } from '@/lib/friendReferrals';
import type { LimitGrowth } from '@/lib/limitGrowth';
import { getDaysUntilDueDay, getDueDayEnd, getLoanTimezone, getRewardFromAt } from '@/lib/loanDeadline';
import { loanRewardDueDate } from '@/lib/rewardDueDate';
import { currentDueDate } from '@/lib/repaymentSchedule';
import type { Loan } from '@/types/loanTypes';
import { getRepayRewardLabel, getRepayRewardLine, getRewardWindow, PHP_REWARD, type StreakRewardUnit } from '@/views/dashboard-v2/dashboardV2Model';
import {
   capOldRuleNext,
   getTierOffer,
   type LadderRuleView,
   oldRuleRaiseCap,
   ruleForLoan,
   tierEarnsFrom,
   tierNextLimit
} from '@/views/dashboard-v2/limitSpinDisplay';

// "Before you repay" pop-up for a loan funded under 48 hours ago (George, 2026-11-24): paying it back
// this soon doesn't raise the limit and earns no food reward. Since 2026-11-27 both start on the loan's
// halfway day (the second-half rule, countsFromAt); older loans keep the 48-hour limit rule. It only shows when waiting actually gains them something, and never when a due date is
// close: it must not talk anyone into paying late.

/** Closing it hides it for this long; it comes back once if the loan is still inside the 48 hours. */
export const FAST_REPAY_NOTICE_SNOOZE_MS = 24 * 3_600_000;
/** An open loan due this soon (or overdue) means: no "wait" advice at all. */
const DUE_SOON_DAYS = 2;

export interface FastRepayNotice {
   loanId: string;
   fundedAt: string | null;
   /** When paying starts to count for a level-up: the halfway day (older loans: 48h after funding). */
   countsFrom: Date;
   zone: string;
   /** Their limit now → after repaying this loan from `countsFrom`. Null when this loan can't level them up. */
   levelUp: { from: number; to: number } | null;
   /** "Pay Dec 1 – Dec 16 → ₱50 food" (or the streak it grows); null when no reward is waiting on the dates. */
   rewardLine: string | null;
   /** The same, in parts for the card's rows: the dates that count and what they earn. */
   reward: { from: string; to: string; label: string } | null;
   /**
    * +$1 rule (spec design-plus-one §1): paying now adds `early`, waiting until `countsFrom` adds `full` (the
    * server's numbers; `limit` = their limit now). Only when waiting really adds more. Absent = the old lesson.
    */
   choice?: { early: number; full: number; limit: number; spin: boolean } | null;
}

/**
 * +$1 rule: the limit slide's two numbers for this loan, from public.my_limit_growth (pure). Only in its early
 * days when waiting adds more (states 1a / 1b), and never while paced below the stored limit (no "Limit $N" they
 * can't use). Null = no limit slide.
 */
export const growthChoiceFor = (growth: LimitGrowth | null | undefined, loanId: string): FastRepayNotice['choice'] => {
   const open = growth?.on ? growth.openLoan : null;
   if (!growth || !open || open.loanId !== loanId || open.phase !== 'early' || !open.fullFrom) return null;
   const { earlyAmount: early, fullAmount: full } = open;
   if (early === null || full === null || !(early > 0) || !(full > early)) return null;
   if (growth.limit === null || growth.usableLimit === null || growth.usableLimit < growth.limit) return null;
   return { early, full, limit: growth.limit, spin: open.earlySpin === true };
};

const isOpen = (loan: Loan) =>
   !loan.refundedAt && toNumber(loan.totalRepaymentAmount) > 0 && toNumber(loan.repaidAmount) < toNumber(loan.totalRepaymentAmount);

export const getFastRepayNotice = ({
   loans,
   now = Date.now(),
   currentLimit,
   isVerified,
   joinedAt,
   streak,
   locale,
   ceiling = null,
   ladder = null,
   rewardUnit = PHP_REWARD,
   growth = null
}: {
   /** +$1 rule (public.my_limit_growth). Null or off = the lesson exactly as before. */
   growth?: LimitGrowth | null;
   /** Pandesal hook (contract "#2"): how a streak reward reads; default = the food voucher, as before. */
   rewardUnit?: StreakRewardUnit;
   /** The borrower's active (funded, unpaid) loans. */
   loans: Loan[];
   /** Their income ceiling (useLimitCeiling): the level-up never shows past it. */
   ceiling?: number | null;
   /** Their own growth rule (useLimitCeiling: mode, prior, and on their rule since the switch step / budgetLeft / earlyDays). Null = the +$10 steps (2nd half). */
   ladder?: LadderRuleView | null;
   now?: number;
   currentLimit: number | null | undefined;
   isVerified: boolean;
   joinedAt?: string | null;
   streak: RepayStreak | null;
   locale: string;
}): FastRepayNotice | null => {
   const open = loans.filter(isOpen);
   // Decided per loan (review 2026-11-28): a first-spin-ladder loan counts from the moment it was funded
   // (countsFromAt), so it drops out below by itself. Every other loan has days that grow the limit and keeps
   // this lesson: the +$10 steps and their rule since the switch both grow in the loan's 2nd half (on that
   // rule never in its first `earlyDays`, and what is added is their own step, not +$10). The rule comes from
   // the server's answer for each loan's funding date, never from the ceiling number.
   const ruleOf = (loan: Loan) => ruleForLoan(ladder, loan.fundedAt ?? null, now);
   const paysAnytime = (loan: Loan) => ruleOf(loan) === 'old_spin';
   /** When paying this loan starts to GROW the limit (not merely to earn a spin). */
   const growsFrom = (loan: Loan): Date | null => {
      // +$1 rule: the server's own "from" for its open loan.
      if (growth?.on && growth.openLoan?.loanId === loan.id && growth.openLoan.fullFrom) return new Date(growth.openLoan.fullFrom);
      const secondHalf = countsFromAt(loan.fundedAt, loanRewardDueDate(loan), loan.dueTimezone, { lowIncome: paysAnytime(loan), at: now });
      if (!secondHalf || ruleOf(loan) !== 'budget') return secondHalf;
      const earns = tierEarnsFrom(loan.fundedAt, ladder?.earlyDays);
      return Number.isFinite(earns) ? new Date(Math.max(secondHalf.getTime(), earns)) : null;
   };
   // Something due soon or overdue: paying is the right move, whatever the 48-hour rule says.
   if (open.some((loan) => getDaysUntilDueDay(currentDueDate(loan), getLoanTimezone(loan), now) <= DUE_SOON_DAYS)) return null;

   const fresh = open
      // Shown in the loan's first 48 hours only (the snooze brings it back once), not every day until halfway.
      .filter((loan) => Boolean(loan.fundedAt) && now < Date.parse(loan.fundedAt as string) + 48 * 3_600_000)
      .map((loan) => ({ loan, countsFrom: growsFrom(loan) }))
      .filter((entry): entry is { loan: Loan; countsFrom: Date } => Boolean(entry.countsFrom) && now < (entry.countsFrom as Date).getTime())
      .sort((a, b) => b.countsFrom.getTime() - a.countsFrom.getTime());
   const newest = fresh[0];
   if (!newest) return null;

   const { loan, countsFrom } = newest;
   const zone = getLoanTimezone(loan);
   const deadline = getDueDayEnd(currentDueDate(loan), zone);
   // A loan due before the 48 hours are up: never tell them to wait past it.
   if (countsFrom.getTime() >= deadline.getTime()) return null;

   const progression = evaluateCreditProgression({
      currentLimit,
      isVerified,
      repaidAmount: loan.totalRepaymentAmount,
      totalRepaymentAmount: loan.totalRepaymentAmount,
      loanAmount: loan.loanAmount,
      dueDate: loan.dueDate,
      dueTimezone: loan.dueTimezone,
      rewardDueDate: loanRewardDueDate(loan),
      paidAt: countsFrom.toISOString(),
      fundedAt: loan.fundedAt ?? null,
      joinedAt: joinedAt ?? null,
      market: loan.market ?? null,
      lowIncome: ruleOf(loan) !== 'step'
   });
   const limitNow = getEffectiveCreditLimit(currentLimit, isVerified);
   // A first-spin-ladder loan never reaches this point (it is never "too early"). On their rule since the
   // switch the next limit is their own step, cut to the month and to their ceiling, and only when those are
   // known; on the +$10 steps it is the step's.
   const ownRuleNext =
      ruleOf(loan) === 'budget'
         ? tierNextLimit(
              limitNow,
              getTierOffer({
                 limit: limitNow,
                 ceiling,
                 budget: ladder?.budget,
                 budgetLeft: ladder?.budgetLeft,
                 step: ladder?.step,
                 phase: 'full'
              })
           )
         : null;
   // (A +$10 loan from before the switch whose raise would be written after it: cut to their month and step.)
   const nextLimit =
      ruleOf(loan) === 'budget'
         ? (ownRuleNext ?? limitNow)
         : capOldRuleNext(
              limitNow,
              ceiling ? getIncomeNextLimit(limitNow, ceiling, joinedAt ?? null, loan.fundedAt ?? null, 'step') : progression.nextLimit,
              oldRuleRaiseCap(ladder, countsFrom.getTime())
           );
   // +$1 rule on: the limit slide only in the early days when waiting adds more (the server's numbers).
   const choice = growth?.on ? growthChoiceFor(growth, loan.id) : undefined;
   const levelUp = growth?.on
      ? choice
         ? { from: choice.limit + choice.early, to: choice.limit + choice.full }
         : null
      : progression.shouldLevelUp && nextLimit > limitNow
        ? { from: limitNow, to: nextLimit }
        : null;

   const rewardFrom = loan.fundedAt ? getRewardFromAt(loan.fundedAt, loanRewardDueDate(loan), zone) : null;
   const window = getRewardWindow({ rewardFrom: rewardFrom?.toISOString() ?? null, deadline: deadline.toISOString(), zone }, now);
   // Only when there's a window to wait for: otherwise paying now already earns what it can.
   const rewardLine =
      window && streak ? getRepayRewardLine(streak, getDaysUntilDueDay(currentDueDate(loan), zone, now), locale, window, rewardUnit) : null;

   if (!levelUp && !rewardLine) return null;
   const reward = rewardLine && window && streak ? { ...window, label: getRepayRewardLabel(streak, rewardUnit, locale) } : null;
   return { loanId: loan.id, fundedAt: loan.fundedAt ?? null, countsFrom, zone, levelUp, rewardLine, reward, ...(choice ? { choice } : {}) };
};

/** Never seen, or closed over 24 hours ago (and the caller still has a notice). */
export const isFastRepayNoticeDue = (lastSeenAt: number | null, now: number = Date.now()): boolean =>
   lastSeenAt === null || now - lastSeenAt >= FAST_REPAY_NOTICE_SNOOZE_MS;
