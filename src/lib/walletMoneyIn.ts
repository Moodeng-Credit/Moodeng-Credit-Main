import { useEffect, useRef } from 'react';

import posthog from 'posthog-js';
import { useDispatch, useSelector } from 'react-redux';

import { borrowerRemaining } from '@/lib/feeDiscount';
import { getUserLoans } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import type { Loan } from '@/types/loanTypes';

// Money into an Instant Wallet while a loan is open pays that loan (auto-pay), so for a borrower who owes, every way
// into the wallet must go through /repay: that is where the app picker, picture steps and the "It must be Base" quiz
// and game live. Owner 2026-12-05, after PostHog showed the dashboard "Add money" sheet handing out the address with
// none of that: 62% of its taps came from people who owed, and one Ethereum wrong-network send was copied from it
// two minutes before.

/** Same rule as the /repay list (Repay.tsx activeLoans): their own funded loan with something still to pay. */
export const hasLoanToRepay = (loans: Loan[] | null | undefined, userId: string | null | undefined): boolean =>
   Boolean(userId) &&
   (loans ?? []).some(
      (loan) => loan.borrowerUser === userId && loan.loanStatus === 'Lent' && loan.repaymentStatus !== 'Paid' && borrowerRemaining(loan) > 0
   );

/** 'unknown' until this user's loans have been read once (no fetch yet, or it failed). */
export type LoanToRepay = 'yes' | 'no' | 'unknown';

export const loanToRepayState = (
   loans: Loan[] | null | undefined,
   userId: string | null | undefined,
   fetchedFor: string | null | undefined
): LoanToRepay => {
   if (!userId) return 'unknown';
   if (hasLoanToRepay(loans, userId)) return 'yes';
   return fetchedFor === userId ? 'no' : 'unknown';
};

/**
 * Does the signed-in borrower owe on a loan right now? Reads the loans already in the store. `fetchIfMissing` reads
 * them once when nothing has yet (Account pages; the dashboard reads them itself, so it must not ask twice).
 */
export function useLoanToRepay({ fetchIfMissing = false }: { fetchIfMissing?: boolean } = {}): LoanToRepay {
   const dispatch = useDispatch<AppDispatch>();
   const userId = useSelector((state: RootState) => state.auth.user?.id ?? null);
   const loans = useSelector((state: RootState) => state.loans.loans.gloans);
   const fetchedFor = useSelector((state: RootState) => state.loans.userLoansFetchedFor);
   const loading = useSelector((state: RootState) => state.loans.isLoading);
   const askedFor = useRef<string | null>(null);

   useEffect(() => {
      if (!fetchIfMissing || !userId || fetchedFor === userId || loading || askedFor.current === userId) return;
      askedFor.current = userId;
      void dispatch(getUserLoans({ userId }));
   }, [dispatch, fetchIfMissing, userId, fetchedFor, loading]);

   return loanToRepayState(loans, userId, fetchedFor);
}

/** Named wallet events (PostHog runs in production only, as everywhere else). */
export function trackWalletMoneyIn(
   event: 'add_money_tap' | 'wallet_address_copy' | 'wallet_address_to_repay',
   props?: Record<string, unknown>
) {
   if (import.meta.env.PROD) posthog.capture(event, props);
}
