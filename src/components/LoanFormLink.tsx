import type { ReactNode } from 'react';

import { useSelector } from 'react-redux';
import { Navigate, useLocation } from 'react-router-dom';

import Loading from '@/components/Loading';

import { isLoanFormLink } from '@/lib/loanFormLink';
import type { RootState } from '@/store/store';

/**
 * Our "Send my request" buttons (Messenger, email, the home card) open /request-board?applyLoan=1 or ?continue=1, and
 * only people with an account get them. Messenger often opens them signed out: they landed on the public board, tapped
 * its big "Sign Up", and a returning borrower was asked for a referral code (George, 2026-12-26). Signed out, such a
 * link goes to sign-in and comes back to the form. The board itself stays public.
 */
export default function LoanFormLink({ children }: { children: ReactNode }) {
   const location = useLocation();
   const signedIn = useSelector((state: RootState) => Boolean(state.auth?.user?.id && state.auth.username));
   const settled = useSelector((state: RootState) => Boolean(state.auth?.isAuthChecked && !state.auth.isLoading));
   if (signedIn || !isLoanFormLink(location.search)) return children;
   return settled ? <Navigate replace state={{ from: location }} to="/sign-in" /> : <Loading />;
}
