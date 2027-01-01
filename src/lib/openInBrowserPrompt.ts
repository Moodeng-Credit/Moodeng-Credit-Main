// "For the best experience, open Moodeng in Chrome / Safari" — the first screen inside Facebook's,
// Messenger's and Instagram's own browsers, before sign-up (George, 2026-10-18). Leaving for the real
// browser at the very start costs nothing (there's no account yet), while leaving later loses a guest's
// sign-in, so it's only offered to people who aren't signed in. "Continue here" keeps everyone.
// The static home page shows the same screen (public/landing/open-in-browser.js) and shares the
// "continue here" choice through localStorage. Switch: telegram_bot_settings.iab_open_prompt_enabled
// ('true' = every phone, 'ios' = iPhone and iPad only, 'android' = Android only, else nobody; the database answers
// per phone since 2027-01-01, migration 20270101122531). Set to 'ios' that day: on Android, people sent to Chrome are
// mostly not signed in to Facebook there and take the text code, while inside Facebook's browser it is one tap.
import { FIRST_TOUCH_STORAGE_KEY, REFERRER_PARAM } from '@/lib/attribution';
import { detectInAppBrowser, type InAppBrowserInfo } from '@/lib/inAppBrowser';

/** Set (to a timestamp) when they tap "Continue here": don't ask again in this browser. */
export const IAB_CONTINUE_KEY = 'md_iab_continue';
/** Added to the address handed to Chrome / Safari, so we can count who actually arrived there. */
export const IAB_ARRIVED_PARAM = 'ia';

const META_APPS = new Set(['Facebook', 'Messenger', 'Instagram']);
const PROMPT_PATHS = new Set(['/sign-in', '/sign-up']);

export const shouldShowOpenInBrowserPrompt = (params: {
   info: InAppBrowserInfo;
   signedIn: boolean;
   continuedHere: boolean;
   enabled: boolean;
   pathname: string;
}): boolean =>
   params.enabled &&
   !params.signedIn &&
   !params.continuedHere &&
   params.info.isInApp &&
   params.info.appName !== null &&
   META_APPS.has(params.info.appName) &&
   (params.info.os === 'android' || params.info.os === 'ios') &&
   PROMPT_PATHS.has(params.pathname.replace(/\/+$/, '') || '/');

/** This address plus ?ia=1 (kept when Facebook's menu opens it in Chrome / Safari). */
export const withArrivedTag = (href: string): string => {
   const url = new URL(href);
   url.searchParams.set(IAB_ARRIVED_PARAM, '1');
   return url.toString();
};

/**
 * Where they came from, written into an address that opens in another browser: that browser can't see this one's saved
 * first visit. The post's ?src=, the ad's campaign, and the site or app that sent them (?rf=facebook.com). What the
 * address already says stays. Without this an ad's sign-ups look like they came from nowhere (2026-12-29).
 */
export const carryTouch = (href: string, info: InAppBrowserInfo = detectInAppBrowser()): string => {
   const url = new URL(href);
   const carry = (name: string, value: string | null | undefined) => {
      if (value && !url.searchParams.get(name)) url.searchParams.set(name, value);
   };
   try {
      const saved = JSON.parse(window.localStorage.getItem(FIRST_TOUCH_STORAGE_KEY) ?? 'null') as {
         src?: string | null;
         campaign?: string | null;
         referrer?: string | null;
      } | null;
      if (!url.searchParams.get('utm_source')) carry('src', saved?.src);
      carry('utm_campaign', saved?.campaign);
      carry(REFERRER_PARAM, saved?.referrer);
   } catch {
      // Storage blocked or unreadable: only what the address says.
   }
   if (info.appName && META_APPS.has(info.appName)) carry(REFERRER_PARAM, `${info.appName.toLowerCase()}.com`);
   return url.toString();
};

/** The address handed to Chrome / Safari: this page, tagged ?ia=1, with where they came from. */
export const handoffAddress = (href: string): string => carryTouch(withArrivedTag(href));

/** The same address without ?ia and ?rf. */
export const withoutArrivedTag = (href: string): string => {
   const url = new URL(href);
   url.searchParams.delete(IAB_ARRIVED_PARAM);
   url.searchParams.delete(REFERRER_PARAM);
   return `${url.pathname}${url.search}${url.hash}`;
};

export const readContinuedHere = (): boolean => {
   try {
      return Boolean(window.localStorage.getItem(IAB_CONTINUE_KEY));
   } catch {
      return false;
   }
};

export const rememberContinuedHere = () => {
   try {
      window.localStorage.setItem(IAB_CONTINUE_KEY, String(Date.now()));
   } catch {
      // Storage blocked: they may see it once more on another page.
   }
};
