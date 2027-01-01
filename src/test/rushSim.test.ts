// Morning Rush's rules, played by three bots on the levels AS THE MIGRATION WRITES THEM (rushServer.ts reads them from
// the file, there is no second copy). The difficulty contract of the design, 20 seeds a level:
//   * a correct tap every 450 ms = 3 stars on all 30 levels;
//   * a correct tap every 900 ms = at least 1 star on levels 1 to 15, and 3 stars on levels 1 to 6;
//   * a correct tap every 1.2 seconds (a slow player) = at least 1 star on levels 1 to 10;
//   * a tap on a random tray every 450 ms = never 3 stars from level 10 on.
// And no cliff: from level 4 on, patience never drops by more than about a quarter from one level to the next.
import { describe, expect, it } from 'vitest';

import { levelRows } from '@/test/rushServer';
import { parseLevel } from '@/views/tansan/rush/api';
import {
   ADULTS,
   BAKE,
   BREADS,
   createRush,
   LOCK,
   OPEN,
   planRush,
   type Rush,
   type RushLevel,
   starsFor,
   TICKS,
   TRAY
} from '@/views/tansan/rush/sim';
import { seededRng } from '@/views/tansan/sims/race';

const rows = levelRows();
const levels = rows.map((r) => parseLevel(r)!);
const SEEDS = Array.from({ length: 20 }, (_, i) => 1000 + i * 7919);

/** The next bread of whoever has the least patience left; with nothing to give, an empty tray goes into the oven. */
const correct = (r: Rush): number => {
   const waiting = r.slots.filter((g) => g?.state === 'wait').sort((a, b) => a!.left - b!.left);
   for (const g of waiting)
      for (let i = 0; i < g!.want.length; i++) {
         if (g!.got[i]) continue;
         const t = r.trays.findIndex((x) => x.bread === g!.want[i]);
         if (!r.trays[t].bakeAt && r.S.tick >= r.trays[t].lockUntil) return t;
      }
   return r.trays.findIndex((t) => r.level.oven && t.n <= 0 && !t.bakeAt);
};
function play(l: RushLevel, seed: number, everyMs: number, bot: 'correct' | 'random') {
   const r = createRush(l, seed);
   const rnd = seededRng(seed * 7 + 3);
   const every = Math.max(1, Math.round((everyMs * TICKS) / 1000));
   let next = 0;
   while (!r.S.done && r.S.tick < 60 * 300) {
      r.step();
      if (r.S.tick < next) continue;
      const t = bot === 'correct' ? correct(r) : Math.floor(rnd() * l.breads);
      if (t < 0) continue;
      r.tap(t);
      next = r.S.tick + every;
   }
   return r;
}
const stars = (r: Rush) => starsFor(r.S.served, r.level.n);

describe('the level table', () => {
   it('is thirty readable rows, and what each group of levels brings is there', () => {
      expect(levels).toHaveLength(30);
      expect(levels.every(Boolean)).toBe(true);
      const at = (n: number) => levels[n - 1];
      expect(levels.map((l) => l.level)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
      expect([1, 3, 4, 6, 7, 10, 11, 15, 16, 30].map((n) => at(n).breads)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
      expect([1, 2, 3, 10, 11, 30].map((n) => at(n).counter)).toEqual([1, 1, 2, 2, 3, 3]);
      expect([
         levels.findIndex((l) => l.oven),
         levels.findIndex((l) => l.family),
         levels.findIndex((l) => l.shark),
         levels.findIndex((l) => l.twos > 0)
      ]).toEqual([6, 7, 11, 15]);
      expect(at(1).sizes).toBe('1');
      expect(levels.slice(0, 18).every((l) => !l.sizes.includes('3'))).toBe(true);
      expect(levels.slice(20).every((l) => l.sizes.includes('3'))).toBe(true);
   });
   it('gets harder smoothly: patience never drops by more than about a quarter', () => {
      for (let i = 3; i < levels.length; i++)
         expect(levels[i].patience / levels[i - 1].patience, `level ${i + 1}`).toBeGreaterThanOrEqual(0.75);
   });
   it('a level lasts 35 to 70 seconds, and min_s is never later than the soonest it can end', () => {
      rows.forEach((row, i) => {
         // a tap in every single tick: nobody can be quicker
         const ends = SEEDS.concat([5, 77, 4242, 999983]).map((s) => play(levels[i], s, 0, 'correct').S.tick / TICKS);
         const soonest = Math.min(...ends);
         expect(row.min_s, `level ${row.level}`).toBeLessThanOrEqual(soonest);
         expect(row.min_s, `level ${row.level}`).toBeGreaterThan(soonest * 0.75);
         expect(soonest, `level ${row.level}`).toBeGreaterThan(30);
         expect(Math.max(...ends), `level ${row.level}`).toBeLessThan(75);
      });
   });
});

describe('the three bots', () => {
   it('a correct tap every 450 ms: 3 stars on all thirty', () => {
      for (const l of levels) for (const s of SEEDS) expect(stars(play(l, s, 450, 'correct')), `level ${l.level}, seed ${s}`).toBe(3);
   });
   it('a correct tap every 900 ms: 3 stars on 1 to 6, a star on 7 to 15', () => {
      for (const l of levels.slice(0, 15))
         for (const s of SEEDS)
            expect(stars(play(l, s, 900, 'correct')), `level ${l.level}, seed ${s}`).toBeGreaterThanOrEqual(l.level <= 6 ? 3 : 1);
   });
   it('a slow player, a correct tap every 1.2 seconds: a star on 1 to 10', () => {
      for (const l of levels.slice(0, 10))
         for (const s of SEEDS) expect(stars(play(l, s, 1200, 'correct')), `level ${l.level}, seed ${s}`).toBeGreaterThanOrEqual(1);
   });
   it('a random tray every 450 ms: never 3 stars from level 10 on', () => {
      for (const l of levels.slice(9))
         for (const s of SEEDS) expect(stars(play(l, s, 450, 'random')), `level ${l.level}, seed ${s}`).toBeLessThan(3);
   });
   it('nobody fails level 1: even a tap every three seconds clears it', () => {
      for (const s of SEEDS) expect(stars(play(levels[0], s, 3000, 'correct'))).toBe(3);
   });
});

describe('the rules', () => {
   const until = (r: Rush, f: () => boolean) => {
      for (let i = 0; i < 20000 && !f(); i++) r.step();
      expect(f()).toBe(true);
   };
   it('the same seed and the same taps end the same; another seed brings others', () => {
      const a = play(levels[19], 42, 600, 'correct');
      const b = createRush(levels[19], 42);
      let k = 0;
      while (!b.S.done) {
         while (k < a.inputs.length && a.inputs[k][0] === b.S.tick) b.tap(a.inputs[k++][1]);
         b.step();
      }
      expect({ ...b.S }).toEqual({ ...a.S });
      expect(planRush(levels[19], 42)).toEqual(planRush(levels[19], 42));
      expect(planRush(levels[19], 42)).not.toEqual(planRush(levels[19], 43));
   });
   it('a bread goes to the one with the least patience who still wants it', () => {
      const r = createRush({ ...levels[2], sizes: '2' }, 11);
      until(r, () => r.slots.every((g) => g?.state === 'wait'));
      const [a, b] = r.slots.map((g) => g!);
      a.want = ['pandesal', 'ensaymada'];
      b.want = ['pandesal', 'pandesal'];
      a.left = 500;
      b.left = 300;
      expect(r.tap(0)).toBe('give');
      expect([a.got, b.got]).toEqual([
         [false, false],
         [true, false]
      ]);
      a.left = 100;
      r.tap(0);
      expect(a.got).toEqual([true, false]);
      r.tap(0);
      expect(b.state).toBe('served');
      expect(r.S.served).toBe(1);
   });
   it('nobody wants it: oops, and that tray alone is locked for 0.6 s', () => {
      const r = createRush(levels[0], 3);
      until(r, () => r.slots[0]?.state === 'wait');
      const wrong = r.slots[0]!.want[0] === 'pandesal' ? 1 : 0;
      expect(r.tap(wrong)).toBe('oops');
      expect(r.tap(wrong)).toBeNull();
      expect(r.S.oops).toBe(1);
      for (let i = 0; i < LOCK; i++) r.step();
      expect(r.tap(wrong)).toBe('oops');
      expect(r.tap(1 - wrong)).toBe('give');
   });
   it('the oven: four breads, then empty, then three seconds for four more', () => {
      const r = createRush({ ...levels[6], sizes: '3', patience: 60000 }, 5);
      const give = () => {
         const g = r.slots.find((x) => x?.state === 'wait');
         if (!g) return r.step();
         g.want = g.want.map(() => 'pandesal');
         r.tap(0);
      };
      while (r.trays[0].n > 0) give();
      expect(r.tap(0)).toBe('bake');
      expect(r.tap(0)).toBeNull();
      for (let i = 0; i < BAKE - 1; i++) r.step();
      expect(r.trays[0].n).toBe(0);
      r.step();
      expect(r.trays[0].n).toBe(TRAY);
   });
   it('everyone comes and goes once, and the count adds up, with nobody at the counter too', () => {
      for (const l of [levels[0], levels[14], levels[29]]) {
         const r = createRush(l, 9);
         while (!r.S.done) r.step();
         expect([r.S.served, r.S.missed]).toEqual([0, l.n]);
      }
   });
   it('the child wants one and waits less, the lola waits longer, the shark wants three; none of them before their level', () => {
      for (const l of levels)
         for (const s of SEEDS)
            for (const c of planRush(l, s)) {
               if (c.who === 'pup') expect([c.want.length, l.family && c.patience < (l.patience * TICKS) / 1000]).toEqual([1, true]);
               else if (c.who === 'hen') expect(l.family && c.patience > (l.patience * TICKS) / 1000).toBe(true);
               else if (c.who === 'shark') expect([c.want.length, l.shark]).toEqual([3, true]);
               else expect(ADULTS).toContain(c.who);
               expect(c.want.every((b) => BREADS.indexOf(b) < l.breads)).toBe(true);
            }
      const met = new Set(SEEDS.flatMap((s) => planRush(levels[11], s).map((c) => c.who)));
      expect(met.size).toBe(9);
   });
   it('no taps count before the shop opens', () => {
      const r = createRush(levels[0], 1);
      expect(r.tap(0)).toBeNull();
      expect(OPEN).toBeGreaterThan(0);
   });
});
