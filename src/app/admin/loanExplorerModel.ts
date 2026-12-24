// Admin → Loans → All loans: the summary line above the table and the "in 3 days" / "2 days late" wording.
// Also the order of the table, and the note that says when only the newest loans were read.
import { type AdminStatus, deriveLoanStatus, type LoanStatusInput } from '@/app/admin/adminStatus';
import { dueNow, type LateLoan } from '@/app/admin/lateRule';
import { DEFAULT_LOAN_TIMEZONE, getDaysUntilDueDay, getLoanTimezone } from '@/lib/loanDeadline';

export interface LoanSummaryInput extends LoanStatusInput {
   total_repayment_amount: number;
   repaid_amount: number | null;
}

export interface LoanSummary {
   requested: number;
   active: number;
   overdue: number;
   repaid: number;
   /** Still to come back on active + overdue loans (total payback minus what was repaid). */
   outNow: number;
}

export function summarizeLoans(loans: LoanSummaryInput[], now: Date | number = Date.now()): LoanSummary {
   const summary: LoanSummary = { requested: 0, active: 0, overdue: 0, repaid: 0, outNow: 0 };
   for (const loan of loans) {
      const status = deriveLoanStatus(loan, now);
      if (status === 'requested') summary.requested += 1;
      else if (status === 'repaid') summary.repaid += 1;
      else if (status === 'funded' || status === 'overdue') {
         summary[status === 'funded' ? 'active' : 'overdue'] += 1;
         summary.outNow += Math.max(0, Number(loan.total_repayment_amount ?? 0) - Number(loan.repaid_amount ?? 0));
      }
   }
   return summary;
}

export const LOAN_SORTS = ['newest', 'oldest', 'due'] as const;
export type LoanSort = (typeof LOAN_SORTS)[number];

type SortableLoan = LoanStatusInput & LateLoan & { created_at?: string | null };

const timeOf = (value: string | null | undefined): number => {
   const time = value ? Date.parse(value) : Number.NaN;
   return Number.isNaN(time) ? 0 : time;
};

/**
 * 'newest' / 'oldest' go by the day they asked. 'due' puts loans that are out first, the most late at the top, then the
 * soonest due (a loan paid in parts goes by its next part); everything else follows, newest first.
 */
export function sortLoans<T extends SortableLoan>(loans: readonly T[], order: LoanSort, now: Date | number = Date.now()): T[] {
   const newestFirst = (a: T, b: T) => timeOf(b.created_at) - timeOf(a.created_at);
   if (order === 'newest') return [...loans].sort(newestFirst);
   if (order === 'oldest') return [...loans].sort((a, b) => newestFirst(b, a));
   const dueTime = new Map<T, number>();
   for (const loan of loans) {
      const status = deriveLoanStatus(loan, now);
      const out = status === 'funded' || status === 'overdue';
      dueTime.set(loan, (out && timeOf(dueNow(loan))) || Number.POSITIVE_INFINITY);
   }
   return [...loans].sort((a, b) => {
      const [dueA, dueB] = [dueTime.get(a)!, dueTime.get(b)!];
      return dueA === dueB ? newestFirst(a, b) : dueA < dueB ? -1 : 1;
   });
}

/**
 * Said next to the totals when the table could not read every loan; null when it has them all. `total` is what the
 * database has (null when that count failed: then a full table is taken as cut off), `loaded` what the table holds.
 */
export function cappedNote(total: number | null, loaded: number, limit: number): string | null {
   if (total === null) return loaded >= limit ? `Counts only the newest ${limit} loans` : null;
   return total > limit ? `Counts only the newest ${limit} loans of ${total}` : null;
}

/** Short wording next to a due date. Only for loans that are out; null for everything else. */
export function dueWording(
   status: AdminStatus,
   dueDate: string | null | undefined,
   dueTimezone?: string | null,
   now: Date | number = Date.now()
): string | null {
   if (status !== 'funded' && status !== 'overdue') return null;
   if (!dueDate || Number.isNaN(new Date(dueDate).getTime())) return null;
   const days = getDaysUntilDueDay(dueDate, getLoanTimezone({ dueTimezone }, DEFAULT_LOAN_TIMEZONE), now);
   if (status === 'overdue') {
      const late = -days;
      return late >= 1 ? `${late} day${late === 1 ? '' : 's'} late` : 'late';
   }
   if (days <= 0) return 'due today';
   if (days === 1) return 'due tomorrow';
   return `in ${days} days`;
}
