import { borrowerRemaining, type FeeDiscountLoanLike } from '@/lib/feeDiscount';
import { type Loan, LoanStatus, RepaymentStatus } from '@/types/loanTypes';

/** One payment still to make: what's left of it and its day ('YYYY-MM-DD'). */
export interface OpenPayment {
   loanId: string;
   amount: number;
   due: string;
}

export interface OpenLoanFirst {
   loanCount: number;
   /** Everything still owed on the funded loans, not just the next payment: that is what has to be paid. */
   left: number;
   /** Payments already made in full on a loan paid back in parts. Null when there is nothing to say. */
   partsDone: { done: number; of: number } | null;
   payments: OpenPayment[];
}

type OpenLoan = Pick<
   Loan,
   'id' | 'dueDate' | 'loanStatus' | 'repaidAmount' | 'repaymentSchedule' | 'repaymentStatus' | 'totalRepaymentAmount'
> &
   FeeDiscountLoanLike;

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * What a borrower still has to pay on the loans they were funded, for the card shown instead of a request form
 * with $0 to borrow. Null when no funded loan is open: a waiting request also uses the limit, but there is
 * nothing to repay on it.
 */
export function openLoanFirst(loans: OpenLoan[]): OpenLoanFirst | null {
   const open = [...new Map(loans.map((loan) => [loan.id, loan])).values()].filter(
      (loan) => loan.loanStatus === LoanStatus.LENT && loan.repaymentStatus !== RepaymentStatus.PAID && borrowerRemaining(loan) > 0.005
   );
   if (!open.length) return null;

   let partsDone: OpenLoanFirst['partsDone'] = null;
   const payments = open.flatMap((loan): OpenPayment[] => {
      let left = cents(borrowerRemaining(loan));
      const schedule = loan.repaymentSchedule ?? [];
      if (!schedule.length) return [{ loanId: loan.id, amount: left, due: loan.dueDate.slice(0, 10) }];

      let paid = Number(loan.repaidAmount ?? 0);
      let done = 0;
      const rows: OpenPayment[] = [];
      for (const part of schedule) {
         const owed = cents(part.amount - Math.min(paid, part.amount));
         paid = Math.max(0, cents(paid - part.amount));
         if (owed <= 0.005) {
            done++;
            continue;
         }
         const amount = Math.min(owed, left);
         if (amount > 0.005) rows.push({ loanId: loan.id, amount, due: part.due.slice(0, 10) });
         left = cents(left - amount);
      }
      if (done > 0 && open.length === 1) partsDone = { done, of: schedule.length };
      return rows;
   });
   payments.sort((a, b) => a.due.localeCompare(b.due));

   return { loanCount: open.length, left: cents(payments.reduce((sum, p) => sum + p.amount, 0)), partsDone, payments };
}
