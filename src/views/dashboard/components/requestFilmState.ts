import { useEffect, useSyncExternalStore } from 'react';

import type { RequestCardKey } from '@/lib/requestStatus';

/**
 * Their loan request as a pin board: under a cloth while only they and we see it, open once moo-lenders can. No film
 * when the next move is theirs (needs_you, ready, call, missed_call): waiting beside "Your turn" would say "wait".
 */
export const requestFilm = (key: RequestCardKey): 'cover' | 'open' | null =>
   key === 'checking' || key === 'reading' || key === 'team' || key === 'amount' ? 'cover' : key === 'on_board' ? 'open' : null;

// The cloth comes off once for each request, on this phone. Without storage or without the request's id: never.
const seenKey = (requestId: string) => `moodeng_request_unveiled_${requestId}`;
export const isRequestUnveilNew = (requestId: string | undefined): boolean => {
   if (!requestId) return false;
   try {
      return window.localStorage.getItem(seenKey(requestId)) === null;
   } catch {
      return false;
   }
};
export const markRequestUnveiled = (requestId: string | undefined) => {
   if (!requestId) return;
   try {
      window.localStorage.setItem(seenKey(requestId), '1');
   } catch {
      // No storage: the next visit shows the open board or, at worst, the cloth once more.
   }
};

// "Request sent" opens over their card: the cloth waits until it is closed, or they would miss it.
let popups = 0;
const listeners = new Set<() => void>();
const changed = (by: 1 | -1) => {
   popups += by;
   listeners.forEach((tell) => tell());
};
const listen = (tell: () => void) => {
   listeners.add(tell);
   return () => void listeners.delete(tell);
};
/** The popup is over the card now. */
export const useRequestFilmCovered = (): boolean =>
   useSyncExternalStore(
      listen,
      () => popups > 0,
      () => false
   );

/** Called by the popup that covers the card. */
export function useCoversRequestFilm(open: boolean) {
   useEffect(() => {
      if (!open) return undefined;
      changed(1);
      return () => changed(-1);
   }, [open]);
}
