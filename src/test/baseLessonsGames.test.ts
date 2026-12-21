// Physics sanity for the three Base games, with the stepped-time bots ported from the prototype's test.js / pb-stats.js.
import { describe, expect, it } from 'vitest';

import { type Net, type Rng, seeded } from '@/views/baseLessons/networks';
import { createBasket } from '@/views/baseLessons/sims/basketSim';
import { createPinball, DT, type Pinball } from '@/views/baseLessons/sims/pinballSim';
import { createToss, type Toss } from '@/views/baseLessons/sims/tossSim';

const count3 = (xs: number[]) => [0, 1, 2].map((v) => xs.filter((x) => x === v).length);

/* ---- pinball ---- */
// Casual bot: flips with a 60-180 ms reaction delay when the coin falls toward a flipper, launches with the plunger
// at a random power after a 0.6-1.4 s pause. Stepped time (0.01 s per tick), like GBBOT(secs, false).
function pinballCasual(G: Pinball, secs: number, r: Rng) {
   const st = { react: { L: -1, R: -1 }, la: -1, t: 0 };
   const tick = (dt: number) => {
      const b = G.ball;
      st.t += dt;
      if (G.state === 'ready') {
         if (st.la < 0) st.la = st.t + 0.6 + r() * 0.8;
         if (st.t >= st.la) {
            st.la = -1;
            G.pull = 0.2 + r() * 0.8;
            if (G.pull > 0.08) G.launch();
         }
      }
      for (const s of ['L', 'R'] as const) {
         const near = G.state === 'play' && b.vy > 0 && b.y > 325 && b.y < 385 && Math.abs(b.x - (s === 'L' ? 104 : 188)) < 36;
         if (near && st.react[s] < 0) st.react[s] = st.t + 0.06 + r() * 0.12;
         if (st.react[s] >= 0 && st.t >= st.react[s] && !G.hold[s].size) G.press(s, s === 'L' ? 1 : 2);
         if (st.react[s] >= 0 && st.t > st.react[s] + 0.2) {
            G.release(s, s === 'L' ? 1 : 2);
            st.react[s] = -1;
         }
      }
   };
   for (; st.t < secs && !G.won; ) {
      tick(0.01);
      G.advance(0.01);
   }
   return { t: st.t, won: G.won, score: G.score, log: G.log };
}

describe('pinball (fixed step 1/480 s)', () => {
   it('keeps the prototype step: DT = 1/480 and advance() runs round(dt / DT) steps', () => {
      expect(DT).toBeCloseTo(1 / 480, 12);
      const G = createPinball({ rng: seeded(1) });
      const t0 = G.t;
      G.advance(0.01);
      expect(G.t - t0).toBeCloseTo(5 * DT, 12);
      G.frameStep(1);
      expect(G.t - t0).toBeCloseTo(5 * DT + 24 * DT, 9); // a long frame is capped at 0.05 s
   });
   it('is winnable: the casual bot wins 12 of 12 games inside 240 game-seconds', () => {
      const times: number[] = [];
      for (let k = 0; k < 12; k++) {
         const G = createPinball({ rng: seeded(100 + k) });
         const r = pinballCasual(G, 240, seeded(900 + k));
         times.push(r.won ? Math.round(r.t) : 999);
      }
      expect(times.every((t) => t < 240), String(times)).toBe(true);
   });
   it('do-nothing never wins (the plunger needs input)', () => {
      const G = createPinball({ rng: seeded(7) });
      for (let i = 0; i < 120; i++) G.advance(1);
      expect(G.score).toBe(0);
      expect(G.won).toBe(false);
      expect(G.state).toBe('ready');
   });
   it('wrong-only never wins: 20 shots into wrong lanes are 20 wrong picks and no progress', () => {
      const G = createPinball({ rng: seeded(8) });
      for (let i = 0; i < 20; i++) {
         const wrong = G.lanes.filter((l) => l.net !== 'Base');
         G.shootAt(wrong[i % 2].net);
         G.advance(0.4);
         G.state = 'ready';
      }
      expect(G.score).toBe(0);
      expect(G.won).toBe(false);
      expect(G.wrongPicks.length).toBeGreaterThanOrEqual(20);
      expect(G.drain().filter((e) => e.type === 'wrong').length).toBeGreaterThanOrEqual(20);
   });
   it('BASE counts 1 of 2, then the lanes shuffle and BASE moves', () => {
      const G = createPinball({ rng: seeded(9) });
      const before = G.lanes.findIndex((l) => l.net === 'Base');
      G.shootAt('Base');
      G.advance(0.7);
      expect(G.score).toBe(1);
      G.advance(1.5);
      expect(G.lanes.findIndex((l) => l.net === 'Base')).not.toBe(before);
      G.shootAt('Base');
      G.advance(0.7);
      expect(G.won).toBe(true);
   });
   it('lanes are random: 30 fresh starts put BASE in every slot, no slot over 20', () => {
      const c = count3(Array.from({ length: 30 }, (_, k) => createPinball({ rng: seeded(300 + k) }).lanes.findIndex((l) => l.net === 'Base')));
      expect(c.every((n) => n > 0 && n <= 20), String(c)).toBe(true);
   });
   it('GCrypto users see ETHEREUM + POLYGON (plain USDC + USDCPOL), PDAX users WORLDCHAIN + POLYGON', () => {
      const nets = (app: 'GCrypto' | 'PDAX') => createPinball({ app, rng: seeded(1) }).lanes.map((l) => l.net).sort().join(',');
      expect(nets('GCrypto')).toBe('Base,Ethereum,Polygon');
      expect(nets('PDAX')).toBe('Base,Polygon,Worldchain');
   });
   it('launch-only (never flips) is reported; it rarely scores twice', () => {
      let wins = 0;
      for (let k = 0; k < 10; k++) {
         const G = createPinball({ rng: seeded(500 + k) });
         const r = seeded(600 + k);
         for (let t = 0; t < 60 && !G.won; t += 0.01) {
            if (G.state === 'ready') {
               G.pull = r();
               G.launch();
            }
            G.advance(0.01);
         }
         if (G.won) wins++;
      }
      expect(wins).toBeLessThanOrEqual(5);
   });
});

/* ---- basket ---- */
// A push like the prototype's real-mouse test: finger on the sign, move it to the shelf end in 8 steps over `ms`.
function push(B: ReturnType<typeof createBasket>, net: Net, ms: number, clock: { now: number }) {
   const s = B.signs.find((x) => x.net === net && x.st === 'shelf' && !x.drop);
   if (!s) return false;
   const g = B.geo();
   const x = s.x;
   const tx = g.shelfEnd + 10;
   if (!B.grab(s.x, s.y, clock.now)) return false;
   for (let i = 1; i <= 8; i++) {
      clock.now += ms / 8;
      B.step(ms / 8 / 1000);
      B.dragTo(x + ((tx - x) * i) / 8, clock.now);
   }
   B.release(clock.now);
   return true;
}
const stepFor = (B: ReturnType<typeof createBasket>, secs: number, clock?: { now: number }) => {
   for (let t = 0; t < secs; t += 0.01) {
      B.step(0.01);
      if (clock) clock.now += 10;
   }
};

describe('push into the basket', () => {
   it('is winnable: one wrong sign on purpose (bounces out), then BASE pushes win 3 catches', () => {
      for (let k = 0; k < 10; k++) {
         const B = createBasket({ rng: seeded(40 + k), w: 340, h: 330 });
         const clock = { now: 0 };
         const wrongN = B.signs.find((s) => s.net !== 'Base')!.net;
         push(B, wrongN, 420, clock);
         stepFor(B, 1.5, clock);
         expect(B.wrongPicks).toEqual([wrongN]);
         expect(B.caught).toBe(0);
         let pushes = 0;
         while (B.caught < 3 && pushes < 12) {
            if (!B.signs.find((s) => s.net === 'Base' && s.st === 'shelf' && !s.drop)) {
               stepFor(B, 0.25, clock);
               continue;
            }
            // a player glances at the swaying basket before pushing
            for (let j = 0; j < 60 && B.geo().bx < B.geo().w * 0.62; j++) stepFor(B, 0.05, clock);
            push(B, 'Base', 300 + ((k * 37 + pushes * 53) % 300), clock);
            pushes++;
            stepFor(B, 0.8, clock);
         }
         expect(B.won, `seed ${k}: ${B.log.join(',')}`).toBe(true);
         expect(B.caught).toBe(3);
      }
   });
   it('does not sway before the second catch', () => {
      const B = createBasket({ rng: seeded(3) });
      B.tapCatch();
      stepFor(B, 2);
      expect(B.sway).toBe(0);
   });
   it('do-nothing: 90 game-seconds change nothing', () => {
      const B = createBasket({ rng: seeded(5) });
      stepFor(B, 90);
      expect(B.caught).toBe(0);
      expect(B.won).toBe(false);
      expect(B.signs.every((s) => s.st === 'shelf')).toBe(true);
   });
   it('wrong-only never wins: wrong signs dropped into the basket bounce out every time', () => {
      const B = createBasket({ rng: seeded(6) });
      for (let k = 0; k < 10; k++) {
         const s = B.signs.find((x) => x.net !== 'Base' && x.st === 'shelf' && !x.drop);
         if (s) Object.assign(s, { st: 'fall', x: B.geo().shelfEnd + 1, vx: 60, vy: 0 });
         stepFor(B, 2.5);
      }
      expect(B.caught).toBe(0);
      expect(B.won).toBe(false);
      expect(B.wrongPicks.length).toBeGreaterThanOrEqual(8);
   });
   it('a sign that falls outside the basket is a miss (no wrong pick) and comes back to the shelf', () => {
      const B = createBasket({ rng: seeded(2) });
      Object.assign(B.signs[0], { st: 'fall', x: 24, y: 150, vx: 0 });
      stepFor(B, 1.5);
      expect(B.log[0]).toMatch(/^miss:/);
      expect(B.signs[0].st).toBe('shelf');
      expect(B.wrongPicks).toEqual([]);
   });
   it('slots are random: 30 fresh starts use every slot for BASE', () => {
      const c = count3(Array.from({ length: 30 }, (_, k) => createBasket({ rng: seeded(700 + k) }).signs.find((s) => s.net === 'Base')!.slot));
      expect(c.every((n) => n > 0 && n <= 20), String(c)).toBe(true);
   });
   it('BASE never comes back to the same slot after a catch', () => {
      const B = createBasket({ rng: seeded(11) });
      for (let i = 0; i < 20; i++) {
         const before = B.signs.findIndex((s) => s.net === 'Base');
         B.lay();
         expect(B.signs.findIndex((s) => s.net === 'Base')).not.toBe(before);
      }
   });
});

/* ---- coin toss ---- */
// Waits for the target jeep, holds, lets go at the window power (prototype test.js toss()).
function toss(L: Toss, target: Net, power: number | null) {
   const stepMs = (ms: number) => {
      for (let t = 0; t < ms; t += 10) L.step(0.01);
   };
   for (let k = 0; k < 3000; k++) {
      if (!L.coin && !L.charging) {
         const i = L.jeeps.indexOf(target);
         const g = L.geo();
         const x = L.jx(i) + g.jw * 0.49;
         if (Math.abs(x + 62 * ((power ?? L.want()) * 0.75 + 0.5) - g.cx) < 4) break;
      }
      stepMs(20);
   }
   L.startCharge();
   const goal = power ?? L.want();
   for (let k = 0; k < 200; k++) {
      if (Math.abs(L.p - goal) < 0.04) break;
      stepMs(10);
   }
   L.toss();
   stepMs(560);
}

describe('coin toss', () => {
   it('a weak toss is a hint only ("low"), no wrong pick', () => {
      const L = createToss({ rng: seeded(1) });
      toss(L, 'Base', 0.12);
      expect(L.log[0]).toBe('low');
      expect(L.wrongPicks).toEqual([]);
      expect(L.done).toBe(false);
   });
   it('a toss at the window of a wrong jeep is a wrong pick for that network', () => {
      const L = createToss({ rng: seeded(2) });
      const wn = L.jeeps.find((n) => n !== 'Base')!;
      toss(L, wn, null);
      expect(L.wrongPicks).toEqual([wn]);
      expect(L.done).toBe(false);
   });
   it('is winnable: a toss at the BASE window lands', () => {
      for (let k = 0; k < 10; k++) {
         const L = createToss({ rng: seeded(20 + k) });
         toss(L, 'Base', null);
         expect(L.done, `seed ${k}: ${L.log}`).toBe(true);
      }
   });
   it('do-nothing: 60 game-seconds, nothing happens', () => {
      const L = createToss({ rng: seeded(3) });
      for (let t = 0; t < 60; t += 0.01) L.step(0.01);
      expect(L.done).toBe(false);
      expect(L.log).toEqual([]);
   });
   it('wrong-only never wins', () => {
      const L = createToss({ rng: seeded(4) });
      for (let k = 0; k < 3; k++) toss(L, L.jeeps.filter((n) => n !== 'Base')[k % 2], null);
      expect(L.done).toBe(false);
      expect(L.log).toHaveLength(3);
      expect(L.log.every((x) => x !== 'Base')).toBe(true);
   });
   it('jeep order is random over 30 starts', () => {
      const c = count3(Array.from({ length: 30 }, (_, k) => createToss({ rng: seeded(800 + k) }).jeeps.indexOf('Base')));
      expect(c.every((n) => n > 0 && n <= 20), String(c)).toBe(true);
   });
});
