import { Suspense, useEffect, useState } from 'react';

import { lazyPage } from '@/lib/lazyPage';
import { cardAsks, cardOnlyAsks, type RequestCard } from '@/lib/requestStatus';
import type { RequestLanguage } from '@/lib/requestStatusCopy';
import RequestStatusCard from '@/views/dashboard/components/RequestStatusCard';

// Opened by a tap on "what's missing"; fetched as soon as the card says something is.
const RequestFixSheet = lazyPage(() => import('@/views/dashboard/components/RequestFixSheet'));

/** Where their sent request is, inside their own card on the board. A tap on "what's missing" opens that, not the request. */
export default function SentRequestStatus({
   card,
   requestId,
   language,
   onCall,
   onChanged
}: {
   card: RequestCard;
   requestId?: string;
   language: RequestLanguage;
   onCall: () => void;
   onChanged?: () => void;
}) {
   const [fixing, setFixing] = useState(false);
   const needsYou = card.key === 'needs_you';
   useEffect(() => {
      if (needsYou) void RequestFixSheet.preload();
   }, [needsYou]);
   return (
      <>
         <RequestStatusCard
            card={card}
            language={language}
            onAction={() => (card.key === 'needs_you' ? setFixing(true) : onCall())}
            requestId={requestId}
         />
         {fixing ? (
            <Suspense fallback={null}>
               <RequestFixSheet
                  asks={cardOnlyAsks(card) ? 'only' : cardAsks(card) ? 'too' : 'no'}
                  language={language}
                  onClose={() => {
                     setFixing(false);
                     onChanged?.();
                  }}
               />
            </Suspense>
         ) : null}
      </>
   );
}
