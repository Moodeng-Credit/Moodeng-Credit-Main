import { useCallback, useRef, useState } from 'react';

import posthog from 'posthog-js';

import { hostAppName, SendInBrowser, useSendInBrowser } from '@/components/SendInBrowser';

import { detectInAppBrowser } from '@/lib/inAppBrowser';
import { GhostButton } from '@/views/dashboard/components/connectKit';

// Facebook / Messenger on Android often has no permission to the phone's photos: tapping a file input
// shows "Please allow all media to use file chooser" and nothing opens (George's borrower screenshot,
// 2026-11-21; PostHog showed the same person tapping "Add my proof" 8 times over 3 visits). The camera
// still works there. So we notice when the picker didn't open and offer a way out: the camera, or the same thing in
// Chrome / Safari. Never the Messenger chat (George, 2026-12-16: papers go through the website only).

/** An in-app browser on Android (Facebook, Messenger, TikTok… — "; wv)" is Android's WebView). Pure. */
export const isMetaAndroid = (ua: string) =>
   /Android/i.test(ua) && (/(FBAN|FBAV|FB_IAB|FB4A|Messenger|MESSENGER|Orca)/i.test(ua) || /; wv\)/.test(ua));

/**
 * Opens a file input and reports if nothing opened: when a real picker opens, the page loses focus
 * (blur / hidden) within a moment; when Messenger blocks it, nothing happens.
 */
export function usePickerWatch() {
   const [blocked, setBlocked] = useState(false);
   const tellBlocked = useCallback(() => {
      setBlocked(true);
      try {
         // The page's first word only: what follows can be a private link.
         posthog.capture('picker_blocked', { page: `/${window.location.pathname.split('/')[1] ?? ''}`, app: detectInAppBrowser().appName });
      } catch {
         // Analytics unavailable: the help still shows.
      }
   }, []);
   // True for the moment we wait to see if the picker opened (the button shows a spinner).
   const [checking, setChecking] = useState(false);
   const timer = useRef<number | null>(null);
   const open = useCallback(
      (input: HTMLInputElement | null) => {
         if (!input) return;
         let left = false;
         setChecking(true);
         const onLeave = () => {
            left = true;
            setChecking(false);
         };
         window.addEventListener('blur', onLeave, { once: true });
         document.addEventListener('visibilitychange', onLeave, { once: true });
         input.click();
         if (timer.current) window.clearTimeout(timer.current);
         timer.current = window.setTimeout(() => {
            window.removeEventListener('blur', onLeave);
            document.removeEventListener('visibilitychange', onLeave);
            setChecking(false);
            if (!left && document.hasFocus()) tellBlocked();
         }, 1500);
      },
      [tellBlocked]
   );
   return { blocked, setBlocked, open, checking };
}

/** Other words for the box (the income interview's video cards); left out = the photo wording, unchanged. */
export type PickerHelpWords = {
   title: string;
   camera: string;
   cameraHint: string;
   settings: (app: string) => string;
   chrome: string;
   permission?: string;
   allow?: string;
};

/**
 * What to do when the file picker won't open: the camera, the phone's photo setting, or Chrome / Safari.
 * `sendLink`: a proof of income, so the way out is their own no-sign-in link (moodeng.app/send/…) instead of this page.
 */
export function PickerHelp({
   onCamera,
   onSkip,
   skipLabel,
   sendLink = false,
   waiting = false,
   place = 'picker_help',
   words,
   secondaryCamera = false
}: {
   onCamera: () => void;
   onSkip?: () => void;
   skipLabel?: string;
   sendLink?: boolean;
   /** With sendLink: this page goes on by itself once the file is in. */
   waiting?: boolean;
   /** Where this shows (analytics). */
   place?: string;
   /** Other words for the box (the income interview's video cards); left out = the photo wording, unchanged. */
   words?: PickerHelpWords;
   /** The camera button as a secondary (white) button, where the card already has its one purple button. */
   secondaryCamera?: boolean;
}) {
   if (sendLink) return <SendInBrowser onCamera={onCamera} onSkip={onSkip} place={place} skipLabel={skipLabel} waiting={waiting} />;
   return <ThisPageHelp {...{ onCamera, onSkip, skipLabel, place, words, secondaryCamera }} />;
}

function ThisPageHelp({
   onCamera,
   onSkip,
   skipLabel,
   place,
   words,
   secondaryCamera
}: {
   onCamera: () => void;
   onSkip?: () => void;
   skipLabel?: string;
   place: string;
   words?: PickerHelpWords;
   secondaryCamera?: boolean;
}) {
   const browser = useSendInBrowser(place, { address: typeof window !== 'undefined' ? window.location.href : undefined });
   // The app they are really in: its name is what they must look for in the phone's settings.
   const app = hostAppName(browser.info) ?? 'Facebook';
   const meta = typeof navigator !== 'undefined' && isMetaAndroid(navigator.userAgent);
   return (
      <div className="flex flex-col gap-3 rounded-[16px] border-2 border-[#f5c46b] bg-[#fff8e8] px-4 py-4 dark:border-[#6b5420] dark:bg-[#2e2512]">
         <p className="text-[16px] font-bold text-[#5a4300] dark:text-[#f3dfa8]">{words?.title ?? 'Can’t open your photos? No problem 🙂'}</p>
         <button
            className={
               secondaryCamera
                  ? 'rounded-[14px] border-2 border-[#e5ddf0] bg-white px-4 py-3 text-[16px] font-bold text-[#594d65]'
                  : 'rounded-[14px] bg-[#6b55f7] px-4 py-3 text-[16px] font-bold text-white'
            }
            data-secondary={secondaryCamera ? '1' : undefined}
            onClick={onCamera}
            type="button"
         >
            {words?.camera ?? '📷 Take a photo of it instead'}
         </button>
         <p className="-mt-1 text-[13px] text-[#7a6420] dark:text-[#d9c58a]">
            {words?.cameraHint ?? 'Like your payslip on paper, or your GCash screen on another phone.'}
         </p>
         {meta ? (
            <div className="rounded-[12px] bg-white/70 px-3 py-2 text-[14px] leading-[20px] text-[#5a4300] dark:bg-black/20 dark:text-[#f3dfa8]">
               <b>{words ? words.settings(app) : `Or let ${app} use your photos:`}</b>
               <br />
               {/* Their phone's own menu words: never translated. */}
               <span data-i18n-skip="">
                  Phone <b>Settings</b> → <b>Apps</b> → <b>{app}</b> → <b>Permissions</b> → <b>{words?.permission ?? 'Photos and videos'}</b> →{' '}
                  <b>{words?.allow ?? 'Allow all'}</b>.
               </span>{' '}
               <span>Then come back and tap again.</span>
            </div>
         ) : null}
         {browser.browser ? (
            <button className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] text-center text-[14px] font-semibold text-[#7661f9] underline" onClick={browser.open} type="button">
               {words?.chrome.replace('Chrome', browser.browser) ??
                  `Or open this page in ${browser.browser} (you may need to sign in again)`}
            </button>
         ) : null}
         {onSkip ? <GhostButton onClick={onSkip}>{skipLabel ?? 'Skip for now'}</GhostButton> : null}
         {browser.guide}
      </div>
   );
}
