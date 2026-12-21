import { type ReactNode, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import { useRequestStatus } from '@/hooks/useRequestStatus';

import { cardAsks, cardOnlyAsks, dismissedRequestCard, dismissRequestCard, requestCardId } from '@/lib/requestStatus';
import RequestFixSheet from '@/views/dashboard/components/RequestFixSheet';
import RequestStatusCard from '@/views/dashboard/components/RequestStatusCard';

/**
 * "Your request" on the home screen: the same card as on the board, for an unsent request and a sent one. `otherwise`
 * (the plain "We need 2 things from you" card) and `questions` (what we ask about a paper) show unless this card
 * already covers them.
 */
export default function HomeRequestCard({
   userId,
   language,
   otherwise,
   questions
}: {
   userId: string;
   language: 'en' | 'fil';
   otherwise: ReactNode;
   questions: ReactNode;
}) {
   const navigate = useNavigate();
   const { read, card, refresh } = useRequestStatus(userId);
   const [fixing, setFixing] = useState(false);
   const [dismissed, setDismissed] = useState(dismissedRequestCard);
   const request = read?.request ?? null;
   const isDraft = request?.stage === 'draft';
   const shows = request && card && !(isDraft && requestCardId(request) === dismissed);
   const covers = shows && request.stage === 'sent' && request.hold === 'info';

   const act = () => {
      if (!request) return;
      if (request.stage === 'draft') navigate('/request-board?continue=1');
      else if (card?.key === 'needs_you') setFixing(true);
      else navigate(`/request-board?highlight=${request.loanId}`);
   };

   return (
      <>
         {shows ? (
            <RequestStatusCard
               card={card}
               className="mx-5"
               language={language}
               onAction={act}
               onDismiss={request.stage === 'draft' ? () => setDismissed(dismissRequestCard(request)) : undefined}
               request={request}
            />
         ) : null}
         {covers ? null : otherwise}
         {shows && cardAsks(card) ? null : questions}
         {fixing ? (
            <RequestFixSheet
               asks={cardOnlyAsks(card) ? 'only' : cardAsks(card) ? 'too' : 'no'}
               language={language}
               onClose={() => {
                  setFixing(false);
                  void refresh();
               }}
            />
         ) : null}
      </>
   );
}
