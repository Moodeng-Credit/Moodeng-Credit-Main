import { useSelector } from 'react-redux';

import { useLimitClaims } from '@/hooks/useLimitClaims';
import { usePace } from '@/hooks/usePace';

import { getEffectiveCreditLimit } from '@/lib/creditLeveling';
import { isUserVerified } from '@/lib/isUserVerified';
import { capUsableLimit } from '@/lib/pace';
import type { RootState } from '@/store/store';
import LimitClaimCard, { type LimitClaimCardProps } from '@/views/dashboard-v2/components/LimitClaimCard';
import { CurrentLimitProvider } from '@/views/dashboard-v2/currentLimit';

/**
 * The claim card on a page that does not know their limit (Repay, moodeng.app/claim): it finds the limit they have
 * now, so the dial is not empty. Never the raise. Nothing more is asked while nothing waits.
 */
export default function LimitClaimCardAlone(props: LimitClaimCardProps) {
   const { enabled = true } = props;
   const user = useSelector((state: RootState) => state.auth?.user);
   const { claims } = useLimitClaims(enabled);
   const { pace, known } = usePace(enabled && claims.total > 0);
   const limit = known ? capUsableLimit(getEffectiveCreditLimit(user?.cs, isUserVerified(user)), pace?.limit) : 0;
   return (
      <CurrentLimitProvider value={limit > 0 ? limit : null}>
         <LimitClaimCard {...props} />
      </CurrentLimitProvider>
   );
}
