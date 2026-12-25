import { type CSSProperties, useEffect, useRef } from 'react';

import { type Frame, put } from '@/games/pixel/grid';

// A code-drawn character standing in ordinary HTML (cards, stalls, podiums): one small canvas in art pixels,
// stretched with hard edges. It only repaints when the picture changes, stops while the tab is hidden, and holds
// its first picture when motion is turned off.

const REDUCED = '(prefers-reduced-motion: reduce)';

export function PixelActor(props: {
   /** The picture for this many seconds into the clip. Must keep one size, as every clip in pixel/chars does. */
   at: (seconds: number) => Frame;
   /** Changes when the clip changes: starts it from the beginning. */
   clip: string;
   /** How often to look for a new picture. */
   fps?: number;
   flip?: boolean;
   className?: string;
   style?: CSSProperties;
   /** What a screen reader says. Leave out for decoration. */
   label?: string;
}) {
   const { at, clip, fps = 10, flip = false, className, style, label } = props;
   const ref = useRef<HTMLCanvasElement | null>(null);
   const atRef = useRef(at);
   atRef.current = at;

   useEffect(() => {
      const cv = ref.current;
      const c = cv?.getContext('2d');
      if (!cv || !c) return undefined;
      let last: Frame | null = null;
      const paint = (seconds: number) => {
         const f = atRef.current(seconds);
         if (f === last) return;
         last = f;
         if (cv.width !== f.w || cv.height !== f.h) {
            cv.width = f.w;
            cv.height = f.h;
         } else c.clearRect(0, 0, f.w, f.h);
         put(c, f, flip ? f.w - f.ax : f.ax, f.ay, flip);
      };
      paint(0);
      if (window.matchMedia?.(REDUCED).matches) return undefined;
      const from = performance.now();
      const t = window.setInterval(() => {
         if (!document.hidden) paint((performance.now() - from) / 1000);
      }, 1000 / fps);
      return () => window.clearInterval(t);
   }, [clip, flip, fps]);

   return (
      <canvas
         aria-hidden={label ? undefined : true}
         aria-label={label}
         className={className}
         ref={ref}
         role={label ? 'img' : undefined}
         style={{ imageRendering: 'pixelated', ...style }}
      />
   );
}
