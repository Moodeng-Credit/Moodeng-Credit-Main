import { useEffect, useMemo, useRef } from 'react';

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

const lastSeenKey = (userId: string) => `wallet_owes_${userId}`;

const saveLastSeenOwes = (userId: string, owes: 'yes' | 'no') => {
   try {
      localStorage.setItem(lastSeenKey(userId), owes);
   } catch {
      /* private mode or storage full: the row just holds the Repay place next time */
   }
};

export const readLastSeenOwes = (userId: string | null | undefined): 'yes' | 'no' | null => {
   if (!userId) return null;
   try {
      const value = localStorage.getItem(lastSeenKey(userId));
      return value === 'yes' || value === 'no' ? value : null;
   } catch {
      return null;
   }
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

   const state = loanToRepayState(loans, userId, fetchedFor);

   // Remember the answer on this device, for the wallet card's button row only (see repaySlot below).
   useEffect(() => {
      if (userId && state !== 'unknown') saveLastSeenOwes(userId, state);
   }, [userId, state]);

   return state;
}

/**
 * Layout only, for the wallet card's button row. Account opens before anything has read the loans, so the row used to
 * show Cash out full width and then squeeze it right when Repay arrived: a tap aimed at Cash out could land on Repay.
 *   'button'      they owe: show Repay.
 *   'placeholder' not known yet: hold Repay's place, so Cash out is already where it will stay.
 *   'none'        Cash out alone.
 * The place is held unless this device last saw them owing nothing, or the read failed (no answer is coming).
 * Never use this, or the remembered answer, to decide Copy: that still needs a known 'no' from useLoanToRepay.
 */
export type RepaySlot = 'button' | 'placeholder' | 'none';

export const repaySlot = (
   owes: LoanToRepay,
   { readFailed, lastSeen }: { readFailed: boolean; lastSeen: 'yes' | 'no' | null }
): RepaySlot => {
   if (owes === 'yes') return 'button';
   if (owes === 'no' || readFailed || lastSeen === 'no') return 'none';
   return 'placeholder';
};

export function useRepaySlot(owes: LoanToRepay): RepaySlot {
   const userId = useSelector((state: RootState) => state.auth.user?.id ?? null);
   const readFailed = useSelector((state: RootState) => !state.loans.isLoading && Boolean(state.loans.error));
   const lastSeen = useMemo(() => readLastSeenOwes(userId), [userId]);
   return repaySlot(owes, { readFailed, lastSeen });
}

/** Named wallet events (PostHog runs in production only, as everywhere else). */
export function trackWalletMoneyIn(
   event: 'add_money_tap' | 'wallet_address_copy' | 'wallet_address_to_repay',
   props?: Record<string, unknown>
) {
   if (import.meta.env.PROD) posthog.capture(event, props);
}
