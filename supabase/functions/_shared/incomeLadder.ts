// Proof of income → credit ladder (George, 2026-11-27; five groups since 2026-11-29). Pure: its only import
// is the ladder table (creditAndPoints LADDER_GROUPS, also pure), so the app's tests can load it.
//
// The monthly amount a document shows: a payslip's net pay scaled to a full month by the period it covers
// (a ₱9k half-month payslip ≈ ₱18k a month); anything else (bank statement, GCash) the biggest regular
// deposit, else money in per month. Mirrors app_private.income_doc_monthly_php
// (migration 20261127030000), which the income ceiling uses for team-approved documents from the last
// 3 months.
import { ladderGroupForMonthlyPhp } from './creditAndPoints.ts';

export type DocMonthlyInput = {
   currency?: string | null;
   doc_type?: string | null;
   net_pay?: number | null;
   months_covered?: number | null;
   regular_deposits?: Array<{ amount: number }> | null;
   monthly_in?: number | null;
};

export const docMonthlyPhp = (input: DocMonthlyInput): number | null => {
   if ((input.currency ?? 'PHP').toUpperCase() !== 'PHP') return null;
   const net = Number(input.net_pay ?? 0);
   if (input.doc_type === 'payslip' && net > 0) {
      const months = Number(input.months_covered ?? 0);
      return Math.round(months >= 0.2 && months <= 3 ? net / months : net);
   }
   const regular = Number(input.regular_deposits?.[0]?.amount ?? 0);
   if (regular > 0) return Math.round(regular);
   const monthlyIn = Number(input.monthly_in ?? 0);
   if (monthlyIn > 0) return Math.round(monthlyIn);
   return net > 0 ? Math.round(net) : null;
};

// Sign-up answer (users.monthly_income) in pesos, as the team thinks about it. The first four are the old
// answers (US dollars a month); the last five are the new peso bands (the income questions).
const BANDS: Record<string, { label: string; low: number; high: number }> = {
   under_200: { label: 'under ₱12k', low: 0, high: 12_000 },
   '200_400': { label: '₱12k–23k', low: 12_000, high: 23_000 },
   '400_700': { label: '₱23k–41k', low: 23_000, high: 41_000 },
   '700_plus': { label: '₱41k+', low: 41_000, high: Number.POSITIVE_INFINITY },
   under_10k: { label: 'under ₱10k', low: 0, high: 10_000 },
   '10_15k': { label: '₱10k–15k', low: 10_000, high: 15_000 },
   '15_20k': { label: '₱15k–20k', low: 15_000, high: 20_000 },
   '20_25k': { label: '₱20k–25k', low: 20_000, high: 25_000 },
   '25k_plus': { label: '₱25k+', low: 25_000, high: Number.POSITIVE_INFINITY }
};

/**
 * The ladder an approved document puts them on, in the team's words, read from the one ladder table (the
 * same groups app_private.limit_ceiling uses): "starts $10, up to +$2 a month, top $25" / "+$10 steps, top $45".
 */
export const ladderForMonthlyPhp = (php: number) => {
   const group = ladderGroupForMonthlyPhp(php);
   const start = group.start !== 15 ? `starts $${group.start}, ` : '';
   return group.mode === 'budget' ? `${start}up to +$${group.budget} a month, top $${group.top}` : `${start}+$10 steps, top $${group.top}`;
};

/**
 * One line for the team's proof-of-income card, so approving is also a conscious ladder decision:
 * "🪜 Said: under ₱12k · Shows: about ₱18,400/month → if approved: +$10 steps, top $45 · ⚠️ more than they said".
 */
export const incomeLadderLine = (signUpBand: string | null | undefined, monthlyPhp: number | null): string => {
   const band = signUpBand ? BANDS[signUpBand] : undefined;
   const said = `Said: ${band?.label ?? 'nothing'}`;
   if (monthlyPhp == null) return `🪜 ${said} · Shows: no monthly amount → their ladder stays on what they said`;
   const shows = `Shows: about ₱${monthlyPhp.toLocaleString('en-US')}/month`;
   const mismatch = band
      ? monthlyPhp >= band.high
         ? ' · ⚠️ more than they said'
         : monthlyPhp < band.low
           ? ' · ⚠️ less than they said'
           : ''
      : '';
   return `🪜 ${said} · ${shows} → if approved: ${ladderForMonthlyPhp(monthlyPhp)}${mismatch}`;
};
