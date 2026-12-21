import { parseDateSafely } from '@/utils/dateFormatters';
import { toNumber } from '@/utils/decimalHelpers';
import { getLoanPastDueAt } from '@/utils/loanOverdue';

import {
   CREDIT_TIERS,
   EARLY_MIN_DAYS,
   getNextCreditTier,
   INCOME_LADDER_FROM,
   isLegacyJoiner,
   LADDER5_FROM,
   MAX_CREDIT_LIMIT,
   MIN_CREDIT_LIMIT,
   STARTING_CREDIT_LIMIT
} from '@/config/creditTiers';
import { getRewardFromAt } from '@/lib/loanDeadline';
import type { Loan } from '@/types/loanTypes';

export { CREDIT_TIERS, MAX_CREDIT_LIMIT, MIN_CREDIT_LIMIT };

/**
 * Whether a repayment made at `paidAt` counts as on time: before the end of the due day on the
 * borrower's clock (`dueTimezone`, else Manila). Same deadline as getLoanPastDueAt.
 */
export const isRepaidOnTime = (paidAt: string | Date, dueDate: string | Date, dueTimezone?: string | null): boolean =>
   parseDateSafely(paidAt).getTime() < getLoanPastDueAt(dueDate, dueTimezone).getTime();

/**
 * Late within 48 hours = half step (owner, 2026-12-01; spec 6w). The hours after the end of the due day in
 * which a LATE repayment still earns half of the on-time step (tier rule, gate open). Same number as
 * app_private.late_grace_hours() (migration 20261201180000) and _shared/creditAndPoints.ts.
 */
export const LATE_GRACE_HOURS = 48;

/**
 * Late, but less than LATE_GRACE_HOURS after the end of the due day (the same clock as isRepaidOnTime).
 * False when on time. (One due date only; the database also reads two-payment schedules.)
 */
export const isRepaidWithinGrace = (paidAt: string | Date, dueDate: string | Date, dueTimezone?: string | null): boolean => {
   const paid = parseDateSafely(paidAt).getTime();
   const end = getLoanPastDueAt(dueDate, dueTimezone).getTime();
   return paid >= end && paid < end + LATE_GRACE_HOURS * 3_600_000;
};

/**
 * The half step, in half dollars (same arithmetic as app_private.apply_loan_progression_core_at): what an
 * on-time repayment would get now (whole dollars) plus the borrower's saved half (0 or 1); whole dollars
 * are paid, a half left over is saved. `would` <= 0: nothing paid, the saved half stays as it is.
 */
export const graceHalfStep = (would: number, halvesBefore: number): { paid: number; halvesAfter: number } => {
   const saved = halvesBefore >= 1 ? 1 : 0;
   const step = Number.isFinite(would) ? Math.max(0, Math.floor(would)) : 0;
   if (step <= 0) return { paid: 0, halvesAfter: saved };
   const total = step + saved;
   return { paid: Math.floor(total / 2), halvesAfter: total % 2 };
};

type CreditProgressionInput = {
   currentLimit: number | null | undefined;
   isVerified: boolean;
   repaidAmount: number | null | undefined;
   totalRepaymentAmount: number | null | undefined;
   /** Principal the borrower requested on the loan just repaid (not the repayment total). */
   loanAmount: number | null | undefined;
   dueDate: string;
   /** The loan's saved zone (`loans.due_timezone`); Manila when missing. */
   dueTimezone?: string | null;
   paidAt: string;
   /** When the loan was funded: the 48-hour rule, and a pre-Nov-14 loan's promised old step. */
   fundedAt?: string | null;
   /**
    * When the borrower joined (users.created_at): before October 2026 = Track A, the old ladder; before
    * 2026-09-01 = a legacy borrower: a LATE repayment still levels them up (Indonesia too, see `market`).
    */
   joinedAt?: string | null;
   /**
    * The borrower's market (users.market). 'ID' = Indonesia: exempt from the on-time requirement, a late
    * repayment still levels them up, whenever they joined. Not known (left out or null) = the join date
    * alone decides.
    */
   market?: string | null;
   /**
    * growthRuleFor says 'budget' (the tier rule) or 'old_spin' (the first spin ladder) for this loan: the
    * repayment starts to earn something before the 2nd half (see countsFromAt). On the tier rule that is
    * only a spin, from EARLY_MIN_DAYS after funding; the step itself still needs the 2nd half and an on-time
    * repayment, which the database decides.
    */
   lowIncome?: boolean;
   /**
    * The limit they had when they asked for THIS loan (loans.limit_when_requested), when it differs from
    * `currentLimit` (a Limit Spin opened or another raise after they asked). "Full-limit loan" is judged against it; the new limit still builds on `currentLimit`.
    */
   fullLimitAgainst?: number | null;
   /**
    * "Move my due date": the due date the reward windows use (loanRewardDueDate: before the borrower's own moves).
    * Only the too-early rule reads it; late / on time keep `dueDate`. Missing = `dueDate`.
    */
   rewardDueDate?: string | null;
};

type CreditProgressionResult = {
   shouldLevelUp: boolean;
   nextLimit: number;
   isLate: boolean;
   isFullyRepaid: boolean;
};

// A limit as every rule reads it: none saved (or zero) = $15, never under $10, never over $135. Same as
// supabase/functions/_shared/creditAndPoints.ts and the database (app_private.effective_limit).
export const getEffectiveCreditLimit = (cs: number | null | undefined, isVerified: boolean): number => {
   if (!isVerified) return 0;
   const saved = toNumber(cs ?? 0);
   if (!(saved > 0)) return STARTING_CREDIT_LIMIT;
   return Math.min(Math.max(saved, MIN_CREDIT_LIMIT), MAX_CREDIT_LIMIT);
};

// A loan repaid within 48 hours of getting it doesn't count (George, 2026-11-18): no level-up, no
// affiliate $5, no food voucher. People were borrowing for 30 days and repaying on day 1–2 to climb fast.
export const FAST_REPAY_HOURS = 48;
/** True when paying at `paidAt` is within 48h of funding: it won't level them up. */
export const isFastRepay = (fundedAt: string | null | undefined, paidAt: string | null | undefined) => {
   const funded = fundedAt ? Date.parse(fundedAt) : NaN;
   const paid = paidAt ? Date.parse(paidAt) : NaN;
   return Number.isFinite(funded) && Number.isFinite(paid) && paid - funded < FAST_REPAY_HOURS * 3_600_000;
};
// One rule since 2026-11-27 (George): a repayment grows the limit only in the loan's SECOND HALF — from
// 00:00 (loan's zone) on its halfway day, never sooner than 48h after funding. Same window as food
// vouchers (getRewardFromAt), and it always holds a 15th or 30th payday. Loans funded before the switch
// keep the 48-hour rule they were shown. Kept in sync with supabase/functions/_shared/creditAndPoints.ts.
export const SECOND_HALF_RULE_FROM = Date.parse('2026-11-27T00:00:00+07:00');

// Early repay = play to grow, for EVERY loan repaid from here on (owner, 2026-12-01; migration
// 20261202080000_early_rule_all.sql): the REPAYMENT time decides, not the funding date. A loan repaid from
// this moment never counts before 7 days after funding (the first spin ladder: its spin from day 7; everyone
// else: the later of the 2nd half and day 7). The server's cutover is telegram_bot_settings
// 'early_rule_all_from'; this is its mirror for the screens. Same as supabase/functions/_shared/creditAndPoints.ts.
export const EARLY_RULE_ALL_FROM = Date.parse('2026-12-01T12:00:00+07:00');

/**
 * The cutover in force (EARLY_RULE_ALL_FROM). Tests that pin the rules from BEFORE the cutover set `at` to Infinity
 * (the same as clearing the server's setting); nothing in the app changes it.
 */
export const earlyRuleCutover: { at: number } = { at: EARLY_RULE_ALL_FROM };

/** A payment at `at` (default now) is under the early rule for every loan (whatever its funding date). */
export const isEarlyRuleForAll = (at: number = Date.now()) => Number.isFinite(at) && at >= earlyRuleCutover.at;

/** The 2nd-half wording applies: funded since SECOND_HALF_RULE_FROM, or paid (default: now) from EARLY_RULE_ALL_FROM. */
export const onSecondHalfRule = (fundedAt: string | null | undefined, at: number = Date.now()) => {
   const funded = fundedAt ? Date.parse(fundedAt) : NaN;
   return Number.isFinite(funded) && (funded >= SECOND_HALF_RULE_FROM || isEarlyRuleForAll(at));
};

/**
 * When paying this loan starts to earn anything. Null when the loan has no funding time.
 * `at` = when they pay (or paid); default now. Paid from EARLY_RULE_ALL_FROM: never before EARLY_MIN_DAYS after
 * funding, whatever the funding date (the first spin ladder: day 7; everyone else: the later of the 2nd half
 * and day 7). Paid before it: loans funded before SECOND_HALF_RULE_FROM 48h; `lowIncome` (growthRuleFor says
 * 'budget' or 'old_spin'): on the tier rule (funded from LADDER5_FROM) EARLY_MIN_DAYS after funding, the first
 * moment anything is earned (a spin; the step needs the 2nd half); on the first spin ladder right away.
 * Everyone else: the 2nd half. Same as countsFromAt in supabase/functions/_shared/creditAndPoints.ts.
 */
export const countsFromAt = (
   fundedAt: string | null | undefined,
   dueDate?: string | Date | null,
   dueTimezone?: string | null,
   opts: { lowIncome?: boolean; at?: number } = {}
): Date | null => {
   const funded = fundedAt ? Date.parse(fundedAt) : NaN;
   if (!Number.isFinite(funded)) return null;
   const fast = new Date(funded + FAST_REPAY_HOURS * 3_600_000);
   const day7 = funded + EARLY_MIN_DAYS * 86_400_000;
   const forAll = isEarlyRuleForAll(opts.at ?? Date.now());
   if (funded < SECOND_HALF_RULE_FROM && !forAll) return fast;
   // The tier rule (a loan funded from the switch): the earliest a repayment earns anything is 7 days after
   // funding (a spin; the step still needs the 2nd half, which the database decides).
   if (opts.lowIncome && funded >= LADDER5_FROM) return new Date(day7);
   // The first spin ladder paid any time: counts whenever they pay (from the early rule for all: from day 7).
   if (opts.lowIncome && funded >= INCOME_LADDER_FROM) return new Date(forAll ? day7 : funded);
   const half = ((dueDate ? getRewardFromAt(new Date(funded), dueDate, dueTimezone || 'Asia/Manila') : null) ?? fast).getTime();
   return new Date(forAll ? Math.max(half, day7) : half);
};

/** True when paying at `paidAt` is too early to grow the limit (before `countsFromAt`). */
export const isTooEarlyRepay = (
   fundedAt: string | null | undefined,
   paidAt: string | null | undefined,
   dueDate?: string | Date | null,
   dueTimezone?: string | null,
   opts: { lowIncome?: boolean } = {}
) => {
   const paid = paidAt ? Date.parse(paidAt) : NaN;
   const from = countsFromAt(fundedAt, dueDate, dueTimezone, { ...opts, at: Number.isFinite(paid) ? paid : undefined });
   return from !== null && Number.isFinite(paid) && paid < from.getTime();
};

export const evaluateCreditProgression = ({
   currentLimit,
   isVerified,
   repaidAmount,
   totalRepaymentAmount,
   loanAmount,
   dueDate,
   dueTimezone,
   paidAt,
   fundedAt,
   joinedAt,
   market = null,
   lowIncome = false,
   fullLimitAgainst = null,
   rewardDueDate: rewardDue = null
}: CreditProgressionInput): CreditProgressionResult => {
   const normalizedLimit = getEffectiveCreditLimit(currentLimit, isVerified);
   const repaid = toNumber(repaidAmount ?? 0);
   const totalRepayment = toNumber(totalRepaymentAmount ?? 0);
   const principal = toNumber(loanAmount ?? 0);
   const isFullyRepaid = totalRepayment > 0 && repaid >= totalRepayment;
   const isLate = !isRepaidOnTime(paidAt, dueDate, dueTimezone);
   // Only a full-limit loan levels you up: request at least your current limit, then repay it in full.
   // A smaller request is a trust-building loan and never levels up, even when principal + interest
   // reaches the limit or several small loans add up to it.
   // ON TIME IS REQUIRED (owner, 2026-11-30): a loan paid after its due day does not grow the limit, on
   // any rule (the +$10 step, the first spin ladder, the tier rule), also for a loan funded before the
   // five-tier switch. Two groups keep the rule they had (lateness does not block their step): legacy
   // borrowers (joined before 2026-09-01, isLegacyJoiner) and Indonesia (market 'ID', whenever they
   // joined; owner, 2026-11-30). No join date and no market known = on time is required. The database
   // checks the same thing itself (app_private.apply_loan_progression_core_at: 'none', reason 'late').
   const isFullLimitLoan =
      principal >=
      (fullLimitAgainst == null ? normalizedLimit : Math.min(normalizedLimit, getEffectiveCreditLimit(fullLimitAgainst, isVerified)));
   const lateStillGrows = isLegacyJoiner(joinedAt) || market === 'ID';
   const canLevelUp =
      isVerified &&
      isFullyRepaid &&
      isFullLimitLoan &&
      normalizedLimit < MAX_CREDIT_LIMIT &&
      (lateStillGrows || !isLate) &&
      !isTooEarlyRepay(fundedAt, paidAt, rewardDue ?? dueDate, dueTimezone, { lowIncome });

   return {
      shouldLevelUp: canLevelUp,
      nextLimit: getNextCreditTier(normalizedLimit, joinedAt, fundedAt),
      isLate,
      isFullyRepaid
   };
};

/**
 * A borrower's full-limit (credit-building) loans, each mapped to the limit it was measured against.
 * Same rule as `evaluateCreditProgression`: a loan at or above the limit at the time is full-limit;
 * anything smaller is trust-building, even at a tier amount (a $20 loan on a $40 limit).
 *
 * - Fully repaid loans use the limit the server recorded at repayment (`creditLimitAtRepayment`, written
 *   in the same update that marks the loan Paid; older loans were backfilled). A loan with none was
 *   repaid by an unverified borrower and is not full-limit.
 * - Pass `currentLimit` to also count an open funded loan at or above it. A full-limit request can't
 *   sit alongside any other open loan (the request cap), so the current limit is the one it was taken at.
 */
export const getFullLimitLoans = (loans: Loan[], currentLimit?: number): Map<Loan, number> => {
   const fullLimitLoans = new Map<Loan, number>();

   loans.forEach((loan) => {
      if (loan.repaymentStatus !== 'Paid' || loan.refundedAt || loan.isTest) return;
      const totalRepayment = toNumber(loan.totalRepaymentAmount);
      const isFullyRepaid = totalRepayment > 0 ? toNumber(loan.repaidAmount) >= totalRepayment : toNumber(loan.repaidAmount) > 0;
      if (isFullyRepaid && loan.creditLimitAtRepayment !== undefined && toNumber(loan.loanAmount) >= loan.creditLimitAtRepayment) {
         fullLimitLoans.set(loan, loan.creditLimitAtRepayment);
      }
   });

   if (currentLimit !== undefined && currentLimit > 0) {
      loans
         .filter(
            (loan) =>
               loan.loanStatus === 'Lent' &&
               loan.repaymentStatus !== 'Paid' &&
               !loan.refundedAt &&
               !loan.isTest &&
               toNumber(loan.loanAmount) >= currentLimit
         )
         .forEach((loan) => fullLimitLoans.set(loan, currentLimit));
   }

   return fullLimitLoans;
};
