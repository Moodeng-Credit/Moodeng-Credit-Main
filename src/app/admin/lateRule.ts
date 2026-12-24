import { DEFAULT_LOAN_TIMEZONE, getDaysUntilDueDay, getLoanTimezone, isPastDueDay } from '@/lib/loanDeadline';
import { currentMilestone, type NextMilestone, parseRepaymentSchedule } from '@/lib/repaymentSchedule';

// Admin: the one rule for "late". A loan is due until its due day is over where the borrower lives (Manila when the
// loan has no time zone saved), the same moment borrowers, reminders and rewards go by. `due_date` itself is midnight
// UTC, 8 am in Manila on the due day, so never compare it with the clock. A loan paid back in parts goes by its next
// unpaid part (George 2026-12-24): miss one and it is late, for that part's money. `due_date` is only its last part.

const zoneOf = (dueTimezone: string | null | undefined) => getLoanTimezone({ dueTimezone }, DEFAULT_LOAN_TIMEZONE);
const known = (dueDate: string | null | undefined): dueDate is string => Boolean(dueDate) && !Number.isNaN(Date.parse(dueDate as string));

/** Was the due day over at `at`? Now for an open loan, the moment they paid for a repaid one. */
export const isLateAt = (dueDate: string | null | undefined, dueTimezone: string | null | undefined, at: number): boolean =>
   known(dueDate) && !Number.isNaN(at) && isPastDueDay(dueDate, zoneOf(dueTimezone), at);

/** Whole days late: 1 = due yesterday, 0 = due today, below 0 = days left. Null without a due date. */
export const daysPastDue = (
   dueDate: string | null | undefined,
   dueTimezone: string | null | undefined,
   now: number = Date.now()
): number | null => (known(dueDate) ? 0 - getDaysUntilDueDay(dueDate, zoneOf(dueTimezone), now) : null);

/** What the rule needs from an open loan; without `repayment_schedule` it goes by `due_date`. */
export interface LateLoan {
   due_date?: string | null;
   due_timezone?: string | null;
   total_repayment_amount?: number | string | null;
   repaid_amount?: number | string | null;
   repayment_schedule?: unknown;
}

const num = (value: number | string | null | undefined) => Number(value ?? 0) || 0;

/** The next part still to pay, for a loan paid back in parts. Null for every other loan. */
export const nextPartOf = (loan: LateLoan): NextMilestone | null =>
   currentMilestone({ repaidAmount: num(loan.repaid_amount), repaymentSchedule: parseRepaymentSchedule(loan.repayment_schedule) });

/** The due date that counts now: the next unpaid part's, else the loan's own. Same shape as `due_date`. */
export const dueNow = (loan: LateLoan): string | null => {
   const part = nextPartOf(loan);
   return part ? `${part.due}T00:00:00.000Z` : (loan.due_date ?? null);
};

/** Is this open loan late: is the day of what they must pay next over? */
export const isLoanLate = (loan: LateLoan, now: number = Date.now()): boolean => isLateAt(dueNow(loan), loan.due_timezone, now);

/** The money that should be in by now and is not: the missed parts, or all that is left when it is one payment. */
export const lateOwed = (loan: LateLoan, now: number = Date.now()): number => {
   if (!isLoanLate(loan, now)) return 0;
   const left = Math.max(0, num(loan.total_repayment_amount) - num(loan.repaid_amount));
   const parts = parseRepaymentSchedule(loan.repayment_schedule);
   if (!parts) return left;
   const due = parts.filter((part) => isLateAt(part.due, loan.due_timezone, now)).reduce((sum, part) => sum + part.amount, 0);
   return Math.min(left, Math.max(0, Math.round((due - num(loan.repaid_amount)) * 100) / 100));
};

/** "Part 2 of 6: $20", or null for a loan with one payment. */
export const partText = (loan: LateLoan): string | null => {
   const part = nextPartOf(loan);
   return part ? `Part ${part.index + 1} of ${part.count}: $${part.amountLeft.toFixed(2).replace(/\.00$/, '')}` : null;
};
