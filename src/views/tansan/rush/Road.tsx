// What moves on the street: Moodeng, who walks on to the next stop after a win, and a jeepney that passes now and then.
// Decoration only: neither can be tapped, and both stand still while nobody can see them.
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ASSET } from '@/views/tansan/config';
import { Felt } from '@/views/tansan/Felt';
import { stillUrl } from '@/views/tansan/render/felt';
import { ROWS, spotAt, wayAlong } from '@/views/tansan/rush/route';
import { shopReady } from '@/views/tansan/rush/scene';
import { useArrived } from '@/views/tansan/rush/useArrived';

const WALK = 'rush/walk.webp';
/** One stop further along a straight stretch, in ms; a bend takes as long as it is. */
const PACE = 1150;
const JEEP = { first: 5000, every: 20_000 };

/** Her frames come after what the first level needs. */
function useWalkSheet(): boolean {
   const [go, setGo] = useState(shopReady);
   useEffect(() => {
      if (go) return;
      const id = window.setInterval(() => shopReady() && setGo(true), 250);
      return () => window.clearInterval(id);
   }, [go]);
   return useArrived(WALK, go);
}

/** Is this on the screen, and the page in front? */
function useSeen(ref: RefObject<HTMLElement | null>): boolean {
   const [seen, setSeen] = useState(true);
   useEffect(() => {
      let on = true;
      const say = () => setSeen(on && !document.hidden);
      const el = ref.current;
      const io =
         el && typeof IntersectionObserver === 'function'
            ? new IntersectionObserver((e) => {
                 on = e[e.length - 1].isIntersecting;
                 say();
              })
            : null;
      if (el) io?.observe(el);
      document.addEventListener('visibilitychange', say);
      say();
      return () => {
         io?.disconnect();
         document.removeEventListener('visibilitychange', say);
      };
   }, [ref]);
   return seen;
}

const at = (level: number) => {
   const [left, top] = spotAt(level);
   return { left: `${left}%`, top: `${top}%` };
};

type Doing = 'wait' | 'walk' | 'hop' | 'point' | 'stand';
export function Walker({
   from,
   to,
   rm,
   mapRef
}: {
   from: number | null;
   to: number;
   rm: boolean;
   mapRef: RefObject<HTMLDivElement | null>;
}) {
   const sheet = useWalkSheet();
   const seen = useSeen(mapRef);
   const [doing, setDoing] = useState<Doing>(!rm && from !== null && from < to ? 'wait' : 'stand');
   const ref = useRef<HTMLSpanElement>(null);
   const turn = useRef<HTMLSpanElement>(null);
   useEffect(() => {
      const next = ({ wait: ['walk', 350], hop: ['point', 460], point: ['stand', 1500] } as Partial<Record<Doing, [Doing, number]>>)[doing];
      if (!next) return;
      const id = window.setTimeout(() => setDoing(next[0]), next[1]);
      return () => window.clearTimeout(id);
   }, [doing]);
   useLayoutEffect(() => {
      if (doing !== 'walk') return;
      const el = ref.current;
      const map = mapRef.current;
      if (!el || !map || from === null || typeof el.animate !== 'function') {
         setDoing('stand');
         return;
      }
      const way = wayAlong(from, to);
      const end = way[way.length - 1];
      const px = way.map((p) => ({ x: ((p.x - end.x) * map.clientWidth) / 100, y: ((p.y - end.y) * map.clientHeight) / 100 }));
      const far = px
         .map((p, i) => (i ? Math.hypot(p.x - px[i - 1].x, p.y - px[i - 1].y) : 0))
         .map((_, i, d) => d.slice(0, i + 1).reduce((a, b) => a + b, 0));
      const all = far[far.length - 1] || 1;
      const timing = { duration: (PACE * all) / (0.19 * map.clientWidth || 1), easing: 'linear' };
      const a = el.animate(
         px.map((p, i) => ({ transform: `translate(${p.x}px,${p.y}px)`, offset: far[i] / all })),
         timing
      );
      const b = turn.current?.animate(
         way.map((p, i) => ({ transform: p.left ? 'scaleX(-1)' : 'none', offset: far[i] / all, easing: 'step-end' })),
         timing
      );
      a.onfinish = () => setDoing('hop');
      return () => {
         a.cancel();
         b?.cancel();
      };
   }, [doing, from, to, mapRef]);
   return (
      <span
         className="walker"
         ref={ref}
         style={at(doing === 'wait' && from !== null ? from : to)}
         data-do={doing}
         data-still={seen ? undefined : ''}
         aria-hidden="true"
      >
         <span className="turn" ref={turn}>
            {sheet ? (
               <span className="wk">
                  <i style={{ backgroundImage: `url(${ASSET(WALK)})` }} />
               </span>
            ) : (
               <Felt name={stillUrl('baker')} />
            )}
         </span>
      </span>
   );
}

/** Every twenty seconds or so a jeepney drives along the stretch she is on, then the one above, then the one below. */
export function Jeepney({ mapRef, row }: { mapRef: RefObject<HTMLDivElement | null>; row: number }) {
   const sheet = useWalkSheet();
   const seen = useSeen(mapRef);
   const [run, setRun] = useState<number | null>(null);
   const on = sheet && seen;
   useEffect(() => {
      if (!on) return;
      let id = window.setTimeout(function next() {
         setRun((n) => (n ?? -1) + 1);
         id = window.setTimeout(next, JEEP.every);
      }, JEEP.first);
      return () => window.clearTimeout(id);
   }, [on]);
   if (run === null || !on) return null;
   const r = (row + [0, 1, -1][run % 3] + ROWS.length) % ROWS.length;
   return (
      <span className="jeeps" aria-hidden="true">
         <span key={run} className="jeep" style={{ top: `${ROWS[r]}%` }} data-left={r % 2 ? '' : undefined}>
            <span className="lane">
               <span className="wk">
                  <i style={{ backgroundImage: `url(${ASSET(WALK)})` }} />
               </span>
            </span>
         </span>
      </span>
   );
}
