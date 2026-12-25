import { useCallback, useEffect, useRef, useState } from 'react';

import { watchForFailedHandOff } from '@/lib/inAppBrowser';

type Source = { id: string; href: string; deepLink: string | null };

/**
 * "Open PDAX" / "Open GCrypto". A page can't ask whether an app is installed, and when it isn't, tapping its link does
 * nothing at all. It used to open the website 1.5 s later, but phones block a page opened by a timer, so people tapped
 * a button that looked dead. Now, if this page is still in front after the tap, `failed` turns on and the screen says
 * what to do instead (OpenAppHelp).
 */
export function useOpenSourceApp(source: Source, onFailed: (id: string) => void, onOpenedLate?: (id: string, ms: number) => void) {
   const [failedId, setFailedId] = useState<string | null>(null);
   const failedAt = useRef(0);
   const stopWatching = useRef<(() => void) | null>(null);
   const clear = useCallback(() => {
      stopWatching.current?.();
      stopWatching.current = null;
      setFailedId(null);
   }, []);
   useEffect(() => () => stopWatching.current?.(), []);

   // The app was only slow, or the phone asked "Open in PDAX?" first: once the page goes behind it, there is nothing
   // left to help with. Reported too, so the "did not open" count can be read without these.
   useEffect(() => {
      if (failedId === null) return undefined;
      const onHide = () => {
         if (document.visibilityState !== 'hidden') return;
         onOpenedLate?.(failedId, Date.now() - failedAt.current);
         setFailedId(null);
      };
      document.addEventListener('visibilitychange', onHide);
      return () => document.removeEventListener('visibilitychange', onHide);
      // Only when the note comes and goes, not when the callback is a new function.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [failedId]);

   const open = () => {
      clear();
      if (!source.deepLink) {
         window.open(source.href, '_blank', 'noopener,noreferrer');
         return;
      }
      stopWatching.current = watchForFailedHandOff(() => {
         failedAt.current = Date.now();
         setFailedId(source.id);
         onFailed(source.id);
      });
      window.location.href = source.deepLink;
   };

   return { open, clear, failed: failedId === source.id };
}

/** Shown under the button when the app did not come up. `website` is a real link, which phones never block. */
export function OpenAppHelp({ note, website }: { note: string; website: string | null }) {
   return (
      <div role="status" className="flex flex-col items-center text-center" data-testid="open-app-help">
         <p className="text-[16px] font-extrabold leading-[21px] text-[#3b2a12] dark:text-[#f5efe3]">Didn&apos;t open?</p>
         <p className="text-[16px] font-bold leading-[21px] text-[#5c4d36] dark:text-[#d8ccb4]">{note}</p>
         {website ? (
            <a
               href={website}
               target="_blank"
               rel="noopener noreferrer"
               className="inline-flex min-h-[44px] items-center text-[15px] font-bold text-[#8a7a5a] underline underline-offset-2 dark:text-[#c9b98f]"
            >
               Or use the website
            </a>
         ) : null}
      </div>
   );
}
