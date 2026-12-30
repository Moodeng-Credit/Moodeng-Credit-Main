import type { Loan } from '@/types/loanTypes';

/** How long after a loan is funded the nav shows "Cash out" where "Repay" usually sits. */
export const CASH_OUT_TAB_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Their unpaid loan that was funded in the last 24 hours (the newest one, if there are more), or null. The "Cash out" tab
 * and the parcel on the wallet card both ask this.
 */
export function freshFundedLoan(loans: Loan[], userId: string | undefined, now: number = Date.now()): Loan | null {
   if (!userId) return null;
   let newest: Loan | null = null;
   let newestAt = -Infinity;
   for (const loan of loans) {
      if (loan.borrowerUser !== userId || loan.loanStatus !== 'Lent' || loan.repaymentStatus === 'Paid') continue;
      if (!loan.fundedAt) continue;
      const fundedAt = new Date(loan.fundedAt).getTime();
      if (Number.isNaN(fundedAt)) continue;
      const age = now - fundedAt;
      if (age < 0 || age >= CASH_OUT_TAB_WINDOW_MS || fundedAt <= newestAt) continue;
      newest = loan;
      newestAt = fundedAt;
   }
   return newest;
}

/**
 * True while the borrower has an unpaid loan that was funded in the last 24 hours.
 * New borrowers took the Repay tab for "get my money" and paid the loan straight back
 * (Nov 2026), so for the first day the tab points to cash-out instead.
 */
export function shouldShowCashOutTab(loans: Loan[], userId: string | undefined, now: number = Date.now()): boolean {
   return freshFundedLoan(loans, userId, now) !== null;
}
