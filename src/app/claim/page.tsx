import { useCallback, useState } from 'react';

import { Navigate, useNavigate } from 'react-router-dom';

import { useCardsV2Enabled } from '@/components/cards2/flag';
import Loading from '@/components/Loading';

import { useLimitClaims } from '@/hooks/useLimitClaims';

import LimitClaimCardAlone from '@/views/dashboard-v2/components/LimitClaimCardAlone';
import { OldLoanFirst } from '@/views/dashboard/components/OpenLoanFirstCard';

/**
 * moodeng.app/claim: the link to send a borrower whose raise waits. It opens on the claim card and nothing else, after
 * signing in when needed. The address says nothing about anyone: it is always the raise of the person signed in.
 * Nothing waits for them (or it can't be read): their dashboard.
 */
export default function ClaimPage() {
   const navigate = useNavigate();
   const cardsV2 = useCardsV2Enabled();
   const { claims, settled } = useLimitClaims(true);
   // Once the card is up it stays: after the tap nothing waits any more, and it shows the new limit.
   const [shown, setShown] = useState(false);
   const [claimed, setClaimed] = useState(false);
   if (!shown && claims.total > 0) setShown(true);
   const leave = useCallback(() => navigate('/dashboard', { replace: true }), [navigate]);

   if (!shown && claims.total <= 0) return settled ? <Navigate to="/dashboard" replace /> : <Loading />;
   return (
      <OldLoanFirst onClose={claimed && cardsV2 ? null : leave} testId="claim-page">
         <LimitClaimCardAlone onClaimed={() => setClaimed(true)} onClosed={leave} />
      </OldLoanFirst>
   );
}
