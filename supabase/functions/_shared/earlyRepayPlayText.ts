// "Repaid early 🎉 ... play to grow" on Messenger: the pure part (text + the send-or-not decision). No Supabase, no
// Deno, no network imports: vitest (src/test/earlyRepayPlay.test.ts) runs it. The sender is earlyRepayPlayMessage.ts.
import { isTooEarlyRepay } from './creditAndPoints.ts';
import { rewardDueDate } from './rewardDueDate.ts';

export type EarlyPlayLang = 'en' | 'fil';
export const earlyPlayLang = (preferredLocale: string | null | undefined): EarlyPlayLang =>
   /^(fil|tl)/i.test(preferredLocale ?? '') ? 'fil' : 'en';

/** Where the games are (the app sends anyone without games on to the dashboard, which shows the same card). */
export const EARLY_PLAY_URL = 'https://moodeng.app/play';

/** The Messenger text. Never says wallet, tier, score, voucher, bet or gamble; never names an amount. */
export const earlyRepayPlayText = (lang: EarlyPlayLang) =>
   lang === 'fil'
      ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
        `Maagang nabayaran 🎉 Hindi pa tataas agad ang limit mo, pero kaya mo itong palakihin: maglaro ng games at spins ngayon para kumita ng Pandesal at maliliit na dagdag. Maglaro na: ${EARLY_PLAY_URL}`
      : `Repaid early 🎉 Your limit doesn't jump yet, but you can grow it: play today's games and spins to earn Pandesal and small raises. Play now: ${EARLY_PLAY_URL}`;

/**
 * The same moment when this month's growth is already used up: "play to earn small raises" would not be true, so it
 * only thanks them. Never why the limit stays, how much it grew or when it grows again (George, 2026-12-17).
 */
export const monthUsedText = (lang: EarlyPlayLang) =>
   lang === 'fil'
      ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
        `Bayad na, on time ✅ Salamat! 🦛 Maglaro ngayon para sa Pandesal: ${EARLY_PLAY_URL}`
      : `Paid on time ✅ Thank you! 🦛 Play today's games for Pandesal: ${EARLY_PLAY_URL}`;

export type EarlyPlayLoan = {
   repayment_status: string | null;
   funded_at: string | null;
   repaid_at: string | null;
   updated_at?: string | null;
   due_date: string | null;
   due_timezone?: string | null;
   /** "Move my due date": days the borrower moved it themselves (loans.due_moved_days); the reward day leaves them out. */
   due_moved_days?: number | null;
   refunded_at?: string | null;
   is_test?: boolean | null;
   market?: string | null;
};

/**
 * Send it? Only for a fully repaid, real, non-Indonesian loan that was repaid too early to grow the limit (by the
 * same timing rule as the growth step: countsFromAt at the moment it was repaid) AND that earned no raise at all
 * (no growth marker with a raise, no claim, no spin row with a raise). Pure.
 */
type LimitMove = { from_limit?: unknown; to_limit?: unknown } | null | undefined;

/**
 * Whether this loan already raised the limit (then the "play to grow" line is not sent): a growth step or a spin
 * that moved the limit, any limit_claims row for the loan, or its +$1 for an on-time repayment
 * (limit_budget_extras kind 'repay', migration 20261206190000: a paced +$1 writes no claim, only that row).
 */
export const earlyPlayRaised = (rows: { marker: LimitMove; claim: unknown; spin: LimitMove; plusOne: unknown }) => {
   const grew = (row: LimitMove) => Boolean(row) && Number(row?.to_limit) > Number(row?.from_limit);
   return grew(rows.marker) || Boolean(rows.claim) || grew(rows.spin) || Boolean(rows.plusOne);
};

export const shouldSendEarlyPlay = (args: {
   loan: EarlyPlayLoan;
   /** The borrower's rule for this loan's funding time is a pay-any-time / tier one (growthRuleFor !== 'step'). */
   lowIncome: boolean;
   /** A raise was recorded for this loan (loan_progressions to > from, a limit_claims row, a spin row with a raise). */
   raised: boolean;
}) => {
   const l = args.loan;
   if (l.repayment_status !== 'Paid' || l.refunded_at || l.is_test || l.market === 'ID' || args.raised) return false;
   const rewardDue = rewardDueDate(l.due_date, l.due_moved_days, l.due_timezone);
   return isTooEarlyRepay(l.funded_at, l.repaid_at ?? l.updated_at ?? null, rewardDue, l.due_timezone, { lowIncome: args.lowIncome });
};
