import { borrowerRemaining } from '@/lib/feeDiscount';
import type { LoanState } from '@/types/loanTypes';
import { isLoanPastDue } from '@/utils/loanOverdue';

export type DefaultableLoan = {
   due_date: string | null;
   due_timezone?: string | null;
   loan_status: string | null;
   repayment_status: string | null;
   repaid_amount: number | null;
   total_repayment_amount: number | null;
   // Fee discount (src/lib/feeDiscount.ts): absent on every loan while the switch is off.
   fee_discount_amount?: number | string | null;
   fee_discount_state?: string | null;
};

export type DefaultedBorrowerSupport = {
   count: number;
   overdueAmount: number;
   /** Unpaid balance on every funded loan, overdue or not: a restricted borrower can still repay it. */
   openAmount?: number;
};

export const EMPTY_DEFAULTED_BORROWER_SUPPORT: DefaultedBorrowerSupport = {
   count: 0,
   overdueAmount: 0
};

export function calculateDefaultedBorrowerSupport(
   loans: DefaultableLoan[],
   now: Date = new Date()
): DefaultedBorrowerSupport {
   return loans.reduce<DefaultedBorrowerSupport>((summary, loan) => {
      if (loan.loan_status !== 'Lent' || loan.repayment_status === 'Paid' || !loan.due_date) {
         return summary;
      }

      // total − repaid, less an attached fee discount (src/lib/feeDiscount.ts)
      const remainingAmount = borrowerRemaining({
         totalRepaymentAmount: loan.total_repayment_amount,
         repaidAmount: loan.repaid_amount,
         repaymentStatus: loan.repayment_status,
         feeDiscountAmount: loan.fee_discount_amount,
         feeDiscountState: loan.fee_discount_state
      });
      if (remainingAmount <= 0) {
         return summary;
      }
      const withOpen = { ...summary, openAmount: (summary.openAmount ?? 0) + remainingAmount };

      // A loan whose repayment is merely due (the borrower's due day isn't over yet) is NOT a default.
      // Use the shared graced check so the borrower side matches the lender side (PR #872/#873) and
      // the backend loan-overdue-notifications job — otherwise a borrower repaying ON their due date
      // is wrongly flagged overdue and bounced to /account-restricted, unable to reach /repay.
      if (!isLoanPastDue(loan.due_date, now, loan.due_timezone)) {
         return withOpen;
      }

      return {
         ...withOpen,
         count: summary.count + 1,
         overdueAmount: summary.overdueAmount + remainingAmount
      };
   }, EMPTY_DEFAULTED_BORROWER_SUPPORT);
}

/**
 * The same sum, from the loans the app has just read (loanSlice `gloans`). Null = it can't tell: not read yet, a payment
 * was just confirmed (both clear userLoansFetchedAt), or the list is another person's (their profile page is open).
 */
export function overdueFromMyLoans(state: LoanState, userId: string, now: Date = new Date()): DefaultedBorrowerSupport | null {
   if (state.userLoansFetchedAt === null || state.userLoansFetchedFor !== userId) return null;
   return calculateDefaultedBorrowerSupport(
      state.loans.gloans
         .filter((loan) => loan.borrowerUser === userId)
         .map((loan) => ({
            due_date: loan.dueDate,
            due_timezone: loan.dueTimezone,
            loan_status: loan.loanStatus,
            repayment_status: loan.repaymentStatus,
            repaid_amount: loan.repaidAmount,
            total_repayment_amount: loan.totalRepaymentAmount,
            fee_discount_amount: loan.feeDiscountAmount,
            fee_discount_state: loan.feeDiscountState
         })),
      now
   );
}

const sameAmount = (left = 0, right = 0) => Math.abs(left - right) < 0.005;

/** Same number of overdue loans and the same money, to the cent (the two lists can add up in another order). */
export const isSameOverdue = (left: DefaultedBorrowerSupport, right: DefaultedBorrowerSupport): boolean =>
   left.count === right.count && sameAmount(left.overdueAmount, right.overdueAmount) && sameAmount(left.openAmount, right.openAmount);
