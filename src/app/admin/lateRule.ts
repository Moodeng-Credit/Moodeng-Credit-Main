import { DEFAULT_LOAN_TIMEZONE, getDaysUntilDueDay, getLoanTimezone, isPastDueDay } from '@/lib/loanDeadline';

// Admin: the one rule for "late". A loan is due until its due day is over where the borrower lives (Manila when the
// loan has no time zone saved), the same moment borrowers, reminders and rewards go by. `due_date` itself is midnight
// UTC, 8 am in Manila on the due day, so never compare it with the clock.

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
