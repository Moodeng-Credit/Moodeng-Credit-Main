// What kind of payslip deduction a line is, by its label. One list for the scorecard's income picture
// (src/app/admin/scorecard/incomePicture.ts) and the "What doesn't add up" lines (notAddingUp.ts). Pure, no imports.
// isLoanLine is the one answer to "is this a loan being paid", for every screen and every question.

export type DeductionType = 'government' | 'loans' | 'attendance' | 'company' | 'unexplained';

// Loans first: "SSS Loan" and "Pag-IBIG Loan" are loans, not contributions (same order as scanFacts.ts). "MP Ln" is
// how some payslips print the Pag-IBIG multi-purpose loan, "SLOAN" the SSS and Pag-IBIG salary loan.
const LOAN =
   /\b[gs]?loans?\b|\blns?\b|\bsal(?:ary)?\.?\s*loan|\bcalamity\b|\bcash\s*adv(?:ance)?\.?|\badvances?\b|(?:^|[^a-z])c\.?\s?\/?\s?a\.?(?:$|[^a-z])|\bvale\b|\bamorti[sz]ation\b|\bamort\.?(?:$|[^a-z])|\bmpl\b|\butang\b|\bpautang\b/i;
/** Loans that do not say so, from real payslips (2027-01-02): "SSS SL" and "HDMFSL" are the salary loan, SAVii and MTSLA (the teachers'
 * savings and loan association) lend through the payroll, PayWatch pays wages before payday and takes them back. A membership fee is no loan. */
const LOAN_BY_NAME =
   /\b(?:sss|gsis|hdmf|pag[\s-]?ibig)[\s-]*s\.?l\.?(?:$|[^a-z])|\bsavi{2,}\b|\bmtsla\b(?!.*\bmember)|\bpay\s?watch\b|\bewa\b/i;
/** Printed without the space, or shortened: "SSSEE", "PHIL EE", "MPF EMPLOYEE" (the SSS provident fund everybody pays). */
const GOVERNMENT_SHORT = /\b(?:sss|hdmf|phic|phil)\s*ee\b|\bhmdf\b|\bmpf\b|\bwisp\b|\bnhip\b/i;
const ATTENDANCE =
   /\blate\b|\btard(?:y|iness)\b|\bunder\s?time\b|\babsen(?:t|ce|ces)\b|\bawol\b|\bl\.?w\.?o\.?p\b|(?:^|[^a-z])lop(?:$|[^a-z])|\bleave without pay\b/i;
const SAVINGS = /\bmp2\b|\bpen\s?boost\b|\bsavings?\b|\bshare\b|\bprovident\b/i;
/** "SSS Contribution Employee Share": their part of a government contribution, not a share in a co-op or a savings plan. */
const OWN_PART = /\b(?:employee|employer|ee|er|emp)\.?'?s?\s*share\b/i;
const GOVERNMENT =
   /\bsss\b|\bsocial\s*security\b|\bgsis\b|\bphil\s*health\b|\bphic\b|\bpag[\s-]?ibig\b|\bhdmf\b|\bwithholding\b|\bw[\s/-]?tax\b|\bwht\b|\btax(?:es)?\b|\bbir\b|\bcontributions?\b|\bpremiums?\b|\bgovernment\b|\bgov'?t\b|\bstatutory\b|\bmandatory\b/i;
/** What an employer takes for itself or its plans. Any other label we do not know is "not explained": it may be a lender. */
const COMPANY =
   /\bmeals?\b|\bcanteen\b|\bfood\b|\buniforms?\b|\bid\b|\btools?\b|\bhmo\b|\binsurance\b|\bunion\b|\bdues\b|\bparking\b|\bshuttle\b/i;
/** A printed total read as a line, or the one block that IS the total. */
const TOTAL = /\btotal\b|^deductions?(?:\s*\(.*\))?$/i;
/** Pay, sometimes read as a deduction block. */
const NOT_A_DEDUCTION = /\bde\s?minimis\b|\ballowances?\b/i;

/** A deduction line's kind, by its label; null = not a deduction line at all (a total, or pay). Pure. */
export function deductionType(label: string): DeductionType | null {
   const s = label.trim();
   if (!s || TOTAL.test(s) || NOT_A_DEDUCTION.test(s)) return null;
   if (LOAN.test(s) || LOAN_BY_NAME.test(s)) return 'loans';
   if (ATTENDANCE.test(s)) return 'attendance';
   if (OWN_PART.test(s) && GOVERNMENT.test(s) && !/\bmp2\b/i.test(s)) return 'government';
   if (SAVINGS.test(s)) return 'company';
   if (GOVERNMENT.test(s) || GOVERNMENT_SHORT.test(s)) return 'government';
   if (COMPANY.test(s)) return 'company';
   return 'unexplained';
}

/** A bank or lender on a payslip is a loan being paid ("SUNNY SAVINGS BANK", "SUNNYBANK"), also without the word loan. A cooperative
 * takes shares too, so it counts only when the line says loan. Tendo and Uploan lend to employees through the payroll. */
const LENDER = /bank\b|\b(?:lending|lenders?|financ(?:e|ing|ial)|credit)\b|\b(?:tendo(?:pay)?|uploan)\b/i;
/** A loan being paid from the pay: it says loan, or it goes to a bank or lender. deductionType keeps its own answer for the
 * second kind ("company", "unexplained"): the label alone does not say what it is for, so they are asked. Pure. */
export const isLoanLine = (label: string): boolean => {
   const kind = deductionType(label);
   return (
      kind === 'loans' ||
      ((kind === 'unexplained' || kind === 'company') && LENDER.test(label) && !/\binsurance\b|\bshare\b|\bdues\b/i.test(label))
   );
};
