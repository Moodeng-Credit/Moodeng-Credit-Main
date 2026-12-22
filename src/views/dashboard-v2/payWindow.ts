import { EARLY_MIN_DAYS, INCOME_LADDER_FROM, LIMIT_SPIN_UNLOCK_DAYS } from '@/config/creditTiers';
import { isEarlyRuleForAll } from '@/lib/creditLeveling';
import { getNextDayStartAt } from '@/lib/loanDeadline';
import { parseServerTime } from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';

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
 * rule it was given. ruleForLoan also knows the switch to their rule of today.
 */
export const isPayAnytimeLoan = (lowIncome: boolean, due?: Pick<DashboardV2Due, 'fundedAt'> | null): boolean => {
   if (!lowIncome) return false;
   if (!due) return true;
   const funded = parseServerTime(due.fundedAt);
   return Number.isFinite(funded) && funded >= INCOME_LADDER_FROM;
};
