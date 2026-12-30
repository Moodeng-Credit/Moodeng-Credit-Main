import { useEffect, useState } from 'react';

import { useFilmStill } from '@/components/waiting/filmLoad';
import { LOAD_FILM_MS, LOAD_FILMS, type LoadFilmName } from '@/components/waiting/loadFilms';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';

// Nothing to see for the first 150 ms, so a load that is over at once does not flash a picture. Motion off: simply there.
const FADE = `@keyframes load-film-in { from { opacity: 0; } }
@media (prefers-reduced-motion: no-preference) { .load-film-in { animation: load-film-in 150ms cubic-bezier(0.16, 1, 0.3, 1) 150ms backwards; } }`;

/**
 * A short wait for a list or a page (George, 2026-12-30): Moodeng does the thing the screen is doing, in place of a bare
 * turning ring. `label` is what a screen reader hears. `size` is the height of the picture on screen, in CSS pixels; the box
 * has its final size from the first paint, and the first picture stays until the film moves, so nothing blinks or jumps.
 */
export default function LoadFilm({
   film,
   label,
   size = 104,
   className = ''
}: {
   film: LoadFilmName;
   label: string;
   size?: number;
   className?: string;
}) {
   const scene = LOAD_FILMS[film];
   const still = useFilmStill();
   const [long, setLong] = useState(false);
   const [moving, setMoving] = useState(false);
   useEffect(() => {
      const timer = window.setTimeout(() => setLong(true), LOAD_FILM_MS);
      return () => window.clearTimeout(timer);
   }, []);
   const plays = long && !still;
   return (
      <span
         aria-label={label}
         className={`relative block shrink-0 select-none overflow-hidden ${className}`}
         data-load-film={film}
         role="status"
         style={{ width: Math.round((scene.w * size) / scene.h), height: size }}
      >
         <span aria-hidden="true" className="load-film-in absolute inset-0 block">
            <style>{FADE}</style>
            {plays && moving ? null : (
               <img alt="" className="absolute inset-0 h-full w-full" draggable={false} src={still ? scene.still : scene.first} />
            )}
            {plays ? (
               <span className={`absolute inset-0 block ${moving ? '' : 'opacity-0'}`}>
                  <MoodengFilm onCycle={moving ? undefined : () => setMoving(true)} scene={scene} size={size} />
               </span>
            ) : null}
         </span>
      </span>
   );
}
