import { type HouseholdBudget, householdMoney as peso } from '@/app/admin/scorecard/householdBudget';
import { shortName } from '@/app/admin/scorecard/lineNames';
import type { PayAnswers } from '@/lib/payAnswers';

// A loan the payslip takes from the pay that they did not name on "Your pay" (2027-01-02). The pay box shows the loan and its amount, so nothing is asked
// about the amount again: that they never mentioned it is a mark on the block and one line to read. Team only, display only. Pure.

const MPL = /\bmpl\b|\bpag[\s-]?ibig\b|\bhdmf\b/i;
/** An advance from the employer has a question of its own ("this month"), so its line is never a loan they kept quiet about. */
const ADVANCE = /\badv(?:ance)?s?\b|\bvale\b|^\s*c\.?\s?\/?\s?a\.?\s*$/i;
/** Words that say it is a loan, and not from whom. GSIS too: "Your pay" has no such choice, so they had to pick another one. */
const NO_LENDER =
   /^(?:loans?|lns?|sloan|gloan|gsis|sal(?:ary)?|amort(?:i[sz]ation)?|payments?|repayments?|rpy|deductions?|emergency|calamity|employees?|multi|purpose|personal|mpl|st|short|term|no|\d+)$/i;

/** Did they name this payslip line on "Your pay"? When the line does not say whose loan it is, any loan they named counts. Pure. */
function toldUsOf(label: string, pay: PayAnswers): boolean {
   const named = (...kinds: PayAnswers['loans']) => kinds.some((k) => pay.loans.includes(k));
   if (/\bsss\b|\bsocial\s*security\b/i.test(label)) return named('sss');
   if (MPL.test(label) && !/\bgsis\b/i.test(label)) return named('pagibig');
   const words = label.split(/[^a-z0-9]+/i).filter(Boolean);
   if (words.every((w) => NO_LENDER.test(w))) return pay.loans.length > 0;
   // A co-op at work, a bank or a lender through the payroll: the two are easy to mix up.
   return named('company', 'coop');
}

/**
 * Loans the payslip names that they did not tell us about; [] = told us about all of them, or there are none. null = a loan is there
 * and "Your pay" was never answered. Only the payslip's own loan lines, never money we could not explain. A line to read. Pure.
 */
export function loansNotToldOf({ pay, slip }: Pick<HouseholdBudget, 'pay' | 'slip'>): Array<{ label: string; php: number }> | null {
   const lines = (slip?.parts.find((p) => p.key === 'loans')?.lines ?? []).filter((l) => !ADVANCE.test(l.label));
   if (!lines.length) return [];
   return pay ? lines.filter((l) => !toldUsOf(l.label, pay)).map((l) => ({ label: shortName(l.label), php: Math.round(l.php) })) : null;
}

/** "The payslip shows a loan they did not tell us about: SSS salary loan, ₱4,350 a month."; null = nothing to say. Pure. */
export function loansNotToldText(h: HouseholdBudget): string | null {
   const loans = loansNotToldOf(h);
   if (!loans?.length) return null;
   const about = h.payAbout || h.slip?.scaled ? 'about ' : '';
   return `The payslip shows ${loans.length === 1 ? 'a loan' : `${loans.length} loans`} they did not tell us about: ${loans.map((l) => `${l.label}, ${about}${peso(l.php)} a month`).join('; ')}.`;
}
