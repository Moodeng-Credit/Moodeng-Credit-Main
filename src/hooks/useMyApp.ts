import { useEffect, useRef, useState } from 'react';

import { useMoneyHistoryContext } from '@/hooks/useMoneyHistory';

import { type AppOf, decideMyApp, type MyAppFlow, type MyAppOffer, previewMyApps, readMyApps } from '@/lib/myApp';

/** The previews have no signed-in account: their memory is kept under this name. */
export const PREVIEW_USER = 'preview';
// The list never waits longer than this for the server, and never changes under a finger once it is on screen.
const WAIT_MS = 1500;

type Options<F extends MyAppFlow> = {
   flow: F;
   userId: string | null | undefined;
   isPreview: boolean;
   /** The app list is what the screen shows right now. */
   active: boolean;
   /** Changes each time they come to the list anew. */
   visit: string;
   /** Apps they can pick right now, in the list's order (paused ones left out). */
   offered: readonly AppOf[F][];
   /** Apps that may still turn out to be offered. */
   maybe?: readonly AppOf[F][];
   /** What they already picked for this loan: another app than the offer = the list, as today. */
   picked?: AppOf[F] | null;
   track: (event: string, props?: Record<string, unknown>) => void;
};

/** "You used GCash last time": the app to offer first on Repay's and Cash out's app list (src/lib/myApp.ts decides). */
export function useMyApp<F extends MyAppFlow>({ flow, userId, isPreview, active, visit, offered, maybe, picked, track }: Options<F>) {
   const who = isPreview ? PREVIEW_USER : userId;
   const phone = (isPreview ? previewMyApps(window.location.search) : null) ?? readMyApps(who);
   const own = phone[flow] as AppOf[F] | undefined;
   // This phone knows: no need to ask the server.
   const { context, isLoading } = useMoneyHistoryContext(isPreview || (own && offered.includes(own)) ? null : userId);
   const lastCashout = context.known.find((item) => item.k === 'cashout')?.x ?? null;

   const [gaveUp, setGaveUp] = useState(false);
   const [listFor, setListFor] = useState<string | null>(null);
   const decided = useRef<{ visit: string; offer: MyAppOffer<F> | null } | null>(null);
   let waiting = false;
   if (active && decided.current?.visit !== visit) {
      const found = decideMyApp(flow, {
         phone,
         serverLabel: isLoading && !gaveUp ? undefined : lastCashout,
         offered,
         maybe: gaveUp ? [] : maybe
      });
      if (found === 'wait') waiting = true;
      else decided.current = { visit, offer: found };
   }
   const known = active && decided.current?.visit === visit ? decided.current.offer : null;
   const mine = known && offered.includes(known.app) ? known : null;
   const offer = mine && listFor !== visit && (!picked || picked === mine.app) ? mine : null;

   useEffect(() => {
      if (!waiting) return;
      const timer = window.setTimeout(() => setGaveUp(true), WAIT_MS);
      return () => window.clearTimeout(timer);
   }, [waiting]);

   const say = (action: 'shown' | 'continue' | 'other') => {
      if (offer) track('my_app_offer', { flow, app: offer.app, from: offer.from, action });
   };
   const shown = offer ? `${visit}:${offer.app}` : null;
   useEffect(() => {
      if (shown) say('shown');
      // Once each time the offer comes on screen.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [shown]);

   return {
      waiting,
      /** Show only this app's row. null = the full list. */
      offer,
      /** Their app, also while the full list is open. */
      mine: mine?.app ?? null,
      onContinue: () => say('continue'),
      onOther: () => {
         say('other');
         setListFor(visit);
      }
   };
}
