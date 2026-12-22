// Is what they sent a whole month of pay? (George 2026-12-03: a half-month payslip was read as a
// whole month and froze a borrower on tier 1.) Most Philippine payrolls pay twice a month,
// so one payslip is often half. We take the first one, ask for the other half, then add both up and check
// again that together they cover a month. Pure: no AI, no database.

export type PayFrequency = 'monthly' | 'semi_monthly' | 'biweekly' | 'weekly';

/** One payslip on the pages (a send can hold several). */
export type Slip = {
   period_start: string | null;
   period_end: string | null;
   gross_pay: number | null;
   net_pay: number | null;
   employer: string | null;
   frequency: PayFrequency | null;
   /** What was taken out, for the sum check only (payslipSum.ts). Absent when not read. */
   total_deductions?: number;
   deduction_sections?: Array<{ label: string; amount: number }>;
};

export type PayMonth = {
   /** full = together they cover a month; part = less than one; unknown = the period isn't printed. */
   status: 'full' | 'part' | 'unknown';
   gross: number | null;
   net: number | null;
   months: number;
   /** How many payslips were added up. */
   count: number;
};

const DAY = 86_400_000;
const FREQ_DAYS: Record<PayFrequency, number> = { monthly: 30, semi_monthly: 15, biweekly: 14, weekly: 7 };
/** Days that count as a whole month (two 14-day payslips = 28). */
export const FULL_MONTH_DAYS = 27;

const day = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? Date.parse(d.slice(0, 10)) : NaN);
const round2 = (n: number) => Math.round(n * 100) / 100;

const FREQ: Array<[RegExp, PayFrequency]> = [
   [/semi.?month|twice a month|half.?month|kinsenas/i, 'semi_monthly'],
   [/bi.?week|two weeks|fortnight/i, 'biweekly'],
   [/week/i, 'weekly'],
   [/month/i, 'monthly']
];
/** "Semi-monthly", "Every Two Weeks"… as printed → one of ours. */
export const frequencyOf = (raw: unknown): PayFrequency | null => {
   const s = typeof raw === 'string' ? raw.replace(/_/g, '-') : '';
   return FREQ.find(([re]) => re.test(s))?.[1] ?? null;
};

/** Days a slip covers: its printed dates, else its printed frequency, else not known. One date is no period. */
const daysOf = (s: Slip): number | null => {
   const span = (day(s.period_end) - day(s.period_start)) / DAY;
   if (Number.isFinite(span) && span > 0) return span + 1;
   return s.frequency ? FREQ_DAYS[s.frequency] : null;
};

const company = (e: string | null) => (e ?? '').toLowerCase().replace(/\b(inc|corp|corporation|co|company|ltd|opc)\b/g, '').replace(/[^a-z0-9]/g, '');
const sameEmployer = (a: Slip, b: Slip) => {
   const x = company(a.employer);
   const y = company(b.employer);
   return !x || !y || x.includes(y) || y.includes(x);
};
const key = (s: Slip) => `${s.period_end ?? s.period_start ?? ''}|${s.net_pay ?? ''}|${s.gross_pay ?? ''}`;

/**
 * The newest run of payslips, back to back, until a month is covered. Two payslips that print only a pay
 * date, 12–18 days apart, are the two halves of a month. The same payslip sent twice counts once.
 */
export const payMonth = (all: Slip[]): PayMonth => {
   const seen = new Set<string>();
   const slips = all
      .filter((s) => (s.gross_pay ?? 0) > 0 || (s.net_pay ?? 0) > 0)
      .filter((s) => (seen.has(key(s)) ? false : (seen.add(key(s)), true)))
      .sort((a, b) => (day(b.period_end) || 0) - (day(a.period_end) || 0));
   if (!slips.length) return { status: 'unknown', gross: null, net: null, months: 1, count: 0 };

   const days = slips.map(daysOf);
   slips.forEach((s, i) => {
      const next = slips[i + 1];
      const gap = next ? (day(s.period_end) - day(next.period_end)) / DAY : NaN;
      if (days[i] == null && next && days[i + 1] == null && gap >= 12 && gap <= 18 && sameEmployer(s, next)) days[i] = days[i + 1] = 15;
   });

   const used: number[] = [0];
   let total = days[0] ?? 0;
   for (let i = 1; i < slips.length && days[0] != null && total < FULL_MONTH_DAYS; i++) {
      const last = slips[used[used.length - 1]];
      const lastDays = days[used[used.length - 1]];
      if (days[i] == null || lastDays == null || !sameEmployer(slips[0], slips[i])) continue;
      const step = (day(last.period_end) - day(slips[i].period_end)) / DAY;
      // Right before the one after it (a few days either way): not overlapping, no payday missing between.
      if (!(Math.abs(step - lastDays) <= 4)) continue;
      used.push(i);
      total += days[i] as number;
   }
   const sum = (pick: (s: Slip) => number | null) => {
      const xs = used.map((i) => pick(slips[i]));
      return xs.every((x): x is number => x != null) ? round2(xs.reduce((a, b) => a + b, 0)) : null;
   };
   return {
      status: days[0] == null ? 'unknown' : total >= FULL_MONTH_DAYS ? 'full' : 'part',
      gross: sum((s) => s.gross_pay),
      net: sum((s) => s.net_pay),
      months: total >= 29 && total <= 32 ? 1 : total > 0 ? round2(total / 30.4) : 1,
      count: used.length
   };
};
