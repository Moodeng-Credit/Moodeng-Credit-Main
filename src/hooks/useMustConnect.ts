import { useSelector } from 'react-redux';

import { useMissingContactLines } from '@/components/ContactLinesCard';

import { useIdOnboarding } from '@/hooks/useIdOnboarding';

import { CONTACT_STEP_EXEMPT_USER_IDS } from '@/config/contactVerification';
import { isUserVerified } from '@/lib/isUserVerified';
import { gateLineMissing, mustConnect } from '@/lib/mustConnectGate';
import type { RootState } from '@/store/store';

/**
 * Must the signed-in borrower add Messenger before using their home pages? (lib/mustConnectGate)
 * WhatsApp is not part of it: that is asked when they apply for a loan.
 * `restricted`: overdue, blocked or banned; null while the overdue check has not answered.
 */
export function useMustConnect(restricted: boolean | null): boolean {
   const user = useSelector((state: RootState) => state.auth?.user);
   const missing = useMissingContactLines();
   const idOnboarding = useIdOnboarding();
   if (!user?.id) return false;
   return mustConnect({
      borrower: (user.userRole ?? 'borrower') === 'borrower',
      // Turned down by the team: nothing to reach them about, so they are left alone.
      ready: user.loanAccessStatus === 'approved' || (isUserVerified(user) && user.loanAccessStatus !== 'rejected'),
      exempt: CONTACT_STEP_EXEMPT_USER_IDS.has(user.id),
      // No answer (loading, or the lookup failed): not known, so nobody is gated.
      indonesia: idOnboarding.data ? idOnboarding.isIndo : null,
      restricted,
      missing: gateLineMissing(missing)
   });
}
