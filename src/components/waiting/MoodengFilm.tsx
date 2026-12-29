import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';

import { FILM_HIPPO_HEIGHT } from '@/components/waiting/films';
import { filmTimeline } from '@/components/waiting/filmTimeline';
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
 * Plays one film scene. The box has its final size from the first paint (nothing jumps), shows the
 * first frame at once, and switches to the moving sheet when it has loaded.
 *
 * `size` is the height of the standing hippo on screen in CSS pixels; every scene uses the same
 * scale, so the hippo keeps its size when one scene follows another. The feet are at the bottom
 * middle of the box.
 */
export function MoodengFilm({
   scene,
   size = 170,
   onEnd,
   className = ''
}: {
   scene: FilmScene;
   size?: number;
   /** Called when a film that plays once has reached its last frame. Never called for a loop. */
   onEnd?: () => void;
   className?: string;
}) {
   const still = useFilmStill();
   const timeline = useMemo(() => filmTimeline(scene), [scene]);
   const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
   const playing = !still && loadedSrc === scene.src;
   const scale = size / (scene.unit ?? FILM_HIPPO_HEIGHT);
   const box: CSSProperties = { width: Math.round(scene.w * scale), height: Math.round(scene.h * scale) };

   return (
      <span
         aria-hidden="true"
         className={`relative block shrink-0 select-none overflow-hidden ${className}`}
         data-film={scene.name}
         data-film-state={still ? 'still' : playing ? 'playing' : 'loading'}
         style={box}
      >
         {playing ? null : (
            <img alt="" className="absolute inset-0 h-full w-full" draggable={false} src={still ? scene.still : scene.first} />
         )}
         {still ? null : (
            <>
               <style>{timeline.css}</style>
               <img
                  alt=""
                  className="absolute left-0 top-0 max-w-none"
                  draggable={false}
                  key={scene.name}
                  onAnimationEnd={scene.loop ? undefined : onEnd}
                  onLoad={() => setLoadedSrc(scene.src)}
                  src={scene.src}
                  style={{
                     width: `${scene.cols * 100}%`,
                     height: `${scene.rows * 100}%`,
                     opacity: playing ? 1 : 0,
                     willChange: 'transform',
                     animation: playing
                        ? `${timeline.name} ${timeline.totalMs}ms step-end ${scene.loop ? 'infinite' : '1 forwards'}`
                        : undefined
                  }}
               />
            </>
         )}
      </span>
   );
}
