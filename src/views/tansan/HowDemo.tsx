// The moving picture on the how-to card: Moodeng plays the race for a moment, in the race's own frames and place, and a hand shows
// the gesture that goes with them. The frames are the ones the race loads anyway; until they are there (and always with motion off)
// she stands still. Nothing is played here: no sim, no sound, no server.
import { useEffect, useRef } from 'react';

import type { GameId } from '@/views/tansan/config';
import { Hand } from '@/views/tansan/Felt';
import { type Ctx, FONT } from '@/views/tansan/render/draw';
import { type Board, backdrop, clamp, createActor, createBits, createBoard, drawPicture, easeOut, KNOT, lerp, PAWS, picture, shadow, SHEETS } from '@/views/tansan/render/felt';
import { TUG_DRAGGED, TUG_FORWARD, TUG_HARD } from '@/views/tansan/render/tugScene';

export type DemoGame = Exclude<GameId, 'bangka'>;
/** Where the finger is (its tip), whether it presses, and whether it can be seen (a swipe lifts off between two pulls). */
type Finger = { x: number; y: number; down: boolean; seen: number };
type Demo = { draw: (b: Board, t: number, dt: number, W: number, H: number) => Finger; back: (c: Ctx, W: number, H: number) => void };

const smooth = (u: number) => {
   const v = clamp(u, 0, 1);
   return v * v * (3 - 2 * v);
};
/** The count so far, as the races draw it. */
function count(b: Board, n: number, pop: number) {
   const c = b.ctx();
   const k = 1 + 0.22 * clamp(1 - pop / 0.16, 0, 1);
   c.save();
   c.translate(30, 26);
   c.scale(k, k);
   c.font = `900 26px ${FONT}`;
   c.textAlign = 'center';
   c.textBaseline = 'middle';
   c.lineJoin = 'round';
   c.lineWidth = 5;
   c.strokeStyle = '#fffdf8';
   c.strokeText(String(n), 0, 0);
   c.fillStyle = '#2b2340';
   c.fillText(String(n), 0, 0);
   c.restore();
   b.mark(2, 4, 58, 46);
}

/** Six quick taps, a bite each; then she swallows and looks at her bamboo again. */
function munch(rm: boolean): Demo {
   const her = createActor('munch', rm);
   const bits = createBits(14);
   const TAPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75];
   const CHEW = [5, 6, 7, 8, 9, 8, 7, 6];
   const ROUND = 3.1;
   let seen = 0;
   return {
      back: (c, W, H) => backdrop(c, 'felt/bg-grove.webp', W, H, 0.842, H - 16, ['#cfe5e0', '#dfe9a8', '#dba56c']),
      draw(b, time, dt, W, H) {
         const t = rm ? 0.55 : time % ROUND;
         const n = TAPS.filter((x) => t >= x).length;
         const since = n ? t - TAPS[n - 1] : 9;
         const x = W * 0.42;
         let frame = 0;
         if (n && since < 0.42) frame = t < 0.66 ? 2 + Math.floor((t - 0.5) * 18) : CHEW[Math.floor((t - 0.66) * 24) % 8];
         else if (n) frame = Math.min(15, 10 + Math.floor((since - 0.42) * 10)) % 16;
         if (n && since > 1.02) frame = 0;
         if (n !== seen && n && !rm)
            for (let i = 0; i < 3; i++) bits.add('leaf', x + 24, H - 66, Math.random() * 90, -40 - Math.random() * 70, 0.6, 3 + Math.random() * 1.4, i % 2 ? '#8fbf3f' : '#b4d85a');
         seen = n;
         bits.step(dt);
         shadow(b, x, H - 11, 34, 0.3);
         const hop = since < 0.12 && !rm ? 1 - 0.03 * Math.sin((since / 0.12) * Math.PI) : 1;
         her.draw(b, frame, x, H - 10, 106, hop === 1 ? undefined : { sx: 2 - hop, sy: hop });
         her.warm(b, 106);
         bits.draw(b);
         count(b, rm ? 1 : n, rm ? 9 : since);
         return { x: W * 0.7, y: H * 0.5, down: rm || since < 0.11, seen: 1 };
      }
   };
}

/** Two pieces fall, one on each side: the finger slides, she goes with it and is under each in time. */
function bite(rm: boolean): Demo {
   const her = createActor('bite', rm);
   const TALL = 94;
   const HALF = 1.9;
   const FALL = 1.35;
   const FOOD = ['f-loaf.webp', 'f-mango.webp'];
   return {
      back: (c, W, H) => backdrop(c, 'felt/bg-market.webp', W, H, 0.86, H - 14, ['#8fd0f2', '#d9e7c4', '#dba56c']),
      draw(b, time, _dt, W, H) {
         const t = rm ? 0.68 : time % (HALF * 2);
         const k = t < HALF ? 0 : 1;
         const u = t - k * HALF;
         const at = [W * 0.68, W * 0.32];
         const x = lerp(at[1 - k], at[k], smooth((u - 0.15) / 0.75));
         const mouth = H - 12 - TALL * 0.63;
         const since = u - FALL;
         let frame = 0;
         if (since >= 0) frame = since < 0.5 ? 7 + Math.floor(since * 18) : 0;
         else if (u > 0.75) frame = 3 + Math.min(3, Math.floor((u - 0.75) * 7));
         else if (u > 0.2) frame = Math.min(2, Math.floor((u - 0.2) * 9));
         shadow(b, x, H - 11, 36, 0.3);
         her.draw(b, frame, x, H - 10, TALL);
         her.warm(b, TALL);
         if (since < 0) {
            const y = lerp(-20, mouth, u / FALL);
            const s = 30 * (1 - 0.5 * smooth((y - mouth + 22) / 22));
            drawPicture(b, FOOD[k], at[k], y + s / 2, s);
         }
         count(b, rm ? 0 : k + (since >= 0 ? 1 : 0), since >= 0 ? since : 9);
         return { x: x + 30, y: H - 34, down: true, seen: 1 };
      }
   };
}

/** Three swipes to the right, a heave each, and the shark comes along; while she rests he takes the rope back. */
function tug(rm: boolean): Demo {
   const her = createActor('tug', rm);
   const shark = createActor('shark', rm);
   const TALL = 98;
   const LONG = 62;
   const mk = TALL / SHEETS.tug.h;
   const sk = LONG / SHEETS.shark.h;
   const SWIPES = [0.35, 1.05, 1.75];
   const ROUND = 3.6;
   return {
      back: (c, W, H) => backdrop(c, 'felt/bg-river.webp', W, H, 0.72, H - 22, ['#a79fd8', '#f4b79c', '#d9aa7c']),
      draw(b, time, _dt, W, H) {
         const t = rm ? 0.5 : time % ROUND;
         const n = SWIPES.filter((x) => t >= x + 0.2).length;
         const since = n ? t - SWIPES[n - 1] - 0.2 : 9;
         const own = SWIPES.reduce((s, x) => s + easeOut(clamp((t - x - 0.12) / 0.3, 0, 1)), 0);
         const back = smooth((t - 2.55) / 0.85);
         const pull = rm ? 0 : own * 7 * (1 - back);
         const resting = t > 2.5;
         const heave = clamp(since / 0.34, 0, 1);
         const mf = resting ? TUG_FORWARD[Math.round(3 * Math.sin(clamp((t - 2.5) / 1, 0, 1) * Math.PI))] : since < 0.34 ? TUG_HARD[Math.round(4 * Math.sin(heave * Math.PI))] : 0;
         const sf = resting ? 5 + (Math.floor(t * 7) % 3) : since < 0.4 ? TUG_DRAGGED[Math.floor(since * 16) % TUG_DRAGGED.length] : 0;
         const sx = W * 0.27 + pull;
         const sy = H - 14;
         const mx = W * 0.71 + pull * 0.35;
         const my = H - 9;
         shadow(b, mx, my, 34, 0.3);
         shark.draw(b, sf, sx, sy, LONG, { cut: 0.92 });
         // the river comes up over his lower edge, with a line of foam
         const w = b.ctx();
         w.fillStyle = '#b79cc6';
         w.beginPath();
         w.ellipse(sx - 2, sy - 3, 38, 4.5, 0, 0, 6.3);
         w.fill();
         w.strokeStyle = '#fff4ea';
         w.lineWidth = 1.6;
         w.lineCap = 'round';
         for (const [at, half] of [[-26, 8], [-4, 10], [20, 8]] as const) {
            const drift = rm ? 0 : Math.sin(time * 2.2 + at) * 2;
            w.beginPath();
            w.moveTo(sx + at - half + drift, sy - 2);
            w.quadraticCurveTo(sx + at + drift, sy, sx + at + half + drift, sy - 2.4);
            w.stroke();
         }
         b.mark(sx - 44, sy - 9, 84, 14);
         const p = PAWS[rm ? 0 : mf];
         const q = KNOT[rm ? 0 : sf];
         const x1 = mx + (p[0] - SHEETS.tug.ax) * mk + 5;
         const y1 = my + (p[1] - SHEETS.tug.ay) * mk;
         const x0 = sx + (q[0] - SHEETS.shark.ax) * sk - 2;
         const y0 = sy + (q[1] - SHEETS.shark.ay) * sk;
         const c = b.ctx();
         c.lineCap = 'round';
         for (const [color, wide, up] of [['#8d6636', 5, 0], ['#dcb983', 3, -0.6]] as const) {
            c.strokeStyle = color;
            c.lineWidth = wide;
            c.beginPath();
            c.moveTo(x0, y0 + up);
            c.lineTo(x1, y1 + up);
            c.stroke();
         }
         b.mark(Math.min(x0, x1) - 5, Math.min(y0, y1) - 5, Math.abs(x1 - x0) + 10, Math.abs(y1 - y0) + 10);
         her.draw(b, mf, mx, my, TALL);
         if (!her.warm(b, TALL)) shark.warm(b, LONG);
         count(b, rm ? 1 : n, since);
         // the finger: down on the left, across, off on the right
         const s = SWIPES.find((v) => t >= v - 0.2 && t < v + 0.46);
         const g = s === undefined ? 0 : t - s;
         const at = smooth(g / 0.3);
         return { x: lerp(W * 0.42, W * 0.62, rm ? 0.5 : at), y: H * 0.74, down: rm || (g >= 0 && g < 0.34), seen: rm ? 1 : s === undefined ? 0 : clamp(Math.min((g + 0.2) / 0.14, (0.46 - g) / 0.12), 0, 1) };
      }
   };
}

const PLACE: Record<DemoGame, string> = { munch: 'felt/bg-grove.webp', bite: 'felt/bg-market.webp', tug: 'felt/bg-river.webp' };
const MAKE: Record<DemoGame, (rm: boolean) => Demo> = { munch, bite, tug };

export default function HowDemo({ game, rm }: { game: DemoGame; rm: boolean }) {
   const cvRef = useRef<HTMLCanvasElement>(null);
   const hand = useRef<HTMLSpanElement>(null);
   useEffect(() => {
      const cv = cvRef.current;
      const x = cv?.getContext?.('2d', { alpha: false });
      if (!cv || !x) return;
      const demo = MAKE[game](rm);
      const board = createBoard();
      const W = cv.clientWidth || 280;
      const H = cv.clientHeight || 132;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      let raf = 0;
      let t = 0;
      let last = 0;
      const frame = (now: number) => {
         const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
         last = now;
         t += dt;
         board.begin(x, W, H, 0, 0, `${game}|${picture(PLACE[game]) ? 1 : 0}`, demo.back);
         const f = demo.draw(board, t, dt, W, H);
         board.end();
         const el = hand.current;
         if (el) {
            // the tip of the finger is at (15, 5) of the 40 x 48 drawing
            el.style.transform = `translate(${(f.x - 15).toFixed(1)}px,${(f.y - 5 + (f.down ? 0 : -7)).toFixed(1)}px) scale(${f.down ? 0.92 : 1})`;
            el.style.opacity = String(f.seen);
         }
         // with motion off nothing moves: it is only drawn again until its pictures are there
         if (!rm || t < 4) raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      return () => cancelAnimationFrame(raf);
   }, [game, rm]);
   return (
      <div className={`howpic hp-${game}`} data-demo={game} aria-hidden="true">
         <canvas ref={cvRef} />
         <span className="hd" ref={hand}>
            <Hand />
         </span>
      </div>
   );
}
