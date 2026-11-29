// Push-into-basket (Game A, before the first repayment): push the BASE sign off the shelf into Moodeng's big
// basket, 3 times, then slide to confirm. Pure simulation ported from the prototype's init.ga. The scene size
// comes from the shell (setSize); time is passed in (step(dt)); input is grab / drag / release.
// The prototype re-laid the shelf 500 ms after a catch with setTimeout; here that is 0.5 s of sim time.

import { type BaseApp, type Net, orderWithBaseMoved, type Rng, wrongNets } from '@/views/baseLessons/networks';

export const SW = 64;
export const SH = 30;
const GRAV = 2200;
const FRIC = 520;

export type SignState = 'shelf' | 'fall' | 'out' | 'gone';
export type Sign = {
   net: Net;
   slot: number;
   x: number;
   y: number;
   vx: number;
   vy: number;
   rot: number;
   st: SignState;
   a: number;
   drop: number;
   held?: boolean;
};
export type BasketEvent = { type: 'in'; caught: number } | { type: 'out'; net: Net } | { type: 'miss'; net: Net } | { type: 'won' };
export type Basket = ReturnType<typeof createBasket>;

export function createBasket(opts: { app?: BaseApp | null; rng?: Rng; w?: number; h?: number } = {}) {
   const rng = opts.rng ?? Math.random;
   const nets: Net[] = ['Base', ...wrongNets(opts.app)];
   const S = {
      w: opts.w ?? 320,
      h: opts.h ?? 330,
      signs: [] as Sign[],
      caught: 0,
      won: false,
      t: 0,
      sway: 0,
      mood: 'hope' as 'hope' | 'cheer' | 'oops',
      moodT: 0,
      lastBase: -1,
      relayT: 0,
      touched: false,
      log: [] as string[],
      wrongPicks: [] as Net[],
      events: [] as BasketEvent[]
   };
   const emit = (e: BasketEvent) => S.events.push(e);

   // geometry from the scene size
   const geo = () => {
      const { w, h } = S;
      const shelfY = Math.round(Math.min(h * 0.25, 120));
      const shelfEnd = Math.round(w * 0.62);
      const bw = Math.min(w * 0.52, h * 0.42, 200);
      const slot = (i: number) => 14 + SW / 2 + i * (SW + 6);
      const bx = w * 0.7 + (S.caught >= 2 && !S.won ? w * 0.1 * Math.sin(S.sway) : 0);
      const rimY = h - bw * 0.62;
      return { w, h, shelfY, shelfEnd, bw, slot, bx, rimY, open: bw * 0.42 + 12 };
   };

   function lay() {
      const ord = orderWithBaseMoved(nets, S.lastBase, rng);
      S.lastBase = ord.indexOf('Base');
      const g = geo();
      S.signs = ord.map((n, i) => ({ net: n, slot: i, x: g.slot(i), y: g.shelfY - SH / 2, vx: 0, vy: 0, rot: 0, st: 'shelf', a: 1, drop: 0 }));
   }
   lay();

   const backToShelf = (s: Sign) => {
      const g = geo();
      Object.assign(s, { x: g.slot(s.slot), y: g.shelfY - SH / 2 - 60, vx: 0, vy: 0, rot: 0, st: 'shelf', a: 0, drop: 0.35 });
   };

   function result(s: Sign, kind: 'in' | 'out' | 'miss') {
      S.log.push(kind + ':' + s.net);
      if (kind === 'in') {
         S.caught++;
         S.mood = 'cheer';
         S.moodT = 1.4;
         s.st = 'gone';
         if (S.caught >= 3) {
            S.won = true;
            emit({ type: 'won' });
            return;
         }
         emit({ type: 'in', caught: S.caught });
         S.relayT = 0.5;
      } else if (kind === 'out') {
         S.mood = 'oops';
         S.moodT = 1.4;
         S.wrongPicks.push(s.net);
         emit({ type: 'out', net: s.net });
      } else emit({ type: 'miss', net: s.net });
   }

   function step(dt: number) {
      S.t += dt;
      if (S.caught >= 2) S.sway += (dt * 2 * Math.PI) / 6.5;
      S.moodT = Math.max(0, S.moodT - dt);
      if (!S.moodT) S.mood = 'hope';
      if (S.relayT > 0) {
         S.relayT -= dt;
         if (S.relayT <= 0) {
            S.relayT = 0;
            if (!S.won) lay();
         }
      }
      const g = geo();
      for (const s of S.signs) {
         if (s.st === 'gone') continue;
         if (s.drop > 0) {
            s.drop = Math.max(0, s.drop - dt);
            s.a = s.drop ? Math.min(1, s.a + dt * 4) : 1;
            s.y = s.drop ? Math.min(g.shelfY - SH / 2, s.y + dt * 240) : g.shelfY - SH / 2;
            continue;
         }
         if (s.held) continue;
         if (s.st === 'shelf') {
            if (s.vx) {
               const d = Math.sign(s.vx) * FRIC * dt;
               s.vx = Math.abs(d) >= Math.abs(s.vx) ? 0 : s.vx - d;
            }
            s.x += s.vx * dt;
            if (s.x < 14 + SW / 2) {
               s.x = 14 + SW / 2;
               s.vx = Math.abs(s.vx) * 0.3;
            }
            if (s.x > g.shelfEnd) {
               s.st = 'fall';
               s.vx = Math.min(s.vx, 320) * 0.5;
            }
         }
         if (s.st === 'fall' || s.st === 'out') {
            s.vy += GRAV * dt;
            const oy = s.y;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            s.rot += s.vx * dt * 0.004;
            if (s.x > g.w - SW / 2) {
               s.x = g.w - SW / 2;
               s.vx = -Math.abs(s.vx) * 0.3;
            }
            if (s.x < SW / 2) {
               s.x = SW / 2;
               s.vx = Math.abs(s.vx) * 0.3;
            }
            // crossing the basket rim on the way down
            if (s.st === 'fall' && oy < g.rimY && s.y >= g.rimY && s.vy > 0) {
               const dx = s.x - g.bx;
               if (Math.abs(dx) < g.open) {
                  if (s.net === 'Base') {
                     result(s, 'in');
                     if (S.won) return;
                  } else {
                     s.st = 'out';
                     s.vy = -560;
                     s.vx = (dx < 0 ? -1 : 1) * (160 + rng() * 80);
                     result(s, 'out');
                  }
               } else if (Math.abs(dx) < g.open + 18) {
                  s.vx = (dx < 0 ? -1 : 1) * Math.max(120, Math.abs(s.vx));
                  s.vy *= 0.5;
               }
            }
            if (s.y > g.h + 40) {
               if (s.st === 'fall') result(s, 'miss');
               backToShelf(s);
            }
         }
      }
   }

   // input: put a finger on a sign on the shelf and push or flick it sideways (times in ms)
   let drag: { s: Sign; off: number; lt: number; v: number } | null = null;
   function grab(x: number, y: number, now: number): boolean {
      if (S.won) return false;
      const s = S.signs.filter((s) => s.st === 'shelf' && !s.drop).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
      if (!s || Math.abs(s.x - x) > SW / 2 + 14 || Math.abs(s.y - y) > SH / 2 + 26) return false;
      S.touched = true;
      drag = { s, off: s.x - x, lt: now, v: 0 };
      s.held = true;
      s.vx = 0;
      return true;
   }
   function dragTo(x: number, now: number) {
      if (!drag) return;
      const dtm = Math.max(1, now - drag.lt);
      const s = drag.s;
      const nx = Math.max(14 + SW / 2, x + drag.off);
      const v = (nx - s.x) / (dtm / 1000);
      drag.v = drag.v * 0.5 + v * 0.5;
      s.x = nx;
      drag.lt = now;
      if (s.x > geo().shelfEnd) {
         s.held = false;
         s.st = 'fall';
         s.vx = Math.max(0, Math.min(320, drag.v)) * 0.5;
         drag = null;
      }
   }
   function release(now: number) {
      if (!drag) return;
      const s = drag.s;
      s.held = false;
      s.vx = Math.max(-700, Math.min(700, now - drag.lt < 80 ? drag.v : 0));
      drag = null;
   }
   const isDragging = () => Boolean(drag);

   /** Tap version: one BASE tap = one catch (the shell runs the picker). */
   function tapCatch() {
      if (S.won) return;
      S.caught++;
      if (S.caught >= 3) {
         S.won = true;
         emit({ type: 'won' });
      } else emit({ type: 'in', caught: S.caught });
   }
   function tapWrong(net: Net) {
      S.wrongPicks.push(net);
   }

   function setSize(w: number, h: number) {
      S.w = w || 320;
      S.h = h || 330;
      const g = geo();
      for (const s of S.signs)
         if (s.st === 'shelf' && !s.held && !s.vx && !s.drop) {
            s.x = g.slot(s.slot);
            s.y = g.shelfY - SH / 2;
         }
   }
   const drain = () => S.events.splice(0, S.events.length);

   return Object.assign(S, { geo, lay, step, grab, dragTo, release, isDragging, tapCatch, tapWrong, setSize, drain });
}
