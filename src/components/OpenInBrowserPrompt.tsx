import { useEffect, useMemo, useRef, useState } from 'react';

import posthog from 'posthog-js';
import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';

import { detectInAppBrowser, setInAppNoticeHidden } from '@/lib/inAppBrowser';
import { lateComponent } from '@/lib/lateComponent';
import {
   handoffAddress,
   IAB_ARRIVED_PARAM,
   readContinuedHere,
   rememberContinuedHere,
   shouldShowOpenInBrowserPrompt,
   withoutArrivedTag
} from '@/lib/openInBrowserPrompt';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { RootState } from '@/store/store';

// The first screen inside Facebook's / Messenger's / Instagram's browser, before sign-up: a friendly
// "open Moodeng in Chrome (Android) / Safari (iPhone) for the best experience", or "Continue here".
// See src/lib/openInBrowserPrompt.ts. Replaces the small banner people ignored, for people not yet
// signed in. Android: the button tries Chrome at once (Facebook's browser often ignores it, so the
// ⋮ steps are right there); iPhone: there's no way to open Safari for them, so the ⋯ steps are the button.

/** The screen itself. App.tsx asks for it at the start inside these browsers, so it is in before the switch has answered. */
export const OpenInBrowserScreen = lateComponent(() => import('@/components/OpenInBrowserScreen').then((m) => m.default));

const track = (event: string, properties: Record<string, unknown>) => {
   try {
      posthog.capture(event, properties);
   } catch {
      // Analytics unavailable — the screen works the same.
   }
};

export default function OpenInBrowserPrompt() {
   const location = useLocation();
   const info = useMemo(() => detectInAppBrowser(), []);
   const user = useSelector((state: RootState) => state.auth.user);
   const isAuthChecked = useSelector((state: RootState) => state.auth.isAuthChecked);
   const [enabled, setEnabled] = useState(false);
   const [continuedHere, setContinuedHere] = useState(readContinuedHere);
   const shownTracked = useRef(false);

   // Arrived in Chrome / Safari from this screen (?ia=1): count it, then tidy the address.
   useEffect(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get(IAB_ARRIVED_PARAM) !== '1') return;
      if (!info.isInApp) track('iab_prompt_arrived', { os: info.os, page: window.location.pathname });
      window.history.replaceState(window.history.state, '', withoutArrivedTag(window.location.href));
   }, [info]);

   // The switch, asked only inside these browsers.
   useEffect(() => {
      if (!info.isInApp) return;
      let cancelled = false;
      void Promise.resolve(getSupabaseBrowserClient().rpc('get_iab_open_prompt_enabled')).then(({ data }) => {
         if (!cancelled) setEnabled(data === true);
      });
      return () => {
         cancelled = true;
      };
   }, [info]);

   const visible =
      isAuthChecked &&
      shouldShowOpenInBrowserPrompt({ info, signedIn: Boolean(user?.id), continuedHere, enabled, pathname: location.pathname });

   // While it shows: the address carries ?ia=1 (Facebook's ⋮ / ⋯ menu opens whatever the page shows),
   // and the small "open in Chrome" banner stays out of the way.
   useEffect(() => {
      if (!visible) return undefined;
      // Once per visit: the app re-creates this screen on every page change.
      let shownBefore = shownTracked.current;
      try {
         shownBefore ||= window.sessionStorage.getItem('md_iab_prompt_shown') === '1';
         window.sessionStorage.setItem('md_iab_prompt_shown', '1');
      } catch {
         // Storage blocked: may count twice.
      }
      if (!shownBefore) track('iab_prompt_shown', { os: info.os, app: info.appName, page: location.pathname });
      shownTracked.current = true;
      const tagged = new URL(handoffAddress(window.location.href));
      window.history.replaceState(window.history.state, '', `${tagged.pathname}${tagged.search}${tagged.hash}`);
      setInAppNoticeHidden(true);
      return () => {
         window.history.replaceState(window.history.state, '', withoutArrivedTag(window.location.href));
         setInAppNoticeHidden(false);
      };
   }, [visible, info, location.pathname]);

   if (!visible) return null;

   return (
      <OpenInBrowserScreen
         info={info}
         onContinue={(triedChrome) => {
            track('iab_prompt_continue', { os: info.os, app: info.appName, tried_chrome: triedChrome });
            rememberContinuedHere();
            setContinuedHere(true);
         }}
      />
   );
}
