// Bread rolls that fly across the page in an arc: from the feed button to her mouth, from the wheel into the purse.
// Drawn over everything, moved by transforms only, gone when they land. Nothing waits for them but the promise.
import { PDL_ART } from '@/views/pandesal/art';

type Point = { x: number; y: number };
export const middle = (r: DOMRect): Point => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** The arc as transforms: `lift` px above the straight line in its middle, smaller at the end. */
export const arc = (a: Point, b: Point, lift: number, end = 0.7, spin = 200): Keyframe[] =>
   Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t - 4 * lift * t * (1 - t);
      return {
         transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${Math.round(spin * t)}deg) scale(${(1 + (end - 1) * t).toFixed(3)})`
      };
   });

export const flyRolls = ({
   from,
   to,
   n = 1,
   ms,
   gap = 0,
   size = 40,
   lift = 60,
   end,
   host,
   onLand
}: {
   from: Point;
   to: Point;
   n?: number;
   ms: number;
   gap?: number;
   size?: number;
   lift?: number;
   end?: number;
   /** Flies inside this box and moves with it; none = over the whole page. */
   host?: HTMLElement;
   onLand?: (i: number) => void;
}): { done: Promise<void>; stop: () => void } => {
   const o = host?.getBoundingClientRect() ?? { left: 0, top: 0 };
   const all: { el: HTMLImageElement; a: Animation }[] = [];
   const runs = Array.from({ length: n }, (_, i) => {
      const el = document.createElement('img');
      if (typeof el.animate !== 'function') {
         onLand?.(i);
         return Promise.resolve();
      }
      el.src = PDL_ART('roll');
      el.alt = '';
      el.setAttribute('aria-hidden', 'true');
      el.dataset.flyroll = '';
      el.style.cssText = `position:${host ? 'absolute' : 'fixed'};left:${-o.left - size / 2}px;top:${-o.top - size * 0.4}px;max-width:none;width:${size}px;height:auto;z-index:95;pointer-events:none;will-change:transform`;
      (host ?? document.body).appendChild(el);
      // each a little beside the one before
      const off = n > 1 ? ((i * 37) % 30) - 15 : 0;
      const a = el.animate(arc({ x: from.x + off, y: from.y + Math.abs(off) / 2 }, to, lift + off, end), {
         duration: ms,
         delay: i * gap,
         easing: 'cubic-bezier(.35,.1,.55,1)',
         fill: 'both'
      });
      all.push({ el, a });
      return a.finished.then(
         () => {
            el.remove();
            onLand?.(i);
         },
         () => undefined
      );
   });
   return {
      done: Promise.all(runs).then(() => undefined),
      stop: () =>
         all.forEach(({ el, a }) => {
            a.cancel();
            el.remove();
         })
   };
};
