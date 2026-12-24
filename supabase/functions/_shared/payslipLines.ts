// The deduction lines of one payslip that can be trusted (2026-12-24). A payslip took a salary loan every payday
// and she had said "no loan", yet "What doesn't add up" called her debts clear. Two things hid it: a line that is not a
// deduction ("Claim from previous month") made the lines come to more than was taken off, so ALL of them were dropped; and
// what was left, the subtotal "AFTER TAX DEDUCTIONS", was taken for a government tax.
// So: a subtotal is never a line, and one line too many costs that line, not the others. Pure.
import { deductionType } from './deductionType.ts';

export type MoneyLine = { label: string; amount: number };
const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (lines: readonly MoneyLine[]) => round2(lines.reduce((n, l) => n + l.amount, 0));

/** A block's own sum: "TOTAL Before Tax Deductions", "AFTER TAX DEDUCTIONS", "Total Deductions", "Deductions". Pure. */
export const isSubtotal = (label: string): boolean =>
   /\btotal\b/i.test(label) || /\b(?:before|after|pre|post)[\s-]*tax\b.*\bdeductions?\b/i.test(label) || /^\W*(?:all\s+)?deductions?\W*$/i.test(label);
/** Money moved in from another pay period: printed among the deductions, but nothing taken from this pay. */
const CARRIED = /\b(?:claims?|adjust\w*|carried|carry|previous|prior|refund\w*|revers\w*)\b/i;

/** What was taken off, as far as the payslip says: the bigger of its total and pay minus take-home (some totals leave the tax out). Pure. */
export const takenOff = (p: { gross: number | null; net: number | null; total: number | null }): number | null => {
   const gap = p.gross != null && p.net != null && p.gross >= p.net ? p.gross - p.net : null;
   return p.total != null && gap != null ? Math.max(p.total, gap) : (p.total ?? gap ?? p.gross);
};

/**
 * The lines, without subtotals. When they come to more than was taken off: without the one line that explains it. Two lines
 * of the same amount could each be the one, so both go (what is left is certain). Null = the lines cannot be trusted. Pure.
 */
export const trueLines = <L extends MoneyLine>(all: readonly L[], taken: number | null): L[] | null => {
   const lines = all.filter((l) => l.amount > 0 && !isSubtotal(l.label));
   if (!lines.length) return null;
   const total = sum(lines);
   if (taken == null || total <= taken + Math.max(2, taken * 0.02)) return lines;
   const extra = lines.filter((l) => Math.abs(total - l.amount - taken) <= 1);
   if (!extra.length) return null;
   const carried = extra.filter((l) => CARRIED.test(l.label));
   const drop = new Set(carried.length === 1 ? carried : extra);
   const left = lines.filter((l) => !drop.has(l));
   return left.length ? left : null;
};

/**
 * What was taken off, when the printed total is wrong only by one line carried over from another period ("Claim from
 * previous month"): the other lines come to exactly gross minus take-home, and the total is off by exactly that line. Both
 * must hold, so a changed take-home pay, or a changed line with the old total left on, stays red. Null = not settled. Pure.
 */
export const settledByLines = (p: { gross: number | null; net: number | null; total: number | null }, all: readonly MoneyLine[]): number | null => {
   const { gross, net, total } = p;
   if (gross == null || net == null || total == null || net > gross) return null;
   const gap = round2(gross - net);
   const lines = all.filter((l) => l.amount > 0 && !isSubtotal(l.label));
   const fits = lines.some(
      (l) => CARRIED.test(l.label) && deductionType(l.label) !== 'loans' && Math.abs(sum(lines) - l.amount - gap) <= 1 && Math.abs(Math.abs(total - gap) - l.amount) <= 1
   );
   return fits ? gap : null;
};
