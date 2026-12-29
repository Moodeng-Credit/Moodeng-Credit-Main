import type { ReactNode } from 'react';

import { filmTimeline } from '@/components/waiting/filmTimeline';
import type { FilmScene } from '@/components/waiting/filmTimeline';

/**
 * A few soft gold sparkles around a film's calm end loop, so the happy picture keeps a little life
 * after the jump. They start when the film has played (never before) and only fade and grow
 * (opacity and transform). With motion off they do not show: the still picture has its own.
 */

// left and top in percent of the film's box, size in pixels, start in seconds after the film
const SPARKLES: readonly (readonly [left: number, top: number, size: number, start: number])[] = [
   [9, 36, 21, 0],
   [83, 44, 17, 0.9],
   [72, 23, 14, 1.7]
];

export function FilmSparkles({ scene, children }: { scene: FilmScene; children: ReactNode }) {
   const afterMs = filmTimeline(scene).totalMs;
   return (
      <span className="relative block">
         {children}
         {SPARKLES.map(([left, top, size, start]) => (
            <span
               aria-hidden="true"
               className="moodeng-sparkle pointer-events-none absolute bg-[#f5b921]"
               key={`${left}-${top}`}
               style={{
                  left: `${left}%`,
                  top: `${top}%`,
                  width: size,
                  height: size,
                  animationDelay: `${afterMs + start * 1000}ms`,
                  // a four-point star
                  clipPath: 'polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%)'
               }}
            />
         ))}
      </span>
   );
}
