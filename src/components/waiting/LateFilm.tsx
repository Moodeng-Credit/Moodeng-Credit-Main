import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

import { useFilmStill } from '@/components/waiting/filmLoad';
import type { FilmScene } from '@/components/waiting/filmTimeline';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';

/** How long after the page has loaded the sheet is asked for. */
export const LATE_FILM_MS = 600;

/** True a moment after the window has finished loading (or after that same moment, when it had already). */
function useAfterLoad(): boolean {
   const [ready, setReady] = useState(false);
   useEffect(() => {
      let timer: number | undefined;
      const start = () => {
         timer = window.setTimeout(() => setReady(true), LATE_FILM_MS);
      };
      if (document.readyState === 'complete') start();
      else window.addEventListener('load', start, { once: true });
      return () => {
         window.removeEventListener('load', start);
         window.clearTimeout(timer);
      };
   }, []);
   return ready;
}

/**
 * A film on a screen people open first: one small picture at once, and the sheet only after the app itself has loaded, so
 * the film never takes the line from it. The picture stays until the film moves, so nothing blinks or jumps.
 */
export default function LateFilm({
   scene,
   box,
   className = ''
}: {
   scene: FilmScene;
   box: Pick<CSSProperties, 'width' | 'height' | 'maxWidth' | 'maxHeight'>;
   className?: string;
}) {
   const still = useFilmStill();
   const late = useAfterLoad();
   const [moving, setMoving] = useState(false);
   const film = late && !still;
   return (
      <span
         aria-hidden="true"
         className={`relative block shrink-0 select-none overflow-hidden ${className}`}
         style={{ ...box, aspectRatio: `${scene.w} / ${scene.h}` }}
      >
         {film && moving ? null : (
            <img alt="" className="absolute inset-0 h-full w-full" draggable={false} src={still ? scene.still : scene.first} />
         )}
         {film ? (
            <span className={`absolute inset-0 block ${moving ? '' : 'opacity-0'}`}>
               <MoodengFilm box={{ width: '100%' }} onCycle={moving ? undefined : () => setMoving(true)} scene={scene} />
            </span>
         ) : null}
      </span>
   );
}
