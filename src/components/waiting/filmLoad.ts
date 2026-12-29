import { useEffect, useState } from 'react';

import type { FilmScene } from '@/components/waiting/filmTimeline';

const wantsStill = () =>
   typeof window !== 'undefined' &&
   typeof window.matchMedia === 'function' &&
   window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** People who turned motion off get one still picture. */
export function useFilmStill(): boolean {
   const [still, setStill] = useState(wantsStill);
   useEffect(() => {
      if (typeof window.matchMedia !== 'function') return;
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setStill(query.matches);
      query.addEventListener?.('change', update);
      return () => query.removeEventListener?.('change', update);
   }, []);
   return still;
}

/**
 * Fetches the sheets a little before they are needed (for example when the Send button shows), so
 * the film starts at once. Nothing is fetched on the first page load, and nothing with motion off.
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
