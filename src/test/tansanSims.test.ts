import { describe, expect, it } from 'vitest';

import { BITE, COUNTDOWN, DT, RACES } from '@/views/tansan/config';
import { createBangka } from '@/views/tansan/sims/bangka';
import { createBite, GROUND_Y, MOUTH_Y, snapX } from '@/views/tansan/sims/bite';
import { createMunch } from '@/views/tansan/sims/munch';
import { fullLength, passedAuto, PEEL, peelDir, startEdge } from '@/views/tansan/sims/peel';
import { rivalAt, type RivalPace, seededRng } from '@/views/tansan/sims/race';
import { hiddenGiveUpMs } from '@/views/tansan/GameLayer';
import { FIELD_H, FIELD_W, fitField } from '@/views/tansan/render/games';
import { createTug } from '@/views/tansan/sims/tug';

const rivals = (pio: number, kiko: number, tala: number): RivalPace[] => [
   { id: 'pio', target: pio, a: 0.18, f: 1.6, ph: 0.3 },
   { id: 'kiko', target: kiko, a: 0.2, f: 2.1, ph: 0.7 },
   { id: 'tala', target: tala, a: 0.14, f: 1.2, ph: 0.1 }
];

/** Step a sim until it is done, calling `each(t)` before every step (t = sim time). */
function run<R extends { t: number; done: boolean }>(sim: { step: (dt?: number) => void; core: { R: R } }, each?: (t: number) => void, maxSecs = 60): R {
   let n = 0;
   while (!sim.core.R.done && n < maxSecs / DT) {
      each?.(sim.core.R.t);
      sim.step(DT);
      n++;
   }
   return sim.core.R;
}

/** A steady tapper: fires `fn` at `perSec` while the window [from, to) is open. */
const every = (perSec: number, fn: () => void, from = -99, to = 99) => {
   let next = from;
   return (t: number) => {
      if (t < from || t >= to) return;
      while (t >= next) {
         fn();
         next += 1 / perSec;
      }
   };
};

describe('race core', () => {
   it('counts down 3-2-1, then Go, and runs exactly its seconds', () => {
      const m = createMunch(rivals(50, 70, 95));
      expect(m.core.R.t).toBeCloseTo(-COUNTDOWN);
      expect(m.core.banner()).toBe('n3');
      let sawGo = false;
      let sawTwo = false;
      let ranFor = 0;
      run(m, () => {
         const b = m.core.banner();
         if (b === 'n2') sawTwo = true;
         if (b === 'go') sawGo = true;
         if (m.core.R.running) ranFor += DT;
      });
      expect(sawTwo && sawGo).toBe(true);
      expect(ranFor).toBeGreaterThan(RACES.munch.secs - 0.02);
      expect(ranFor).toBeLessThan(RACES.munch.secs + 0.02);
      expect(m.core.banner()).toBe('time');
   });
   it('rival pace starts at 0, never goes past or back, ends exactly on target', () => {
      const rng = seededRng(7);
      for (let i = 0; i < 60; i++) {
         const r: RivalPace = { id: 'kiko', target: Math.floor(rng() * 120), a: 0.12 + rng() * 0.14, f: 1 + rng() * 1.5, ph: rng() };
         let prev = 0;
         expect(rivalAt(r, 0)).toBe(0);
         for (let u = 0; u <= 1.0001; u += 0.02) {
            const v = rivalAt(r, u);
            expect(v).toBeGreaterThanOrEqual(prev);
            expect(v).toBeLessThanOrEqual(r.target);
            prev = v;
         }
         expect(rivalAt(r, 1)).toBe(r.target);
      }
   });
   it('the trace stamps every input with its fixed step', () => {
      const m = createMunch(rivals(50, 70, 95));
      run(m, every(5, () => m.tap(), 0.5, 1.5));
      expect(m.core.R.trace.length).toBeGreaterThanOrEqual(5);
      const ticks = m.core.R.trace.map((e) => e.tick);
      expect([...ticks].sort((a, b) => a - b)).toEqual(ticks);
      expect(m.core.R.trace.every((e) => e.tick >= COUNTDOWN / DT - 1)).toBe(true);
   });
});

describe('Bamboo Munch', () => {
   it('a fast tapper (13/s) beats even the quickest rival', () => {
      const m = createMunch(rivals(54, 72, 104));
      const R = run(m, every(13, () => m.tap()));
      expect(R.score).toBeGreaterThan(104);
      expect(R.score).toBeLessThanOrEqual(RACES.munch.capRate * RACES.munch.secs);
   });
   it('a slow tapper (3/s) scores but stays behind the slow rival', () => {
      const m = createMunch(rivals(50, 70, 95));
      const R = run(m, every(3, () => m.tap()));
      expect(R.score).toBeGreaterThan(0);
      expect(R.score).toBeLessThan(50);
   });
   it('doing nothing gets nothing', () => {
      const m = createMunch(rivals(50, 70, 95));
      expect(run(m).score).toBe(0);
   });
   it('taps before Go and after time never count', () => {
      const m = createMunch(rivals(50, 70, 95));
      run(m, every(20, () => m.tap(), -COUNTDOWN, 0));
      expect(m.core.R.score).toBe(0);
      const m2 = createMunch(rivals(50, 70, 95));
      run(m2, every(20, () => m2.tap(), RACES.munch.secs + DT, 99));
      expect(m2.core.R.score).toBe(0);
      expect(m2.core.R.trace.length).toBeGreaterThan(0);
      expect(m2.core.R.trace.every((e) => !e.ok)).toBe(true);
   });
   it('more than 15 a second is dropped', () => {
      const m = createMunch(rivals(50, 70, 95));
      const R = run(m, every(40, () => m.tap()));
      expect(R.score).toBeLessThanOrEqual(RACES.munch.capRate * RACES.munch.secs + RACES.munch.burst);
      expect(R.score).toBeGreaterThan(140);
      expect(R.dropped).toBeGreaterThan(200);
   });
});

describe("Moodeng's Big Bite", () => {
   const tracker = (b: ReturnType<typeof createBite>) => () => {
      const live = b.S.pieces.filter((p) => !p.missed && !p.chili).sort((x, y) => y.y - x.y);
      if (live.length) b.down(1, live[0].x);
      else {
         const ch = b.S.pieces.find((p) => !p.missed && p.chili);
         if (ch) b.down(1, ch.x > 160 ? ch.x - 112 : ch.x + 112);
      }
   };
   it('a tracker survives the whole round, catches nearly everything and beats the slow rival', () => {
      const b = createBite(rivals(11, 19, 28), { seed: 21 });
      let maxLanded = 0;
      const tr = tracker(b);
      const R = run(b, (t) => {
         if (t >= 0) tr();
         maxLanded = Math.max(maxLanded, b.S.landed);
      });
      expect(R.out).toBe(false);
      expect(maxLanded).toBeLessThan(BITE.maxLanded);
      expect(R.score).toBeGreaterThan(11);
      expect(R.score).toBeGreaterThanOrEqual(b.S.spawned - 6 - b.S.chili * 3);
      expect(b.S.colCounts.every((n) => n > 0)).toBe(true);
      expect(b.S.speed).toBeLessThanOrEqual(BITE.fall[1] + 1e-6);
      expect(b.S.speed).toBeGreaterThan(200);
   });
   it('pieces come 1 to 3 columns wide inside the 5 columns', () => {
      const b = createBite(rivals(11, 19, 28), { seed: 3 });
      const seen = new Set<number>();
      run(b, () => {
         for (const p of b.S.pieces) {
            seen.add(p.w);
            expect(p.col).toBeGreaterThanOrEqual(0);
            expect(p.col + p.w).toBeLessThanOrEqual(BITE.cols);
         }
         if (b.core.R.t >= 0) tracker(b)();
      });
      expect([...seen].sort()).toEqual([1, 2, 3]);
   });
   it('doing nothing: three land, the round ends early, nothing won', () => {
      const b = createBite(rivals(11, 19, 28), { seed: 33 });
      let maxLanded = 0;
      const R = run(b, () => (maxLanded = Math.max(maxLanded, b.S.landed)));
      expect(R.out).toBe(true);
      expect(b.S.landed).toBe(3);
      expect(maxLanded).toBeLessThanOrEqual(3);
      expect(R.score).toBe(0);
      expect(R.t).toBeLessThan(20);
      expect(b.core.banner()).toBe('oops');
   });
   it('same seed, same food: the race replays exactly', () => {
      const a = createBite(rivals(11, 19, 28), { seed: 99 });
      const b = createBite(rivals(11, 19, 28), { seed: 99 });
      run(a, tracker(a));
      run(b, tracker(b));
      expect(a.core.R.score).toBe(b.core.R.score);
      expect(a.S.colCounts).toEqual(b.S.colCounts);
   });
   it('snaps to half-column stops and ignores aiming before Go', () => {
      expect(snapX(0)).toBe(BITE.x0 + BITE.colW / 2);
      expect(snapX(999)).toBe(BITE.x0 + (BITE.cols * 2 - 1) * (BITE.colW / 2));
      const b = createBite(rivals(1, 1, 1), { seed: 1 });
      b.down(1, 40);
      expect(b.S.touched).toBe(false);
      expect(MOUTH_Y).toBeLessThan(GROUND_Y);
   });
});

describe('Tug of War', () => {
   const go = () => {
      const g = createTug(rivals(19, 27, 41));
      while (!g.core.R.running) g.step(DT);
      return g;
   };
   const swipe = (g: ReturnType<typeof createTug>, id: number, x0: number, dx: number, ms: number, steps: number, t0: number) => {
      g.down(id, x0, t0);
      for (let k = 1; k <= steps; k++) g.move(id, x0 + (dx * k) / steps, t0 + (ms * k) / steps);
      g.up(id);
      return g.core.R.score;
   };
   it('34 px is too short, backwards and slow drags never count', () => {
      const g = go();
      expect(swipe(g, 1, 60, 34, 60, 3, 0)).toBe(0);
      expect(swipe(g, 2, 260, -120, 60, 4, 100)).toBe(0);
      expect(swipe(g, 3, 60, 60, 1800, 3, 200)).toBe(0);
   });
   it('a quick 60 px swipe is one pull, and a long swipe is still one pull', () => {
      const g = go();
      expect(swipe(g, 1, 60, 60, 60, 3, 0)).toBe(1);
      for (let i = 0; i < 40; i++) g.step(DT);
      expect(swipe(g, 2, 60, 220, 120, 8, 500)).toBe(2);
   });
   it('going back first and then right counts from the turning point', () => {
      const g = go();
      g.down(1, 200, 0);
      g.move(1, 150, 50);
      g.move(1, 185, 100);
      expect(g.core.R.score).toBe(0);
      g.move(1, 192, 120);
      expect(g.core.R.score).toBe(1);
   });
   it('at most 8 pulls a second; a fast swiper scores and pulls the shark out', () => {
      const g = createTug(rivals(19, 27, 41));
      let id = 0;
      let ms = 0;
      const R = run(
         g,
         every(20, () => {
            id++;
            ms += 50;
            g.down(id, 80, ms);
            g.move(id, 110, ms + 5);
            g.move(id, 150, ms + 10);
            g.up(id);
         }, 0, 99)
      );
      expect(R.score).toBeLessThanOrEqual(RACES.tug.capRate * RACES.tug.secs);
      expect(R.score).toBeGreaterThan(41);
      expect(g.S.shark).toBe(true);
   });
   it('doing nothing: the shark gets away, 0 pulls', () => {
      const g = createTug(rivals(19, 27, 41));
      expect(run(g).score).toBe(0);
      expect(g.S.shark).toBe(false);
   });
   it('the tap version counts Pull taps; swipes do nothing there', () => {
      const g = createTug(rivals(19, 27, 41), { tapMode: true });
      const R = run(
         g,
         every(5, () => {
            g.act();
            g.down(9, 0, 0);
            g.move(9, 200, 10);
         })
      );
      expect(R.score).toBeGreaterThanOrEqual(38);
      expect(R.score).toBeLessThanOrEqual(42);
   });
});

describe('Bangka Race', () => {
   const go = () => {
      const b = createBangka(rivals(52, 68, 93));
      while (!b.core.R.running) b.step(DT);
      return b;
   };
   it('only alternating strokes count; the same side twice wobbles', () => {
      const b = go();
      expect(b.stroke('L')).toBe(true);
      expect(b.stroke('L')).toBe(false);
      expect(b.S.same).toBe(1);
      expect(b.S.wob).toBeGreaterThan(0);
      for (let i = 0; i < 20; i++) b.step(DT);
      expect(b.stroke('R')).toBe(true);
      expect(b.core.R.score).toBe(2);
   });
   it('one thumb alternating at 10/s wins past the quickest rival', () => {
      const b = createBangka(rivals(52, 68, 98));
      let k = 0;
      const R = run(b, every(11, () => b.stroke(k++ % 2 ? 'R' : 'L')));
      expect(R.score).toBeGreaterThan(98);
   });
   it('never more than 12 a second', () => {
      const b = createBangka(rivals(52, 68, 93));
      let k = 0;
      const R = run(b, every(50, () => b.stroke(k++ % 2 ? 'R' : 'L')));
      expect(R.score).toBeLessThanOrEqual(RACES.bangka.capRate * RACES.bangka.secs);
      expect(R.dropped).toBeGreaterThan(20);
   });
   it('mashing one side gets one stroke; doing nothing gets nothing', () => {
      const b = createBangka(rivals(52, 68, 93));
      expect(run(b, every(10, () => b.stroke('L'))).score).toBe(1);
      const b2 = createBangka(rivals(52, 68, 93));
      expect(run(b2).score).toBe(0);
   });
   it('strokes before Go do not count', () => {
      const b = createBangka(rivals(52, 68, 93));
      let k = 0;
      run(b, every(8, () => b.stroke(k++ % 2 ? 'R' : 'L'), -COUNTDOWN, 0));
      expect(b.core.R.score).toBe(0);
   });
});

describe('cap peel geometry', () => {
   it('a short drag springs back; past the line it peels itself', () => {
      const E = startEdge();
      expect(passedAuto(E, [E[0] + 20, E[1] - 20])).toBe(false);
      const dir = peelDir(E, [PEEL.c, PEEL.c]);
      const L = fullLength(E, dir);
      expect(passedAuto(E, [E[0] + dir[0] * L * 0.6, E[1] + dir[1] * L * 0.6])).toBe(true);
   });
});

describe('per-second score (game_finish p_trace)', () => {
   it('sums to the score in every game and never runs past the race', () => {
      const m = createMunch(rivals(50, 70, 95));
      run(m, every(9, () => m.tap()));
      expect(m.core.R.perSec.reduce((a, b) => a + b, 0)).toBe(m.core.R.score);
      expect(m.core.R.perSec.length).toBeLessThanOrEqual(RACES.munch.secs);
      const b = createBite(rivals(11, 19, 28), { seed: 21 });
      run(b, (t) => {
         if (t < 0) return;
         const live = b.S.pieces.filter((p) => !p.missed).sort((x, y) => y.y - x.y);
         if (live.length) b.down(1, live[0].x);
      });
      expect(b.core.R.perSec.reduce((a, c) => a + c, 0)).toBe(b.core.R.score);
      const g = createBangka(rivals(52, 68, 93));
      let k = 0;
      run(g, every(9, () => g.stroke(k++ % 2 ? 'R' : 'L')));
      expect(g.core.R.perSec.reduce((a, c) => a + c, 0)).toBe(g.core.R.score);
   });
});

describe('contract #20: per-second caps and Big Bite per-second arrays', () => {
   it('no second ever counts more than the cap, even with the burst', () => {
      const m = createMunch(rivals(1, 1, 1));
      run(m, every(60, () => m.tap()));
      expect(Math.max(...m.core.R.perSec)).toBeLessThanOrEqual(RACES.munch.capRate);
      expect(m.core.R.perSec.reduce((a, c) => a + c, 0)).toBe(m.core.R.score);
      const g = createBangka(rivals(1, 1, 1));
      let k = 0;
      run(g, every(60, () => g.stroke(k++ % 2 ? 'R' : 'L')));
      expect(Math.max(...g.core.R.perSec)).toBeLessThanOrEqual(RACES.bangka.capRate);
      expect(g.core.R.perSec.reduce((a, c) => a + c, 0)).toBe(g.core.R.score);
   });
   it('Big Bite: score never above swallowed; landed adds up to 3 when doing nothing', () => {
      const b = createBite(rivals(11, 19, 28), { seed: 33 });
      run(b);
      expect(b.S.landedPerSec.reduce((x, y) => x + y, 0)).toBe(3);
      const c = createBite(rivals(11, 19, 28), { seed: 21 });
      run(c, (t) => {
         if (t < 0) return;
         const live = c.S.pieces.filter((p) => !p.missed).sort((x, y) => y.y - x.y);
         if (live.length) c.down(1, live[0].x);
      });
      expect(c.core.R.score).toBeLessThanOrEqual(c.S.swallowed.reduce((x, y) => x + y, 0));
   });
});

describe('hidden tab', () => {
   it('gives a race up well inside the server window (duration + 90 s)', () => {
      expect(hiddenGiveUpMs({ windowS: 100, durationS: 10 })).toBe(70000);
      expect(hiddenGiveUpMs({ windowS: 0, durationS: 30 })).toBe(70000);
   });
});

describe('the play field fits the screen (games phone fix)', () => {
   // css play-area sizes: iPhone 13 Safari, iPhone SE, Pixel 7, 430 wide, landscape, a zoomed-in 195 px layer
   const areas: [number, number][] = [
      [390, 492],
      [390, 612],
      [320, 396],
      [320, 516],
      [412, 667],
      [430, 760],
      [844, 238],
      [195, 300]
   ];
   it.each(Object.entries(FIELD_H))('%s: the whole 320-wide field, at least its full height, centred', (_g, minH) => {
      for (const [w, h] of areas) {
         const f = fitField(w, h, minH);
         expect(FIELD_W * f.k).toBeLessThanOrEqual(w + 1e-6);
         expect(f.H).toBeGreaterThanOrEqual(minH - 1e-6);
         expect(f.W * f.k).toBeCloseTo(w, 6);
         expect(f.H * f.k).toBeCloseTo(h, 6);
         expect(f.ox).toBeGreaterThanOrEqual(-1e-6);
         expect(f.ox * 2 + FIELD_W).toBeCloseTo(f.W, 6);
      }
   });
});
