// +$1 per on-time repayment (migration 20261206190000_repay_plus_one.sql). Run by _shared/repaymentFollowUps.ts
// right after the growth step (_shared/creditProgression.ts), before the repayment notification (so the
// "repaid early, play to grow" Messenger line sees the +$1 and stays quiet).
//
// public.apply_repay_plus_one(loan) decides everything (switch, on time, full limit, the 30-day budget, the
// ceiling, once per loan) and answers { status: 'applied' | 'none', reason?, from?, to?, claim?, paced?, on }.
// It is only ASKED to apply when the growth step raised nothing (outcome none / not_eligible); otherwise it is
// called with p_apply = false, which writes nothing and only says whether the switch is on. While the switch is
// off (or the function is not deployed yet) everything is exactly as before: the growth step's level-up is passed
// on untouched and no `growth` is sent. Never throws.
//
// What the app gets (confirm-loan-payment's response), only while the switch is on:
//   creditLevelUp: the +$1 as a level-up ({ fromLimit, toLimit, claim, plusOne: true }), or the growth step's own
//                  level-up. Never one with nothing earned (toLimit must be above fromLimit).
//   growth:        { amount, none_reason }: what this repayment added (0 allowed) and, when 0, why
//                  (month_used | at_top | late | not_full_limit, else null). Plus { auto: true, to } when the
//                  step landed by itself (the last four days, migration 20261213100000): nothing to claim.
import type { CreditLevelUp, ProgressionOutcome } from './creditProgression.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

export type RepayGrowthNoneReason = 'month_used' | 'at_top' | 'late' | 'not_full_limit';
/** auto + to: the raise landed by itself (the last four days); `to` is the limit they now have. */
export type RepayGrowth = { amount: number; none_reason: RepayGrowthNoneReason | null; auto?: true; to?: number };

/** What public.apply_repay_plus_one answers. */
export type RepayPlusOneAnswer = {
   status?: 'applied' | 'none' | string;
   reason?: string | null;
   from?: number | string | null;
   to?: number | string | null;
   claim?: boolean | null;
   paced?: boolean | null;
   on?: boolean | null;
};

/** The database's reasons, in the app's words. Anything else (off, already_raised, no_tier, overdue …) = null. */
export const growthNoneReason = (reason: string | null | undefined): RepayGrowthNoneReason | null => {
   switch (reason) {
      case 'month':
         return 'month_used';
      case 'at_ceiling':
         return 'at_top';
      case 'late':
         return 'late';
      case 'not_full_limit':
         return 'not_full_limit';
      default:
         return null;
   }
};

const num = (v: unknown): number => {
   const n = typeof v === 'number' ? v : Number(v);
   return Number.isFinite(n) ? n : Number.NaN;
};

/** A level-up only when something was earned. */
export const earnedLevelUp = (up: CreditLevelUp | null | undefined): CreditLevelUp | null =>
   up && Number.isFinite(up.fromLimit) && Number.isFinite(up.toLimit) && up.toLimit > up.fromLimit ? up : null;

/**
 * Whether the +$1 may be applied after this growth step: only when that step looked and raised nothing. Not on
 * 'already' (a retry: the first run decided, and a spin saved for later may still raise), nor when growth was
 * due but held (held / failed / paused / not_approved: the team re-runs it).
 */
export const plusOneMayApply = (progression: { levelUp: CreditLevelUp | null; outcome: ProgressionOutcome }) =>
   !earnedLevelUp(progression.levelUp) && (progression.outcome === 'none' || progression.outcome === 'not_eligible');

/** PostgREST: the function is not in the schema cache (the migration is not applied yet) = the switch is off. */
const isMissingFunction = (error: { code?: string; message?: string }) =>
   error.code === 'PGRST202' || /could not find the function/i.test(error.message ?? '');

/**
 * Asks the database for the +$1 after the growth step. Returns the level-up to show (the +$1's, else the growth
 * step's), the `growth` summary (null while the switch is off or the database could not be read) and an error
 * message for sideEffectErrors (the payment is recorded either way).
 */
export const applyRepayPlusOne = async (
   admin: Admin,
   loanId: string,
   progression: { levelUp: CreditLevelUp | null; outcome: ProgressionOutcome }
): Promise<{ levelUp: CreditLevelUp | null; growth: RepayGrowth | null; error: string | null }> => {
   // Switch off, not deployed, or unreadable: the growth step's answer as it was, untouched.
   const asBefore = progression.levelUp;
   const stepUp = earnedLevelUp(progression.levelUp);
   const apply = plusOneMayApply(progression);
   try {
      const { data, error } = await admin.rpc('apply_repay_plus_one', { p_loan: loanId, p_apply: apply });
      if (error) {
         if (isMissingFunction(error)) return { levelUp: asBefore, growth: null, error: null };
         return { levelUp: asBefore, growth: null, error: `+$1 not checked: ${error.message ?? String(error)}` };
      }
      const answer = (data ?? null) as RepayPlusOneAnswer | null;
      if (!answer || answer.on !== true) return { levelUp: asBefore, growth: null, error: null };

      if (answer.status === 'applied') {
         const from = num(answer.from);
         const to = num(answer.to);
         const up = earnedLevelUp({ fromLimit: from, toLimit: to, claim: answer.claim === true, plusOne: true });
         if (up) return { levelUp: up, growth: { amount: to - from, none_reason: null }, error: null };
         // Applied but the numbers did not come back: the +$1 is written; say it without a level-up.
         return { levelUp: stepUp, growth: { amount: 1, none_reason: null }, error: null };
      }
      if (stepUp) {
         const landed = stepUp.auto ? { auto: true as const, to: stepUp.toLimit } : {};
         return { levelUp: stepUp, growth: { amount: stepUp.toLimit - stepUp.fromLimit, none_reason: null, ...landed }, error: null };
      }
      return { levelUp: null, growth: { amount: 0, none_reason: growthNoneReason(answer.reason) }, error: null };
   } catch (err) {
      return { levelUp: asBefore, growth: null, error: `+$1 not checked: ${err instanceof Error ? err.message : String(err)}` };
   }
};
