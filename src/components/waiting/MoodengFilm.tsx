import { useMemo, useState } from 'react';
import type { AnimationEvent, CSSProperties } from 'react';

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
 *
 * `box` instead of `size`: a CSS width or height ('100%', 'min(100%, 228px)'); the film keeps its shape.
 */
export function MoodengFilm({
   scene,
   size = 170,
   box,
   play = true,
   startMs,
   onEnd,
   always = false,
   onCycle,
   className = ''
}: {
   scene: FilmScene;
   size?: number;
   box?: Pick<CSSProperties, 'width' | 'height' | 'maxWidth' | 'maxHeight'>;
   /** false: the first frame waits (for the words beside it, for example). */
   play?: boolean;
   /** A loop starts this far into the film: people who come back don't always see the same beginning. */
   startMs?: number;
   /** Called when a film that plays once has reached its last frame. Never called for a loop. */
   onEnd?: () => void;
   /** Team pages only: plays also when the phone asks for less motion (George 2026-12-29, "Play it anyway"). */
   always?: boolean;
   /** Called each time the film (not its calm tail) starts at its first frame: words can follow the picture. */
   onCycle?: () => void;
   className?: string;
}) {
   const still = useFilmStill() && !always;
   const timeline = useMemo(() => filmTimeline(scene), [scene]);
   const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
   const playing = play && !still && loadedSrc === scene.src;
   const scale = size / (scene.unit ?? FILM_HIPPO_HEIGHT);
   const shape: CSSProperties = box
      ? { ...box, aspectRatio: `${scene.w} / ${scene.h}` }
      : { width: Math.round(scene.w * scale), height: Math.round(scene.h * scale) };
   const cycle = onCycle && ((event: AnimationEvent) => event.animationName === timeline.name && onCycle());

   return (
      <span
         aria-hidden="true"
         className={`relative block shrink-0 select-none overflow-hidden ${className}`}
         data-film={scene.name}
         data-film-state={still ? 'still' : playing ? 'playing' : 'loading'}
         style={shape}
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
                  // Two scenes on one sheet (the wait and its happy end) both play from the picture that is already loaded. Each
                  // scene has its own element: on the same one, Chrome keeps the old pose until the second step of the new film.
                  key={scene.name}
                  decoding="sync"
                  onAnimationEnd={scene.loop ? undefined : (event) => event.animationName === timeline.name && onEnd?.()}
                  onAnimationIteration={cycle}
                  onAnimationStart={cycle}
                  onLoad={() => setLoadedSrc(scene.src)}
                  src={scene.src}
                  style={{
                     width: `${scene.cols * 100}%`,
                     height: `${scene.rows * 100}%`,
                     opacity: playing ? 1 : 0,
                     willChange: 'transform',
                     animation: playing ? filmAnimation(timeline, scene.loop, startMs) : undefined
                  }}
               />
            </>
         )}
      </span>
   );
}
