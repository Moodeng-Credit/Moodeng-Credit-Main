import { copyTextFromTap } from '@/lib/inAppHandoff';

// Detects when the app is running inside a social/messaging in-app browser (a WebView),
// e.g. the browser embedded in Facebook, Messenger, Instagram, LINE or TikTok.
//
// Why this matters: Google deliberately blocks OAuth from embedded WebViews (it returns
// `403: disallowed_useragent`), and wallet deep-links (Base/Coinbase) don't return control
// to a WebView either. So users who open our link from a Messenger/Facebook post hit a dead
// end at sign-in. The only real fix is to get them out into the system browser — this module
// provides the detection and the break-out.

export type MobileOs = 'ios' | 'android' | 'other';

export interface InAppBrowserInfo {
   /** True when we believe the page is inside an embedded WebView rather than a real browser. */
   isInApp: boolean;
   os: MobileOs;
   /** Human-readable host app when we can name it (e.g. "Messenger"), else null. */
   appName: string | null;
   /**
    * True only when we can programmatically force the user out (Android via an intent URL).
    * On iOS there is no reliable API to hand off to Safari, so the UI must show instructions.
    */
   canBreakOut: boolean;
}

// The Home Screen web app (iOS `navigator.standalone`, or display-mode standalone elsewhere).
function isStandaloneDisplay(): boolean {
   if (typeof window === 'undefined') return false;
   try {
      if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
      return window.matchMedia?.('(display-mode: standalone)').matches ?? false;
   } catch {
      return false;
   }
}

function detectOs(ua: string): MobileOs {
   if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
   if (/Android/i.test(ua)) return 'android';
   return 'other';
}

// Ordered most-specific first: Messenger's UA also contains the Facebook (FBAN/FBAV) markers,
// so it must be tested before the generic Facebook check.
function detectAppName(ua: string): string | null {
   if (/\bFBAN\/Messenger|MessengerForiOS|MessengerLite|\bMessenger\//i.test(ua)) return 'Messenger';
   if (/\bFBAN|\bFBAV|FB_IAB|FB4A|FBIOS/i.test(ua)) return 'Facebook';
   if (/Instagram/i.test(ua)) return 'Instagram';
   if (/\bLine\//i.test(ua)) return 'LINE';
   // TikTok's in-app browser often only says "trill" (AppName/trill).
   if (/musical_ly|Bytedance|TikTok|BytedanceWebview|\btrill_|AppName\/trill/i.test(ua)) return 'TikTok';
   if (/Twitter/i.test(ua)) return 'X (Twitter)';
   if (/Snapchat/i.test(ua)) return 'Snapchat';
   if (/KAKAOTALK/i.test(ua)) return 'KakaoTalk';
   return null;
}

/**
 * Inspect a user-agent string and decide whether we're in an in-app browser.
 * Accepts an explicit `userAgent` for testing; defaults to `navigator.userAgent`.
 */
export function detectInAppBrowser(userAgent?: string, options: { standalone?: boolean } = {}): InAppBrowserInfo {
   const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
   const os = detectOs(ua);
   const appName = detectAppName(ua);

   // A named social app is a definite in-app browser. As a fallback, the Android WebView
   // marker "; wv" also indicates an embedded browser even when the host app isn't named.
   const isAndroidWebView = os === 'android' && /;\s*wv\b/i.test(ua);
   // iOS equivalent: a WebKit view with no "Safari/" token and no other browser's marker is an
   // app's embedded browser — typically an email app opening a sign-in link. Those don't keep you
   // signed in, so a borrower who always signed in from email links (Lo Rraine, 8 email-link logins
   // on 2026-09-22/24) had to log in again on every visit. The Home Screen app (standalone) has the
   // same UA shape, so it is excluded.
   const isStandalone = options.standalone ?? isStandaloneDisplay();
   const isIosWebView =
      os === 'ios' && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua) && !isStandalone;
   const isInApp = appName !== null || isAndroidWebView || isIosWebView;

   return {
      isInApp,
      os,
      appName,
      canBreakOut: isInApp && os === 'android'
   };
}

/**
 * Build an Android `intent://` URL that opens the given https URL in Chrome, falling back to
 * the default browser (or the Play Store) if Chrome isn't installed.
 */
export function buildAndroidIntentUrl(url: string): string {
   const parsed = new URL(url);
   const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
   const fallback = encodeURIComponent(url);
   return `intent://${hostAndPath}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
}

/**
 * Attempt to open `url` in the system browser, escaping the current WebView.
 * Returns true if a hand-off was attempted (Android intent), false when the caller should
 * instead show manual instructions (iOS and everything else can't be forced).
 */
export function openInSystemBrowser(url: string, info?: InAppBrowserInfo): boolean {
   if (typeof window === 'undefined') return false;
   const detected = info ?? detectInAppBrowser();

   if (detected.os === 'android') {
      try {
         window.location.href = buildAndroidIntentUrl(url);
         return true;
      } catch {
         return false;
      }
   }

   return false;
}

// A screen that already shows its own in-app-browser help (the Messenger step's code card on an
// iPhone inside Facebook) hides the global InAppBrowserNotice, which would otherwise slide over it.
const NOTICE_HIDDEN_EVENT = 'moodeng:inapp-notice-hidden';
let noticeHidden = false;

export function setInAppNoticeHidden(hidden: boolean): void {
   noticeHidden = hidden;
   if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(NOTICE_HIDDEN_EVENT, { detail: hidden }));
}

/** Calls `onChange` with the current hidden state now and on every change; returns an unsubscribe. */
export function watchInAppNoticeHidden(onChange: (hidden: boolean) => void): () => void {
   onChange(noticeHidden);
   if (typeof window === 'undefined') return () => {};
   const listener = (event: Event) => onChange(Boolean((event as CustomEvent<boolean>).detail));
   window.addEventListener(NOTICE_HIDDEN_EVENT, listener);
   return () => window.removeEventListener(NOTICE_HIDDEN_EVENT, listener);
}

/**
 * iPhone only: which Meta app's browser this is. Both say FBAN/FBIOS (so appName is 'Facebook' for
 * both), but PostHog pageviews from Sept–Oct 2026 split cleanly on two more markers:
 * - The Facebook app: FBOP/5, and on current versions also "Safari/604.1" + IABMV/1. Arrives from
 *   facebook.com with ?fbclid (posts and ads). userbuds' 10-14 sign-up was this one.
 * - Messenger: FBOP/80, no Safari/ token. Arrives direct (links in our chat, the bot's /continue).
 * Anything else (unknown FBOP, a future format) returns null, and callers keep today's behaviour.
 */
export function metaIosHost(userAgent?: string): 'facebook' | 'messenger' | null {
   const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
   if (detectOs(ua) !== 'ios' || !/\bFBAN\/FBIOS\b/.test(ua)) return null;
   if (/\bIABMV\//.test(ua) || /\bFBOP\/5\b/.test(ua)) return 'facebook';
   if (/\bFBOP\/80\b/.test(ua)) return 'messenger';
   return null;
}

/** True when the in-app browser is Facebook's own (the Facebook app or Messenger). */
export function isFacebookInApp(info: InAppBrowserInfo): boolean {
   return info.isInApp && (info.appName === 'Facebook' || info.appName === 'Messenger');
}

/**
 * Build a Chrome deep link for an https URL, or null when there's no Chrome hand-off for the OS.
 * - Android: an `intent://` that opens Chrome (falls back to the default browser / Play Store).
 * - iOS: the `googlechrome(s)://` scheme, which opens Chrome when it is installed.
 */
export function buildChromeUrl(url: string, info?: InAppBrowserInfo): string | null {
   const detected = info ?? detectInAppBrowser();
   if (detected.os === 'android') return buildAndroidIntentUrl(url);
   if (detected.os === 'ios') {
      return url.replace(/^https:\/\//i, 'googlechromes://').replace(/^http:\/\//i, 'googlechrome://');
   }
   return null;
}

/**
 * Build a best-effort Safari deep link (iOS only), or null off iOS (Safari doesn't exist there).
 * `x-safari-` is undocumented and NOT honored inside every webview, so callers MUST pair this
 * with a copy-link fallback and manual "tap ••• → Open in Browser" instructions.
 */
export function buildSafariUrl(url: string, info?: InAppBrowserInfo): string | null {
   const detected = info ?? detectInAppBrowser();
   if (detected.os !== 'ios') return null;
   return `x-safari-${url}`;
}

/** Attempt to open `url` in Chrome. Returns true when a hand-off was attempted. */
export function openInChrome(url: string, info?: InAppBrowserInfo): boolean {
   if (typeof window === 'undefined') return false;
   const target = buildChromeUrl(url, info);
   if (!target) return false;
   try {
      window.location.href = target;
      return true;
   } catch {
      return false;
   }
}

/**
 * Call `onStillHere` if the page is still on screen `delayMs` after a hand-off attempt, i.e. the
 * other browser never opened. Facebook's Android in-app browser silently ignores our `intent://`
 * link: in Sept–Oct 2026, 11 of 30 Android Facebook visitors tapped "Open in Chrome" and only
 * 1 ever reached a real browser. When the hand-off works the page is hidden (or blurred) almost
 * immediately, so "still visible after 1.5s" means it failed. Returns a cleanup function.
 */
export function watchForFailedHandOff(onStillHere: () => void, delayMs = 1500): () => void {
   if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
   let left = false;
   const markLeft = () => {
      left = true;
   };
   const onVisibility = () => {
      if (document.visibilityState === 'hidden') left = true;
   };
   const cleanup = () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', markLeft);
      window.removeEventListener('blur', markLeft);
   };
   document.addEventListener('visibilitychange', onVisibility);
   window.addEventListener('pagehide', markLeft);
   window.addEventListener('blur', markLeft);
   const timer = window.setTimeout(() => {
      cleanup();
      if (!left && document.visibilityState === 'visible') onStillHere();
   }, delayMs);
   return cleanup;
}

/** Event the app listens for to show "how to open it in Safari" (SafariHelpSheet). Detail: { url, copied }. */
export const SAFARI_HELP_EVENT = 'moodeng:safari-help';

/**
 * Attempt to open `url` in Safari (iOS best-effort). Returns true when a hand-off was attempted.
 * Inside Facebook's / Messenger's / Instagram's iPhone browser the x-safari link is dropped (it did
 * nothing for Emma, 2026-10-17), so there it copies the link (call it straight from the tap) and asks
 * the app to show the ⋯ → "Open in external browser" steps instead. Returns false then.
 */
export function openInSafari(url: string, info?: InAppBrowserInfo): boolean {
   if (typeof window === 'undefined') return false;
   const detected = info ?? detectInAppBrowser();
   if (detected.os === 'ios' && detected.isInApp && ['Facebook', 'Messenger', 'Instagram'].includes(detected.appName ?? '')) {
      void copyTextFromTap(url).then((result) => {
         window.dispatchEvent(new CustomEvent(SAFARI_HELP_EVENT, { detail: { url, copied: result.ok } }));
      });
      return false;
   }
   const target = buildSafariUrl(url, detected);
   if (!target) return false;
   try {
      window.location.href = target;
      return true;
   } catch {
      return false;
   }
}

/**
 * True when we're in a *named* social/messaging in-app browser — Facebook, Instagram, Messenger,
 * LINE, TikTok, X, Snapchat, KakaoTalk — all of which dead-end Base Account's popup + passkey
 * handshake. Excludes the generic, unnamed Android WebView (appName null), which is too broad to
 * gate a payment on.
 */
export function isNamedInAppBrowser(info: InAppBrowserInfo): boolean {
   return info.isInApp && info.appName !== null;
}

/**
 * True where a link like `gcash://` can't be trusted to open the app, so people are told to open it themselves.
 * - Android in-app browsers (Messenger, Facebook, any "; wv" WebView) swap our page for "Web page not available,
 *   ERR_UNKNOWN_URL_SCHEME" (a borrower on the repay guide, 2026-12-17).
 * - iPhone ones can ignore the tap: one borrower tapped Open PDAX three times and nothing happened (2026-11-08).
 * Normal browsers keep the link.
 */
export function appLinksUnreliable(info: InAppBrowserInfo): boolean {
   return info.isInApp;
}

/**
 * The exact rule for swapping the /repay form for the in-app escape hatch: a Base-Account
 * borrower inside a named social in-app browser (Facebook, Instagram, Messenger, …), and not in
 * preview/demo. Pure and unit-tested so the gate can't silently drift. Embedded (Openfort) wallets
 * work inside the webview and are never gated.
 */
export function shouldBlockRepayForInAppBrowser(params: {
   info: InAppBrowserInfo;
   isBaseWallet: boolean;
   isPreview?: boolean;
}): boolean {
   if (params.isPreview) return false;
   return params.isBaseWallet && isNamedInAppBrowser(params.info);
}
