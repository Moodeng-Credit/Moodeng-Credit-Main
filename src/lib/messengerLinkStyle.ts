import { useEffect, useState } from 'react';

import type { MessengerLinkStyle } from '@/config/contactVerification';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Which Confirm-Facebook link to build (database function messenger_link_style, switch
// telegram_bot_settings.messenger_no_sendpulse): 'sendpulse' is the link we have always used, 'own' the one
// with no SendPulse flow id. Asked at run time so the switch needs no new build. Anything that goes wrong
// (function missing, no network) gives the old link: our own app reads the code out of both, so the old link
// keeps working either way.
const KEEP_MS = 5 * 60 * 1000;
let known: { style: MessengerLinkStyle; at: number } | null = null;
let asking: Promise<MessengerLinkStyle> | null = null;

export const loadMessengerLinkStyle = (): Promise<MessengerLinkStyle> => {
   if (known && Date.now() - known.at < KEEP_MS) return Promise.resolve(known.style);
   asking ??= (async (): Promise<MessengerLinkStyle> => {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc('messenger_link_style');
         if (error) return 'sendpulse';
         const style: MessengerLinkStyle = data === 'own' ? 'own' : 'sendpulse';
         known = { style, at: Date.now() };
         return style;
      } catch {
         return 'sendpulse';
      } finally {
         asking = null;
      }
   })();
   return asking;
};

/** Tests only: forget the answer. */
export const resetMessengerLinkStyle = () => {
   known = null;
   asking = null;
};

/** The link style for a screen that builds the link while rendering. The old link until the answer is in. */
export const useMessengerLinkStyle = (): MessengerLinkStyle => {
   const [style, setStyle] = useState<MessengerLinkStyle>(known?.style ?? 'sendpulse');
   useEffect(() => {
      let cancelled = false;
      void loadMessengerLinkStyle().then((s) => {
         if (!cancelled) setStyle(s);
      });
      return () => {
         cancelled = true;
      };
   }, []);
   return style;
};
