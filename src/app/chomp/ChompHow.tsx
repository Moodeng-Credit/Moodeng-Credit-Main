// "How to play" of Shark Chomp: the races' how-to card, with a moment of the game in it. The picture is the game's own lagoon and the
// moves go through the game's own rules (swim, bite the seaweed, bite a shark, swim to the door), on a clock of its own. Nothing
// is earned, sent or kept. Loaded when it is opened.
import { useEffect, useRef } from 'react';

import { createLagoon, type Fx, type Glide, glideAt, type LagoonView } from '@/app/chomp/lagoon';
import { chomp, type ChompState, COLS, moveHippo, newWave, type Pos, ROWS, type Tile } from '@/lib/sharkChomp';
import { Hand } from '@/views/tansan/Hand';
import { HowCard } from '@/views/tansan/HowCard';
import type { TansanT } from '@/views/tansan/strings';
import '@/views/tansan/tansan.css';

const ROW = 3;
const DOOR: Pos = { x: 9, y: ROW };
/** The rows that can be seen: one above hers and one below, with room for the door's roof. */
const TOP = 0.95;
const noDice = () => 0.99;
function board(): ChompState {
   const s = newWave(1, noDice);
   const grid: Tile[][] = s.grid.map((r) => r.slice());
   for (const [x, y] of [
      [5, ROW],
      [1, 1],
      [4, 1],
      [7, 1],
      [3, 5],
      [6, 5],
      [9, 5]
   ])
      grid[y][x] = 'weed';
   return { ...s, grid, hippo: { x: 1, y: ROW }, sharks: [{ id: 1, x: 8, y: ROW, dir: 'left' }] };
}
type Step = { at: number; do: 'swim' | 'bite' | 'shark' };
const STEPS: readonly Step[] = [
   { at: 700, do: 'swim' },
   { at: 960, do: 'swim' },
   { at: 1900, do: 'bite' },
   { at: 2500, do: 'shark' },
   { at: 3300, do: 'bite' },
   { at: 4600, do: 'swim' },
   { at: 4860, do: 'swim' }
];
const SWIM_MS = 250;
const ROUND_MS = 6200;
const smooth = (u: number) => {
   const v = Math.min(1, Math.max(0, u));
   return v * v * (3 - 2 * v);
};
/** The finger: from tile, to tile, when it comes down and lifts. */
const TOUCH = [
   { from: 1, to: 3, on: 450, off: 1350 },
   { from: 5, to: 5, on: 1850, off: 2080 },
   { from: 7, to: 7, on: 3250, off: 3480 },
   { from: 7, to: 9, on: 4350, off: 5300 }
] as const;
function fingerAt(t: number): { x: number; down: boolean; seen: number } {
   const k = TOUCH.find((q) => t < q.off + 260);
   if (!k) return { x: DOOR.x, down: false, seen: 0 };
   return {
      x: k.from + (k.to - k.from) * smooth((t - k.on - 120) / (k.off - k.on - 240)),
      down: t >= k.on && t < k.off,
      seen: Math.min(1, Math.max(0, Math.min((t - k.on + 380) / 200, (k.off + 260 - t) / 200)))
   };
}

export function ChompDemo({ rm }: { rm: boolean }) {
   const cvRef = useRef<HTMLCanvasElement>(null);
   const hand = useRef<HTMLSpanElement>(null);
   useEffect(() => {
      const cv = cvRef.current;
      const x = cv?.getContext?.('2d');
      const box = cv?.parentElement;
      if (!cv || !x || !box) return;
      const tile = (box.clientWidth || 300) / COLS;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = COLS * tile;
      const H = ROWS * tile;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      Object.assign(cv.style, { position: 'absolute', left: '0', top: `${-TOP * tile}px`, width: `${W}px`, height: `${H}px` });
      const lagoon = createLagoon();
      const still = (p: Pos, at: number): Glide => ({ from: p, to: p, start: at, dur: 1 });
      const T0 = Date.now();
      let began = T0;
      let s = board();
      let next = 0;
      const fx: Fx[] = [];
      const v: LagoonView = {
         s,
         at: T0,
         hippo: still(s.hippo, T0),
         sharks: new Map([[1, still(s.sharks[0], T0)]]),
         faceLeft: false,
         pressing: false,
         lungeAt: 0,
         fx,
         rm
      };
      const again = (at: number) => {
         began = at;
         next = 0;
         s = board();
         fx.length = 0;
         v.hippo = still(s.hippo, at);
         v.sharks = new Map([[1, still(s.sharks[0], at)]]);
         v.lungeAt = 0;
      };
      const act = (what: Step['do'], at: number) => {
         const before = s;
         if (what === 'swim') {
            s = moveHippo(before, 'right', at, noDice);
            v.hippo = { from: glideAt(v.hippo, at), to: s.hippo, start: at, dur: SWIM_MS };
         } else if (what === 'shark') {
            const k = before.sharks[0];
            s = { ...before, sharks: [{ ...k, x: k.x - 1 }] };
            v.sharks.set(1, { from: k, to: { x: k.x - 1, y: k.y }, start: at, dur: 640 });
         } else {
            s = chomp(before, at, noDice);
            v.lungeAt = at;
            v.hippo = { from: glideAt(v.hippo, at), to: s.hippo, start: at, dur: 70 * (s.hippo.x - before.hippo.x) };
            fx.push({ kind: 'chomp', at: { x: s.hippo.x + 0.35, y: ROW }, start: at });
            if (s.sharks.length < before.sharks.length) fx.push({ kind: 'poof', at: before.sharks[0], start: at });
            if (s.portal) {
               s = { ...s, portal: DOOR };
               fx.push({ kind: 'pickup', at: DOOR, start: at });
            }
         }
      };
      let raf = 0;
      let drawn = 0;
      const frame = () => {
         const now = Date.now();
         // with motion off: she has swum to the seaweed and the finger is on it
         if (rm && next === 0) {
            act('swim', T0 - 2000);
            act('swim', T0 - 1000);
            next = STEPS.length;
         }
         if (!rm) {
            if (now - began >= ROUND_MS) again(now);
            while (next < STEPS.length && now - began >= STEPS[next].at) act(STEPS[next++].do, now);
         }
         v.s = s;
         v.at = now;
         v.pressing = false;
         x.setTransform(dpr, 0, 0, dpr, 0, 0);
         lagoon.draw(x, W, H, v);
         const f = rm ? { x: 5, down: true, seen: 1 } : fingerAt(now - began);
         const el = hand.current;
         if (el) {
            // the tip of the finger is at (15, 5) of the 40 x 48 drawing
            el.style.transform = `translate(${((f.x + 0.5) * tile - 15).toFixed(1)}px,${((ROW + 0.55 - TOP) * tile - 5 + (f.down ? 0 : -7)).toFixed(1)}px) scale(${f.down ? 0.92 : 1})`;
            el.style.opacity = f.seen.toFixed(2);
         }
         if (!rm || ++drawn < 90) raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      return () => cancelAnimationFrame(raf);
   }, [rm]);
   return (
      <div className="howpic hp-chomp" data-demo="chomp" aria-hidden="true">
         <canvas ref={cvRef} />
         <span className="hd" ref={hand}>
            <Hand />
         </span>
      </div>
   );
}

export default function ChompHow({ t, rm, onClose }: { t: TansanT; rm: boolean; onClose: () => void }) {
   return (
      // the card's own colours and letters, without a box of their own in the page
      <div className="tsn" data-i18n-skip="" style={{ display: 'contents' }}>
         <HowCard title={t('howH')} lines={[t('chompHow1'), t('chompHow2'), t('howFree')]} ok={t('howOk')} onClose={onClose}>
            <ChompDemo rm={rm} />
         </HowCard>
      </div>
   );
}
