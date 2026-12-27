// A payslip's money and whether it adds up. Pure, and light to import: the website's checks read this too, and incomeDocs.ts
// (which re-exports it) brings a PDF reader along.
import type { PayLine } from './oneTimePay.ts';
import { settledByLines } from './payslipLines.ts';

type Nullable<T> = T | null;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A payslip's money. deduction_sections = each deductions block's subtotal as printed (Government, Other
 * Deductions, Loans…); total_deductions should be all of them. rechecked = a second read was needed
 * because the first one didn't add up (an "Other Deductions" block was missed, 2026-12-01).
 */
export type Payslip = {
   employer: Nullable<string>;
   gross_pay: Nullable<number>;
   total_deductions: Nullable<number>;
   net_pay: Nullable<number>;
   deduction_sections?: Array<{ label: string; amount: number }>;
   rechecked?: boolean;
   /**
    * Only read when the document_scans setting is on (SCAN_NOTE); absent otherwise. deduction_lines = every single
    * deduction line as printed (not the block subtotals); hire_date = a printed date hired (YYYY-MM-DD); ytd_gross =
    * a printed year-to-date gross. Never used by the payslip arithmetic (payslipAddsUp / reconcilePayslip).
    */
   deduction_lines?: Array<{ label: string; amount: number }>;
   hire_date?: Nullable<string>;
   ytd_gross?: Nullable<number>;
   /** With them (SCAN_NOTE, 2026-12-18): loans the payslip lists as due but not taken from this pay. */
   undeducted?: Array<{ label: string; amount: number }>;
   /**
    * Asked of every payslip read since 2026-12-15 (absent on older reads): the printed pay / payout date (YYYY-MM-DD)
    * and the bank or e-wallet name the pay goes into (never an account number). Null = not printed. Read by
    * payLanding.ts only; never by the payslip arithmetic.
    */
   pay_date?: Nullable<string>;
   paid_to?: Nullable<string>;
   /**
    * 13th month, bonuses and other pay that does not come every payday, as printed (oneTimePay.ts). Still inside gross_pay and
    * net_pay above, which stay as printed. Absent = none on it, or a read from before 2026-12-27.
    */
   one_time_pay?: PayLine[];
};

type ListedSlip = { period_start: string | null; period_end: string | null; gross_pay: number | null; net_pay: number | null };
/** Which of the payslips listed one by one this payslip is: the same take-home pay, and the same gross when both have one. Pure. */
export const slipOf = <S extends ListedSlip>(p: Pick<Payslip, 'gross_pay' | 'net_pay'>, slips: S[]): S | undefined => {
   const same = (a: number | null, b: number | null) => a == null || b == null || Math.abs(a - b) <= 1;
   return slips.find((s) => (s.net_pay != null || s.gross_pay != null) && same(s.net_pay, p.net_pay) && same(s.gross_pay, p.gross_pay));
};
/**
 * The days the payslip itself covers. A send with two half-month payslips has the dates of both, and one half's pay next
 * to 30 days reads as half the pay. Not one of several = the read's own dates. Pure.
 */
export const slipPeriod = (doc: {
   payslip?: Pick<Payslip, 'gross_pay' | 'net_pay'> | null;
   slips?: ListedSlip[] | null;
   period_start?: string | null;
   period_end?: string | null;
}): { period_start: string | null; period_end: string | null } => {
   const slips = Array.isArray(doc.slips) ? doc.slips : [];
   const own = doc.payslip && slips.length > 1 ? slipOf(doc.payslip, slips) : undefined;
   const from = own?.period_end ? own : doc;
   return { period_start: from.period_start ?? null, period_end: from.period_end ?? null };
};

/** A block that is the tax itself ("Taxes", "Withholding Tax"), not deductions taken "before tax" / "after tax". Pure. */
export const isTaxBlock = (label: string) => /\b(tax|taxes|withholding|w\/?tax)\b/i.test(label) && !/\b(before|after|pre|post|non)[\s-]*tax/i.test(label);

/** Gross − deductions = net within ₱1 (the payroll rounding we already allow). Null when a number is missing. Pure. */
export const payslipAddsUp = (p: Nullable<Payslip>): boolean | null =>
   p?.gross_pay == null || p.total_deductions == null || p.net_pay == null ? null : Math.abs(p.gross_pay - p.total_deductions - p.net_pay) <= 1;

/**
 * The AI often copies only the first deductions subtotal. When the sections it listed add up and the
 * total it gave doesn't, the sections win (total = their sum).
 *
 * Some payslips (2026-12-15, a "Gross to net" pay advice) print the tax under its own heading, outside TOTAL
 * DEDUCTIONS: net = gross − deductions − tax. A tax refund is printed there with a minus and is added back. So when
 * what is missing is exactly a printed tax block, either way, the total takes it in. Anything else still doesn't
 * add up.
 *
 * Last, its own lines (2026-12-24): a total printed after a "Claim from previous month" was taken out of it made a real
 * payslip red, although every other line came to exactly gross minus take-home (payslipLines.ts settledByLines). Pure.
 */
export const reconcilePayslip = (p: Payslip): Payslip => {
   if (payslipAddsUp(p) !== false) return p;
   const settled = settledByLines({ gross: p.gross_pay, net: p.net_pay, total: p.total_deductions }, p.deduction_lines ?? []);
   if (!p.deduction_sections?.length) return settled == null ? p : { ...p, total_deductions: settled };
   const sum = round2(p.deduction_sections.reduce((s, x) => s + x.amount, 0));
   const totals = [sum];
   if (p.total_deductions != null) {
      for (const x of p.deduction_sections) {
         if (x.amount > 0 && isTaxBlock(x.label)) totals.push(round2(p.total_deductions + x.amount), round2(p.total_deductions - x.amount));
      }
   }
   const right = totals.find((t) => t >= 0 && payslipAddsUp({ ...p, total_deductions: t }));
   const total = right ?? settled;
   return total == null ? p : { ...p, total_deductions: total };
};
