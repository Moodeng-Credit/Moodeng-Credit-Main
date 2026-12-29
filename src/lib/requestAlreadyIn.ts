import { isLoanUsingBorrowerCredit, isRequestPastItsDueDay } from '@/lib/borrowerCreditUsage';
import { type Loan, LoanStatus } from '@/types/loanTypes';

/** Their request(s) that wait and use the whole limit, for the card shown instead of a request form with $0 to borrow. */
export interface RequestAlreadyIn {
   /** The newest one: the request "See my request" goes to. */
   loanId: string;
   count: number;
   /** Asked for in all, on every waiting request. */
   amount: number;
   /** Its pay-back day is over, so it can't go on as it is: never "no need to send it again". */
   isDayOver: boolean;
}

type WaitingLoan = Pick<Loan, 'id' | 'createdAt' | 'loanAmount' | 'loanStatus' | 'repaymentStatus'> &
   Partial<Pick<Loan, 'dueDate' | 'dueTimezone' | 'onHoldReason'>>;

/**
 * Null when no request of theirs waits. One the request check stopped (`not_sent`) is about to be removed: that one is
 * not "in". Which other hold it has is never said here; the card on the board says where the request is. Pure.
 */
export function requestAlreadyIn(loans: WaitingLoan[], now = new Date()): RequestAlreadyIn | null {
   const waiting = [...new Map(loans.map((loan) => [loan.id, loan])).values()]
      .filter(
         (loan) => loan.loanStatus === LoanStatus.REQUESTED && loan.onHoldReason !== 'not_sent' && isLoanUsingBorrowerCredit(loan, now)
      )
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
   const [newest] = waiting;
   if (!newest) return null;
   return {
      loanId: newest.id,
      count: waiting.length,
      amount: waiting.reduce((sum, loan) => sum + Number(loan.loanAmount || 0), 0),
      isDayOver: waiting.some((loan) => isRequestPastItsDueDay(loan, now))
   };
}
