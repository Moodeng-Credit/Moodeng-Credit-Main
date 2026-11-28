// Admin → Loans → All loans: the summary line above the table and the "in 3 days" / "2 days late" wording.
// Works only on loans the table has already loaded.
import { type AdminStatus, deriveLoanStatus, type LoanStatusInput } from '@/app/admin/adminStatus';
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
