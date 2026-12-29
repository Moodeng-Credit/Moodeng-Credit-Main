import { trackPaymentStep } from '@/lib/analytics/paymentSteps';

const RELOAD_FLAG_KEY = 'moodeng_stale_chunk_reload';

export const isStaleChunkError = (message: unknown): boolean => {
   if (typeof message !== 'string') return false;
   return /dynamically imported module|is not a valid javascript mime type|importing a module script failed/i.test(message);
};

/**
 * Reloads the page at most once per tab session. A broken deploy that fails on
 * every load will only trigger this once — the second failure is left alone
 * (shown as a normal error/toast) instead of looping.
 */
export const reloadOnceForStaleChunk = () => {
   const alreadyReloaded = Boolean(window.sessionStorage.getItem(RELOAD_FLAG_KEY));
   // Logged so a payment that "just stopped" can be told apart from one that failed.
   trackPaymentStep('stale_build_reload', { skipped: alreadyReloaded });
   if (alreadyReloaded) return;
   window.sessionStorage.setItem(RELOAD_FLAG_KEY, '1');
   window.location.reload();
};

const BUILD_RELOAD_KEY = 'moodeng_new_build_reload';
const ENTRY_FILE = /<script\b[^>]*\bsrc="(\/assets\/[^"]+\.js)"/;

/** The app's main file as one page of HTML names it, or null. A new build always has a new name. */
export const entryFileOf = (html: string): string | null => ENTRY_FILE.exec(html)?.[1] ?? null;

/** The main file this page runs, or null (not a built page). */
export const runningBuild = (): string | null =>
   document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute('src') ?? null;

/**
 * A page's file would not load. Two reasons look the same to the browser: the site was updated and the old file
 * is gone, or the phone lost signal. Only the first is fixed by a reload (the second would swap our page for the
 * browser's "no internet" screen), so ask the server which build is live. At most one reload per new build.
 * `stillFine` is asked right before the reload: false = not now.
 */
export const reloadIfNewBuild = async (stillFine: () => boolean = () => true): Promise<boolean> => {
   const running = runningBuild();
   if (!running) return false;
   try {
      const response = await fetch('/index.html', { cache: 'no-store' });
      const live = response.ok ? entryFileOf(await response.text()) : null;
      if (!live || live === running || window.sessionStorage.getItem(BUILD_RELOAD_KEY) === live) return false;
      if (!stillFine()) return false;
      window.sessionStorage.setItem(BUILD_RELOAD_KEY, live);
   } catch {
      return false; // no signal, or no storage to count reloads in: leave it to the button
   }
   trackPaymentStep('stale_build_reload', { page: true });
   window.location.reload();
   return true;
};

// A person can open a page in the very second a new version goes live: the old files are gone, and for a moment the new
// ones do not come either. One reload was not enough then (2026-12-24: the page stayed shut for at least 20 seconds, eight
// presses on "Try again"). So we keep opening it for them, for about a minute, each time a little later.
const RETRIES_KEY = 'moodeng_page_retries';
export const RETRY_WAITS_MS = [1000, 2000, 4000, 7000, 10_000, 15_000, 15_000];
const RETRIES_FORGOTTEN_AFTER_MS = 5 * 60_000;
const ASK_AGAIN_MS = 3000;
const ASK_GIVES_UP_MS = 8000;
const FRESH_MARK = /([?&])fresh=[a-z0-9]+(&|$)/;

/** The address without our `fresh` mark. */
export const withoutFreshMark = (address: string): string => {
   const [beforeHash, ...hash] = address.split('#');
   const clean = beforeHash.replace(FRESH_MARK, (_, start: string, end: string) => (end ? start : ''));
   return [clean, ...hash].join('#');
};

/** Loads this page again from the server. The mark makes it a new address, so a browser that kept the old page cannot
 *  show that one again; setupStaleChunkReload takes it off. What the router remembers with the page stays. */
export const reloadFresh = () => {
   const { pathname, search, hash } = window.location;
   const address = withoutFreshMark(`${pathname}${search}`);
   const mark = `${address.includes('?') ? '&' : '?'}fresh=${Date.now().toString(36)}`;
   window.history.replaceState(window.history.state, '', `${address}${mark}${hash}`);
   window.location.reload();
};

/** How many times in a row this tab was opened again. No storage to count in = as if all were used up. */
const retriesSoFar = (): number => {
   try {
      const saved = JSON.parse(window.sessionStorage.getItem(RETRIES_KEY) ?? 'null') as { count: number; at: number } | null;
      return saved && Date.now() - saved.at < RETRIES_FORGOTTEN_AFTER_MS ? saved.count : 0;
   } catch {
      return RETRY_WAITS_MS.length;
   }
};

/** The main file of the version that is live now, or null when the server cannot be reached. */
const askLiveBuild = async (): Promise<string | null> => {
   const stop = new AbortController();
   const timer = setTimeout(() => stop.abort(), ASK_GIVES_UP_MS);
   try {
      const response = await fetch('/index.html', { cache: 'no-store', signal: stop.signal });
      return response.ok ? entryFileOf(await response.text()) : null;
   } catch {
      return null;
   } finally {
      clearTimeout(timer);
   }
};

export type PageRetryState = 'trying' | 'offline' | 'gave_up';

/**
 * Keeps opening a page whose file would not load. No signal: says so and waits for it (a reload would swap our page for
 * the browser's own error). Returns how to stop, for when they go to another page.
 */
export const keepOpeningPage = (tell: (state: PageRetryState) => void, reload: () => void = reloadFresh): (() => void) => {
   let stopped = false;
   const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
   const run = async () => {
      const running = runningBuild();
      const count = retriesSoFar();
      // An article shows its ready-made text meanwhile (scripts/prerender-seo.mjs): never pull it away from a reader.
      if (!running || count >= RETRY_WAITS_MS.length || document.getElementById('static-page')) {
         if (running) trackPaymentStep('page_would_not_open', { attempts: count, running });
         tell('gave_up');
         return;
      }
      let waited = false;
      while (!stopped) {
         const live = await askLiveBuild();
         if (stopped) return;
         if (!live) {
            tell('offline');
            await pause(ASK_AGAIN_MS);
         } else if (!waited) {
            tell('trying');
            await pause(RETRY_WAITS_MS[count]);
            waited = true;
         } else {
            try {
               window.sessionStorage.setItem(RETRIES_KEY, JSON.stringify({ count: count + 1, at: Date.now() }));
            } catch {
               tell('gave_up');
               return;
            }
            trackPaymentStep('stale_build_reload', { page: true, attempt: count + 1, running, live });
            reload();
            return;
         }
      }
   };
   void run();
   return () => {
      stopped = true;
   };
};

let pageLoads = 0;
/** Marks a page's file as on its way. lazyPage.tsx handles its failure, so the reload below stays out of it. */
export const trackPageLoad = async <T>(load: () => Promise<T>): Promise<T> => {
   pageLoads += 1;
   try {
      return await load();
   } finally {
      pageLoads -= 1;
   }
};

/**
 * After a new deploy, a browser tab open on the old build can request a JS chunk whose
 * hash no longer exists. The server falls back to index.html, the browser gets
 * `text/html` where it expected JS, and the import throws. Reload once to pick up the
 * current build instead of leaving the user on a broken page.
 */
export function setupStaleChunkReload() {
   if (typeof window === 'undefined') return;

   // Before the router and the analytics read the address.
   if (FRESH_MARK.test(window.location.search)) {
      const { pathname, search, hash } = window.location;
      window.history.replaceState(window.history.state, '', withoutFreshMark(`${pathname}${search}`) + hash);
   }

   window.addEventListener('vite:preloadError', () => {
      if (pageLoads === 0) reloadOnceForStaleChunk();
   });

   window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason as { message?: unknown } | string | undefined;
      const message = typeof reason === 'string' ? reason : reason?.message;
      if (isStaleChunkError(message)) reloadOnceForStaleChunk();
   });

   window.addEventListener('error', (event) => {
      if (isStaleChunkError(event.message)) reloadOnceForStaleChunk();
   });
}
