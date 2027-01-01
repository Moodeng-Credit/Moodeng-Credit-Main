import { type ReactNode, Suspense, useEffect, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import { type RequestStatusView, useRequestStatus } from '@/hooks/useRequestStatus';

import { lazyPage } from '@/lib/lazyPage';
import { cardAsks, cardOnlyAsks, dismissedRequestCard, dismissRequestCard, requestCardId } from '@/lib/requestStatus';
import RequestStatusCard from '@/views/dashboard/components/RequestStatusCard';

// Opened by a tap on "what's missing"; fetched as soon as the card says something is.
const RequestFixSheet = lazyPage(() => import('@/views/dashboard/components/RequestFixSheet'));

export type HomeRequest = {
   view: RequestStatusView;
   /** The card is on the screen. */
   shows: boolean;
   /** Asked and answered (whatever the answer). False = still asking, or it couldn't be read. */
   known: boolean;
   /** They put their unsent request away ("not now"). */
   putAway: boolean;
   dismiss: () => void;
};

/**
 * The home screen's "Your request" card, asked for once by the home screen itself: the same answer also decides
 * whether the "next step" card shows (homeStatusCard), so home never has two status cards. `userId` null = don't ask.
 */
export function useHomeRequest(userId: string | null): HomeRequest {
   const view = useRequestStatus(userId);
   const [dismissed, setDismissed] = useState(dismissedRequestCard);
   const request = view.read?.request ?? null;
   const putAway = Boolean(request && request.stage === 'draft' && requestCardId(request) === dismissed);
   return {
      view,
      shows: Boolean(request && view.card && !putAway),
      known: view.on !== null,
      putAway,
      dismiss: () => {
         if (request?.stage === 'draft') setDismissed(dismissRequestCard(request));
      }
   };
}

/**
 * "Your request" on the home screen: the same card as on the board, for an unsent request and a sent one. `otherwise`
 * (the plain "We need 2 things from you" card) and `questions` (what we ask about a paper) show unless this card
 * already covers them.
 */
export default function HomeRequestCard({
   home,
   language,
   otherwise,
   questions
}: {
   home: HomeRequest;
   language: 'en' | 'fil';
   otherwise: ReactNode;
   questions: ReactNode;
}) {
   const navigate = useNavigate();
   const { read, card, refresh } = home.view;
   const [fixing, setFixing] = useState(false);
   const request = read?.request ?? null;
   const shows = home.shows && request && card;
   const needsYou = card?.key === 'needs_you';
   useEffect(() => {
      if (needsYou) void RequestFixSheet.preload();
   }, [needsYou]);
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
               onDismiss={request.stage === 'draft' ? home.dismiss : undefined}
               onOpen={act}
               request={request}
            />
         ) : null}
         {covers ? null : otherwise}
         {shows && cardAsks(card) ? null : questions}
         {fixing ? (
            <Suspense fallback={null}>
               <RequestFixSheet
                  asks={cardOnlyAsks(card) ? 'only' : cardAsks(card) ? 'too' : 'no'}
                  language={language}
                  onClose={() => {
                     setFixing(false);
                     void refresh();
                  }}
               />
            </Suspense>
         ) : null}
      </>
   );
}
