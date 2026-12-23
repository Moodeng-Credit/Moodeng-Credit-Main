import { useEffect } from 'react';

type Connection = { saveData?: boolean; effectiveType?: string };
type Preloadable = { preload: () => Promise<void> };

const WAIT_MS = 2500;

/** Not on data saver or a 2G line: there the page they're on needs all of it. */
export const canPreload = (connection?: Connection): boolean => !connection?.saveData && !/(^|-)2g$/.test(connection?.effectiveType ?? '');

/**
 * Fetches the files of the pages people usually open next, a moment after this page has settled, so the next tap
 * shows its page at once. One at a time, and never in the way: a file that won't load is simply tried again on tap.
 */
export function usePreloadNextPages(pathname: string, next: Record<string, Preloadable[]>) {
   useEffect(() => {
      const pages = next[pathname];
      if (!pages?.length || !canPreload((navigator as Navigator & { connection?: Connection }).connection)) return;
      let left = false;
      const timer = window.setTimeout(async () => {
         for (const page of pages) {
            if (left) return;
            await page.preload();
         }
      }, WAIT_MS);
      return () => {
         left = true;
         window.clearTimeout(timer);
      };
   }, [pathname, next]);
}
