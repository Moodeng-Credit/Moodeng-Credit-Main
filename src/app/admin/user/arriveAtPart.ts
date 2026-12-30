import { useEffect } from 'react';

/** How long the page may still grow above the part we went to. */
const SETTLE_MS = 3000;

/**
 * A link from another page can point at one part of a person's page ("#loans"). The page is filled in after it
 * opens, so the browser finds nothing to jump to: go there once the page is drawn, and stay there while the boxes
 * above are still growing. The first scroll, tap or key of the reader ends it.
 */
export function useArriveAtPart(ready: boolean): void {
   useEffect(() => {
      if (!ready) return;
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      if (!target || typeof target.scrollIntoView !== 'function') return;
      const go = () => target.scrollIntoView({ block: 'start' });
      go();
      const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(go);
      watch?.observe(document.body);
      const stop = () => {
         watch?.disconnect();
         window.clearTimeout(timer);
         for (const kind of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) window.removeEventListener(kind, stop);
      };
      const timer = window.setTimeout(stop, SETTLE_MS);
      for (const kind of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) window.addEventListener(kind, stop, { passive: true });
      return stop;
   }, [ready]);
}
