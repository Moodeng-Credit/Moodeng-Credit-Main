import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Navigate, useLocation } from 'react-router-dom';

import Loading from '@/components/Loading';
import { hasMfaPass, startMfaCheck } from '@/lib/mfaPass';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import type { RootState } from '@/store/store';

interface ProtectedRouteProps {
   children: React.ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
   const user = useSelector((state: RootState) => state.auth.user);
   const username = useSelector((state: RootState) => state.auth.username);
   const isLoading = useSelector((state: RootState) => state.auth.isLoading);
   const isAuthChecked = useSelector((state: RootState) => state.auth.isAuthChecked);
   const location = useLocation();
   const isAuthenticated = !!(username && user?.id);

   // Optional per-user 2FA: someone with an enrolled TOTP factor must clear an MFA
   // challenge once per session before reaching any protected screen. A user with no
   // factor sees nextLevel stay at 'aal1' and passes straight through, unchanged — this
   // is what keeps 2FA opt-in rather than forced on everyone. Passkeys never trigger this:
   // they are a sign-in credential (aal1), not an MFA factor — see usePasskeys.ts.
   const [mfaCheck, setMfaCheck] = useState<{ userId: string; needsChallenge: boolean } | null>(null);
   const userId = user?.id ?? '';
   const ownCheck = mfaCheck?.userId === userId ? mfaCheck : null;
   const needsMfaChallenge = ownCheck?.needsChallenge ?? false;
   // Every screen runs its own check. Only someone whose last check in this session passed sees the screen meanwhile.
   const isMfaChecked = ownCheck !== null || hasMfaPass(userId);

   useEffect(() => {
      // Signed out: they are sent to sign-in below, and the next sign-in waits for its own check.
      if (!isAuthenticated) {
         setMfaCheck(null);
         return;
      }
      if (!isSupabaseBrowserConfigured()) {
         setMfaCheck({ userId, needsChallenge: false });
         return;
      }

      let cancelled = false;
      const supabase = getSupabaseBrowserClient();
      const record = startMfaCheck(supabase, userId);
      supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data, error }) => {
         const needsChallenge = !error && data?.currentLevel === 'aal1' && data?.nextLevel === 'aal2';
         record(!error && !needsChallenge && Boolean(data?.currentLevel));
         if (cancelled) return;
         setMfaCheck({ userId, needsChallenge });
      });

      return () => {
         cancelled = true;
      };
   }, [isAuthenticated, userId]);

   if ((!isAuthChecked || isLoading) && !isAuthenticated) {
      return <Loading />;
   }

   if (!isAuthenticated) {
      return <Navigate to="/sign-in" state={{ from: location }} replace />;
   }

   if (!isMfaChecked) {
      return <Loading />;
   }

   if (needsMfaChallenge && location.pathname !== '/mfa-challenge') {
      return <Navigate to="/mfa-challenge" state={{ from: location }} replace />;
   }

   // A blocked borrower may still pay back an open loan: on the way to Repay, App.tsx decides (canRepayWhileBlocked).
   const isRepayTrip = location.pathname === '/repay' || (location.state as { returnTo?: string } | null)?.returnTo === 'repay';
   const isRestricted = user.accountStatus === 'banned' || (user.accountStatus === 'blocked' && !isRepayTrip);
   if (isRestricted && location.pathname !== '/account-restricted') {
      return <Navigate to="/account-restricted" replace />;
   }

   return <>{children}</>;
}
