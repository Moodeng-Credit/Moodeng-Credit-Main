import type { Loan } from '@/types/loanTypes';

// Loans this borrower already paid back, newest first. Used when there is nothing left to repay: the page thanks
// them instead of telling someone with loan history about their "first loan" (Dec 2026: a borrower paid from GCash,
// auto-pay took it 35 seconds later, and Repay then said "No repayments yet").

const DAY_MS = 24 * 60 * 60 * 1000;
const at = (value?: string) => {
   const ms = value ? Date.parse(value) : NaN;
   return Number.isFinite(ms) ? ms : 0;
};

export function paidLoans(loans: Loan[], userId?: string | null): Loan[] {
   if (!userId) return [];
   return loans
      .filter((loan) => loan.borrowerUser === userId && loan.loanStatus === 'Lent' && loan.repaymentStatus === 'Paid')
      .sort((a, b) => at(b.repaidAt) - at(a.repaidAt));
}

/**
 * A loan that got paid while they were away from this page (sending from GCash, page reloaded): paid in the last day,
 * and this phone still remembers them being part-way through its steps. Those steps are forgotten once the paid
 * screen shows, so it shows once.
 */
export function paidWhileAway(loans: Loan[], userId: string | null | undefined, hasSavedSteps: (loanId: string) => boolean, now = Date.now()): Loan | null {
   const last = paidLoans(loans, userId)[0];
   if (!last) return null;
   const paidAt = at(last.repaidAt);
   return paidAt > 0 && now - paidAt < DAY_MS && hasSavedSteps(last.id) ? last : null;
}
