import { useEffect } from 'react';

import { useSelector } from 'react-redux';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';

import Loading from '@/components/Loading';

import { ID_PATHS } from '@/lib/idTrack';
import { setupPath, WALLET_SETUP_PATH } from '@/lib/setupPath';
import type { RootState } from '@/store/store';
import { useIdTrackStatus } from '@/views/indonesia/idFlow';

/** The Welcome page is gone (2027-01-01): old tabs and links go on to where its "Start setup" led. */
export default function WelcomePage() {
   const navigate = useNavigate();
   const location = useLocation();
   const role = useSelector((state: RootState) => state.auth?.user?.userRole);
   const idTrack = useIdTrackStatus();
   const isBorrower = role === 'borrower' && !idTrack.isLoading && !idTrack.isIndo;
   const returnTo =
      (location.state as { returnTo?: string } | null)?.returnTo || new URLSearchParams(location.search).get('returnTo') || undefined;
   useEffect(() => {
      if (!isBorrower) return undefined;
      let here = true;
      void setupPath().then((path) => {
         if (here) navigate(path, { replace: true, ...(returnTo ? { state: { returnTo } } : {}) });
      });
      return () => {
         here = false;
      };
   }, [isBorrower, navigate, returnTo]);

   if (idTrack.isIndo) return <Navigate replace to={ID_PATHS.onboarding} />;
   if (!role) return <Navigate replace to="/onboarding/role" />;
   if (role !== 'borrower') return <Navigate replace to={role === 'lender' ? WALLET_SETUP_PATH : '/affiliate'} />;
   return <Loading />;
}
