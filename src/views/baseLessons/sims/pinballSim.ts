// Pinball (Game B, before the first cash-out): get the coin into the BASE lane twice.
// Pure simulation ported from the prototype's init.gb: fixed-step physics in table units (320 x 420),
// DT = 1/480 s, `advance(dt)` runs round(dt / DT) steps. No DOM, no sound: what happened is pushed to
// `events` and the React shell (PinballGame.tsx) turns it into words, sound and buzz.

import { type BaseApp, type Net, orderWithBaseMoved, type Rng, wrongNets } from '@/views/baseLessons/networks';

export const TW = 320;
export const TH = 420;
export const R = 10;
const G = 640;
const VMAX = 1050;
export const DT = 1 / 480;
export const FL = 50;
const FR = 7;
export const LANE_Y = 70;
export const TU = { flip: 23, sling: 300, kick: 170, bumpE: 1.6, laneY: 80, nudge: 700, nudgeY: 380 };

// walls: [x1, y1, x2, y2, thickness, restitution, kick]
export type Wall = [number, number, number, number, number, number, number?];
export const WALLS: Wall[] = [
   [6, 6, 6, 300, 0, 0.45],
   [6, 6, 314, 6, 0, 0.45],
   [314, 6, 314, 412, 0, 0.45],
   [286, 392, 314, 392, 0, 0.2],
   [286, 150, 286, 420, 0, 0.45],
   [6, 300, 74, 360, 0, 0.4],
   [286, 300, 218, 360, 0, 0.4]
];
for (let i = 0; i < 12; i++) {
   // top-right curve: plunger lane -> playfield
   const a1 = (-i * Math.PI) / 24;
   const a2 = (-(i + 1) * Math.PI) / 24;
   WALLS.push([254 + 60 * Math.cos(a1), 150 + 60 * Math.sin(a1), 254 + 60 * Math.cos(a2), 150 + 60 * Math.sin(a2), 0, 0.45]);
}
WALLS.push([254, 6, 254, 90, 0, 0.4]);
// slingshot kickers above the flippers: the long face kicks the ball up and toward the middle
export const SLINGS: [number, number][][] = [
   [
      [24, 262],
      [24, 302],
      [64, 328]
   ],
   [
      [268, 262],
      [268, 302],
      [228, 328]
   ]
];
for (const [a, b, c] of SLINGS) {
   WALLS.push([a[0], a[1], c[0], c[1], 2, 0.45, -1], [a[0], a[1], b[0], b[1], 2, 0.4], [b[0], b[1], c[0], c[1], 2, 0.4]);
}

export type Side = 'L' | 'R';
export type Lane = { net: Net; x0: number; x1: number };
export type Bumper = { x: number; y: number; r: number; f: number; nx?: number; ny?: number };
export type Flipper = { px: number; py: number; rest: number; up: number; side: Side; a: number; w: number };
export type PinballState = 'ready' | 'play' | 'scored' | 'drain' | 'done';
export type PinballEvent =
   | { type: 'launch' }
   | { type: 'bump' }
   | { type: 'wrong'; net: Net }
   | { type: 'scored'; score: number }
   | { type: 'won' }
   | { type: 'drain' }
   | { type: 'relaunch' };

export type Pinball = ReturnType<typeof createPinball>;

export function createPinball(opts: { app?: BaseApp | null; rng?: Rng } = {}) {
   const rng = opts.rng ?? Math.random;
   const nets: Net[] = ['Base', ...wrongNets(opts.app)];
   const bumpers: Bumper[] = [
      { x: 80, y: 196 },
      { x: 204, y: 184 },
      { x: 142, y: 262 }
   ].map((b) => ({ ...b, r: 22, f: 0 }));
   const flippers: Flipper[] = [
      { px: 82, py: 370, rest: 28, up: -30, side: 'L' as Side },
      { px: 210, py: 370, rest: 152, up: 210, side: 'R' as Side }
   ].map((f) => ({ ...f, a: (f.rest * Math.PI) / 180, w: 0 }));

   const S = {
      state: 'ready' as PinballState,
      ball: { x: 300, y: 381, vx: 0, vy: 0 },
      lanes: [] as Lane[],
      posts: [] as Wall[],
      score: 0,
      won: false,
      noProg: 0,
      still: 0,
      pull: 0,
      charging: false,
      t: 0,
      timer: 0,
      lastBase: -1,
      hold: { L: new Map<string | number, 1>(), R: new Map<string | number, 1>() },
      key: { L: false, R: false },
      log: [] as string[],
      trail: [] as [number, number][],
      flipped: 0,
      mood: 'hope' as 'hope' | 'cheer' | 'oops',
      moodT: 0,
      red: null as Net | null,
      redT: 0,
      inLane: false,
      slingT: 0,
      slingAt: [0, 0] as [number, number],
      flipHitT: -9,
      bumps: 0,
      hitLane: null as Lane | null,
      wrongPicks: [] as Net[],
      events: [] as PinballEvent[],
      bumpers,
      flippers
   };
   const emit = (e: PinballEvent) => S.events.push(e);

   function layLanes() {
      const ord = orderWithBaseMoved(nets, S.lastBase, rng);
      S.lastBase = ord.indexOf('Base');
      let x = 6;
      S.lanes = ord.map((n) => {
         const w = n === 'Base' ? 110 : 69;
         const l = { net: n, x0: x, x1: x + w };
         x += w;
         return l;
      });
      S.posts = S.lanes.slice(0, 2).map((l): Wall => [l.x1, 6, l.x1, 84, 3, 0.5]);
   }
   layLanes();

   const toReady = () => {
      S.state = 'ready';
      S.ball = { x: 300, y: 381, vx: 0, vy: 0 };
      S.pull = 0;
      S.trail = [];
   };
   const mood = (m: typeof S.mood, t = 0) => {
      S.mood = m;
      S.moodT = t;
   };

   function hitSeg(
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      th: number,
      e: number,
      kick?: number,
      vs?: (x: number, y: number) => [number, number]
   ) {
      const b = S.ball;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const L2 = dx * dx + dy * dy;
      let t = L2 ? ((b.x - x1) * dx + (b.y - y1) * dy) / L2 : 0;
      t = Math.max(0, Math.min(1, t));
      const qx = x1 + t * dx;
      const qy = y1 + t * dy;
      let nx = b.x - qx;
      let ny = b.y - qy;
      const d = Math.hypot(nx, ny);
      const m = R + th;
      if (d >= m || d === 0) return 0;
      nx /= d;
      ny /= d;
      b.x = qx + nx * m;
      b.y = qy + ny * m;
      const sx = vs ? vs(qx, qy) : [0, 0];
      let rx = b.vx - sx[0];
      let ry = b.vy - sx[1];
      const vn = rx * nx + ry * ny;
      if (vn < 0) {
         rx -= (1 + e) * vn * nx;
         ry -= (1 + e) * vn * ny;
         const tx = -ny;
         const ty = nx;
         const vt = rx * tx + ry * ty;
         rx -= vt * tx * 0.02;
         ry -= vt * ty * 0.02;
         if (kick && -vn > 40) {
            const kk = kick < 0 ? TU.sling : kick;
            rx += nx * kk;
            ry += ny * kk;
            S.slingT = S.t;
            S.slingAt = [qx, qy];
            emit({ type: 'bump' });
         }
      }
      b.vx = rx + sx[0];
      b.vy = ry + sx[1];
      return vn < 0 ? -vn : 0;
   }

   function scored(l: Lane) {
      const b = S.ball;
      S.state = 'scored';
      S.timer = 1.2;
      S.hitLane = l;
      S.log.push(l.net);
      b.vx = b.vy = 0;
      b.y = 48;
      b.x = (l.x0 + l.x1) / 2;
      S.trail = [];
      S.score++;
      S.noProg = 15;
      mood('cheer', 1.6);
      if (S.score >= 2) {
         S.won = true;
         emit({ type: 'won' });
      } else emit({ type: 'scored', score: S.score });
   }

   function wrong(l: Lane) {
      const b = S.ball;
      S.inLane = true;
      S.log.push(l.net);
      S.red = l.net;
      S.redT = 0.9;
      b.vy = Math.max(160, Math.abs(b.vy) * 0.25);
      b.vx *= 0.3;
      b.y = LANE_Y;
      mood('oops', 1.6);
      S.wrongPicks.push(l.net);
      emit({ type: 'wrong', net: l.net });
   }

   function step(dt: number) {
      S.t += dt;
      const b = S.ball;
      for (const f of flippers) {
         const up = f.side === 'L' ? S.key.L || S.hold.L.size : S.key.R || S.hold.R.size;
         const want = ((up ? f.up : f.rest) * Math.PI) / 180;
         const sp = (up ? TU.flip : 11) * dt;
         const old = f.a;
         f.a = Math.abs(want - f.a) <= sp ? want : f.a + Math.sign(want - f.a) * sp;
         f.w = (f.a - old) / dt;
      }
      for (const k of bumpers) k.f = Math.max(0, k.f - dt);
      if (S.charging) S.pull = Math.min(1, S.pull + dt * 1.1);
      if (S.state !== 'play') return;
      b.vy += G * dt;
      // nudge toward the BASE lane: only after 30 s without progress, and only on a ball the player just shot up
      // with a flipper (bumpers and launches never get it)
      const L = S.lanes.find((l) => l.net === 'Base') as Lane;
      if (S.noProg > 30 && b.vy < 0 && b.y < TU.nudgeY && b.x < 286 && S.t - S.flipHitT < 1.2) {
         const ax = Math.max(-TU.nudge, Math.min(TU.nudge, ((L.x0 + L.x1) / 2 - b.x) * 3));
         b.vx += ax * dt;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      for (const w of WALLS) hitSeg(...w);
      for (const w of S.posts) hitSeg(...w);
      for (const f of flippers) {
         const tx = f.px + FL * Math.cos(f.a);
         const ty = f.py + FL * Math.sin(f.a);
         if (hitSeg(f.px, f.py, tx, ty, FR, 0.25, 0, (x, y) => [-f.w * (y - f.py), f.w * (x - f.px)]) && Math.abs(f.w) > 1) S.flipHitT = S.t;
      }
      for (const k of bumpers) {
         const dx = b.x - k.x;
         const dy = b.y - k.y;
         const d = Math.hypot(dx, dy);
         if (d < R + k.r && d > 0) {
            const nx = dx / d;
            const ny = dy / d;
            b.x = k.x + nx * (R + k.r);
            b.y = k.y + ny * (R + k.r);
            const vn = b.vx * nx + b.vy * ny;
            if (vn < 0) {
               b.vx -= TU.bumpE * vn * nx;
               b.vy -= TU.bumpE * vn * ny;
            }
            b.vx += nx * TU.kick;
            b.vy += ny * TU.kick;
            k.f = 0.22;
            k.nx = nx;
            k.ny = ny;
            S.bumps++;
            emit({ type: 'bump' });
         }
      }
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > VMAX) {
         b.vx *= VMAX / sp;
         b.vy *= VMAX / sp;
      }
      // lanes: the ball goes up into a chute. BASE = the jeep drives off with it; a wrong jeep drops it back.
      if (b.y < TU.laneY && b.x < 254 && !S.inLane) {
         const l = S.lanes.find((l) => b.x >= l.x0 && b.x < l.x1);
         if (l) {
            if (l.net === 'Base') {
               scored(l);
               return;
            }
            wrong(l);
         }
      }
      if (S.inLane && b.y > LANE_Y + 26) S.inLane = false;
      if (b.y > TH + R + 4) {
         S.state = 'drain';
         S.timer = 0.6;
         S.log.push('drain');
         emit({ type: 'drain' });
         return;
      }
      if (b.x > 286 && b.y > 362 && sp < 30) {
         toReady();
         emit({ type: 'relaunch' });
         return;
      }
      if (sp < 10 && b.x < 286 && !(S.hold.L.size || S.hold.R.size || S.key.L || S.key.R)) {
         S.still += dt;
         if (S.still > 2.5) {
            S.still = 0;
            b.vy = -180;
            b.vx = (rng() - 0.5) * 200;
         }
      } else S.still = 0;
   }

   function advance(dt: number) {
      if (S.state === 'done') return;
      if (S.state === 'play') S.noProg += dt;
      S.moodT = Math.max(0, S.moodT - dt);
      if (!S.moodT && S.mood !== 'hope') S.mood = 'hope';
      S.redT = Math.max(0, S.redT - dt);
      if (S.state === 'scored' || S.state === 'drain') {
         S.timer -= dt;
         if (S.timer <= 0) {
            if (S.won) {
               S.state = 'done';
               return;
            }
            if (S.state === 'scored') layLanes();
            toReady();
         }
      }
      let n = Math.round(dt / DT);
      while (n-- > 0) step(DT);
      if (S.state === 'play') {
         S.trail.push([S.ball.x, S.ball.y]);
         if (S.trail.length > 7) S.trail.shift();
      }
   }

   function launch() {
      if (S.state !== 'ready' || S.won) return;
      const p = Math.max(S.pull, 0.15);
      S.state = 'play';
      S.ball.vy = -(720 + 300 * p);
      S.ball.vx = 0;
      S.pull = 0;
      S.charging = false;
      S.log.push('launch');
      emit({ type: 'launch' });
   }

   function press(side: Side, id: string | number) {
      S.hold[side].set(id, 1);
      if (!S.flipped) S.flipped = S.t || 0.001;
   }
   function release(side: Side, id: string | number) {
      S.hold[side].delete(id);
   }
   /** Test/bot helper: put the coin straight under a lane, moving up. */
   function shootAt(net: Net) {
      const l = S.lanes.find((l) => l.net === net) as Lane;
      Object.assign(S.ball, { x: (l.x0 + l.x1) / 2, y: 150, vx: 0, vy: -560 });
      S.state = 'play';
   }
   /** Frame time to fixed steps, exactly like the prototype's frame(): round(dt / DT) * DT. */
   const frameStep = (dtSeconds: number) => advance(Math.round(Math.min(0.05, dtSeconds) / DT) * DT);
   const drain = () => S.events.splice(0, S.events.length);

   return Object.assign(S, { advance, step, launch, press, release, shootAt, frameStep, drain, layLanes, toReady });
}
