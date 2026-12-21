import { useMemo } from 'react';

import clsx from 'clsx';

import { useCardsV2Enabled } from '@/components/cards2/flag';

import { EARLY_MIN_DAYS, INCOME_LADDER_FROM, LADDER5_FROM, LIMIT_SPIN_UNLOCK_DAYS } from '@/config/creditTiers';
import { useLocalization } from '@/i18n';
import { isEarlyRuleForAll, SECOND_HALF_RULE_FROM } from '@/lib/creditLeveling';
import type { RepayStreak } from '@/lib/friendReferrals';
import { isLikelyPhilippines } from '@/lib/isLikelyPhilippines';
import { growthPaced, type LimitGrowth } from '@/lib/limitGrowth';
import { getNextDayStartAt } from '@/lib/loanDeadline';
import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { useUsdcRate } from '@/lib/useUsdcRate';
import MonthGrowthBar, { showMonthBar } from '@/views/dashboard-v2/components/MonthGrowthBar';
import { getStreakCardCopy, hasStreakToShow } from '@/views/dashboard-v2/dashboardV2Model';
import {
   capOldRuleNext,
   capSpinOffer,
   getSpinOffer,
   getTierOffer,
   type LadderRuleView,
   oldRuleRaiseCap,
   parseServerTime,
   ruleForLoan,
   SPIN_ZONE,
   spinNextLabel,
   spinOpensAt,
   spinRangeLabel,
   tierAdviceLine,
   tierEarnsFrom,
   tierNextLimit,
   tierPhaseAt
} from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';
import { useStreakRewardUnit } from '@/views/pandesal/entry';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type PayWindowStatus = 'early' | 'best' | 'late';

/**
 * One rule for borrowers (research 2026-11-26: 30% repaid within 48h hoping to level up; four different
 * "too early" rules confused them): pay in the SECOND HALF of your loan — from its halfway day (never
 * sooner than 48h after funding) to the due day. The server grows the limit on exactly that window for
 * loans funded since SECOND_HALF_RULE_FROM, and food rewards use it too. Half a 30-day loan always holds a
 * 15th or 30th payday; a last-7-days window missed both for almost half of due dates.
 */
export const getPayWindow = (
   due: Pick<DashboardV2Due, 'deadline' | 'fundedAt' | 'rewardFrom' | 'finalDeadline' | 'zone'> & { isOverdue?: boolean },
   now: number = Date.now(),
   opts: {
      lowIncome?: boolean;
      /** Their rule since the switch: nothing is earned before this moment (tierEarnsFrom), so the best days never start sooner. */
      notBefore?: number;
   } = {}
): { start: number; deadline: number; funded: number; status: PayWindowStatus } | null => {
   // A two-payment loan's limit window runs to its FINAL due day, not the next part's (review 2026-11-27).
   const deadline = new Date(due.finalDeadline ?? due.deadline).getTime();
   if (!Number.isFinite(deadline)) return null;
   // Server timestamps carry microseconds: parsed safely for old WebKit (a NaN here would hide the spin rule).
   const fundedRaw = parseServerTime(due.fundedAt);
   const rewardFrom = due.rewardFrom ? new Date(due.rewardFrom).getTime() : Number.NaN;
   const funded = Number.isFinite(fundedRaw) ? fundedRaw : deadline - 30 * DAY;
   // `lowIncome` = a first-spin-ladder loan (ruleForLoan 'old_spin'): they can pay anytime; `start` is when
   // the spin unlocks (day 3, creditTiers LIMIT_SPIN_UNLOCK_DAYS). Paying before that still earns it, it just
   // waits until then. (A loan on their rule since the switch uses the normal window: its 2nd half is when
   // the limit grows; `notBefore` keeps a very short loan's window from opening before anything can be earned.)
   const lowIncomeStart =
      opts.lowIncome && Number.isFinite(fundedRaw) && fundedRaw >= INCOME_LADDER_FROM ? fundedRaw + LIMIT_SPIN_UNLOCK_DAYS * DAY : null;
   // Early repay = play to grow (20261202080000): paid from EARLY_RULE_ALL_FROM, nothing counts before 7 days after
   // funding, whatever the funding date. Shown as a date, so from the start of the day after that moment.
   const day7 = isEarlyRuleForAll(now) && Number.isFinite(fundedRaw) ? getNextDayStartAt(fundedRaw + EARLY_MIN_DAYS * DAY, due.zone) : 0;
   const notBefore = Math.max(opts.notBefore != null && Number.isFinite(opts.notBefore) ? opts.notBefore : 0, day7);
   const start = Math.min(
      deadline - HOUR,
      lowIncomeStart != null
         ? Math.max(lowIncomeStart, day7)
         : Math.max(funded + 48 * HOUR, Number.isFinite(rewardFrom) ? rewardFrom : 0, notBefore)
   );
   const status: PayWindowStatus = due.isOverdue || now >= deadline ? 'late' : now >= start ? 'best' : 'early';
   return { start, deadline, funded, status };
};

/**
 * A first-spin-ladder loan, given that the borrower was on that ladder (`lowIncome`): funded from
 * INCOME_LADDER_FROM (or no loan is out, so the next one will be). A loan funded earlier keeps the 2nd-half
 * rule it was given. The card itself asks ruleForLoan, which also knows the switch to their rule of today.
 */
export const isPayAnytimeLoan = (lowIncome: boolean, due?: Pick<DashboardV2Due, 'fundedAt'> | null): boolean => {
   if (!lowIncome) return false;
   if (!due) return true;
   const funded = parseServerTime(due.fundedAt);
   return Number.isFinite(funded) && funded >= INCOME_LADDER_FROM;
};

export type NextLoanCopyMode = 'spin' | 'budget' | 'plain' | 'neutral';

/**
 * Which words the card may use (review 2026-11-28):
 * - 'neutral': only the facts (amount, pay-by date). Used while we don't know the borrower's rule yet, and for
 *   a pay-anytime loan that can't earn anything (at their ceiling, or smaller than their limit).
 * - 'spin': pay anytime, a spin is really earned by this loan (or by the next one, when none is out).
 * - 'budget': their rule since the switch (hold the loan into its 2nd half and pay on time to grow; earlier,
 *   after the first days, one spin; sooner, nothing), and this loan can still add to the month.
 * - 'plain': the 2nd-half rule (and the 48-hour one on older loans).
 */
export const getNextLoanCopyMode = ({
   rulesKnown,
   spinLoan,
   isFullLimit,
   canGrow,
   canSpin,
   budgetLoan = false,
   budgetCanGrow = false
}: {
   /** The income ceiling has loaded: we know which rule is theirs. */
   rulesKnown: boolean;
   /** A pay-anytime loan (or none out, for a borrower on the spin ladder). */
   spinLoan: boolean;
   isFullLimit: boolean;
   canGrow: boolean;
   /** There is room under their ceiling for a spin. */
   canSpin: boolean;
   /** A loan on their rule since the switch (or none out, for a borrower on it). */
   budgetLoan?: boolean;
   /** The month and their ceiling still leave something to add. */
   budgetCanGrow?: boolean;
}): NextLoanCopyMode => {
   if (!rulesKnown) return 'neutral';
   if (budgetLoan) return isFullLimit && budgetCanGrow ? 'budget' : 'neutral';
   if (!spinLoan) return 'plain';
   return isFullLimit && canGrow && canSpin ? 'spin' : 'neutral';
};

const dayLabel = (at: number, zone?: string) => {
   try {
      return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: zone });
   } catch {
      return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
   }
};

const COPY = {
   en: {
      eyebrow: 'Your next loan',
      upFrom: (from: number) => `↑ from $${from}`,
      spinChip: (range: string) => `Spin: ${range}`,
      nowEarlySpin: (from: string) => `Pay anytime. Your spin unlocks ${from} 🎡`,
      nowBestSpin: (range: string) => `Pay now and spin for ${range} 🎡`,
      earlySpin: 'Pay anytime',
      bestSpin: 'Spin ready',
      earlyTier: 'Not yet',
      canGrowChip: 'Can grow',
      stepsTier: (limit: number) => [`Borrow your full $${limit}`, 'Pay in the 2nd half of your loan, on time', 'Your limit grows'],
      notFullPlain: (limit: number) => `Borrow your full $${limit} next time to grow your limit.`,
      payBy: 'Pay by',
      playWhileWaiting: 'Waiting? Play Shark Chomp 🦈',
      stays: 'Stays the same',
      payBetween: 'Pay between',
      amount: 'Amount',
      early: 'Limit stays',
      best: 'Best days',
      late: 'Late',
      today: 'Today',
      nowEarly: (from: string, limit: number) => `You can pay anytime. Paying before ${from} keeps your limit at $${limit}.`,
      nowEarlyPlain: (from: string) => `You can pay anytime. Your best days start ${from}.`,
      nowBest: 'Pay now: these are your best days.',
      nowLate: 'Your loan is late. Pay as soon as you can.',
      notFull: (limit: number, next: string) => `Borrow your full $${limit} next time to reach ${next}.`,
      steps: (limit: number, spin = false) => [
         `Borrow your full $${limit}`,
         spin ? 'Pay back anytime, then spin 🎡' : 'Pay in the 2nd half of your loan',
         'Your limit goes up'
      ],
      top: 'You are at the top limit. Keep paying on time.',
      ceiling: (limit: number) =>
         `We set your limit so payments fit what you earn. $${limit} is the most we can lend on what you've shown us.`,
      ceilingLink: 'Show your income to go higher',
      proofEnds: (date: string) => `Your income proof counts until ${date}. Send a new one to keep growing.`,
      proofLink: 'Send new proof',
      // +$1 rule (spec design-plus-one §3): paying now adds a little, the best days add more.
      growNow: (a: number) => `Now: +$${a}`,
      growFrom: (d: string, a: number) => `From ${d}: +$${a} ↑`,
      growAdvice: (early: number, d: string, full: number) => `Pay now: +$${early}. From ${d}: +$${full}.`,
      growStep2: 'Pay on time. Later in your loan = more.',
      // raise_amount_hidden: the same lines without the dollars.
      hGrowNow: 'Now: grows',
      hGrowFrom: (d: string) => `From ${d}: grows more ↑`,
      hGrowAdvice: (d: string) => `Pay now and your limit grows. From ${d} it grows more.`,
      hSpinChip: 'Earns a spin 🎡',
      hNowBestSpin: 'Pay now and spin 🎡'
   },
   fil: {
      eyebrow: 'Susunod mong loan',
      upFrom: (from: number) => `↑ mula $${from}`,
      spinChip: (range: string) => `Spin: ${range}`,
      nowEarlySpin: (from: string) => `Puwede kang magbayad anumang oras. Magbubukas ang spin mo sa ${from} 🎡`,
      nowBestSpin: (range: string) => `Magbayad na at mag-spin para sa ${range} 🎡`,
      earlySpin: 'Anumang oras',
      bestSpin: 'Ready ang spin',
      earlyTier: 'Hindi pa',
      canGrowChip: 'Puwedeng tumaas',
      stepsTier: (limit: number) => [`Hiramin ang buong $${limit}`, 'Magbayad sa 2nd half ng loan mo, on time', 'Tataas ang limit mo'],
      notFullPlain: (limit: number) => `Hiramin ang buong $${limit} sa susunod para tumaas ang limit mo.`,
      payBy: 'Magbayad bago',
      playWhileWaiting: 'Naghihintay? Laruin ang Shark Chomp 🦈',
      stays: 'Pareho pa rin',
      payBetween: 'Magbayad sa',
      amount: 'Halaga',
      early: 'Pareho ang limit',
      best: 'Pinakamagandang araw',
      late: 'Late',
      today: 'Ngayon',
      nowEarly: (from: string, limit: number) =>
         `Puwede kang magbayad anumang oras. Kapag nagbayad bago ${from}, mananatili sa $${limit} ang limit mo.`,
      nowEarlyPlain: (from: string) => `Puwede kang magbayad anumang oras. Simula ${from} ang pinakamagandang araw mo.`,
      nowBest: 'Magbayad na: ito ang pinakamagandang araw mo.',
      nowLate: 'Late na ang loan mo. Magbayad agad.',
      notFull: (limit: number, next: string) => `Hiramin ang buong $${limit} sa susunod para umabot ng ${next}.`,
      steps: (limit: number, spin = false) => [
         `Hiramin ang buong $${limit}`,
         spin ? 'Magbayad anumang oras, tapos mag-spin 🎡' : 'Magbayad sa 2nd half ng loan mo',
         'Tataas ang limit mo'
      ],
      top: 'Nasa pinakamataas na limit ka na. Ituloy ang on-time na bayad.',
      ceiling: (limit: number) =>
         `Itinakda namin ang limit mo para kaya ng kita mo ang bayad. $${limit} ang pinakamalaking maipapahiram namin batay sa naipakita mo.`,
      ceilingLink: 'Ipakita ang kita mo para tumaas pa',
      proofEnds: (date: string) => `Bilang ang proof of income mo hanggang ${date}. Magpadala ng bago para tuloy ang pagtaas.`,
      proofLink: 'Magpadala ng bagong proof',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      growNow: (a: number) => `Ngayon: +$${a}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      growFrom: (d: string, a: number) => `Mula ${d}: +$${a} ↑`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      growAdvice: (early: number, d: string, full: number) => `Magbayad ngayon: +$${early}. Mula ${d}: +$${full}.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      growStep2: 'Magbayad sa oras. Mas matagal ang hawak = mas malaki.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hGrowNow: 'Ngayon: lalaki',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hGrowFrom: (d: string) => `Mula ${d}: mas lalaki ↑`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hGrowAdvice: (d: string) => `Magbayad ngayon at lalaki ang limit mo. Mula ${d}, mas lalaki ito.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      hSpinChip: 'May spin 🎡',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      hNowBestSpin: 'Magbayad na at mag-spin 🎡'
   }
};

/**
 * Home: "Your next loan" (2026-11-26). Tala-style: the next limit up front, the real pay window as a date
 * strip (too early → best days → late), and what to pay in pesos. Replaces separate rule texts.
 */
export default function NextLoanCard({
   dues,
   limit,
   nextLimit: nextLimitProp,
   atCeiling = false,
   ladder = null,
   ceiling = null,
   rulesKnown = true,
   proofUntil = null,
   streak,
   now,
   growth = null
}: {
   dues: DashboardV2Due[];
   limit: number;
   nextLimit: number;
   /** At their income ceiling: say why the limit stays, and invite proof of income. */
   atCeiling?: boolean;
   /** Their own growth rule (useLimitCeiling), and the rule for a loan from before the switch. Null = the +$10 steps. */
   ladder?: LadderRuleView | null;
   /** Their income ceiling: a spin can only add what fits under it. */
   ceiling?: number | null;
   /** False while the ceiling is still loading (or failed): show facts only, never a rule that may not be theirs. */
   rulesKnown?: boolean;
   /** Approved income proof stops counting after this date (YYYY-MM-DD): warn 3 weeks ahead. */
   proofUntil?: string | null;
   streak?: RepayStreak;
   /** Preview only: a fixed "today". */
   now?: number;
   /** +$1 rule (useLimitGrowth). Null or off = the card exactly as before. */
   growth?: LimitGrowth | null;
}) {
   const { locale } = useLocalization();
   const cardsV2 = useCardsV2Enabled();
   const hideAmount = useRaiseAmountHidden();
   const t = COPY[locale === 'fil' ? 'fil' : 'en'];
   const phpRate = useUsdcRate('php');
   // Pandesal hook (contract "#2"): the streak line reads as Pandesal when the server says so.
   const rewardUnit = useStreakRewardUnit(Boolean(streak));
   const inPhilippines = useMemo(() => isLikelyPhilippines(), []);
   const today = now ?? Date.now();

   const due = [...dues].filter((item) => !item.isOverdue).sort((a, b) => a.daysRemaining - b.daysRemaining)[0] ?? dues[0];
   if (limit <= 0) return null;

   const pesos = (usd: number) => `₱${Math.round(usd * phpRate.value).toLocaleString()}`;
   const money = (usd: number) => (inPhilippines ? `≈ ${pesos(usd)}` : `$${usd.toFixed(2)}`);
   // The rule for THIS loan (or, with none out, for a loan taken today): chosen by when it was funded. Never
   // read off the ceiling number.
   const rule = ruleForLoan(ladder, due?.fundedAt ?? null, today);
   // The first spin ladder (a loan funded from 2026-11-28 up to the switch): pay anytime, the spin opens on day 3.
   const spinLoan = rule === 'old_spin';
   // Their rule since the switch: the limit grows for a loan held into its 2nd half and paid on time; paid
   // earlier (after the first days) it gets one spin; sooner than that, nothing.
   const budgetLoan = rule === 'budget';
   const earnsFrom = budgetLoan && due ? tierEarnsFrom(due.fundedAt, ladder?.earlyDays) : Number.NaN;
   const payWindow = due ? getPayWindow(due, today, { lowIncome: spinLoan, notBefore: budgetLoan ? earnsFrom : undefined }) : null;
   const isFullLimit = due ? (due.principal ?? 0) >= limit - 0.01 : true;
   // Where paying today falls for this loan. No loan out: the days that grow the limit (what the steps describe).
   const tierPhase = !budgetLoan
      ? null
      : !payWindow
        ? ('full' as const)
        : payWindow.status === 'late'
          ? ('late' as const)
          : tierPhaseAt({ now: today, earnsFrom, growsFrom: payWindow.start, deadline: payWindow.deadline });
   const tierOffer = tierPhase
      ? getTierOffer({ limit, ceiling, budget: ladder?.budget, budgetLeft: ladder?.budgetLeft, step: ladder?.step, phase: tierPhase })
      : null;
   // A loan from before the switch keeps its rule, but a raise written after the switch is cut to their
   // month and their step (oldRuleRaiseCap). A +$10 loan counts from its 2nd half; a first-spin-ladder one
   // now; with no loan out, a loan taken today would be repaid after the switch (the safe side: cut already).
   const oldRuleCap = budgetLoan
      ? null
      : oldRuleRaiseCap(ladder, !due ? LADDER5_FROM : spinLoan ? today : Math.max(today, payWindow?.start ?? today));
   const nextLimit = capOldRuleNext(limit, nextLimitProp, oldRuleCap);
   const canGrow = tierOffer ? tierOffer.canGrow : nextLimit > limit;
   const offer = capSpinOffer(getSpinOffer(limit, ceiling), limit, oldRuleCap);
   const usedUp = rulesKnown && tierOffer?.why === 'used';
   const g = growth?.on ? growth : null;
   const gOpen = g && due && g.openLoan?.loanId === due.id ? g.openLoan : null;
   // A loan out and this month's growth is used up (George, 2026-12-17): let them repay. What to pay and by when,
   // nothing about the limit (no next number, no "stays the same", no best days, no date it grows again). The
   // server says it for this loan; until its answer is here, what is left of the month (so no old words flash by).
   const monthGone = usedUp || (rulesKnown && oldRuleCap !== null && ladder?.budgetLeft != null && ladder.budgetLeft < 1);
   const payOnly = Boolean(due) && (gOpen?.noneReason === 'month_used' || monthGone);
   const mode = payOnly
      ? ('neutral' as const)
      : getNextLoanCopyMode({
           rulesKnown,
           spinLoan,
           isFullLimit,
           canGrow,
           canSpin: offer.canSpin,
           budgetLoan,
           budgetCanGrow: Boolean(tierOffer?.canGrow)
        });
   const spinMode = mode === 'spin';
   const budgetMode = mode === 'budget';
   const spinRange = spinRangeLabel(offer, locale);
   // Until we know their rule we don't know their next number either: show the limit they have. On their rule
   // since the switch the next number is only shown when their step and what is left of the month are known,
   // and never for a loan that is already late (a late repayment adds nothing there).
   const tierNext = tierOffer && tierOffer.phase !== 'late' ? tierNextLimit(limit, tierOffer) : null;
   const showNext = rulesKnown && canGrow && isFullLimit && (!budgetLoan || tierNext !== null);
   const bigLimit = showNext ? (budgetLoan ? (tierNext ?? limit) : nextLimit) : limit;
   const nextLabel = spinLoan && offer.canSpin ? spinNextLabel(offer) : `$${nextLimit}`;
   // A two-payment loan: the amount shown is the next part, so the date beside it is that part's day.
   const partDeadline = due?.finalDeadline && due.finalDeadline !== due.deadline ? new Date(due.deadline).getTime() - 1 : null;
   const streakCopy = streak && hasStreakToShow(streak) ? getStreakCardCopy(streak, locale, rewardUnit) : null;

   // 'plain' and their rule since the switch both have days that grow the limit: show them as a range.
   const showsRange = mode === 'plain' || budgetMode;
   // Their rule since the switch: one line for where today falls (null when late: the late line is said instead).
   const tierAdvice =
      budgetMode && tierOffer && due && payWindow
         ? tierAdviceLine(
              tierOffer.phase,
              { growsFrom: dayLabel(payWindow.start, due.zone), earnsFrom: dayLabel(earnsFrom, due.zone) },
              locale
           )
         : null;

   // +$1 rule (spec design-plus-one §3): the server's numbers for this loan replace the lines that now contradict
   // it (paying early adds +$1, the best days the step). Off, or another loan than the server's: as before.
   const gEarly = gOpen?.earlyAmount ?? null;
   const gFull = gOpen?.fullAmount ?? null;
   const gFrom = gOpen
      ? (() => {
           const at = gOpen.fullFrom ? Date.parse(gOpen.fullFrom) : Number.NaN;
           return Number.isFinite(at) ? dayLabel(at, gOpen.zone ?? due?.zone) : null;
        })()
      : null;
   // The server's answer for this very loan wins over the client's own rule guess (no "keeps your limit" next to +$1).
   const gStrip = gOpen?.phase === 'early' && gEarly !== null && gEarly > 0 && gFull !== null && gFull > gEarly && gFrom !== null;
   const gAdvice =
      gOpen?.phase === 'early' && gEarly !== null && gEarly > 0 && gFull !== null && gFull > 0 && gFrom !== null
         ? hideAmount
            ? t.hGrowAdvice(gFrom)
            : t.growAdvice(gEarly, gFrom, gFull)
         : null;
   // The big number: their limit + the best days' step while that is still ahead (never while paced).
   const gBig =
      g &&
      gOpen &&
      (gOpen.phase === 'early' || gOpen.phase === 'full') &&
      gFull !== null &&
      gFull > 0 &&
      g.limit !== null &&
      !growthPaced(g)
         ? g.limit + gFull
         : null;
   // raise_amount_hidden: the big number stays the limit they have and the chip only says it can grow (or that
   // paying earns a spin, without the prizes).
   const hideNext = hideAmount && (gBig !== null || showNext);
   const shownBig = hideNext ? limit : (gBig ?? bigLimit);
   const shownNext = !hideNext && (gBig !== null || showNext);
   // Only while a loan is out (with none out, "Your next loan" explains the steps; the paid screen has the bar).
   // It says how much this month can still add, so not while the amounts are hidden: t.usedUp says the rest.
   const monthBar = due && !payOnly && !hideAmount && showMonthBar(g) ? g : null;

   // Strip proportions: funded → window start (too early), window (best), a short late tail.
   let earlyPct = 70;
   let todayPct: number | null = null;
   if (payWindow) {
      const span = Math.max(payWindow.deadline - payWindow.funded, HOUR);
      earlyPct = Math.min(88, Math.max(8, ((payWindow.start - payWindow.funded) / span) * 92));
      todayPct = Math.min(100, Math.max(0, ((today - payWindow.funded) / span) * 92));
   }

   return (
      <div className="mt-3 flex flex-col gap-4 rounded-[18px] bg-[#FAF7FF] px-4 py-4 dark:bg-dv2-page" data-testid="next-loan-card">
         {payOnly ? null : (
            <div className="flex items-start justify-between gap-3">
               <div className="min-w-0">
                  <p className="text-[13px] font-medium tracking-[-0.01em] text-[#70617F] dark:text-[#A89BB8]">{t.eyebrow}</p>
                  <p className="mt-0.5 flex items-baseline gap-2">
                     <span className="text-[34px] font-bold leading-none tracking-[-0.04em] text-[#040033] tabular-nums dark:text-[#F0EAFF]">
                        ${shownBig}
                        {spinMode && shownNext && offer.more ? '+' : null}
                     </span>
                     {inPhilippines ? (
                        <span className="text-[14px] font-medium text-[#70617F] dark:text-[#A89BB8]">≈ {pesos(shownBig)}</span>
                     ) : null}
                  </p>
                  {rulesKnown && !usedUp ? (
                     <span
                        className={clsx(
                           'mt-2 inline-flex rounded-full px-2.5 py-1 text-[12px] font-semibold leading-none',
                           shownNext || hideNext || (budgetMode && tierOffer?.phase !== 'late')
                              ? 'bg-[#EAF7EC] text-[#2F7A3B] dark:bg-[#16301C] dark:text-[#8FDB9C]'
                              : 'bg-[#F3EEFB] text-[#70617F] dark:bg-[#2A2138] dark:text-[#A89BB8]'
                        )}
                        data-testid="next-loan-chip"
                     >
                        {shownNext
                           ? spinMode
                              ? t.spinChip(spinRange)
                              : t.upFrom(limit)
                           : // Their rule since the switch, the amount not known yet: it can grow, by how much is the server's to say.
                             hideNext || (budgetMode && tierOffer && !tierOffer.known && tierOffer.phase !== 'late')
                             ? spinMode
                                ? t.hSpinChip
                                : t.canGrowChip
                             : t.stays}
                     </span>
                  ) : null}
               </div>
               <img src="/icons/hippo-repaid-coin-3d.png" alt="" aria-hidden="true" className="h-[72px] w-[72px] shrink-0 object-contain" />
            </div>
         )}

         {due && payWindow ? (
            <>
               {/* The pay window as one picture: grey too early, green best days, red late. Not in 'neutral': with no
                   rule to show (or none known yet) there are no "best days" to draw. */}
               {mode === 'neutral' ? null : (
                  <div aria-hidden="true">
                     <div className="relative h-5">
                        {todayPct !== null ? (
                           <span
                              className="absolute -translate-x-1/2 rounded-full bg-[#040033] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white dark:bg-[#F0EAFF] dark:text-[#16112a]"
                              style={{ left: `${Math.min(94, Math.max(6, todayPct))}%` }}
                           >
                              {t.today}
                           </span>
                        ) : null}
                     </div>
                     <div className="relative mt-1 flex h-2.5 overflow-hidden rounded-full">
                        <span
                           className={gStrip ? 'h-full bg-[#C9B8F5] dark:bg-[#4A3A75]' : 'h-full bg-[#E7E0F0] dark:bg-[#3A2F55]'}
                           style={{ width: `${earlyPct}%` }}
                        />
                        <span className="h-full bg-[#3FB561]" style={{ width: `${92 - earlyPct}%` }} />
                        <span className="h-full flex-1 bg-[#F06A6A]" />
                        {todayPct !== null ? (
                           <span
                              className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#FAF7FF] bg-[#040033] shadow dark:border-dv2-page dark:bg-[#F0EAFF]"
                              style={{ left: `${todayPct}%` }}
                           />
                        ) : null}
                     </div>
                     {/* Two labels only, never wrapping: the red tail reads as late by itself. */}
                     <div className="mt-1.5 flex justify-between whitespace-nowrap text-[11px] font-semibold leading-4">
                        {gStrip ? (
                           <span className="text-[#6010D2] dark:text-[#C4B8FF]">
                              {hideAmount ? t.hGrowNow : t.growNow(gEarly as number)}
                           </span>
                        ) : (
                           <span className="text-[#A89BB8]">{budgetMode ? t.earlyTier : spinMode ? t.earlySpin : t.early}</span>
                        )}
                        <span className="text-[#2F7A3B] dark:text-[#8FDB9C]" style={{ marginRight: '8%' }}>
                           {gStrip
                              ? hideAmount
                                 ? t.hGrowFrom(gFrom as string)
                                 : t.growFrom(gFrom as string, gFull as number)
                              : spinMode
                                ? `${t.bestSpin} 🎡`
                                : `${t.best} ↑`}
                        </span>
                     </div>
                  </div>
               )}

               <div className="flex items-center justify-between rounded-[14px] bg-white px-3.5 py-3 shadow-[0_1px_3px_rgba(76,45,140,0.08)] dark:bg-[#221A30] dark:shadow-none">
                  <div>
                     <p className="text-[12px] font-medium text-[#70617F] dark:text-[#A89BB8]">{showsRange ? t.payBetween : t.payBy}</p>
                     <p
                        className="text-[16px] font-semibold tracking-[-0.02em] text-[#040033] dark:text-[#F0EAFF]"
                        data-testid="next-loan-dates"
                     >
                        {showsRange
                           ? `${dayLabel(payWindow.start, due.zone)} – ${dayLabel(payWindow.deadline - 60_000, due.zone)}`
                           : dayLabel(partDeadline ?? payWindow.deadline - 60_000, due.zone)}
                     </p>
                  </div>
                  <div className="text-right">
                     <p className="text-[12px] font-medium text-[#70617F] dark:text-[#A89BB8]">
                        {t.amount}
                        {/* Two-payment loan: this amount is the next part, due on its own day. */}
                        {/* With "Pay by", that day is already the date on the left. */}
                        {partDeadline !== null && showsRange ? ` · ${dayLabel(partDeadline, due.zone)}` : ''}
                     </p>
                     <p className="text-[16px] font-bold tracking-[-0.02em] text-[#B07A00] tabular-nums dark:text-[#F5C451]">
                        {money(due.amount)}
                     </p>
                  </div>
               </div>

               {mode === 'neutral' ? (
                  // Facts only: the one thing always true is that a late loan should be paid now.
                  payWindow.status === 'late' ? (
                     <p className="text-[14px] font-medium leading-5 text-[#D14B4B]">{t.nowLate}</p>
                  ) : null
               ) : budgetMode && payWindow.status !== 'late' && !(gAdvice ?? tierAdvice) ? null : (
                  <p
                     className={clsx(
                        'text-[14px] font-medium leading-5',
                        payWindow.status === 'best'
                           ? 'text-[#2F7A3B] dark:text-[#8FDB9C]'
                           : payWindow.status === 'late'
                             ? 'text-[#D14B4B]'
                             : 'text-[#40344F] dark:text-[#D9CFEA]'
                     )}
                     data-testid="next-loan-advice"
                  >
                     {payWindow.status === 'late'
                        ? t.nowLate
                        : gAdvice
                          ? gAdvice
                          : budgetMode
                            ? tierAdvice
                            : spinMode
                              ? payWindow.status === 'best'
                                 ? hideAmount
                                    ? t.hNowBestSpin
                                    : t.nowBestSpin(spinRange)
                                 : // The spin opens on Manila's calendar, whatever zone the loan is in, at the
                                   // server's next run (8 AM–9 PM Manila).
                                   t.nowEarlySpin(dayLabel(spinOpensAt(payWindow.start), SPIN_ZONE))
                              : payWindow.status === 'best'
                                ? t.nowBest
                                : isFullLimit && canGrow && (payWindow.funded >= SECOND_HALF_RULE_FROM || isEarlyRuleForAll())
                                  ? t.nowEarly(dayLabel(payWindow.start, due.zone), limit)
                                  : t.nowEarlyPlain(dayLabel(payWindow.start, due.zone))}
                  </p>
               )}
               {spinMode && payWindow.status === 'early' ? (
                  // The days before the spin unlocks: something fun to do instead of paying early (2026-11-28).
                  <a href="/game" className="text-[14px] font-semibold text-[#6010D2] dark:text-[#C4B8FF]">
                     {t.playWhileWaiting} ›
                  </a>
               ) : null}
               {rulesKnown && !payOnly && !isFullLimit && canGrow ? (
                  <p className="text-[13px] leading-[18px] text-[#70617F] dark:text-[#A89BB8]">
                     {budgetLoan || hideAmount ? t.notFullPlain(limit) : t.notFull(limit, nextLabel)}
                  </p>
               ) : null}
            </>
         ) : !rulesKnown ? null : canGrow ? (
            // No loan out: the whole rule in three steps, before they borrow.
            <ol className="flex flex-col gap-2">
               {(budgetLoan
                  ? g
                     ? t.stepsTier(limit).map((step, index) => (index === 1 ? t.growStep2 : step))
                     : t.stepsTier(limit)
                  : t.steps(limit, spinMode)
               ).map((step, index) => (
                  <li key={step} className="flex items-center gap-3 text-[14px] font-medium text-[#040033] dark:text-[#F0EAFF]">
                     <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F3EEFB] text-[12px] font-bold text-[#6010D2] dark:bg-[#2A2138] dark:text-[#C4B8FF]">
                        {index + 1}
                     </span>
                     {/* The number only when it is known (their rule since the switch: their step and what is left of the month). */}
                     {index !== 2 || hideAmount
                        ? step
                        : budgetLoan
                          ? tierNext !== null
                             ? `${step}: $${tierNext}`
                             : step
                          : `${step}: ${spinMode ? spinNextLabel(offer) : `$${nextLimit}`}`}
                  </li>
               ))}
            </ol>
         ) : usedUp || atCeiling ? null : (
            <p className="text-[14px] text-[#70617F] dark:text-[#A89BB8]">{t.top}</p>
         )}

         {atCeiling && !cardsV2 ? (
            // Income ceiling (2026-11-27): fair wording, never a label like "low income"; proof is optional.
            <div className="flex flex-col gap-2 rounded-[14px] bg-white px-3.5 py-3 shadow-[0_1px_3px_rgba(76,45,140,0.08)] dark:bg-[#221A30] dark:shadow-none">
               <p className="text-[14px] leading-[20px] text-[#40344F] dark:text-[#D9CFEA]">{t.ceiling(limit)}</p>
               {inPhilippines ? (
                  <a href="/documents" className="text-[14px] font-semibold text-[#6010D2] dark:text-[#C4B8FF]">
                     {t.ceilingLink} ›
                  </a>
               ) : null}
            </div>
         ) : null}

         {inPhilippines && proofUntil && Date.parse(`${proofUntil}T00:00:00+08:00`) - today < 21 * DAY ? (
            // Income proof only counts for 3 months (2026-11-27): ask for a fresh one before growth stops.
            <p className="text-[13px] leading-[18px] text-[#70617F] dark:text-[#A89BB8]">
               {t.proofEnds(dayLabel(Date.parse(`${proofUntil}T00:00:00+08:00`), 'Asia/Manila'))}{' '}
               <a href="/documents" className="font-semibold text-[#6010D2] dark:text-[#C4B8FF]">
                  {t.proofLink} ›
               </a>
            </p>
         ) : null}

         {streakCopy ? (
            <p className="flex items-center gap-2 border-t border-[#F1ECF7] pt-3 text-[13px] font-medium text-[#40344F] dark:border-[#2E2540] dark:text-[#D9CFEA]">
               <span aria-hidden="true">{rewardUnit.kind === 'pandesal' ? '🥖' : '🍗'}</span>
               {streakCopy.caption}
            </p>
         ) : null}
         {monthBar ? (
            // +$1 rule: how much the limit can still grow this month (the last row, under a 1px line).
            <div className="border-t border-[#EFE9F7] pt-3 dark:border-[#2E2540]">
               <MonthGrowthBar budget={monthBar.budget} used={monthBar.used} resetsAt={monthBar.resetsAt} locale={locale} />
            </div>
         ) : null}
      </div>
   );
}
