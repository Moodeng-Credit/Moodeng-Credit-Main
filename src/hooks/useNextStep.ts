import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { fetchMyNextStep } from '@/lib/nextStepApi';
import type { MyNextStep } from '@/lib/nextStepModel';

export type NextStepView = {
   /** undefined = not known yet (or not asked). on:false = no card for them: every screen stays as before. */
   read: MyNextStep | undefined;
   /** The first look is over, whatever it brought (or it takes too long): a screen with older words may show them. */
   settled: boolean;
   refresh: () => Promise<void>;
};

/** A look slower than this no longer holds a screen up. */
const SETTLE_MS = 4000;

/**
 * The signed-in borrower's next step, kept fresh while the screen is open: asked once, and again when they come back to
 * the tab (from Messenger, from sending a paper). One cheap read, nothing written. `userId` null = don't ask.
 * `preview`: made-up answer for the preview pages (no call).
 */
export function useNextStep(userId: string | null | undefined, preview?: MyNextStep): NextStepView {
   const [state, setState] = useState<{ user: string; read: MyNextStep } | null>(null);
   const [settledFor, setSettledFor] = useState<string | null>(null);
   // Only the newest look counts: a slow older one must not bring back a step they already did.
   const turn = useRef(0);

   const refresh = useCallback(async () => {
      if (!userId || preview) return;
      const mine = ++turn.current;
      const read = await fetchMyNextStep();
      if (mine !== turn.current) return;
      // Couldn't be read: keep what is on the screen.
      if (read) setState({ user: userId, read });
      setSettledFor(userId);
   }, [userId, preview]);

   useEffect(() => {
      if (!userId || preview) return;
      void refresh();
      const slow = window.setTimeout(() => setSettledFor(userId), SETTLE_MS);
      const onShow = () => {
         if (document.visibilityState === 'visible') void refresh();
      };
      document.addEventListener('visibilitychange', onShow);
      const looks = turn;
      return () => {
         looks.current++;
         window.clearTimeout(slow);
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [userId, preview, refresh]);

   // Another account on the same phone never sees the one before.
   return {
      read: preview ?? (state && state.user === userId ? state.read : undefined),
      settled: Boolean(preview) || !userId || settledFor === userId,
      refresh
   };
}

// The "next step" card is on the screen: the app-wide "Step 2 of 3" bar (JourneyNudge) steps aside, so one thing at a
// time tells them what to do, in one set of words.
let cardsUp = 0;
const listeners = new Set<() => void>();
const changed = (by: 1 | -1) => {
   cardsUp += by;
   listeners.forEach((tell) => tell());
};
const listen = (tell: () => void) => {
   listeners.add(tell);
   return () => void listeners.delete(tell);
};

/** Called by the card itself while it is mounted. */
export function useMarkNextStepOnScreen() {
   useEffect(() => {
      changed(1);
      return () => changed(-1);
   }, []);
}

export const useNextStepOnScreen = (): boolean =>
   useSyncExternalStore(
      listen,
      () => cardsUp > 0,
      () => false
   );
