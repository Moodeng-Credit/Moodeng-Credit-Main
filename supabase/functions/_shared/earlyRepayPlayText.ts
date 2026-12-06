// "Repaid early 🎉 ... play to grow" on Messenger: the pure part (text + the send-or-not decision). No Supabase, no
// Deno, no network imports: vitest (src/test/earlyRepayPlay.test.ts) runs it. The sender is earlyRepayPlayMessage.ts.
import { isTooEarlyRepay } from './creditAndPoints.ts';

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
 * The +$1 rule (migration 20261206190000): a repayment that earned nothing because this month's growth is used.
 * `budget` = the month's whole-dollar budget, `resets` = the date it can grow again ("Jan 5"), printed by the
 * server in the loan's zone. Not sent by anything yet (shouldSendEarlyPlay still sends earlyRepayPlayText).
 */
export const monthUsedText = (lang: EarlyPlayLang, { budget, resets }: { budget: number; resets: string }) =>
   lang === 'fil'
      ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
        `Bayad na ✅ Salamat! Lumaki na ng $${budget} ang limit mo ngayong buwan. Puwede ulit itong lumaki mula ${resets}. Habang naghihintay, maglaro para sa Pandesal: ${EARLY_PLAY_URL}`
      : `Paid ✅ Thank you! Your limit already grew $${budget} this month. It can grow again from ${resets}. Until then, play for Pandesal: ${EARLY_PLAY_URL}`;

export type EarlyPlayLoan = {
   repayment_status: string | null;
   funded_at: string | null;
   repaid_at: string | null;
   updated_at?: string | null;
   due_date: string | null;
   due_timezone?: string | null;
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
   return isTooEarlyRepay(l.funded_at, l.repaid_at ?? l.updated_at ?? null, l.due_date, l.due_timezone, { lowIncome: args.lowIncome });
};
