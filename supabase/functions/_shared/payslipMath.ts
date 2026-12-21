// A payslip's money and whether it adds up. Pure, with no imports: the website's checks read this too, and incomeDocs.ts
// (which re-exports it) brings a PDF reader along.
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
 * add up. Pure.
 */
export const reconcilePayslip = (p: Payslip): Payslip => {
   if (payslipAddsUp(p) !== false || !p.deduction_sections?.length) return p;
   const sum = round2(p.deduction_sections.reduce((s, x) => s + x.amount, 0));
   const totals = [sum];
   if (p.total_deductions != null) {
      for (const x of p.deduction_sections) {
         if (x.amount > 0 && isTaxBlock(x.label)) totals.push(round2(p.total_deductions + x.amount), round2(p.total_deductions - x.amount));
      }
   }
   const right = totals.find((t) => t >= 0 && payslipAddsUp({ ...p, total_deductions: t }));
   return right === undefined ? p : { ...p, total_deductions: right };
};
