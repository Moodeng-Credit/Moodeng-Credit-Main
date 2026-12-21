import { useState } from 'react';

import { cardAsks, cardOnlyAsks, type RequestCard } from '@/lib/requestStatus';
import type { RequestLanguage } from '@/lib/requestStatusCopy';
import RequestFixSheet from '@/views/dashboard/components/RequestFixSheet';
import RequestStatusCard from '@/views/dashboard/components/RequestStatusCard';

/** Where their sent request is, inside their own card on the board. A tap on "what's missing" opens that, not the request. */
export default function SentRequestStatus({
   card,
   language,
   onCall,
   onChanged
}: {
   card: RequestCard;
   language: RequestLanguage;
   onCall: () => void;
   onChanged?: () => void;
}) {
   const [fixing, setFixing] = useState(false);
   return (
      <>
         <RequestStatusCard card={card} language={language} onAction={() => (card.key === 'needs_you' ? setFixing(true) : onCall())} />
         {fixing ? (
            <RequestFixSheet
               asks={cardOnlyAsks(card) ? 'only' : cardAsks(card) ? 'too' : 'no'}
               language={language}
               onClose={() => {
                  setFixing(false);
                  onChanged?.();
               }}
            />
         ) : null}
      </>
   );
}
