import { StrictMode } from 'react';

import '@fortawesome/fontawesome-free/css/all.min.css';
import '@rainbow-me/rainbowkit/styles.css';
import type { CaptureResult as PostHogEvent, CapturedNetworkRequest } from 'posthog-js';
import { PostHogProvider } from 'posthog-js/react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import { Providers } from '@/components/providers';

import { LocalizationProvider } from '@/i18n';
import { initClarity } from '@/lib/analytics/clarity';
import { isHealthAnswerUrl, isPayAnswerUrl, isVideoAnswerUrl, maskReplayInput } from '@/lib/analytics/replayMasking';
import { setupStaleChunkReload } from '@/lib/staleChunkReload';
import { stashTelegramCallback } from '@/lib/telegramCallbackStash';
import { applyThemeMode, getStoredThemeMode } from '@/lib/themeMode';

import App from './App.tsx';
import './globals.css';
import { captureFirstTouch } from '@/lib/attribution';
import { hasStoredSession, resolveFbCodeAddress } from '@/lib/inAppHandoff';
import { capturePreScreeningToken, capturePrescreenPathFlag } from '@/lib/preScreening';

// Telegram sign-in data out of the URL before Clarity / PostHog can record it (telegramCallbackStash.ts).
stashTelegramCallback();
applyThemeMode(getStoredThemeMode());
setupStaleChunkReload();
initClarity();

// iOS Safari only evaluates `:active` CSS (our tap-feedback states) on elements
// once some touch listener exists in the document — otherwise every button feels
// unresponsive with no visual press state. A no-op listener is the standard fix.
document.addEventListener('touchstart', () => {}, { passive: true });

const posthogKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY;
const posthogHost = import.meta.env.VITE_PUBLIC_POSTHOG_HOST;
// Require a real PostHog project key (`phc_…`). Guards against the case where the
// build injects the raw dotenvx `encrypted:…` ciphertext (a truthy but invalid key),
// which would silently initialise PostHog with garbage and drop every event/replay.
const isPosthogEnabled = import.meta.env.PROD && Boolean(posthogKey?.startsWith('phc_'));

// Headers that carry credentials — never let these into a replay.
const SENSITIVE_HEADERS = new Set([
   'authorization',
   'cookie',
   'set-cookie',
   'apikey',
   'x-api-key',
   'x-client-info',
   'x-supabase-auth'
]);

// JSON body keys whose values are secrets/PII — redact wherever they appear.
const SENSITIVE_BODY_KEY = /(password|token|secret|api[-_]?key|refresh_token|access_token|otp|code|private[-_]?key|seed|mnemonic|ssn|email|phone|pay_route)/i;

// URL fragments for endpoints whose bodies are all-credential — drop the body wholesale.
const CREDENTIAL_URL = /\/auth\/v1\/(token|signup|verify|recover|otp|user)|\/functions\/v1\/(withdraw|repay|lend|fund)/i;

const redactHeaders = (headers?: Record<string, string>) => {
   if (!headers) return headers;
   const out: Record<string, string> = {};
   for (const [key, value] of Object.entries(headers)) {
      out[key] = SENSITIVE_HEADERS.has(key.toLowerCase()) ? '[redacted]' : value;
   }
   return out;
};

const redactBody = (body: unknown, url: string): unknown => {
   if (body == null) return body;
   if (CREDENTIAL_URL.test(url) || isHealthAnswerUrl(url) || isVideoAnswerUrl(url) || isPayAnswerUrl(url)) return '[redacted body]';
   if (typeof body !== 'string') return body;
   try {
      const parsed = JSON.parse(body);
      const walk = (node: unknown): unknown => {
         if (Array.isArray(node)) return node.map(walk);
         if (node && typeof node === 'object') {
            const obj: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
               obj[k] = SENSITIVE_BODY_KEY.test(k) ? '[redacted]' : walk(v);
            }
            return obj;
         }
         return node;
      };
      return JSON.stringify(walk(parsed));
   } catch {
      // Not JSON — if it smells like a credential payload, drop it rather than leak it.
      return SENSITIVE_BODY_KEY.test(body) ? '[redacted body]' : body;
   }
};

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
   /dynamically imported module|is not a valid javascript mime type|importing a module script failed/i
];

// A request that died on the network with nothing to point at — Safari's "Load failed", Chrome's
// "Failed to fetch", Firefox's NetworkError — usually the phone switching apps or losing signal
// mid-request. Only dropped when there's no stack; with a stack it's still reported.
const NETWORK_DROP_EXCEPTION = /^(TypeError: )?(Load failed|Failed to fetch|NetworkError when attempting to fetch resource\.?)$/i;

// Frames from browser-extension code (chrome-extension://, moz-extension://, safari-web-extension://).
const EXTENSION_FRAME = /^(chrome|moz|safari(-web)?)-extension:\/\//i;

type ExceptionFrame = { filename?: string | null; abs_path?: string | null };

// An exception whose every frame is extension code was thrown by an extension, not by us.
const isExtensionOnlyStack = (frames?: ExceptionFrame[] | null) =>
   Boolean(frames?.length) && frames!.every((f) => EXTENSION_FRAME.test(f.filename ?? f.abs_path ?? ''));

const isNonActionableException = (value?: string | null, type?: string | null, hasStack?: boolean) => {
   const text = value ?? '';
   if (KNOWN_BENIGN_EXCEPTION_PATTERNS.some((pattern) => pattern.test(text))) return true;
   if (hasStack) return false;
   if (NETWORK_DROP_EXCEPTION.test(text.trim())) return true;
   if (type) return false;
   return /captured as exception with keys/i.test(text) || /^\s*\[?object \w+\]?\s*$/i.test(text);
};

const dropSyntheticExceptions = (event: PostHogEvent | null): PostHogEvent | null => {
   if (!event || event.event !== '$exception') return event;
   const list = (event.properties?.$exception_list ?? []) as Array<{
      type?: string | null;
      value?: string | null;
      stacktrace?: { frames?: ExceptionFrame[] } | null;
   }>;
   if (list.length === 0) return event;
   const everyEntryNoise = list.every(
      (entry) =>
         isExtensionOnlyStack(entry.stacktrace?.frames) ||
         isNonActionableException(entry.value, entry.type, Boolean(entry.stacktrace?.frames?.length))
   );
   return everyEntryNoise ? null : event;
};

const posthogOptions = {
   api_host: posthogHost,
   before_send: dropSyntheticExceptions,
   capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: true
   },
   session_recording: {
      // Set here (not only in PostHog's project settings) because init options take precedence.
      maskAllInputs: false,
      maskInputOptions: { password: true },
      // Typed text is recorded; credentials stay masked (see replayMasking.ts).
      maskInputFn: maskReplayInput,
      recordHeaders: true,
      recordBody: true,
      maskCapturedNetworkRequestFn: (data: CapturedNetworkRequest) => {
         const url = data.name ?? '';
         data.requestHeaders = redactHeaders(data.requestHeaders);
         data.responseHeaders = redactHeaders(data.responseHeaders);
         data.requestBody = redactBody(data.requestBody, url) as CapturedNetworkRequest['requestBody'];
         data.responseBody = redactBody(data.responseBody, url) as CapturedNetworkRequest['responseBody'];
         return data;
      }
   },
   capture_pageview: false,
   capture_pageleave: true,
   // Friction signals for the admin UX-health tiles: rage clicks (rapid repeated
   // clicks on one spot) and dead clicks (clicks on things that don't respond).
   // `autocapture` must stay on for both to fire — it's on by default, but we set
   // it explicitly so nobody accidentally disables the frustration meter.
   autocapture: true,
   rageclick: true,
   capture_dead_clicks: true
} as const;

const appTree = (
   <LocalizationProvider>
      <BrowserRouter>
         <Providers>
            <App />
         </Providers>
      </BrowserRouter>
   </LocalizationProvider>
);

// Opened from Facebook's "⋯ → Open in external browser" while the Messenger card showed its steps
// (?fbcode=): Safari isn't signed in, so go to that code's own page. Before the router reads the address.
const fbCodeAddress = resolveFbCodeAddress(window.location.href, hasStoredSession());
if (fbCodeAddress) window.history.replaceState(window.history.state, '', fbCodeAddress);

// Remember where this visitor came from (?src= tag or referrer) for sign-up attribution.
captureFirstTouch();
// A finished pre-screening (moodeng.app/screen) rides on the sign-up link as ?ps=.
capturePreScreeningToken();
capturePrescreenPathFlag();

createRoot(document.getElementById('root')!).render(
   <StrictMode>
      {isPosthogEnabled ? (
         <PostHogProvider apiKey={posthogKey} options={posthogOptions}>
            {appTree}
         </PostHogProvider>
      ) : (
         appTree
      )}
   </StrictMode>
);
