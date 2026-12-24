import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import posthog from 'posthog-js';
import { createPortal } from 'react-dom';

import MenuGuide from '@/components/MenuGuide';

import { detectInAppBrowser, type InAppBrowserInfo, openInChrome, watchForFailedHandOff } from '@/lib/inAppBrowser';
import { copyTextFromTap } from '@/lib/inAppHandoff';
import { withArrivedTag } from '@/lib/openInBrowserPrompt';
import { fetchMySendLink } from '@/lib/sendLink';
import { GhostButton } from '@/views/dashboard/components/connectKit';

// Files won't open in this browser (Facebook's or Messenger's own): the way out is Chrome / Safari, never the Messenger
// chat (George, 2026-12-16). The link is moodeng.app/send/<token>, which needs no sign-in: Chrome can't see the sign-in
// of Facebook's browser. Facebook on Android mostly ignores the "open in Chrome" link (11 taps, 1 arrived), so the tap
// also copies the link and, when nothing opened, shows the ⋮ menu guide; the page's address is the send link meanwhile,
// because that menu opens whatever address is showing.

const track = (event: string, props: Record<string, unknown>) => {
   try {
      posthog.capture(event, props);
   } catch {
      // Analytics unavailable: the buttons still work.
   }
};

/** What the button opens: Chrome on Android, Safari on an iPhone, null = already a real browser. Pure. */
export const browserToOpen = (info: Pick<InAppBrowserInfo, 'isInApp' | 'os'>): 'Chrome' | 'Safari' | null =>
   !info.isInApp ? null : info.os === 'android' ? 'Chrome' : info.os === 'ios' ? 'Safari' : null;

/** The app whose photo permission is missing, by its name in the phone's settings. Pure. */
export const hostAppName = (info: Pick<InAppBrowserInfo, 'appName'>): string | null =>
   info.appName === 'X (Twitter)' ? 'X' : info.appName;

/**
 * The send link and the buttons that open it. `open` must run straight from a tap (it copies the link).
 * `guide` is the menu guide to render while it shows.
 */
export function useSendInBrowser(
   place: string,
   {
      paper = null,
      twoMonths = false,
      address: fixed,
      enabled = true
   }: {
      paper?: string | null;
      /** Loans over $20: the send page explains two months, not one. */
      twoMonths?: boolean;
      /** Open this address instead of asking for a send link. */
      address?: string;
      /** Ask for the link only once it may be needed. */
      enabled?: boolean;
   } = {}
) {
   const info = useMemo(() => detectInAppBrowser(), []);
   // undefined = still asking; null = no link.
   const [asked, setAsked] = useState<string | null | undefined>(undefined);
   const url = fixed ?? asked ?? null;
   const ready = Boolean(fixed) || asked !== undefined;
   const [opened, setOpened] = useState(false);
   const [copied, setCopied] = useState<boolean | null>(null);
   const [guide, setGuide] = useState<null | 'menu' | 'failed'>(null);
   const back = useRef<string | null>(null);
   const stopWatch = useRef<(() => void) | null>(null);
   const browser = browserToOpen(info);

   useEffect(() => {
      if (fixed || !enabled) return;
      let alive = true;
      void fetchMySendLink(paper).then((link) => alive && setAsked(link && twoMonths ? `${link}?m=2` : link));
      return () => {
         alive = false;
      };
   }, [paper, twoMonths, fixed, enabled]);

   // No link (signed out, switched off): this very page. The pre-screening and the proof link work signed out too.
   const address = () => url ?? withArrivedTag(window.location.href);
   const disarm = useCallback(() => {
      if (back.current === null) return;
      window.history.replaceState(window.history.state, '', back.current);
      back.current = null;
   }, []);
   useEffect(
      () => () => {
         stopWatch.current?.();
         disarm();
      },
      [disarm]
   );

   // The card closed while this hook lives on (the statement step): the page's own address comes back.
   useEffect(() => {
      if (enabled) return;
      stopWatch.current?.();
      setGuide(null);
      disarm();
   }, [enabled, disarm]);

   const showGuide = (how: 'menu' | 'failed', link: string) => {
      const to = new URL(link);
      if (to.origin === window.location.origin && back.current === null) {
         back.current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
         window.history.replaceState(window.history.state, '', `${to.pathname}${to.search}`);
      }
      setGuide(how);
   };
   const copy = () => {
      const link = address();
      track('send_link_copy', { place, app: info.appName });
      setOpened(true);
      void copyTextFromTap(link).then((r) => setCopied(r.ok));
   };
   const open = () => {
      const link = address();
      track('send_link_tap', { place, app: info.appName, os: info.os, signed_out_link: Boolean(url) });
      setOpened(true);
      // A real browser already (a computer, Chrome, Safari): the same page in a new tab.
      if (!browser) return void window.open(link, '_blank', 'noopener');
      void copyTextFromTap(link).then((r) => setCopied(r.ok));
      if (info.os === 'ios') return showGuide('menu', link);
      openInChrome(link, info);
      stopWatch.current?.();
      stopWatch.current = watchForFailedHandOff(() => {
         track('send_link_guide', { place, app: info.appName });
         showGuide('failed', link);
      });
   };
   const guideNode =
      guide && (info.os === 'ios' || info.os === 'android')
         ? createPortal(
              <MenuGuide
                 chromeFailed={guide === 'failed'}
                 link={address()}
                 linkCopied={copied}
                 onClose={() => {
                    setGuide(null);
                    disarm();
                 }}
                 os={info.os}
              />,
              document.body
           )
         : null;
   return { info, browser, ready, hasLink: Boolean(url), opened, copied, open, copy, guide: guideNode };
}

/**
 * "Photos don't open here": one button to the real browser, the camera as the other way, and the phone setting for
 * the app they are really in. The page under it keeps looking for the file (`waiting` says so).
 */
export function SendInBrowser({
   place,
   paper = null,
   twoMonths,
   onCamera,
   onSkip,
   skipLabel,
   waiting = false,
   address,
   onOpened
}: {
   /** Where this shows (analytics). */
   place: string;
   /** The loan form's paper this is for, so the file lands on that row. */
   paper?: string | null;
   /** Loans over $20: two months of history. */
   twoMonths?: boolean;
   onCamera?: () => void;
   onSkip?: () => void;
   skipLabel?: string;
   /** This page moves on by itself once the file is in. */
   waiting?: boolean;
   address?: string;
   /** They tapped the way out: the page can start looking for the file. */
   onOpened?: () => void;
}) {
   const send = useSendInBrowser(place, { paper, twoMonths, address });
   const app = hostAppName(send.info);
   const link =
      "relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] text-center text-[15px] font-semibold text-[#6b55f7] underline dark:text-[#b4a6ff]";
   return (
      <div
         className="flex flex-col gap-3 rounded-[16px] border-2 border-[#f5c46b] bg-[#fff8e8] px-4 py-4 text-left dark:border-[#6b5420] dark:bg-[#2e2512]"
         data-testid="send-in-browser"
      >
         <div className="flex flex-col gap-1">
            <p className="text-[17px] font-black leading-[22px] text-[#5a4300] dark:text-[#f3dfa8]">
               {send.browser ? 'Photos don’t open here 🙈' : 'Can’t add it here?'}
            </p>
            <p className="text-[15px] leading-[20px] text-[#5a4300] dark:text-[#f3dfa8]">
               {send.browser
                  ? send.hasLink
                     ? `Add them in ${send.browser}. No sign-in needed.`
                     : `Open this page in ${send.browser}.`
                  : 'Use your own send page, here or on another phone. No sign-in needed.'}
            </p>
         </div>
         <button
            className="flex min-h-[50px] items-center justify-center gap-2 rounded-[14px] bg-[#6b55f7] px-4 text-[17px] font-bold text-white"
            disabled={!send.ready}
            onClick={() => {
               send.open();
               onOpened?.();
            }}
            type="button"
         >
            {send.browser ? `Open in ${send.browser}` : 'Open my send page'}
         </button>
         {send.browser ? null : (
            <button
               className={link}
               disabled={!send.ready}
               onClick={() => {
                  send.copy();
                  onOpened?.();
               }}
               type="button"
            >
               {send.copied ? 'Link copied ✓' : 'Copy my link'}
            </button>
         )}
         {send.opened && waiting ? (
            <p
               aria-live="polite"
               className="rounded-[12px] bg-white/70 px-3 py-2 text-[14px] leading-[19px] text-[#5a4300] dark:bg-black/20 dark:text-[#f3dfa8]"
            >
               ⏳ Waiting for your file. Then this page goes on by itself.
            </p>
         ) : null}
         {onCamera ? (
            <button className={link} onClick={onCamera} type="button">
               📷 Or take a photo of it
            </button>
         ) : null}
         {send.info.isInApp && send.info.os === 'android' && app ? (
            <details className="rounded-[12px] bg-white/70 px-3 py-2 text-[14px] leading-[20px] text-[#5a4300] dark:bg-black/20 dark:text-[#f3dfa8]">
               <summary className="cursor-pointer font-semibold">{`Or let ${app} use your photos`}</summary>
               <p className="mt-1">
                  {/* Their phone's own menu words: never translated. */}
                  <span data-i18n-skip="">
                     Phone <b>Settings</b> → <b>Apps</b> → <b>{app}</b> → <b>Permissions</b> → <b>Photos and videos</b> → <b>Allow all</b>.
                  </span>{' '}
                  <span>Then come back and tap again.</span>
               </p>
            </details>
         ) : null}
         {onSkip ? <GhostButton onClick={onSkip}>{skipLabel ?? 'Skip for now'}</GhostButton> : null}
         {send.guide}
      </div>
   );
}
