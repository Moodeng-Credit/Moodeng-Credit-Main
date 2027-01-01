import { trackPaymentStep } from '@/lib/analytics/paymentSteps';

const RELOAD_FLAG_KEY = 'moodeng_stale_chunk_reload';
const RELOAD_AGAIN_MS = 10 * 60_000;

export const isStaleChunkError = (message: unknown): boolean => {
   if (typeof message !== 'string') return false;
   return /dynamically imported module|is not a valid javascript mime type|importing a module script failed/i.test(message);
};

const BROKEN_WORDS: Record<string, [title: string, line: string, button: string]> = {
   en: ['This page needs a fresh start', 'What you typed is kept.', 'Try again'],
   fil: ['Kailangang i-load ulit ang page na ito', 'Naka-save ang mga na-type mo.', 'Subukan ulit'], // FIL: native check
   id: ['Halaman ini perlu dimuat ulang', 'Yang kamu ketik tetap tersimpan.', 'Coba lagi'],
   th: ['ต้องโหลดหน้านี้ใหม่', 'สิ่งที่คุณพิมพ์ไว้ยังอยู่', 'ลองอีกครั้ง'],
   vi: ['Cần tải lại trang này', 'Những gì bạn đã nhập vẫn còn.', 'Thử lại']
};
const BROKEN_ID = 'page-needs-reload';

/**
 * The one reload did not help. Plain page elements, not React: whatever broke may be React's own screen. One button, which
 * reloads once more; nothing is cancelled or sent by it.
 */
export const showBrokenPage = () => {
   if (typeof document === 'undefined' || document.getElementById(BROKEN_ID)) return;
   let locale = 'en';
   try {
      locale = window.localStorage.getItem('md_locale') ?? 'en';
   } catch {
      // Storage blocked: English.
   }
   const [title, line, button] = BROKEN_WORDS[locale] ?? BROKEN_WORDS.en;
   const dark = document.documentElement.classList.contains('dark');
   const box = document.createElement('div');
   box.id = BROKEN_ID;
   box.setAttribute('role', 'alertdialog');
   box.setAttribute('aria-label', title);
   box.setAttribute('data-i18n-skip', '');
   box.style.cssText = `position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;background:${dark ? '#100d17' : '#faf8ff'};color:${dark ? '#f5f0ff' : '#26143f'};font-family:inherit`;
   const picture = document.createElement('img');
   picture.src = '/hippos/loadstory/frame-a.webp';
   picture.alt = '';
   picture.width = 112;
   picture.height = 112;
   picture.style.cssText = 'width:112px;height:112px;object-fit:contain';
   const heading = document.createElement('p');
   heading.textContent = title;
   heading.style.cssText = 'margin:0;max-width:320px;font-size:20px;line-height:25px;font-weight:700';
   const words = document.createElement('p');
   words.textContent = line;
   words.style.cssText = 'margin:0;max-width:320px;font-size:16px;line-height:22px';
   const again = document.createElement('button');
   again.type = 'button';
   again.textContent = button;
   again.style.cssText =
      'margin-top:8px;min-height:52px;min-width:200px;padding:0 28px;border:0;border-radius:16px;background:#6b55f7;color:#fff;font:inherit;font-size:17px;font-weight:700';
   again.addEventListener('click', () => window.location.reload());
   box.append(picture, heading, words, again);
   document.body.append(box);
   again.focus();
};

/**
 * Reloads the page at most once in ten minutes. A broken deploy that fails on
 * every load will only trigger this once: the second failure shows one plain
 * screen with "Try again" (showBrokenPage) instead of looping.
 */
export const reloadOnceForStaleChunk = (from: 'step' | 'page' = 'step') => {
   // A tab can live through two updates: a reload long ago says nothing about this one.
   const alreadyReloaded = Date.now() - Number(window.sessionStorage.getItem(RELOAD_FLAG_KEY) ?? 0) < RELOAD_AGAIN_MS;
   // Logged so a payment that "just stopped" can be told apart from one that failed.
   trackPaymentStep('stale_build_reload', { skipped: alreadyReloaded });
   if (alreadyReloaded) {
      // A step they tapped needs the file: say so. Something in the background (a film, a page fetched early) may be missing
      // while the screen works fine, or the signal dropped: cover it only when this version is really gone.
      if (from === 'step') showBrokenPage();
      else void isOldBuild().then((old) => old && showBrokenPage());
      return;
   }
   window.sessionStorage.setItem(RELOAD_FLAG_KEY, String(Date.now()));
   window.location.reload();
};

const BUILD_RELOAD_KEY = 'moodeng_new_build_reload';
const ENTRY_FILE = /<script\b[^>]*\bsrc="(\/assets\/[^"]+\.js)"/;

/** The app's main file as one page of HTML names it, or null. A new build always has a new name. */
export const entryFileOf = (html: string): string | null => ENTRY_FILE.exec(html)?.[1] ?? null;

/** The main file this page runs, or null (not a built page). */
export const runningBuild = (): string | null =>
   document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute('src') ?? null;

/** True only when the server answered and another version is live. */
const isOldBuild = async (): Promise<boolean> => {
   const running = runningBuild();
   if (!running) return false;
   try {
      const response = await fetch('/index.html', { cache: 'no-store' });
      const live = response.ok ? entryFileOf(await response.text()) : null;
      return Boolean(live && live !== running);
   } catch {
      return false;
   }
};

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
      if (pageLoads === 0) reloadOnceForStaleChunk('page');
   });

   window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason as { message?: unknown } | string | undefined;
      const message = typeof reason === 'string' ? reason : reason?.message;
      if (isStaleChunkError(message)) reloadOnceForStaleChunk('page');
   });

   window.addEventListener('error', (event) => {
      if (isStaleChunkError(event.message)) reloadOnceForStaleChunk('page');
   });
}
