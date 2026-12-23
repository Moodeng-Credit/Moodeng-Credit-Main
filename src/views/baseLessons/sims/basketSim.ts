// Basket (Game A, before every repayment shows the pay-to address): drag the Base name into Moodeng's big basket,
// 3 times, then slide to confirm. Since 2026-12-23 it is a fair choice: same-size signs with the coin names from the
// borrower's own app, a basket that stands still, and a drop instead of a flick (the flick decided the catch, so a
// right answer could miss). Pure simulation: the scene size comes from the shell (setSize), time is passed in
// (step(dt)), input is grab / drag / release.

import { type BaseApp, type Net, orderWithBaseMoved, type Rng, wrongNets } from '@/views/baseLessons/networks';

export const SH = 44;
const GRAV = 2200;
const GLIDE = 0.25;
/** After a wrong sign, before the next grab: time to read why. */
const WRONG_HOLD = 1.1;

/** shelf → (held) → fall → gone (Base) or out (bounced) → shelf; dropped elsewhere → back → shelf. */
export type SignState = 'shelf' | 'fall' | 'out' | 'back' | 'gone';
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
   back?: { x: number; y: number; t: number };
   held?: boolean;
};
export type BasketEvent = { type: 'in'; caught: number } | { type: 'out'; net: Net } | { type: 'back' } | { type: 'won' };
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
      mood: 'hope' as 'hope' | 'cheer' | 'oops',
      moodT: 0,
      lastBase: -1,
      /** Catches when these signs were laid out (which of GCrypto's two Base names to show). */
      round: 0,
      relayT: 0,
      lock: 0,
      touched: false,
      /** Wrong names tried this round stay marked until the names move. */
      marks: {} as Partial<Record<Net, 'no'>>,
      log: [] as string[],
      wrongPicks: [] as Net[],
      events: [] as BasketEvent[]
   };
   const emit = (e: BasketEvent) => S.events.push(e);

   // geometry from the scene size
   const geo = () => {
      const { w, h } = S;
      const sw = Math.floor((w - 28 - 12) / 3);
      const shelfY = 82;
      const bw = Math.min(w * 0.5, 190);
      const rimY = h - bw * 0.62;
      return { w, h, sw, shelfY, bw, bx: w / 2, rimY, slot: (i: number) => 14 + sw / 2 + i * (sw + 6), dropTop: shelfY + 50 };
   };
   const inDrop = (x: number, y: number) => {
      const g = geo();
      return Math.abs(x - g.bx) <= g.bw * 0.5 && y >= g.dropTop;
   };

   function lay() {
      const ord = orderWithBaseMoved(nets, S.lastBase, rng);
      S.lastBase = ord.indexOf('Base');
      S.round = S.caught;
      S.marks = {};
      const g = geo();
      S.signs = ord.map((n, i) => ({ net: n, slot: i, x: g.slot(i), y: g.shelfY - SH / 2, vx: 0, vy: 0, rot: 0, st: 'shelf', a: 1, drop: 0 }));
   }
   lay();

   function catchBase() {
      S.caught++;
      S.mood = 'cheer';
      S.moodT = 1.4;
      if (S.caught >= 3) {
         S.won = true;
         emit({ type: 'won' });
         return;
      }
      emit({ type: 'in', caught: S.caught });
   }

   function step(dt: number) {
      S.t += dt;
      S.lock = Math.max(0, S.lock - dt);
      S.moodT = Math.max(0, S.moodT - dt);
      if (!S.moodT) S.mood = 'hope';
      if (S.relayT > 0) {
         S.relayT = Math.max(0, S.relayT - dt);
         if (!S.relayT && !S.won) lay();
      }
      const g = geo();
      for (const s of S.signs) {
         if (s.st === 'gone' || s.held) continue;
         if (s.drop > 0) {
            s.drop = Math.max(0, s.drop - dt);
            s.a = s.drop ? Math.min(1, s.a + dt * 4) : 1;
            s.y = s.drop ? Math.min(g.shelfY - SH / 2, s.y + dt * 240) : g.shelfY - SH / 2;
         } else if (s.st === 'back' && s.back) {
            s.back.t = Math.min(1, s.back.t + dt / GLIDE);
            const q = 1 - (1 - s.back.t) ** 2;
            s.x = s.back.x + (g.slot(s.slot) - s.back.x) * q;
            s.y = s.back.y + (g.shelfY - SH / 2 - s.back.y) * q;
            if (s.back.t >= 1) {
               s.st = 'shelf';
               s.back = undefined;
            }
         } else if (s.st === 'fall' || s.st === 'out') {
            s.vy += GRAV * dt;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            s.rot += s.vx * dt * 0.004;
            s.x = Math.max(g.sw / 2, Math.min(g.w - g.sw / 2, s.x));
            if (s.st === 'fall' && s.y >= g.rimY) {
               S.log.push((s.net === 'Base' ? 'in:' : 'out:') + s.net);
               if (s.net === 'Base') {
                  s.st = 'gone';
                  S.relayT = 0.5;
                  catchBase();
                  if (S.won) return;
               } else {
                  s.st = 'out';
                  s.vy = -560;
                  s.vx = (rng() < 0.5 ? -1 : 1) * (160 + rng() * 80);
                  S.mood = 'oops';
                  S.moodT = 1.4;
                  S.lock = WRONG_HOLD;
                  S.marks[s.net] = 'no';
                  S.wrongPicks.push(s.net);
                  emit({ type: 'out', net: s.net });
               }
            }
            // a sign that bounced out comes back to its place on the shelf
            if (s.y > g.h + 40) Object.assign(s, { x: g.slot(s.slot), y: g.shelfY - SH / 2 - 60, vx: 0, vy: 0, rot: 0, st: 'shelf', a: 0, drop: 0.35 });
         }
      }
   }

   // input: put a finger on a sign, drag it over the basket, let go
   let drag: { s: Sign; ox: number; oy: number } | null = null;
   function grab(x: number, y: number): boolean {
      if (S.won || S.lock > 0 || S.relayT > 0 || drag || S.signs.some((s) => s.st === 'fall')) return false;
      const g = geo();
      const s = S.signs.filter((s) => s.st === 'shelf' && !s.drop).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
      if (!s || Math.abs(s.x - x) > g.sw / 2 + 14 || Math.abs(s.y - y) > SH / 2 + 20) return false;
      S.touched = true;
      drag = { s, ox: s.x - x, oy: s.y - y };
      s.held = true;
      return true;
   }
   function dragTo(x: number, y: number) {
      if (!drag) return;
      const g = geo();
      drag.s.x = Math.max(g.sw / 2, Math.min(g.w - g.sw / 2, x + drag.ox));
      drag.s.y = Math.max(SH / 2, Math.min(g.h - SH / 2, y + drag.oy));
   }
   function release(cancelled = false) {
      if (!drag) return;
      const s = drag.s;
      drag = null;
      s.held = false;
      if (!cancelled && inDrop(s.x, s.y)) {
         const g = geo();
         s.st = 'fall';
         s.vx = s.vy = 0;
         s.x = Math.max(g.bx - g.bw * 0.2, Math.min(g.bx + g.bw * 0.2, s.x));
         s.y = Math.min(s.y, g.rimY - 8);
      } else {
         s.st = 'back';
         s.back = { x: s.x, y: s.y, t: 0 };
         emit({ type: 'back' });
      }
   }
   const isDragging = () => Boolean(drag);
   /** A held sign is over the basket: letting go now drops it in. */
   const overBasket = () => Boolean(drag && inDrop(drag.s.x, drag.s.y));

   /** Tap version: one tap on the Base name = one catch (the shell runs the picker). */
   function tapCatch() {
      if (!S.won) catchBase();
   }
   function tapWrong(net: Net) {
      S.wrongPicks.push(net);
   }

   function setSize(w: number, h: number) {
      if (S.w === (w || 320) && S.h === (h || 330)) return;
      S.w = w || 320;
      S.h = h || 330;
      const g = geo();
      for (const s of S.signs)
         if (s.st === 'shelf' && !s.held && !s.drop) {
            s.x = g.slot(s.slot);
            s.y = g.shelfY - SH / 2;
         }
   }
   const drain = () => S.events.splice(0, S.events.length);

   return Object.assign(S, { geo, lay, step, grab, dragTo, release, isDragging, overBasket, tapCatch, tapWrong, setSize, drain });
}
