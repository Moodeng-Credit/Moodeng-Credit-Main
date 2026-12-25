// The place round the lagoon, on the page: one canvas behind everything (shoreArt.ts draws it). It lines its art
// pixels up with the lagoon's own, so sky, beach, grass and lagoon read as one picture. It never takes a touch, moves
// at a slow frame rate, rests while it cannot be seen, and stands still when motion is turned off.
import { type RefObject, useEffect, useRef } from 'react';

import { dayOf } from '@/app/chomp/lagoon';
import { AH, AW, T } from '@/app/chomp/lagoonArt';
import { createShore, type Shore as Picture } from '@/app/chomp/shoreArt';
import { COLS } from '@/lib/sharkChomp';

const FPS = 8;
const REDUCED = '(prefers-reduced-motion: reduce)';

export function Shore(props: {
   /** The level: its hour is the picture's hour. */
   wave: number;
   /** One lagoon tile in screen units. */
   tile: number;
   /** The lagoon's canvas: where it lies on the screen. */
   lagoon: RefObject<HTMLCanvasElement | null>;
   /** Covered by the house, or the tab is hidden: nothing to move. */
   resting: boolean;
}) {
   const { wave, tile, lagoon, resting } = props;
   const ref = useRef<HTMLCanvasElement | null>(null);
   const picture = useRef<Picture | null>(null);
   const day = dayOf(wave);

   const rests = useRef(resting);
   rests.current = resting;
   /** A picture still to be painted, put off because nobody can see it yet. */
   const later = useRef<(() => void) | null>(null);

   useEffect(() => {
      const cv = ref.current;
      const page = cv?.parentElement;
      const board = lagoon.current;
      const c = cv?.getContext('2d');
      if (!cv || !c || !page || !board) return undefined;
      const calm = window.matchMedia?.(REDUCED).matches ?? false;
      let was = '';
      const build = () => {
         const p = page.getBoundingClientRect();
         const b = board.getBoundingClientRect();
         // the lagoon has not taken its size yet: this runs again when it has
         if (!p.width || Math.abs(b.width - tile * COLS) > 1) return;
         const unit = tile / T;
         const left = b.left - p.left;
         const top = b.top - p.top;
         // start on a whole art pixel up and to the left of the screen's corner
         const bx = Math.max(0, Math.ceil(left / unit));
         const by = Math.max(0, Math.ceil(top / unit));
         const w = bx + Math.ceil((p.width - left) / unit);
         const h = by + Math.ceil((p.height - top) / unit);
         const key = `${w}/${h}/${left}/${top}`;
         if (key === was) return;
         was = key;
         cv.width = w;
         cv.height = h;
         cv.style.left = `${left - bx * unit}px`;
         cv.style.top = `${top - by * unit}px`;
         cv.style.width = `${w * unit}px`;
         cv.style.height = `${h * unit}px`;
         c.imageSmoothingEnabled = false;
         picture.current = createShore({ w, h, bx, by, bw: AW, bh: AH }, day, wave);
         picture.current?.whole(c, calm ? 12 : performance.now() / 1000, calm);
      };
      let ro: ResizeObserver | null = null;
      const begin = () => {
         later.current = null;
         build();
         if (typeof ResizeObserver !== 'function') return;
         ro = new ResizeObserver(build);
         ro.observe(page);
         ro.observe(board);
      };
      let wait = 0;
      if (rests.current && picture.current) {
         // the next level's hour, painted under the house once Moo-Guard has walked in
         later.current = begin;
         wait = window.setTimeout(() => later.current?.(), 1600);
      } else begin();
      return () => {
         window.clearTimeout(wait);
         later.current = null;
         ro?.disconnect();
      };
   }, [day, wave, tile, lagoon]);

   useEffect(() => {
      if (resting) return undefined;
      later.current?.();
      const c = ref.current?.getContext('2d');
      if (!c || window.matchMedia?.(REDUCED).matches) return undefined;
      const t = window.setInterval(() => picture.current?.above(c, performance.now() / 1000, false), 1000 / FPS);
      return () => window.clearInterval(t);
   }, [resting]);

   return (
      <canvas
         aria-hidden="true"
         className="pointer-events-none absolute left-0 top-0 max-w-none"
         ref={ref}
         style={{ imageRendering: 'pixelated', zIndex: -1 }}
      />
   );
}
