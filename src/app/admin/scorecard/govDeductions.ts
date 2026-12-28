import type { PayslipsTotal } from '@/app/admin/scorecard/incomePicture';

import { deductionType } from '../../../../supabase/functions/_shared/deductionType';

// What government contributions and tax take from a month of pay in the Philippines, by the official rates
// (docs/deductions/GOVERNMENT.md). An estimate for the team, display only: no stored number, rule, limit or decision reads it.
//
// It takes the whole gross. The real rules use the basic salary and leave out allowances that are not taxed, so using the
// gross makes it a little high, never low.
//
// Children and dependents change none of it: the tax exemptions for dependents were repealed by the TRAIN law (RA 10963).
// So there is no rule per child here, and none should be added.
//
// Sources: the tax table from the law (RA 10963); the SSS, PhilHealth and Pag-IBIG rates as two payroll guides print them
// on 2026-12-28 (the agencies publish their tables as pictures). Check them again when a rate changes. Pure, pesos only.

export const GOV_RULES_AS_OF = '2026-12-28';

/** SSS: the employee pays 5% of the Monthly Salary Credit. */
const SSS_RATE = 0.05;
/** The credit is the pay placed in steps of ₱500: ₱23,750 to ₱24,249.99 counts as ₱24,000. */
const SSS_STEP = 500;
/** The lowest credit. */
const SSS_MIN = 5000;
/** The highest credit, so SSS is ₱1,750 at most. */
const SSS_MAX = 35000;
/** GSIS, for government employees instead of SSS: 9% of the pay. */
const GSIS_RATE = 0.09;
/** PhilHealth: 5% of the pay, half of it from the employee. */
const PHILHEALTH_RATE = 0.025;
/** Pay under this counts as this: ₱250 at least. */
const PHILHEALTH_MIN = 10000;
/** Pay over this counts as this: ₱2,500 at most. */
const PHILHEALTH_MAX = 100000;
/** Pag-IBIG: 2% of the pay. */
const PAGIBIG_RATE = 0.02;
/** Pay over this counts as this: ₱200 at most. */
const PAGIBIG_MAX = 10000;
/** 1% instead, for pay of ₱1,500 or less. */
const PAGIBIG_LOW_RATE = 0.01;
const PAGIBIG_LOW_PAY = 1500;
/** Withholding tax a month since 1 Jan 2023, on the pay after the contributions: over this, the fixed part + this share of the rest. */
const TAX_TABLE: ReadonlyArray<{ over: number; fixed: number; rate: number }> = [
   { over: 666667, fixed: 183541.8, rate: 0.35 },
   { over: 166667, fixed: 33541.8, rate: 0.3 },
   { over: 66667, fixed: 8541.8, rate: 0.25 },
   { over: 33333, fixed: 1875, rate: 0.2 },
   { over: 20833, fixed: 0, rate: 0.15 }
];

export type GovExpected = { sssPhp: number; philhealthPhp: number; pagibigPhp: number; taxPhp: number; totalPhp: number; gsis: boolean };

const between = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** What government contributions and tax take from one MONTH of gross pay, by the rates in force. An estimate. With `gsis`, sssPhp is the GSIS amount. Pure. */
export function expectedGov(grossMonthPhp: number, opts: { gsis?: boolean } = {}): GovExpected {
   const gsis = opts.gsis === true;
   if (!(grossMonthPhp > 0)) return { sssPhp: 0, philhealthPhp: 0, pagibigPhp: 0, taxPhp: 0, totalPhp: 0, gsis };
   const pay = grossMonthPhp;
   const credit = between(Math.floor((pay + SSS_STEP / 2) / SSS_STEP) * SSS_STEP, SSS_MIN, SSS_MAX);
   const sss = gsis ? pay * GSIS_RATE : credit * SSS_RATE;
   const philhealth = between(pay, PHILHEALTH_MIN, PHILHEALTH_MAX) * PHILHEALTH_RATE;
   const pagibig = pay <= PAGIBIG_LOW_PAY ? pay * PAGIBIG_LOW_RATE : Math.min(pay, PAGIBIG_MAX) * PAGIBIG_RATE;
   const taxable = pay - sss - philhealth - pagibig;
   const step = TAX_TABLE.find((t) => taxable > t.over);
   const tax = step ? step.fixed + (taxable - step.over) * step.rate : 0;
   const [sssPhp, philhealthPhp, pagibigPhp, taxPhp] = [sss, philhealth, pagibig, tax].map(Math.round);
   return { sssPhp, philhealthPhp, pagibigPhp, taxPhp, totalPhp: sssPhp + philhealthPhp + pagibigPhp + taxPhp, gsis };
}

/** Does a government line name GSIS (a government employee)? A GSIS loan does not count. Pure. */
export const namesGsis = (labels: string[]): boolean => labels.some((l) => /\bgsis\b/i.test(l) && deductionType(l) === 'government');
/** The labels of a month's government lines. Pure. */
export const govLabels = (month: Pick<PayslipsTotal, 'bar'>): string[] =>
   month.bar.filter((b) => b.key === 'government').flatMap((b) => b.lines.map((l) => l.label));

export type GovCheck = {
   expected: GovExpected;
   seenPhp: number | null;
   overPhp: number | null;
   /** Only when some of the month's payslips list their deductions and others show a total: what the ones that do list come
    *  to. To show, never to compare: the rates are for the whole month. */
   partly?: { php: number; count: number; of: number; totalOnly: number };
};

/**
 * Expected next to what the payslips show as government lines for that month; seenPhp null = the kinds were not read.
 * `lineLabels` = deduction labels to look for GSIS in, else the month's own government lines (a GSIS loan does not count).
 * Pesos only: the caller checks the papers' currency first. Pure.
 */
export function govCheck(
   month: Pick<PayslipsTotal, 'gross' | 'bar' | 'detail'> & Partial<Pick<PayslipsTotal, 'count' | 'listed'>>,
   lineLabels?: string[]
): GovCheck {
   const seen = month.bar.find((b) => b.key === 'government');
   const expected = expectedGov(month.gross, { gsis: namesGsis(lineLabels ?? govLabels(month)) });
   const seenPhp = month.detail === 'lines' ? (seen?.php ?? 0) : null;
   const partly =
      month.detail === 'total' && month.listed?.count && month.count
         ? { partly: { php: seen?.php ?? 0, of: month.count, ...month.listed } }
         : {};
   return { expected, seenPhp, overPhp: seenPhp == null ? null : Math.round((seenPhp - expected.totalPhp) * 100) / 100, ...partly };
}

/** Seen above the estimate by this much is worth a question: this many pesos, and this share of the estimate. */
export const GOV_MORE_MIN_PHP = 300;
export const GOV_MORE_MIN_SHARE = 0.2;
/** Seen below this share of the estimate: contributions are missing, or on a payslip we do not hold. */
export const GOV_LESS_SHARE = 0.5;

/** How what the payslips show compares with the estimate; 'unknown' = the kinds were not read. For the team's eyes only. Pure. */
export function govVerdict({ expected, seenPhp, overPhp }: GovCheck): 'more' | 'less' | 'about' | 'unknown' {
   if (seenPhp == null || overPhp == null) return 'unknown';
   if (overPhp >= Math.max(GOV_MORE_MIN_PHP, expected.totalPhp * GOV_MORE_MIN_SHARE)) return 'more';
   return seenPhp < expected.totalPhp * GOV_LESS_SHARE ? 'less' : 'about';
}
