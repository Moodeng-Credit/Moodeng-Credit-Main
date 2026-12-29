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
