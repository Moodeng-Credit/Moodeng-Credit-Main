import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { useFilmStill } from '@/components/waiting/filmLoad';
import { FILM_HIPPO_HEIGHT } from '@/components/waiting/films';
import { filmAnimation, filmTimeline } from '@/components/waiting/filmTimeline';
import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * Plays one film scene. The box has its final size from the first paint (nothing jumps), shows the
 * first frame at once, and switches to the moving sheet when it has loaded.
 *
 * `size` is the height of the standing hippo on screen in CSS pixels; every scene uses the same
 * scale, so the hippo keeps its size when one scene follows another. The feet are at the bottom
 * middle of the box. (For the coin, `size` is the height of the coin.)
 */
export function MoodengFilm({
   scene,
   size = 170,
   play = true,
   onStart,
   onEnd,
   className = ''
}: {
   scene: FilmScene;
   size?: number;
   /** false: the first frame waits (for the words beside it, for example). */
   play?: boolean;
   /** Called when the film really starts to move. Never called with motion off. */
   onStart?: () => void;
   /** Called when a film that plays once has reached its last frame. Never called for a loop. */
   onEnd?: () => void;
   className?: string;
}) {
   const still = useFilmStill();
   const timeline = useMemo(() => filmTimeline(scene), [scene]);
   const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
   const playing = play && !still && loadedSrc === scene.src;
   const onStartRef = useRef(onStart);
   useEffect(() => {
      onStartRef.current = onStart;
   });
   useEffect(() => {
      if (playing) onStartRef.current?.();
   }, [playing]);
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
                  onAnimationEnd={scene.loop ? undefined : (event) => event.animationName === timeline.name && onEnd?.()}
                  onLoad={() => setLoadedSrc(scene.src)}
                  src={scene.src}
                  style={{
                     width: `${scene.cols * 100}%`,
                     height: `${scene.rows * 100}%`,
                     opacity: playing ? 1 : 0,
                     willChange: 'transform',
                     animation: playing ? filmAnimation(timeline, scene.loop) : undefined
                  }}
               />
            </>
         )}
      </span>
   );
}
