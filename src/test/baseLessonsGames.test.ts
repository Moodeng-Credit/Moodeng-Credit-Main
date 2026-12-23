// The two Base games: the coin goes exactly where the line points, the name is the only clue, and luck never decides.
import { describe, expect, it } from 'vitest';

import { coinLabel, type Net, seeded } from '@/views/baseLessons/networks';
import { AIM, aimLayout, createAim, type Pt, resolveAim } from '@/views/baseLessons/sims/aimSim';
import { createBasket, SH } from '@/views/baseLessons/sims/basketSim';

const count3 = (xs: number[]) => [0, 1, 2].map((v) => xs.filter((x) => x === v).length);
const APPS = ['GCrypto', 'PDAX', null] as const;
const LAYOUTS = [294, 334, 349, 404].flatMap((w) => [true, false].flatMap((two) => [true, false].map((short) => ({ name: `${w}px ${two ? 'two lines' : 'one line'} ${short ? 'short' : 'tall'}`, L: aimLayout(w, two, short) }))));

describe('the names', () => {
   it('are what their own app shows, and the wrong ones never say Base', () => {
      expect([0, 1, 2].map((r) => coinLabel('GCrypto', 'Base', r).name)).toEqual(['USDC (Base)', 'USDCBASE', 'USDC (Base)']);
      expect(coinLabel('GCrypto', 'Ethereum')).toEqual({ name: 'USDC' });
      expect(coinLabel('PDAX', 'Base')).toEqual({ name: 'USDCBASE', sub: 'Base' });
      expect(coinLabel('PDAX', 'Worldchain')).toEqual({ name: 'USDC', sub: 'Worldchain' });
      for (const app of APPS) for (const n of createAim({ app }).order.filter((n) => n !== 'Base')) expect(JSON.stringify(coinLabel(app, n))).not.toMatch(/base/i);
   });
   it('GCrypto users see Ethereum + Polygon, PDAX users Worldchain + Polygon, in both games', () => {
      for (const make of [(app: 'GCrypto' | 'PDAX') => createAim({ app }).order, (app: 'GCrypto' | 'PDAX') => createBasket({ app }).signs.map((s) => s.net)]) {
         expect([...make('GCrypto')].sort().join()).toBe('Base,Ethereum,Polygon');
         expect([...make('PDAX')].sort().join()).toBe('Base,Polygon,Worldchain');
      }
   });
});

describe.each(LAYOUTS)('aiming, $name', ({ L }) => {
   const B = L.ball;
   const toward = (t: Pt, d: number): Pt => {
      const k = d / Math.hypot(t.x - B.x, t.y - B.y);
      return { x: B.x + (t.x - B.x) * k, y: B.y + (t.y - B.y) * k };
   };
   it('all three names are the same size, inside the scene, above the coin', () => {
      expect(new Set(L.cards.map((c) => `${c.w}x${c.h}x${c.y}`)).size).toBe(1);
      expect(L.cards[2].x + L.cards[2].w).toBeLessThanOrEqual(L.w);
      expect(L.cards[0].y + L.cards[0].h).toBeLessThan(B.y - AIM.GRAB);
   });
   it('a drag toward a name, or a pull back from it, locks that name and ends at its middle', () => {
      L.cards.forEach((c, i) => {
         const mid = { x: c.cx, y: c.cy };
         const p = toward(mid, 60);
         for (const f of [p, { x: 2 * B.x - p.x, y: 2 * B.y - p.y }, mid]) expect(resolveAim(f, L)).toEqual({ lock: i, ex: c.cx, ey: c.cy });
      });
   });
   it('between two names, too flat or too close: nothing to fire at', () => {
      for (const i of [0, 1]) expect(resolveAim(toward({ x: (L.cards[i].cx + L.cards[i + 1].cx) / 2, y: L.cards[0].cy }, 60), L)?.lock).toBe(-1);
      expect(resolveAim({ x: B.x + 80, y: B.y - 20 }, L)).toBeNull();
      expect(resolveAim({ x: B.x + 5, y: B.y - 20 }, L)).toBeNull();
   });
   it('the coin lands on the name the line showed, every time', () => {
      for (let seed = 0; seed < 6; seed++)
         L.cards.forEach((c, i) => {
            const S = createAim({ rng: seeded(seed) });
            const net = S.order[i];
            S.press({ x: B.x, y: B.y }, L);
            S.release(toward({ x: c.cx, y: c.cy }, 70), L);
            for (let t = 0; t < 0.5; t += 0.01) S.step(0.01);
            expect(S.wrongPicks).toEqual(net === 'Base' ? [] : [net]);
            expect(S.score).toBe(net === 'Base' ? 1 : 0);
         });
   });
   it('scrolling over the scene, a resting thumb and a slide off a name do nothing; a clean tap on a name picks it', () => {
      const S = createAim({ rng: seeded(1) });
      const c = L.cards[1];
      const mid = { x: c.cx, y: c.cy };
      const go = (from: Pt, to: Pt) => {
         S.press(from, L);
         S.release(to, L);
         return S.state;
      };
      expect(go({ x: 12, y: B.y - 70 }, { x: 12, y: L.cards[0].cy })).toBe('ready');
      expect(go(B, B)).toBe('ready');
      expect(go(mid, { x: L.cards[2].cx, y: c.cy })).toBe('ready');
      expect(S.drain().map((e) => e.type)).toEqual(['stray', 'nolock']);
      expect(go(mid, { x: mid.x + 3, y: mid.y })).toBe('fly');
      expect(S.fly?.i).toBe(1);
   });
});

describe('the aim game', () => {
   const run = (S: ReturnType<typeof createAim>, secs: number) => {
      for (let t = 0; t < secs; t += 0.01) S.step(0.01);
   };
   const shoot = (S: ReturnType<typeof createAim>, net: Net) => S.fire(S.order.indexOf(net));
   it('Base twice wins, and the names move in between', () => {
      const S = createAim({ app: 'GCrypto', rng: seeded(9) });
      const before = S.order.indexOf('Base');
      shoot(S, 'Base');
      run(S, 0.5);
      expect(S.score).toBe(1);
      run(S, 1);
      expect(S.order.indexOf('Base')).not.toBe(before);
      shoot(S, 'Base');
      run(S, 0.5);
      expect(S.won).toBe(true);
      expect(S.drain().map((e) => e.type)).toEqual(['launch', 'right', 'again', 'launch', 'won']);
   });
   it('a wrong name never helps, keeps the progress, and waits so the reason is read', () => {
      const S = createAim({ rng: seeded(8) });
      shoot(S, 'Base');
      run(S, 1.5);
      const order = S.order.join();
      for (let i = 0; i < 20; i++) {
         shoot(S, i % 2 ? 'Polygon' : 'Ethereum');
         run(S, 0.6);
         shoot(S, 'Base'); // too soon: still showing why
         expect(S.state).toBe('hold');
         run(S, 1.1);
      }
      expect(S.wrongPicks).toHaveLength(20);
      expect(S.score).toBe(1);
      expect(S.won).toBe(false);
      expect(S.order.join()).toBe(order);
   });
   it('doing nothing never wins', () => {
      const S = createAim();
      run(S, 90);
      expect([S.score, S.won, S.state]).toEqual([0, false, 'ready']);
   });
   it('the arrow keys start at an end and go round, so no name is the default', () => {
      const S = createAim();
      expect(S.kb).toBe(-1);
      S.arrow(1);
      expect(S.kb).toBe(0);
      S.arrow(-1);
      expect(S.kb).toBe(2);
      S.fire(S.kb);
      expect(S.state).toBe('fly');
   });
   it('fresh starts put Base in every place', () => {
      const c = count3(Array.from({ length: 30 }, (_, k) => createAim({ rng: seeded(300 + k) }).order.indexOf('Base')));
      expect(c.every((n) => n > 0 && n <= 20), String(c)).toBe(true);
   });
});

type B = ReturnType<typeof createBasket>;
const stepFor = (b: B, secs: number) => {
   for (let t = 0; t < secs; t += 0.01) b.step(0.01);
};
const dragTo = (b: B, net: Net, x: number, y: number, cancelled = false) => {
   const s = b.signs.find((s) => s.net === net)!;
   if (!b.grab(s.x + 5, s.y + 3)) return false;
   b.dragTo(x + 5, y + 3);
   b.release(cancelled);
   return true;
};
const intoBasket = (b: B, net: Net) => dragTo(b, net, b.geo().bx, b.geo().rimY - 40);

describe('drag into the basket', () => {
   it('every Base sign dropped over the basket is caught: 3 drops, 3 catches, no luck', () => {
      for (const w of [294, 334, 349, 404])
         for (const h of [290, 330])
            for (const side of [-0.45, 0, 0.45]) {
               const b = createBasket({ rng: seeded(w + h), w, h });
               for (let i = 1; i <= 3; i++) {
                  const g = b.geo();
                  expect(dragTo(b, 'Base', g.bx + g.bw * side, g.dropTop + 5)).toBe(true);
                  stepFor(b, 1.2);
                  expect(b.caught).toBe(i);
               }
               expect(b.won).toBe(true);
               expect(b.wrongPicks).toEqual([]);
            }
   });
   it('the basket stands still, and the three signs are the same size and fit side by side', () => {
      const b = createBasket({ w: 294 });
      const { bx, sw, slot, w } = b.geo();
      b.tapCatch();
      b.tapCatch();
      stepFor(b, 3);
      expect(b.geo().bx).toBe(bx);
      expect(slot(1) - slot(0)).toBeGreaterThanOrEqual(sw);
      expect(slot(2) + sw / 2).toBeLessThanOrEqual(w);
      expect(b.geo().shelfY - SH).toBeGreaterThan(30);
   });
   it('let go anywhere else (or interrupted): back to its place, no event but "back", nothing counted', () => {
      const b = createBasket({ rng: seeded(2), w: 334 });
      const g = b.geo();
      const net = b.signs[0].net;
      expect(dragTo(b, net, 60, g.h - 40)).toBe(true);
      stepFor(b, 0.4);
      expect(dragTo(b, net, g.bx, g.rimY - 20, true)).toBe(true);
      stepFor(b, 0.4);
      expect(b.drain().map((e) => e.type)).toEqual(['back', 'back']);
      expect([b.signs[0].st, b.signs[0].x, b.signs[0].y]).toEqual(['shelf', g.slot(0), g.shelfY - SH / 2]);
      expect(b.wrongPicks).toEqual([]);
      expect(b.caught).toBe(0);
   });
   it('a wrong sign pops out once, waits, comes back, and never counts', () => {
      const b = createBasket({ rng: seeded(6), w: 334 });
      const wrong = b.signs.find((s) => s.net !== 'Base')!.net;
      for (let k = 1; k <= 5; k++) {
         expect(intoBasket(b, wrong)).toBe(true);
         stepFor(b, 0.6);
         expect(intoBasket(b, 'Base')).toBe(false);
         stepFor(b, 2);
         expect(b.wrongPicks).toHaveLength(k);
         expect(b.signs.every((s) => s.st === 'shelf')).toBe(true);
      }
      expect(b.drain().filter((e) => e.type === 'out')).toHaveLength(5);
      expect([b.caught, b.won]).toEqual([0, false]);
      expect(intoBasket(b, 'Base')).toBe(true);
   });
   it('doing nothing changes nothing', () => {
      const b = createBasket({ rng: seeded(5) });
      stepFor(b, 90);
      expect([b.caught, b.won, b.signs.every((s) => s.st === 'shelf')]).toEqual([0, false, true]);
   });
   it('fresh starts use every place for Base, and it never stays in the same one', () => {
      const c = count3(Array.from({ length: 30 }, (_, k) => createBasket({ rng: seeded(700 + k) }).signs.findIndex((s) => s.net === 'Base')));
      expect(c.every((n) => n > 0 && n <= 20), String(c)).toBe(true);
      const b = createBasket({ rng: seeded(11) });
      for (let i = 0; i < 20; i++) {
         const before = b.signs.findIndex((s) => s.net === 'Base');
         b.lay();
         expect(b.signs.findIndex((s) => s.net === 'Base')).not.toBe(before);
      }
   });
});
