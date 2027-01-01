import type { CaptureResult } from 'posthog-js';

// PostHog's exception autocapture wraps *anything* thrown or rejected, including bare
// DOM `Event`s (wallet/websocket/resource-load error events) whose only own key is
// `isTrusted`. Those surface as `$exception`s reading "Event captured as exception with
// keys: isTrusted" — pure noise with no stack or type, and they drown out real errors in
// Error Tracking. Drop synthetic non-Error exceptions here while letting genuine ones
// through. See PostHog `before_send` docs.
// Known-benign exceptions we drop regardless of stack/type: external browser-extension
// injected-script rejections we can neither see nor fix, and Supabase's background
// token-refresher throwing when a refresh token is expired/revoked — that's an expected
// session-expiry state that AuthInitializer's SIGNED_OUT handler already cleans up
// (clears auth + redirects), so it's not an actionable app error.
const KNOWN_BENIGN_EXCEPTION_PATTERNS = [
   /Object Not Found Matching Id/i, // browser-extension injected script
   /Invalid Refresh Token: Refresh Token Not Found/i, // Supabase background auto-refresh; handled via SIGNED_OUT
   // Wallet extensions (MetaMask & co.) reject from their own injected provider when they're
   // locked, fighting another wallet over window.ethereum, or dismissed. Nothing in our code
   // to fix, and they fire on ordinary page loads — they were flooding #ui-ux-alerts.
   /Failed to connect to MetaMask/i,
   /MetaMask extension not found/i,
   /Cannot (redefine|set) property:? ethereum/i,
   // A tab still on the previous build asks for a chunk that's gone after a deploy; the server sends
   // index.html instead. staleChunkReload.ts already reloads the page onto the new build, so the
   // report only adds noise to #ui-ux-alerts after every deploy.
   /dynamically imported module|is not a valid javascript mime type|importing a module script failed/i,
   // Facebook's Android browser puts its own scripts in every page; this one talks to an app that has closed the page by then
   // (iabjs://navigation_performance_logger_android). All 26 in December 2026 were there. None of our code calls it.
   /Java object is gone/i
];

// "Script error." with nothing else: the browser hides an error of a script from another address. Ours never read like that: every file of
// ours comes from our own address. In December 2026, 135 of 139 were in Facebook's Android browser (its own scripts, see above), also on pages
// where the Meta pixel and Clarity are not loaded at all (/proof/…, /send/…); the other 4 in the browsers of two phone makers.
const HIDDEN_BY_BROWSER = /^(Error: )?Script error\.?$/i;

// A request that died on the network with nothing to point at — Safari's "Load failed", Chrome's
// "Failed to fetch", Firefox's NetworkError — usually the phone switching apps or losing signal
// mid-request. Only dropped when there's no stack; with a stack it's still reported.
const NETWORK_DROP_EXCEPTION = /^(TypeError: )?(Load failed|Failed to fetch|NetworkError when attempting to fetch resource\.?)$/i;

// Frames from browser-extension code (chrome-extension://, moz-extension://, safari-web-extension://), Facebook's own scripts (iabjs://), and the
// outside scripts we load: the Meta pixel, Clarity, Telegram's button. Each is loaded so that the page goes on without it.
const OUTSIDE_FRAME =
   /^((chrome|moz|safari(-web)?)-extension:\/\/|iabjs:\/\/|https:\/\/(connect\.facebook\.net|([a-z]+\.)?clarity\.ms|(oauth\.)?telegram\.org)\/)/i;

type ExceptionFrame = { filename?: string | null; abs_path?: string | null };

// An exception whose every frame is outside code was not thrown by us.
const isOutsideOnlyStack = (frames?: ExceptionFrame[] | null) =>
   Boolean(frames?.length) && frames!.every((f) => OUTSIDE_FRAME.test(f.filename ?? f.abs_path ?? ''));

const isNonActionableException = (value?: string | null, type?: string | null, hasStack?: boolean) => {
   const text = value ?? '';
   if (KNOWN_BENIGN_EXCEPTION_PATTERNS.some((pattern) => pattern.test(text))) return true;
   if (hasStack) return false;
   if (NETWORK_DROP_EXCEPTION.test(text.trim()) || HIDDEN_BY_BROWSER.test(text.trim())) return true;
   if (type) return false;
   return /captured as exception with keys/i.test(text) || /^\s*\[?object \w+\]?\s*$/i.test(text);
};

/** PostHog `before_send`: an error that is not ours never reaches the list. */
export const dropExceptionsNotOurs = (event: CaptureResult | null): CaptureResult | null => {
   if (!event || event.event !== '$exception') return event;
   const list = (event.properties?.$exception_list ?? []) as Array<{
      type?: string | null;
      value?: string | null;
      stacktrace?: { frames?: ExceptionFrame[] } | null;
   }>;
   if (list.length === 0) return event;
   const everyEntryNoise = list.every(
      (entry) =>
         isOutsideOnlyStack(entry.stacktrace?.frames) ||
         isNonActionableException(entry.value, entry.type, Boolean(entry.stacktrace?.frames?.length))
   );
   return everyEntryNoise ? null : event;
};
