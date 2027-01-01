// Morning Rush, the livelier pictures (2027-01-01): which drawing of a customer is shown, in which order the pictures
// are asked for, the road Moodeng walks, and that none of it touches the rules.
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { levelRows } from '@/test/rushServer';
import { parseLevel } from '@/views/tansan/rush/api';
import { BITS, LIKELY, MOO2, MORE, nextUp } from '@/views/tansan/rush/more';
import { arrivalOrder, crowdOf, GUEST, guestFrame, guestSheet, HAPPY, HELLO, OH, type Shown } from '@/views/tansan/rush/poses';
import { rowOf, ROWS, spotAt, wayAlong } from '@/views/tansan/rush/route';
import { PICTURES } from '@/views/tansan/rush/scene';
import { planRush, type Who } from '@/views/tansan/rush/sim';

const WAITING = [Infinity];
const guest = (over: Partial<Shown> = {}): Shown => ({ who: 'pio', slot: 0, state: 'wait', since: 0, left: 600, patience: 600, ...over });
/** Every frame shown from tick a to tick b, each change once. */
const seen = (g: (tick: number) => Shown, a: number, b: number, landed = WAITING) => {
   const out: number[] = [];
   for (let t = a; t < b; t++) {
      const f = guestFrame(g(t), landed, t, false);
      if (out[out.length - 1] !== f) out.push(f);
   }
   return out;
};

describe('the drawing of a customer', () => {
   it('walks in breathing, says hello, then waits calmly with a blink and a look aside', () => {
      expect(new Set(seen(() => guest({ state: 'walk' }), 0, 27))).toEqual(new Set([0, 1]));
      expect(guestFrame(guest(), WAITING, HELLO - 1, false)).toBe(15);
      expect(new Set(seen(() => guest(), HELLO, HELLO + 252))).toEqual(new Set([0, 1, 2, 3]));
   });
   it('no two at the counter blink together', () => {
      for (let t = HELLO; t < 2000; t++)
         expect([0, 1, 2].filter((slot) => guestFrame(guest({ slot }), WAITING, t, false) === 2).length).toBeLessThan(2);
   });
   it('worried between 55% and 30%, then calling out, quicker; lola stays gentle', () => {
      const run = (who: Who, from: number, to: number) => seen((t) => guest({ who, left: 1000 - t, patience: 1000 }), from, to);
      expect(run('pio', 451, 699)).toEqual([4, 5, 4, 5, 4, 5, 4, 5, 4, 5]);
      const late = run('pio', 701, 999);
      expect(late.slice(0, 4)).toEqual([6, 7, 6, 7]);
      expect(new Set(late)).toEqual(new Set([6, 7]));
      expect(run('hen', 701, 999).length).toBeLessThan(late.length / 2);
   });
   it('"oh!" at every bread, then back to how they were waiting', () => {
      const g = guest({ left: 250 });
      expect(guestFrame(g, [100, Infinity], 99, false)).toBe(4);
      expect(guestFrame(g, [100, Infinity], 100, false)).toBe(8);
      expect(guestFrame(g, [100, Infinity], 100 + OH - 1, false)).toBe(8);
      expect(guestFrame(g, [100, Infinity], 100 + OH, false)).toBeGreaterThan(3);
      expect(guestFrame(g, [100, Infinity], 100 + OH, false)).toBeLessThan(6);
   });
   it('served: the bread must land first, then hugs, smells, cheers and goes with a wave', () => {
      const g = guest({ state: 'served', since: 82 });
      expect(guestFrame(g, [100], 99, false)).toBeLessThan(4);
      expect(seen(() => g, 100, 100 + HAPPY + 20, [100])).toEqual([8, 9, 10, 11, 12]);
   });
   it('missed: sad where they stand, then turned to go', () => {
      expect(seen(() => guest({ state: 'missed', since: 50, left: 0 }), 50, 90)).toEqual([13, 14]);
   });
   it('motion off: one still drawing for each state, and it never changes by itself', () => {
      const still = (g: Shown, landed = WAITING) => new Set(Array.from({ length: 300 }, (_, i) => guestFrame(g, landed, 200 + i, true)));
      expect(still(guest({ state: 'walk' }))).toEqual(new Set([0]));
      expect(still(guest())).toEqual(new Set([0]));
      expect(still(guest({ left: 300 }))).toEqual(new Set([4]));
      expect(still(guest({ left: 100 }))).toEqual(new Set([7]));
      expect(still(guest({ state: 'served' }), [150])).toEqual(new Set([11]));
      expect(still(guest({ state: 'missed', left: 0 }))).toEqual(new Set([13]));
   });
});

describe('the pictures that come behind', () => {
   it('in the order the customers of this run arrive, each once', () => {
      const level = parseLevel(levelRows()[11])!;
      const plan = planRush(level, 7);
      const order = arrivalOrder(plan);
      expect(new Set(order).size).toBe(order.length);
      expect(order[0]).toBe(plan[0].who);
      order.forEach((w, i) => expect(plan.findIndex((p) => p.who === w)).toBeGreaterThanOrEqual(i));
      expect(new Set(order)).toEqual(new Set(plan.map((p) => p.who)));
   });
   it('two at a time; one that is slow or never comes does not hold up the rest', () => {
      const is = (s: Record<string, 'way' | 'slow' | 'here'>) => (n: string) => s[n] ?? 'no';
      const line = ['a', 'b', 'c', 'd'];
      expect(nextUp(line, is({}))).toEqual(['a', 'b']);
      expect(nextUp(line, is({ a: 'way', b: 'way' }))).toEqual([]);
      expect(nextUp(line, is({ a: 'here', b: 'way' }))).toEqual(['c']);
      expect(nextUp(line, is({ a: 'slow', b: 'slow' }))).toEqual(['c', 'd']);
   });
   it('a level needs none of them, and those asked for on the street come in nearly every level', () => {
      expect(PICTURES.filter((p) => MORE.includes(p))).toEqual([]);
      for (const row of levelRows()) {
         const came = new Set(planRush(parseLevel(row)!, 7).map((p) => p.who));
         expect(LIKELY.filter((w) => came.has(w)).length).toBeGreaterThanOrEqual(5);
      }
   });
   it('each sheet is 4 x 4 cells of what the code cuts, and light', () => {
      const size = (name: string): [number, number] => {
         const b = readFileSync(`public/tansan/${name}`);
         expect(b.toString('latin1', 12, 16)).toBe('VP8X');
         return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
      };
      const kb = (name: string) => statSync(`public/tansan/${name}`).size / 1024;
      for (const who of Object.keys(GUEST) as Who[]) {
         expect(size(guestSheet(who)), who).toEqual([GUEST[who].w * 4, GUEST[who].h * 4]);
         expect(kb(guestSheet(who)), who).toBeLessThan(56);
      }
      expect(size(BITS)).toEqual([384, 384]);
      expect(size('rush/walk.webp')).toEqual([165 * 4, 156 * 4]);
      expect(kb(MOO2)).toBeLessThan(61);
      expect(kb('rush/walk.webp')).toBeLessThan(50);
      expect(kb(BITS)).toBeLessThan(25);
   });
});

describe('the card after a level', () => {
   const f = (who: Who, happy = true) => ({ who, happy });
   it('shows who came: everyone glad when everyone was served', () => {
      const c = crowdOf([f('pio'), f('kiko'), f('pio'), f('shark')]);
      expect(c).toEqual([f('pio'), f('kiko'), f('shark')]);
   });
   it('never more than five, as many sad as the share that left, and those are the ones who did leave', () => {
      const c = crowdOf([
         f('pio'),
         f('kiko'),
         f('tala', false),
         f('cat'),
         f('maya'),
         f('gecko', false),
         f('pio'),
         f('kiko'),
         f('cat'),
         f('maya')
      ]);
      expect(c).toHaveLength(5);
      expect(c.filter((g) => !g.happy)).toEqual([f('tala', false)]);
      expect(crowdOf([f('pio', false), f('kiko', false)]).every((g) => !g.happy)).toBe(true);
      expect(crowdOf([])).toEqual([]);
   });
});

describe('the walk to the next stop', () => {
   it('along a stretch straight to it, looking where she goes', () => {
      expect(wayAlong(1, 2)).toEqual([
         { x: spotAt(1)[0], y: ROWS[0], left: false },
         { x: spotAt(2)[0], y: ROWS[0], left: false }
      ]);
      expect(wayAlong(6, 7).every((p) => p.left)).toBe(true);
   });
   it('around a bend on the road, never across the houses, and ends at the stop', () => {
      for (const [a, side] of [
         [5, 1],
         [10, -1],
         [15, 1],
         [20, -1],
         [25, 1]
      ] as const) {
         const way = wayAlong(a, a + 1);
         const mid = way.slice(1, -1);
         expect(mid.every((p) => (p.x - spotAt(a)[0]) * side > 0)).toBe(true);
         expect([way[way.length - 1].x, way[way.length - 1].y]).toEqual(spotAt(a + 1));
         expect(way[0].left).toBe(rowOf(a) % 2 === 1);
         expect(way[way.length - 1].left).toBe(!way[0].left);
      }
   });
   it('over every stop in between', () => {
      const way = wayAlong(1, 4).map((p) => p.x);
      expect(way).toEqual([1, 2, 3, 4].map((l) => spotAt(l)[0]));
   });
});
