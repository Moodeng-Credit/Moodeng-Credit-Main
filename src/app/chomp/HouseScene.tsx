// Moodeng's House on the page: the room behind the cards (houseArt.ts) and Moo-Guard (guardArt.ts).
// Where nothing can be drawn (no canvas) the page keeps its old pictures (housePixels in guardArt.ts).
import { type RefObject, useEffect, useRef, useState } from 'react';

import { GUARD_FRAMES, GUARD_H, GUARD_W, guardFrame, guardStrip } from '@/app/chomp/guardArt';
import { createRoom, type Room, ROOM_UNIT } from '@/app/chomp/houseArt';

const FPS = 8;
const isCalm = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The room: it scrolls with the cards and its floor runs on to the end of them, however many there are. */
export function HouseScene({ guard }: { guard: RefObject<HTMLDivElement | null> }) {
   const ref = useRef<HTMLCanvasElement | null>(null);
   useEffect(() => {
      const cv = ref.current;
      const box = cv?.parentElement;
      const feet = guard.current;
      const cards = feet?.parentElement;
      const c = cv?.getContext('2d');
      if (!cv || !c || !box || !feet || !cards) return undefined;
      const calm = isCalm();
      let room: Room | null = null;
      let was = '';
      let floor = 0;
      let forWidth = 0;
      const build = () => {
         const w = Math.ceil(box.clientWidth / ROOM_UNIT);
         const view = Math.ceil(box.clientHeight / ROOM_UNIT);
         const end = cards.offsetTop + cards.offsetHeight + parseFloat(getComputedStyle(box).paddingBottom || '0');
         const h = Math.max(view, Math.floor(end / ROOM_UNIT));
         // the floor is set once: a longer sentence must not move the whole room
         if (forWidth !== w) floor = Math.round((feet.offsetTop + feet.offsetHeight) / ROOM_UNIT) - 14;
         forWidth = w;
         const key = `${w}/${h}/${view}/${floor}`;
         if (key === was || !w || !view) return;
         was = key;
         cv.width = w;
         cv.height = h;
         cv.style.width = `${w * ROOM_UNIT}px`;
         cv.style.height = `${h * ROOM_UNIT}px`;
         c.imageSmoothingEnabled = false;
         room = createRoom(w, h, floor, view);
         room?.draw(c, calm ? 0 : performance.now() / 1000, calm);
      };
      build();
      const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(build) : null;
      ro?.observe(box);
      ro?.observe(cards);
      const t = calm
         ? 0
         : window.setInterval(() => {
              if (!document.hidden) room?.draw(c, performance.now() / 1000, false);
           }, 1000 / FPS);
      return () => {
         ro?.disconnect();
         window.clearInterval(t);
      };
   }, [guard]);
   return (
      <canvas
         aria-hidden="true"
         className="pointer-events-none absolute left-0 top-0 max-w-none"
         ref={ref}
         style={{ imageRendering: 'pixelated', zIndex: -1 }}
      />
   );
}

/** Moo-Guard: waves while talking, then a thumb up. `plush` = the old pictures, for where nothing can be drawn. */
export function MooGuard({ done, plush }: { done: boolean; plush: { wave: string; thumbs: string; fallback: string } }) {
   const strip = guardStrip();
   const [n, setN] = useState(0);
   const calm = strip !== null && isCalm();
   useEffect(() => {
      if (!strip) return undefined;
      if (isCalm()) {
         setN(done ? 8 : 0);
         return undefined;
      }
      let beat = 0;
      setN(guardFrame(done, 0));
      const t = window.setInterval(() => {
         if (!document.hidden) setN(guardFrame(done, ++beat));
      }, 100);
      return () => window.clearInterval(t);
   }, [done, strip]);
   return (
      <img
         alt="Moo-Guard, the robot guardian of Moodeng's House"
         className="h-[min(150px,18dvh)] w-auto drop-shadow-[0_10px_12px_rgba(60,40,90,0.3)]"
         draggable={false}
         onError={(e) => {
            // Still couldn't load: show plain Moodeng rather than a broken image.
            const img = e.currentTarget;
            if (!img.src.endsWith(plush.fallback)) img.src = plush.fallback;
         }}
         src={strip ?? (done ? plush.thumbs : plush.wave)}
         style={{
            animation: done || calm ? 'none' : 'guardBob 600ms ease-in-out infinite',
            ...(strip
               ? {
                    aspectRatio: `${GUARD_W} / ${GUARD_H}`,
                    imageRendering: 'pixelated',
                    objectFit: 'cover',
                    objectPosition: `${(n / (GUARD_FRAMES - 1)) * 100}% 0`
                 }
               : {})
         }}
      />
   );
}
