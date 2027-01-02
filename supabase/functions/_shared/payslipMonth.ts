// Is what they sent a whole month of pay? (George 2026-12-03: a half-month payslip was read as a
// whole month and froze a borrower on tier 1.) Most Philippine payrolls pay twice a month,
// so one payslip is often half. We take the first one, ask for the other half, then add both up and check
// again that together they cover a month. Pure: no AI, no database.

import { normalPay, type PayLine } from './oneTimePay.ts';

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
   /** Every deduction line as printed, on the scan copy only (SCAN_NOTE in incomeDocs.ts): never in the sums, never on the Documents page's read. */
   deduction_lines?: Array<{ label: string; amount: number }>;
   /** 13th month and bonuses on it, inside the pay above. The month is added up without them (oneTimePay.ts). */
   one_time_pay?: PayLine[];
};

export type PayMonth = {
   /** full = together they cover a month; part = less than one; unknown = the period isn't printed. */
   status: 'full' | 'part' | 'unknown';
   gross: number | null;
   net: number | null;
   months: number;
   /** How many payslips were added up. */
   count: number;
   /** 13th month and bonuses on those payslips, left out of gross and net. Absent = none. */
   one_time?: number;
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

/** Each payslip once. A copy whose bonus or deduction lines were read gives them to the one that is kept. Pure. */
export const slipsOnce = (all: Slip[], keyOf: (s: Slip) => string): Slip[] => {
   const kept = new Map<string, Slip>();
   for (const s of all) {
      const k = keyOf(s);
      const had = kept.get(k);
      if (!had) {
         kept.set(k, s);
         continue;
      }
      const bonus = !had.one_time_pay?.length && s.one_time_pay?.length ? { one_time_pay: s.one_time_pay } : {};
      const lines = !had.deduction_lines?.length && s.deduction_lines?.length ? { deduction_lines: s.deduction_lines } : {};
      kept.set(k, { ...had, ...bonus, ...lines });
   }
   return [...kept.values()];
};

/**
 * The newest run of payslips, back to back, until a month is covered. Two payslips that print only a pay
 * date, 12–18 days apart, are the two halves of a month. The same payslip sent twice counts once. 13th-month pay and
 * one-time bonuses are left out; a payslip with nothing else on it is no payday at all (oneTimePay.ts).
 */
export const payMonth = (all: Slip[]): PayMonth => {
   const slips = slipsOnce(all.filter((s) => (s.gross_pay ?? 0) > 0 || (s.net_pay ?? 0) > 0), key)
      .map((s) => {
         const { gross, net, one_time } = normalPay(s);
         return one_time > 0 ? { ...s, gross_pay: gross, net_pay: net, one_time } : { ...s, one_time };
      })
      .filter((s) => (s.gross_pay ?? 0) > 0 || (s.net_pay ?? 0) > 0)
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
   const oneTime = round2(used.reduce((n, i) => n + slips[i].one_time, 0));
   return {
      status: days[0] == null ? 'unknown' : total >= FULL_MONTH_DAYS ? 'full' : 'part',
      gross: sum((s) => s.gross_pay),
      net: sum((s) => s.net_pay),
      months: total >= 29 && total <= 32 ? 1 : total > 0 ? round2(total / 30.4) : 1,
      count: used.length,
      ...(oneTime > 0 ? { one_time: oneTime } : {})
   };
};

/** A cut-off, YYYY-MM-DD to YYYY-MM-DD. */
export type Cutoff = { from: string; to: string };
/** What to say when the payslips are not a whole month yet: the ones we have, and the one that would complete it. */
export type HalfAsk = {
   /** The payslips on file from the newest one's employer, oldest first (the last 3). */
   got: Cutoff[];
   /** The one cut-off that makes them a month; null = we can't say which (no dates, weekly pay, an old payslip). */
   need: Cutoff | null;
   /** Every payslip of this send was on file already. */
   again: boolean;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Half a month before / after this day: the 26th ↔ the 11th, the 16th ↔ the 1st. */
const halfAway = (ms: number, dir: 1 | -1) => {
   const d = new Date(ms);
   const [y, m, n] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
   const month = dir < 0 ? (n > 15 ? m : m - 1) : n > 15 ? m + 1 : m;
   return Date.UTC(y, month, Math.min(n > 15 ? n - 15 : n + 15, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()));
};
/** The cut-offs right before and right after one: twice a month (15, 16 or, in February, 13 days) or every 14 days. */
const beside = (c: Cutoff): { before: Cutoff; after: Cutoff } | null => {
   const [s, e] = [day(c.from), day(c.to)];
   const len = (e - s) / DAY + 1;
   const next = e + DAY;
   if (len === 14) return { before: { from: iso(s - 14 * DAY), to: iso(s - DAY) }, after: { from: iso(next), to: iso(e + 14 * DAY) } };
   if (len !== 13 && len !== 15 && len !== 16) return null;
   return { before: { from: iso(halfAway(s, -1)), to: iso(s - DAY) }, after: { from: iso(next), to: iso(halfAway(next, 1) - DAY) } };
};
/** A payslip comes out some days after its cut-off ends. */
const PAID_WITHIN = 10 * DAY;
/** Older than this, the ask is for newer payslips, not for the other half of an old month. */
const TOO_OLD = 45 * DAY;

/**
 * `own` = this send's payslips, `onFile` = the ones they sent before. The missing cut-off is named only when a payslip
 * for it would really make a month with what we have (payMonth), is not on file, and must be out by now. Pure.
 */
export const halfAskOf = (own: Slip[], onFile: Slip[], today: string): HalfAsk => {
   const dated = (list: Slip[]) =>
      list.filter((s) => ((s.gross_pay ?? 0) > 0 || (s.net_pay ?? 0) > 0) && ISO.test(s.period_start ?? '') && ISO.test(s.period_end ?? '') && day(s.period_end) > day(s.period_start));
   const at = (s: Slip) => `${s.period_start}|${s.period_end}`;
   const before = new Set(dated(onFile).map(at));
   const again = own.length > 0 && dated(own).length === own.length && own.every((s) => before.has(at(s)));

   const all = dated([...own, ...onFile]).sort((a, b) => day(b.period_end) - day(a.period_end));
   const newest = all[0];
   if (!newest) return { got: [], need: null, again };
   const got = [...new Map(all.filter((s) => sameEmployer(newest, s)).map((s) => [at(s), { from: s.period_start!, to: s.period_end! }])).values()].slice(0, 3).reverse();

   const near = beside({ from: newest.period_start!, to: newest.period_end! });
   if (!near || day(today) - day(newest.period_end) > TOO_OLD) return { got, need: null, again };
   const works = (c: Cutoff) =>
      day(c.to) + PAID_WITHIN <= day(today) &&
      // Another employer's payslip for those days is not in the way.
      !all.some((s) => sameEmployer(newest, s) && day(s.period_start) <= day(c.to) && day(s.period_end) >= day(c.from)) &&
      payMonth([...own, ...onFile, { ...newest, period_start: c.from, period_end: c.to }]).status === 'full';
   // One payslip: the newer half when it is out, else the one before. More than one: the hole right before the newest.
   return { got, need: (got.length === 1 ? [near.after, near.before] : [near.before]).find(works) ?? null, again };
};
