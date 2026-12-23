// Proof of income → credit ladder (George, 2026-11-27; the five tiers of 2026-11-30). Pure: its only import
// is the ladder table (creditAndPoints LADDER_GROUPS, also pure), so the app's tests can load it.
//
// The monthly amount a document shows: a payslip's counted pay (countedPay: gross, less heavy deductions) scaled to a
// full month by the period it covers (a ₱9k half-month payslip ≈ ₱18k a month); anything else (bank statement, GCash) the biggest regular
// deposit that looks like pay (metrics.pay, 2026-12-01; rows read before then: the biggest regular
// deposit), else money in per month less what is plainly not income (metrics.income_in). Mirrors app_private.income_doc_monthly_php
// (latest: 20261223233000_foreign_pay.sql), which the income ceiling uses for team-approved documents from the last
// 3 months.
import { ladderGroupForMonthlyPhp } from './creditAndPoints.ts';
import { currencyOf, toPhp } from './foreignPay.ts';

export type DocMonthlyInput = {
   currency?: string | null;
   doc_type?: string | null;
   net_pay?: number | null;
   gross_pay?: number | null;
   months_covered?: number | null;
   regular_deposits?: Array<{ amount: number }> | null;
   /** incomeDocs Metrics.pay: null = no deposit looks like pay; absent (undefined) = read before 2026-12-01. */
   pay?: { monthly?: number | null } | null;
   monthly_in?: number | null;
   /** incomeDocs Metrics.income_in: money in less what is plainly not income. Null = untrusted read; absent = read before 2026-12-12. */
   income_in?: number | null;
};

/** Shortest payslip period that is scaled up to a month (SQL app_private.income_doc_monthly_php keeps the same). */
export const MIN_SCALE_MONTHS = 0.4;

/** Deductions up to this share of gross are normal (tax, SSS, PhilHealth, Pag-IBIG) and don't count against them. */
export const NORMAL_DEDUCTION_SHARE = 0.2;

/**
 * The pay a tier is set on (George 2026-12-03: gross, not net, calibrated for deductions): gross, minus only
 * the deductions past the normal share (usually salary loans). Low deductions = full gross; heavy ones bring
 * it down; never below net. No gross printed, or a gross below net (a misread): net. SQL:
 * app_private.counted_pay. Pure.
 */
export const countedPay = (gross: number | null | undefined, net: number | null | undefined): number | null => {
   const g = Number(gross ?? 0);
   const n = Number(net ?? 0);
   if (g > 0 && n > 0) return g < n ? n : n + Math.min(g - n, g * NORMAL_DEDUCTION_SHARE);
   return g > 0 ? g : n > 0 ? n : null;
};

/**
 * In pesos, whatever currency the document is in (2026-12-23: a payslip in yen counted for nothing). No figure for a
 * currency we have no rate for, nor for rupiah: Indonesia has its own limits. Pure.
 */
export const docMonthlyPhp = (input: DocMonthlyInput): number | null => {
   if (currencyOf(input.currency) === 'IDR') return null;
   const own = monthlyInOwnCurrency(input);
   const php = own == null ? null : toPhp(own, input.currency);
   return php == null ? null : Math.round(php);
};

const monthlyInOwnCurrency = (input: DocMonthlyInput): number | null => {
   const net = countedPay(input.gross_pay, input.net_pay) ?? 0;
   if (input.doc_type === 'payslip' && net > 0) {
      // Never multiplied up from under ~12 days (0.4 month): a 9-day "Oct 1–9" payslip showing ₱20.5k net
      // was read as ₱68k a month and put someone on the top tier (2026-12-03). A half-month cutoff still doubles.
      const months = Number(input.months_covered ?? 0);
      return months >= MIN_SCALE_MONTHS && months <= 3 ? net / months : net;
   }
   // A small transfer seen in two months is not income (a store owner read as ₱1,000/month, 2026-12-01).
   const regular = Number(input.pay !== undefined ? (input.pay?.monthly ?? 0) : (input.regular_deposits?.[0]?.amount ?? 0));
   if (regular > 0) return regular;
   // Turnover is not income (2026-12-12): own-account moves, loans, reversals and same-day in-and-out are out.
   const monthlyIn = Number(input.income_in !== undefined ? (input.income_in ?? 0) : (input.monthly_in ?? 0));
   if (monthlyIn > 0) return monthlyIn;
   return net > 0 ? net : null;
};

// Sign-up answer (users.monthly_income) in pesos, as the team thinks about it. The first four are the old
// answers (US dollars a month); then the peso bands of the income questions (10_15k / 15_20k are the first
// build's names and can still be on a profile; 10_14k / 14_20k are the tier edges of 2026-11-30).
const BANDS: Record<string, { label: string; low: number; high: number }> = {
   under_200: { label: 'under ₱12k', low: 0, high: 12_000 },
   '200_400': { label: '₱12k–23k', low: 12_000, high: 23_000 },
   '400_700': { label: '₱23k–41k', low: 23_000, high: 41_000 },
   '700_plus': { label: '₱41k+', low: 41_000, high: Number.POSITIVE_INFINITY },
   under_10k: { label: 'under ₱10k', low: 0, high: 10_000 },
   '10_15k': { label: '₱10k–15k', low: 10_000, high: 15_000 },
   '15_20k': { label: '₱15k–20k', low: 15_000, high: 20_000 },
   '10_14k': { label: '₱10k–14k', low: 10_000, high: 14_001 },
   '14_20k': { label: '₱14k–20k', low: 14_001, high: 20_001 },
   '20_25k': { label: '₱20k–25k', low: 20_000, high: 25_000 },
   '25k_plus': { label: '₱25k+', low: 25_000, high: Number.POSITIVE_INFINITY }
};

/** The saved sign-up answer in words for the team: "700_plus" → "₱41k+". Null for a value that is not on the list. Pure. */
export const saidIncome = (band: string | null | undefined): string | null => (band ? (BANDS[band]?.label ?? null) : null);

/**
 * The tier an approved document puts them on, in the team's words, read from the one tier table (the same
 * app_private.limit_ceiling uses): "Tier 2 · STARTER: starts $10, cap $25, at most +$3 in 30 days" /
 * "Tier 1 · NO LOAN: no loans (an existing borrower keeps their limit, no growth)". Team-only wording.
 */
export const ladderForMonthlyPhp = (php: number) => {
   const group = ladderGroupForMonthlyPhp(php);
   // "PRIME (income)": Moodeng's Pandesal look is also called Prime; the same label as the admin pages.
   const head = `Tier ${group.tier} · ${group.name}${group.name === 'PRIME' ? ' (income)' : ''}`;
   if (group.mode !== 'budget') return `${head}: no loans (an existing borrower keeps their limit, no growth)`;
   return `${head}: starts $${group.start}, cap $${group.top}, at most +$${group.budget} in 30 days`;
};

/**
 * One line for the team's proof-of-income card, so approving is also a conscious ladder decision:
 * "🪜 Said: under ₱12k · Shows: about ₱18,400/month → if approved: Tier 3 · CORE: starts $15, cap $35, at most +$5 in 30 days · ⚠️ more than they said".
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

/**
 * The team-only note on a loan request card for a borrower in tier 1 (proven income under ₱10,000; spec 1d
 * addendum): existing borrowers keep their limit and may still ask, the request is NOT blocked and they are
 * never told, but the team runs the same harsh check before anyone funds it. Also says when a pass is
 * already on file. '' for everyone else. `info` = app_private.limit_ceiling's answer. Pure.
 */
export const tier1RequestNote = (info: { group?: string | null; tier1_pass?: boolean | null } | null | undefined): string => {
   if (info?.group === 'g1') {
      return (
         '🧪 TIER 1 (proven income under ₱10,000): no loan by default. Harsh check before anyone funds this: income proof, ' +
         'one bill and e-wallet history all read, no flag of any kind, and a person confirms. If they pass: user page → Tier 1 pass ' +
         '(with a note). The request is NOT blocked and the borrower is not told.\n\n'
      );
   }
   if (info?.tier1_pass === true) return '🧪 Tier 1 pass on file: a person confirmed them; treated as tier 2.\n\n';
   return '';
};
