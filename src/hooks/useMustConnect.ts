import { useSelector } from 'react-redux';

import { useMissingContactLines } from '@/components/ContactLinesCard';
import { CONTACT_STEP_EXEMPT_USER_IDS } from '@/config/contactVerification';
import { useIdOnboarding } from '@/hooks/useIdOnboarding';
import { isUserVerified } from '@/lib/isUserVerified';
import { mustConnect } from '@/lib/mustConnectGate';
import type { RootState } from '@/store/store';

/**
 * Must the signed-in borrower add Messenger / WhatsApp before using their home pages? (lib/mustConnectGate)
 * `restricted`: overdue, blocked or banned; null while the overdue check has not answered.
 */
export function useMustConnect(restricted: boolean | null): boolean {
   const user = useSelector((state: RootState) => state.auth?.user);
   const missing = useMissingContactLines();
   const idOnboarding = useIdOnboarding();
   if (!user?.id) return false;
   return mustConnect({
      borrower: (user.userRole ?? 'borrower') === 'borrower',
      ready: isUserVerified(user) || user.loanAccessStatus === 'approved',
      exempt: CONTACT_STEP_EXEMPT_USER_IDS.has(user.id),
      // No answer (loading, or the lookup failed): not known, so nobody is gated.
      indonesia: idOnboarding.data ? idOnboarding.isIndo : null,
      restricted,
      missing: missing.known ? missing.any : null
   });
}
