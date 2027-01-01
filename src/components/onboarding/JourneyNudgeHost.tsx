import { type ComponentType, useEffect, useState } from 'react';

import { useSelector } from 'react-redux';

import { loadWithRetry } from '@/lib/lazyPage';
import type { RootState } from '@/store/store';

// JourneyNudge (the bar with their next step above the bottom menu, and the watch for their approval) is for signed-in borrowers only, and it brings the
// words and rules of the whole "next step" card with it. So it is loaded once somebody is one, not with the app. It lies over the page: nothing moves
// when it comes. If its file does not load the page goes on without it, as when they closed the bar.

type Nudge = ComponentType<{ bottomNavVisible: boolean }>;
let nudge: Nudge | null = null;

export function JourneyNudgeHost({ bottomNavVisible }: { bottomNavVisible: boolean }) {
   const signedIn = useSelector((state: RootState) => Boolean(state.auth?.user));
   const isBorrower = useSelector((state: RootState) => state.auth?.user?.userRole === 'borrower');
   const [nudgeBar, setNudgeBar] = useState<Nudge | null>(() => nudge);

   useEffect(() => {
      if (!isBorrower || nudgeBar) return undefined;
      let gone = false;
      void loadWithRetry(() => import('@/components/onboarding/JourneyNudge')).then(
         (module) => {
            nudge = module.JourneyNudge;
            if (!gone) setNudgeBar(() => module.JourneyNudge);
         },
         () => undefined
      );
      return () => {
         gone = true;
      };
   }, [nudgeBar, isBorrower]);

   // Signing out brings a closed bar back for the next sign-in, also when the bar itself was never loaded.
   useEffect(() => {
      if (signedIn) return;
      try {
         window.sessionStorage.removeItem('moodeng-journey-nudge-hidden');
      } catch {
         // ignore
      }
   }, [signedIn]);

   const Shown = nudgeBar;
   return Shown ? <Shown bottomNavVisible={bottomNavVisible} /> : null;
}
