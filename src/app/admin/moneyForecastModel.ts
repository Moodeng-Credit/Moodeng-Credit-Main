// Admin → Home → "Money we can expect back" (2026-12-24, George). Pure maths. For each group of borrowers: how often
// were past loans not paid back, and what does that mean for the loans that are open now. It is about groups. It can't
// tell two people of one group apart (tested on our own loans: no better than a coin), so never use it for a yes, a no
// or a limit.
import { REPAY_SINCE } from '@/app/admin/repaymentModel';
import { DEFAULT_LOAN_TIMEZONE, getDaysUntilDueDay, getLoanTimezone } from '@/lib/loanDeadline';
import { parseRepaymentSchedule } from '@/lib/repaymentSchedule';

/** A loan still open this many days before its next payment has a worse record than one with more time left. */
export const LAST_DAYS = 7;
/** A small group of new borrowers leans on all new borrowers, as if it had this many more loans. */
const LEAN = 5;
/** Low and high are this many steps each way: roughly 8 times in 10, if the past repeats. */
const STEPS = 1.28;

/** First 8 characters of the id. Our own team, and accounts that say nothing about whether borrowers pay. */
const NOT_COUNTED = new Set(['56c16e1c', '57c83280', '866534c9', 'fc6f633e', '023a2836']);
export const notCounted = (userId: string) => NOT_COUNTED.has(userId.slice(0, 8));
export const isNewBorrower = (joinedAt: string | null | undefined) =>
   Boolean(joinedAt) && Date.parse(joinedAt as string) >= Date.parse(REPAY_SINCE);

export type ForecastGroup = 'mahjid' | 'new' | 'older';
export const FORECAST_GROUPS: ForecastGroup[] = ['mahjid', 'new', 'older'];
export const FORECAST_LABEL: Record<ForecastGroup, string> = {
   mahjid: "Signed up with Mahjid's code",
   new: 'Other new borrowers',
   older: 'Older borrowers'
};

export interface ForecastLoanRow {
   id: string;
   borrower_user_id: string;
   total_repayment_amount: number | string | null;
   repaid_amount: number | string | null;
   repayment_schedule: unknown;
   funded_at: string;
   due_date: string | null;
   due_timezone: string | null;
   repaid_at: string | null;
   refunded_at: string | null;
   borrower: { created_at: string; is_test: boolean | null; redeemed_referral_code_id: string | null } | null;
}
export interface ForecastInput {
   /** Every loan ever funded, refunded ones too. */
   rows: ForecastLoanRow[];
   /** Old loans we closed for people who paid the scammer (loan id → when). Marked "Paid" in the loans table, but nobody paid them. */
   covered: ReadonlyMap<string, string>;
   mahjidCodeId: string;
   /** Loans the team left out of the overdue counts (loanLabels.ts): not in `late`. How they went still counts in the past. */
   leftOut?: ReadonlySet<string>;
}

interface ForecastLoan {
   group: ForecastGroup;
   /** Still to pay. 0 = closed. */
   balance: number;
   /** Whole days to the next payment. Negative = late, or behind on a part. */
   daysLeft: number;
   leftOut: boolean;
   /** The final due day is over and we know how it went. */
   past: { unpaid: boolean; openInLastDays: boolean } | null;
}

const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;

function readLoan(row: ForecastLoanRow, { covered, mahjidCodeId, leftOut }: ForecastInput, now: number): ForecastLoan | null {
   if (!row.due_date || !row.borrower || row.borrower.is_test || notCounted(row.borrower_user_id)) return null;
   const coveredAt = row.refunded_at ? covered.get(row.id) : undefined;
   if (row.refunded_at && !coveredAt) return null;
   const zone = getLoanTimezone({ dueTimezone: row.due_timezone }, DEFAULT_LOAN_TIMEZONE);
   const daysTo = (due: string, at: number | string) => getDaysUntilDueDay(due, zone, new Date(at));
   const { due_date: due } = row;
   // Only a payment date counts as paid back: a loan we closed ourselves also reads "Paid".
   const repaidAt = coveredAt ? null : row.repaid_at;
   const owed = num(row.total_repayment_amount);
   const paid = num(row.repaid_amount);

   let next = due;
   let sum = 0;
   for (const part of parseRepaymentSchedule(row.repayment_schedule) ?? []) {
      sum += part.amount;
      if (sum > paid + 0.01) {
         next = `${part.due}T00:00:00Z`;
         break;
      }
   }
   // Closed by us before the due day: we can't know if they would have paid.
   const known = daysTo(due, now) < 0 && !(coveredAt && daysTo(due, coveredAt) >= 0);
   return {
      group: row.borrower.redeemed_referral_code_id === mahjidCodeId ? 'mahjid' : isNewBorrower(row.borrower.created_at) ? 'new' : 'older',
      balance: repaidAt || coveredAt ? 0 : Math.max(0, owed - paid),
      daysLeft: daysTo(next, now),
      leftOut: leftOut?.has(row.id) ?? false,
      past: known
         ? {
              unpaid: !repaidAt,
              openInLastDays: daysTo(due, row.funded_at) >= LAST_DAYS && (!repaidAt || daysTo(due, repaidAt) < LAST_DAYS)
           }
         : null
   };
}

/** `last` = still open with 7 days or less to go. */
export type Band = 'last' | 'early';
export interface PastRate {
   of: number;
   unpaid: number;
   /** The share the forecast uses, after leaning on all new borrowers. */
   share: number;
   weight: number;
}

function pastRate(loans: ForecastLoan[], group: ForecastGroup, band: Band): PastRate {
   const pasts = loans.flatMap((l) =>
      l.past && (band === 'early' || l.past.openInLastDays) ? [{ group: l.group, unpaid: l.past.unpaid }] : []
   );
   const newer = pasts.filter((p) => p.group !== 'older');
   const allNew = newer.length ? newer.filter((p) => p.unpaid).length / newer.length : 0;
   const mine = pasts.filter((p) => p.group === group);
   const unpaid = mine.filter((p) => p.unpaid).length;
   const lean = group === 'older' ? 0 : LEAN;
   const weight = mine.length + lean;
   return { of: mine.length, unpaid, share: weight ? (unpaid + lean * allNew) / weight : 0, weight };
}

export interface ForecastPart {
   loans: number;
   owed: number;
   expected: number;
   low: number;
   high: number;
}
export interface ForecastLine extends ForecastPart {
   group: ForecastGroup;
   bands: Record<Band, ForecastPart & { past: PastRate }>;
}
export interface MoneyForecast extends ForecastPart {
   groups: ForecastLine[];
   /** Late, or behind on a part: owed, but nothing of it is expected here. */
   late: { loans: number; owed: number };
}

const add = (parts: ForecastPart[]): ForecastPart =>
   parts.reduce(
      (a, b) => ({
         loans: a.loans + b.loans,
         owed: a.owed + b.owed,
         expected: a.expected + b.expected,
         low: a.low + b.low,
         high: a.high + b.high
      }),
      { loans: 0, owed: 0, expected: 0, low: 0, high: 0 }
   );

function forecastPart(balances: number[], { share: p, weight }: PastRate): ForecastPart {
   const owed = balances.reduce((sum, b) => sum + b, 0);
   if (!balances.length) return { loans: 0, owed: 0, expected: 0, low: 0, high: 0 };
   // Two doubts: which of these loans fail, and whether the past share itself is right (few past loans = less sure).
   const doubt = (p * (1 - p)) / (weight + 1);
   const spread = Math.sqrt(Math.max(0, p * (1 - p) - doubt) * balances.reduce((sum, b) => sum + b * b, 0) + doubt * owed * owed);
   const expected = owed * (1 - p);
   return {
      loans: balances.length,
      owed,
      expected,
      low: Math.max(0, expected - STEPS * spread),
      high: Math.min(owed, expected + STEPS * spread)
   };
}

export function moneyForecast(input: ForecastInput, now: number): MoneyForecast {
   const loans = input.rows.flatMap((row) => readLoan(row, input, now) ?? []);
   const owing = loans.filter((l) => l.balance > 0);
   const groups = FORECAST_GROUPS.map((group): ForecastLine => {
      const part = (band: Band) => {
         const past = pastRate(loans, group, band);
         const open = owing.filter((l) => l.group === group && l.daysLeft >= 0 && l.daysLeft <= LAST_DAYS === (band === 'last'));
         return {
            ...forecastPart(
               open.map((l) => l.balance),
               past
            ),
            past
         };
      };
      const bands = { last: part('last'), early: part('early') };
      return { group, ...add([bands.last, bands.early]), bands };
   });
   const late = owing.filter((l) => l.daysLeft < 0 && !l.leftOut);
   return { ...add(groups), groups, late: { loans: late.length, owed: late.reduce((sum, l) => sum + l.balance, 0) } };
}
