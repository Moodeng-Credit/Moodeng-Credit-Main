import { useEffect, useState } from 'react';

import type { FilmScene } from '@/components/waiting/filmTimeline';

/** What the browser says about the line (Chrome and browsers built on it; Safari has none). TypeScript does not know it. */
type Line = Partial<Pick<EventTarget, 'addEventListener' | 'removeEventListener'>> & { saveData?: boolean; effectiveType?: string };
const lineOf = (): Line | undefined =>
   typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { connection?: Line }).connection;

const motionQuery = () =>
   typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : undefined;

/** One picture instead of a film: motion is off, the phone saves data, or the line is very slow. */
export const wantsStill = (): boolean => {
   const line = lineOf();
   return motionQuery()?.matches === true || line?.saveData === true || line?.effectiveType === 'slow-2g' || line?.effectiveType === '2g';
};

/** People who turned motion off, save data or have a very slow line get one still picture. */
export function useFilmStill(): boolean {
   const [still, setStill] = useState(wantsStill);
   useEffect(() => {
      const query = motionQuery();
      const line = lineOf();
      const update = () => setStill(wantsStill());
      query?.addEventListener?.('change', update);
      line?.addEventListener?.('change', update);
      return () => {
         query?.removeEventListener?.('change', update);
         line?.removeEventListener?.('change', update);
      };
   }, []);
   return still;
}

/**
 * Fetches the sheets a little before they are needed (for example when the Send button shows), so
 * the film starts at once. Nothing is fetched on the first page load, and no sheet where a still picture is shown.
 */
export function preloadFilms(scenes: readonly FilmScene[]): void {
   if (typeof window === 'undefined' || typeof Image === 'undefined') return;
   const still = wantsStill();
   scenes.forEach((scene) => {
      new Image().src = still ? scene.still : scene.first;
      if (!still) new Image().src = scene.src;
   });
}

/**
 * Fetches films a moment after a screen has opened: its own pictures come first, and the films are there before they are
 * needed. `when` false: not now (this screen has no upload, or a send is already running and must have the line for itself).
 */
export function usePreloadFilms(scenes: readonly FilmScene[], when = true, afterMs = 1200): void {
   useEffect(() => {
      if (!when) return undefined;
      const timer = window.setTimeout(() => preloadFilms(scenes), afterMs);
      return () => window.clearTimeout(timer);
   }, [scenes, when, afterMs]);
}
