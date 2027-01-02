import { useRef, useState } from 'react';

import posthog from 'posthog-js';
import { useLocation } from 'react-router-dom';

import BrowserBadge from '@/components/BrowserBadge';
import MenuGuide from '@/components/MenuGuide';
import LateFilm from '@/components/waiting/LateFilm';
import { MORE_FILMS } from '@/components/waiting/moreFilms';

import { buildAndroidIntentUrl, type InAppBrowserInfo } from '@/lib/inAppBrowser';
import { copyTextFromTap } from '@/lib/inAppHandoff';
import { handoffAddress } from '@/lib/openInBrowserPrompt';

// What OpenInBrowserPrompt shows. A file of its own: only people inside Facebook's / Messenger's / Instagram's browser download it.

const track = (event: string, properties: Record<string, unknown>) => {
   try {
      posthog.capture(event, properties);
   } catch {
      // Analytics unavailable — the screen works the same.
   }
};

export default function OpenInBrowserScreen({ info, onContinue }: { info: InAppBrowserInfo; onContinue: (triedChrome: boolean) => void }) {
   const location = useLocation();
   const [triedChrome, setTriedChrome] = useState(false);
   // The arrow at the menu that can open the real browser: iPhone's "Open in Safari" shows it at once
   // (nothing can open Safari for them; Meta blocks it), Android shows it when Chrome didn't open.
   const [pointer, setPointer] = useState(false);
   // Both buttons also copy the page link, so they can paste it if the browser opens on its start page.
   // null until a button has tried. When it worked, the button says so for a moment.
   const [linkCopied, setLinkCopied] = useState<boolean | null>(null);
   const [copiedFlash, setCopiedFlash] = useState(false);
   // The same answer for the tracking, which runs from a timer and can't wait for the next render.
   const linkCopiedRef = useRef<boolean | null>(null);
   const copyLink = () =>
      copyTextFromTap(handoffAddress(window.location.href)).then((result) => {
         linkCopiedRef.current = result.ok;
         setLinkCopied(result.ok);
         if (!result.ok) return;
         setCopiedFlash(true);
         window.setTimeout(() => setCopiedFlash(false), 2000);
      });
   const isAndroid = info.os === 'android';
   const browser = isAndroid ? 'Chrome' : 'Safari';

   const openChrome = (via: 'button' | 'hippo' = 'button') => {
      track('iab_prompt_open_tapped', { os: info.os, app: info.appName, via });
      void copyLink();
      // Facebook's Android browser often ignores the hand-off; if we're still here, point at the ⋮ menu.
      // The result is recorded so "tapped but never arrived" can be told apart: Chrome didn't open
      // (still_here), or it did and they left there (left_page).
      window.setTimeout(() => {
         const stillHere = document.visibilityState === 'visible';
         track('iab_prompt_open_result', {
            os: info.os,
            app: info.appName,
            via,
            result: stillHere ? 'still_here' : 'left_page',
            link_copied: linkCopiedRef.current
         });
         if (stillHere) {
            setTriedChrome(true);
            setPointer(true);
         }
      }, 1500);
   };

   const showPointer = () => {
      track('iab_prompt_open_tapped', { os: info.os, app: info.appName, via: 'safari_button' });
      // iPhone: nothing opens by itself, the menu steps show. Whether the link got copied decides if
      // they can still paste it in Safari.
      void copyLink().then(() =>
         track('iab_prompt_open_result', {
            os: info.os,
            app: info.appName,
            via: 'safari_button',
            result: 'guide_shown',
            link_copied: linkCopiedRef.current
         })
      );
      setPointer(true);
   };

   // Out through the door, to the browser on the badge: there is more room out there.
   const picture = (
      <span className="relative block">
         <LateFilm box={{ height: 144 }} scene={MORE_FILMS.door} />
         <BrowserBadge className="absolute -right-8 -top-2" kind={isAndroid ? 'chrome' : 'safari'} />
      </span>
   );

   return (
      <div
         aria-labelledby="iab-prompt-title"
         aria-modal="true"
         className="connect-ui fixed inset-0 z-[1000] flex items-start justify-center overflow-y-auto bg-gradient-to-b from-[#fbfafd] to-white px-4 pb-8 pt-8 dark:from-[#08040f] dark:via-[#12091f] dark:to-[#08040f]"
         role="dialog"
      >
         <div className="flex w-full max-w-[400px] flex-col items-center gap-4 text-center">
            {/* The hippo does what the main action does: people tap the picture instead of the button. */}
            {isAndroid ? (
               <a
                  aria-label="Open in Chrome"
                  href={buildAndroidIntentUrl(handoffAddress(window.location.href))}
                  onClick={() => openChrome('hippo')}
               >
                  {picture}
               </a>
            ) : (
               <button aria-label="Open in Safari" onClick={showPointer} type="button">
                  {picture}
               </button>
            )}
            <h1 id="iab-prompt-title" className="text-[26px] font-extrabold leading-[32px] text-[#26143f] dark:text-white">
               For the best experience, open Moodeng in {browser}
            </h1>
            <p className="text-[16px] leading-[22px] text-[#594d65] dark:text-[#c9bdd9]">
               Signing up and connecting Facebook work more smoothly there. It takes two taps.
            </p>

            {isAndroid ? (
               <a
                  className="flex min-h-[56px] w-full items-center justify-center rounded-full bg-[#6b55f7] px-4 text-[17px] font-bold text-white"
                  href={buildAndroidIntentUrl(handoffAddress(window.location.href))}
                  onClick={() => openChrome('button')}
               >
                  {copiedFlash ? 'Link copied ✓' : 'Open in Chrome'}
               </a>
            ) : (
               <button
                  className="flex min-h-[56px] w-full items-center justify-center rounded-full bg-[#6b55f7] px-4 text-[17px] font-bold text-white"
                  onClick={showPointer}
                  type="button"
               >
                  {copiedFlash ? 'Link copied ✓' : 'Open in Safari'}
               </button>
            )}

            <button
               className="mt-1 min-h-[48px] w-full rounded-full border-2 border-[#d9d0ee] bg-white px-4 text-[16px] font-bold text-[#594d65] dark:border-white/20 dark:bg-transparent dark:text-[#c9bdd9]"
               onClick={() => onContinue(triedChrome)}
               type="button"
            >
               Continue here
            </button>
         </div>
         {pointer ? (
            <MenuGuide
               chromeFailed={isAndroid ? triedChrome : false}
               link={handoffAddress(window.location.href)}
               linkCopied={linkCopied}
               onClose={() => setPointer(false)}
               opensOnSignUp={location.pathname.startsWith('/sign-up')}
               os={isAndroid ? 'android' : 'ios'}
            />
         ) : null}
      </div>
   );
}
