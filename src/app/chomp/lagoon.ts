// Shark Chomp's picture: the living lagoon. page.tsx hands over the game's state once a frame and this file draws
// it. The still parts are painted once per level (lagoonArt.ts), the characters come from lagoonCast.ts, and this
// file moves them: who stands in front of whom, ripples, splashes, light, the time of day, the floating words.
//
// Picture only: nothing here is read back by the rules. Particles, ripples and lights come from fixed pools, so a
// frame makes no garbage worth speaking of on a cheap phone.
import {
   AH,
   AW,
   bubble,
   cloudShade,
   crab,
   fish,
   fishShade,
   GLINT_FRAMES,
   glowDisc,
   hash,
   heart,
   hut,
   kelp,
   KELP_KINDS,
   LANTERNS,
   paintGlints,
   paintGround,
   paintTall,
   pointer,
   popRing,
   RING_SIZES,
   ripple,
   shade,
   spark,
   spill,
   STRIP,
   T,
   wake
} from '@/app/chomp/lagoonArt';
import { drawFood, drawHippo, drawShark, type HippoClip, warmCast } from '@/app/chomp/lagoonCast';
import { birdFly, birdPerch, butterfly, cat, CRITTER_CLIPS, dragonfly, firefly } from '@/games/pixel/art/critters';
import { EFFECT_CLIPS, speedLines, splash } from '@/games/pixel/art/effects';
import type { SharkClip } from '@/games/pixel/chars/shark';
import { type Bits, createBits, createShake, ease, type Shake } from '@/games/pixel/fx';
import { put } from '@/games/pixel/grid';
import { createLighting, type Light, MOODS, type Sky } from '@/games/pixel/light';
import { createStage, type Ctx } from '@/games/pixel/stage';
import { type ChompState, COLS, type Dir, DIRS, HIT_GRACE_MS, isFood, type Pos, ROWS, type Shark, type Tile } from '@/lib/sharkChomp';

// ── what the page tells the picture ────────────────────────────────────────────────────────────────
/** A glide from one tile to the next. */
export type Glide = { from: Pos; to: Pos; start: number; dur: number };
export const glideAt = (g: Glide, now: number): Pos => {
   const t = Math.min(1, Math.max(0, (now - g.start) / g.dur));
   return { x: g.from.x + (g.to.x - g.from.x) * t, y: g.from.y + (g.to.y - g.from.y) * t };
};
export const moving = (g: Glide, now: number) => now - g.start < g.dur && (g.from.x !== g.to.x || g.from.y !== g.to.y);

/** Little effects: the nom, eaten-shark poofs, the hit, a snack picked up or the door opening. */
export type Fx = {
   kind: 'chomp' | 'poof' | 'hit' | 'pickup';
   at: Pos;
   start: number;
   text?: string;
   flip?: boolean;
   /** Set by the picture once its splash / sparkles / shake have been set off. */
   told?: boolean;
   /** Which way the picture throws a beaten shark, clear of her face; for a nom, the way she bit (-1, 0, 1). */
   dx?: number;
   dy?: number;
};

export type LagoonView = {
   s: ChompState;
   /** Wall-clock ms, the same clock the rules use. */
   at: number;
   hippo: Glide;
   sharks: Map<number, Glide>;
   faceLeft: boolean;
   /** A direction is being held: her legs keep going between tiles and against a wall. */
   pressing: boolean;
   lungeAt: number;
   fx: Fx[];
   /** Reduced motion: no shake, no bobbing, still water, nothing drifting. */
   rm: boolean;
};
export type Lagoon = { draw: (x: Ctx, W: number, H: number, v: LagoonView) => void };

/** The time of day, by level: morning, noon, golden hour, dusk, night, and round again. */
const DAY = ['morning', 'noon', 'gold', 'dusk', 'night'] as const;
export const dayOf = (wave: number): (typeof DAY)[number] => DAY[(Math.max(1, wave) - 1) % DAY.length];

const FX_MS: Record<Fx['kind'], number> = { chomp: 700, poof: 750, hit: 600, pickup: 1100 };
const FONT =
   'ui-rounded, "SF Pro Rounded", system-ui, Roboto, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
const LEAVES = ['#46a862', '#8adc74', '#2c7a52', '#d6e86a'] as const;
const DROPS = ['#ffffff', '#d9f3ff', '#7cc6ec'] as const;
const STARS = ['#ffffff', '#ffe08a', '#ffb0c8'] as const;

type Actor = { x: number; y: number; shark: Shark | null; swim: boolean };
type Ring = { on: boolean; x: number; y: number; t: number };

/** How far through the bite she is → which picture of it (wind-up, two of mouth open, shut, two of chewing). */
const biteFrame = (ms: number) => (ms < 45 ? 0 : ms < 120 ? 1 : ms < 230 ? 2 : ms < 310 ? 3 : ms < 390 ? 4 : 5);
const BITE_MS = 450;
const HAPPY_MS = 1100;

export function createLagoon(): Lagoon {
   const stage = createStage();
   const lighting = createLighting();
   const sky: Sky = {};
   const bits: Bits = createBits(90);
   let shake: Shake | null = null;
   const glints: Array<HTMLCanvasElement | null> = [];
   let last = 0;
   let grid: Tile[][] | null = null;
   let gridWave = -1;
   let portalAt = 0;

   const actors: Actor[] = [];
   for (let i = 0; i < 12; i++) actors.push({ x: 0, y: 0, shark: null, swim: false });
   const order: Actor[] = [];
   const rings: Ring[] = [];
   for (let i = 0; i < 28; i++) rings.push({ on: false, x: 0, y: 0, t: 0 });
   let ringBeat = 0;

   const pool: Light[] = [];
   for (let i = 0; i < 48; i++) pool.push({ x: 0, y: 0, r: 1 });
   const lights: Light[] = [];
   const lamp = (x: number, y: number, r: number, power: number, color?: string) => {
      if (lights.length >= pool.length) return;
      const l = pool[lights.length];
      l.x = x;
      l.y = y;
      l.r = r;
      l.power = power;
      l.color = color;
      lights.push(l);
   };

   const ring = (x: number, y: number) => {
      let r = rings[0];
      for (const q of rings) {
         if (!q.on) {
            r = q;
            break;
         }
         if (q.t > r.t) r = q;
      }
      r.on = true;
      r.x = x;
      r.y = y;
      r.t = 0;
   };

   /** Where a glide is now, written into an actor (no new object). */
   const place = (a: Actor, g: Glide, at: number) => {
      const u = Math.min(1, Math.max(0, (at - g.start) / g.dur));
      a.x = g.from.x + (g.to.x - g.from.x) * u;
      a.y = g.from.y + (g.to.y - g.from.y) * u;
      a.swim = moving(g, at);
   };

   type Place = {
      wave: number;
      ground: HTMLCanvasElement | null;
      tall: HTMLCanvasElement | null;
      crabs: ReadonlyArray<readonly [number, number]>;
   };
   const groundOf = (s: ChompState, wave: number) => paintGround(s.grid, wave, dayOf(wave)).toCanvas();
   const standing = (p: Place, s: ChompState) => {
      const t = paintTall(s.grid, p.wave, dayOf(p.wave));
      p.tall = t.g.toCanvas();
      p.crabs = t.crabs;
   };
   let here: Place | null = null;
   /** The next level's place, painted while she is in the house, so the level starts without a hitch. */
   let ahead: Place | null = null;
   let aheadDone = false;
   let houseFrames = 0;

   /** The still parts of a level, the water's light and the characters' pictures: a little at a time. */
   const prepare = (s: ChompState): Place => {
      if (!here || here.wave !== s.wave) {
         if (ahead && aheadDone && ahead.wave === s.wave) here = ahead;
         else {
            here = { wave: s.wave, ground: groundOf(s, s.wave), tall: null, crabs: [] };
            standing(here, s);
         }
         ahead = null;
         aheadDone = false;
      } else if (glints.length < GLINT_FRAMES) glints.push(paintGlints(s.grid, glints.length).toCanvas());
      else if (!warmCast() && s.inHouse) {
         // the rocks never move, so this level's board will do; wait until the house has slid over the lagoon
         houseFrames++;
         if (houseFrames === 60) ahead = { wave: s.wave + 1, ground: groundOf(s, s.wave + 1), tall: null, crabs: [] };
         else if (houseFrames === 70 && ahead) {
            standing(ahead, s);
            aheadDone = true;
         }
      }
      if (!s.inHouse) houseFrames = 0;
      return here;
   };

   /** Seaweed that was there a moment ago and is not now: leaves fly. True when some was eaten. */
   const watchGrid = (s: ChompState, rm: boolean): boolean => {
      const before = gridWave === s.wave ? grid : null;
      grid = s.grid;
      gridWave = s.wave;
      if (!before || before === s.grid) return false;
      let gone = 0;
      let grown = 0;
      for (let y = 1; y < ROWS - 1; y++)
         for (let x = 1; x < COLS - 1; x++) {
            if (before[y][x] === 'weed' && s.grid[y][x] !== 'weed') gone++;
            else if (before[y][x] !== 'weed' && s.grid[y][x] === 'weed') grown++;
         }
      // a bite eats one, the door may clear another; more than that (or new seaweed) is a new board, not a bite
      if (!gone || gone > 2 || grown) return false;
      if (!rm)
         for (let y = 1; y < ROWS - 1; y++)
            for (let x = 1; x < COLS - 1; x++)
               if (before[y][x] === 'weed' && s.grid[y][x] !== 'weed') bits.burst(0, x * T + 12, y * T + 14, 9, 62, 0.55, 3, LEAVES);
      return true;
   };

   /** The first frame of an effect: splashes, sparkles, a shake. */
   const setOff = (f: Fx, v: LagoonView) => {
      f.told = true;
      const calm = v.rm;
      const x = f.at.x * T + 12;
      const y = f.at.y * T + 14;
      if (f.kind === 'poof') {
         const gx = f.at.x - v.s.hippo.x;
         const gy = f.at.y - v.s.hippo.y;
         const same = Math.abs(gx) < 0.3 && Math.abs(gy) < 0.3;
         f.dx = same ? DIRS[v.s.facing].x : Math.abs(gx) < 0.3 ? 0 : Math.sign(gx);
         f.dy = same ? DIRS[v.s.facing].y : Math.abs(gy) < 0.3 ? 0 : Math.sign(gy);
         if (!calm) bits.burst(2, x, y, 10, 85, 0.45, 5, STARS);
         if (!calm) bits.burst(0, x, y + 4, 8, 60, 0.45, 3, DROPS, true);
         shake?.kick(3);
      } else if (f.kind === 'hit') {
         if (!calm) bits.burst(0, x, y + 6, 14, 95, 0.55, 3, DROPS, true);
         if (!calm) ring(x, y + 8);
         shake?.kick(3.4);
      } else if (f.kind === 'pickup') {
         if (!calm) bits.burst(2, x, y, 8, 60, 0.5, 4, STARS);
         if (v.s.portal && f.at.x === v.s.portal.x && f.at.y === v.s.portal.y) portalAt = f.start;
      } else {
         f.dx = DIRS[v.s.facing].x;
         f.dy = DIRS[v.s.facing].y;
         if (!calm) ring(x, y + 6);
         if (!calm) bits.burst(0, x, y + 6, 5, 50, 0.35, 2, DROPS, true);
      }
   };

   // ── small lives ────────────────────────────────────────────────────────────────────────────────
   const quietLife = (c: Ctx, s: ChompState, sec: number) => {
      // shadows of fish crossing under the open rows
      for (let k = 0; k < 4; k++) {
         const row = 1 + 2 * Math.floor(hash(k, 1, 11) * ((ROWS - 1) / 2));
         const speed = 7 + hash(k, 2, 11) * 7;
         const span = AW - T * 2 - 14;
         const run = (sec * speed + hash(k, 3, 11) * span * 2) % (span * 2);
         const right = run < span;
         const x = T + 7 + (right ? run : span * 2 - run);
         const y = row * T + 10 + Math.sin(sec * 0.9 + k * 2) * 4;
         c.globalAlpha = 0.5;
         put(c, fishShade(Math.floor(sec * 4) + k), x, y, !right);
         c.globalAlpha = 1;
      }
      // now and then a little fish darts out of the seaweed and back
      const beat = 2.7;
      const slot = Math.floor(sec / beat);
      const u = (sec % beat) / beat;
      if (u < 0.62)
         for (let k = 0; k < 8; k++) {
            const x = 1 + Math.floor(hash(slot, k, 21) * (COLS - 2));
            const y = 1 + Math.floor(hash(slot, k, 22) * (ROWS - 2));
            if (s.grid[y][x] !== 'weed') continue;
            const dir = s.grid[y][x + 1] === 'water' ? 1 : s.grid[y][x - 1] === 'water' ? -1 : 0;
            if (!dir) continue;
            const w = u / 0.62;
            const out = Math.sin(w * Math.PI) * 17;
            put(c, fish(Math.floor(sec * 9)), x * T + 12 + dir * (4 + out), y * T + 17, w < 0.5 ? dir < 0 : dir > 0);
            break;
         }
   };

   const crabsOn = (c: Ctx, crabs: Place['crabs'], row: number, sec: number, rm: boolean, at: Actor) => {
      for (const [tx, ty] of crabs) {
         if (ty !== row) continue;
         // hides when anyone swims right past
         const shy = Math.abs(at.x - tx) + Math.abs(at.y - ty) < 1.6;
         const wander = rm ? 0 : Math.sin(sec * 0.7 + tx) * 4;
         const going = !rm && Math.abs(Math.cos(sec * 0.7 + tx)) > 0.45;
         put(c, crab(shy ? 2 : going ? Math.floor(sec * 8) % 2 : 0), tx * T + 12 + wander, ty * T + 12);
      }
   };

   /** A maya on the bamboo fence: sits a while, then flies on to another spot. */
   const mayaOn = (c: Ctx, sec: number, rm: boolean) => {
      const stay = 5.5;
      const slot = rm ? 0 : Math.floor(sec / stay);
      const spot = (n: number) => 38 + Math.floor(hash(n, 4, 61) * (AW - 76));
      const from = spot(slot);
      const to = spot(slot + 1);
      const u = rm ? 0 : (sec - slot * stay - (stay - 1.1)) / 1.1;
      if (u <= 0) put(c, birdPerch(Math.floor(sec * CRITTER_CLIPS.birdPerch.fps)), from, 15, to < from);
      else
         put(
            c,
            birdFly(Math.floor(sec * CRITTER_CLIPS.birdFly.fps)),
            from + (to - from) * ease.inOut(u),
            9 + Math.sin(u * Math.PI) * 9,
            to < from
         );
   };

   // ── one swimmer ────────────────────────────────────────────────────────────────────────────────
   /** The water in front of someone's shins: they wade, they don't hover. */
   const shins = (c: Ctx, x: number, feet: number, sec: number, rm: boolean) => put(c, wake(rm ? 0 : Math.floor(sec * 3)), x, feet - 1);

   const sharkIn = (c: Ctx, a: Actor, k: Shark, h: Actor, v: LagoonView, sec: number) => {
      const x = Math.round(a.x * T) + 12;
      const feet = Math.round(a.y * T) + 22;
      const dx = h.x - a.x;
      const dy = h.y - a.y;
      const near = Math.abs(dx) < 1.35 && Math.abs(dy) < 1.35 && !v.s.over;
      let dir: Dir = k.dir;
      let clip: SharkClip = a.swim ? 'walk' : 'idle';
      let t = sec + k.id * 0.37;
      if (near) {
         clip = 'snap';
         t = t % 0.85;
         dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
      }
      put(c, shade(), x, feet - 1);
      drawShark(c, x, feet, dir, clip, t);
      shins(c, x, feet, t, v.rm);
   };

   const hippoIn = (c: Ctx, a: Actor, v: LagoonView, sec: number) => {
      const { s, at } = v;
      const bite = at - v.lungeAt;
      const biting = bite >= 0 && bite < BITE_MS;
      const left = Math.max(0, 1 - Math.max(0, bite) / 170);
      const d = DIRS[s.facing];
      const push = biting ? left * 6 : 0;
      const x = Math.round(a.x * T + d.x * push) + 12;
      const feet = Math.round(a.y * T + d.y * push) + 22;
      const hitAge = at - (s.invulnerableUntil - HIT_GRACE_MS);
      const sore = at < s.invulnerableUntil;
      const walking = a.swim || v.pressing;
      const fast = at < s.fastUntil;

      let clip: HippoClip = walking ? 'walk' : 'idle';
      let t = sec * (fast && walking ? 1.5 : 1);
      if (s.over) {
         clip = 'sad';
      } else if (sore && hitAge < 420) {
         clip = 'hurt';
         t = hitAge / 1000;
      } else if (biting) {
         clip = 'chomp';
         t = (biteFrame(bite) + 0.5) / 12;
      } else if (s.portal && at - portalAt < 1300 && !walking) {
         clip = 'cheer';
         t = (at - portalAt) / 1000;
      } else if (bite >= 0 && bite < HAPPY_MS && !walking) {
         clip = 'munch';
         t = bite / 1000;
      }

      // swimming in through the door: she gets small in the light
      let size = 1;
      if (s.inHouse) {
         const u = Math.min(1, Math.max(0, (at - v.hippo.start - v.hippo.dur * 0.6) / 260));
         size = 1 - u * 0.75;
         if (u >= 1) return;
      }

      if (size === 1) put(c, shade(), x, feet - 1);
      // hit: the water jumps up behind her, so her face stays in view
      if (sore && hitAge < 500) {
         const n = Math.floor((hitAge / 1000) * EFFECT_CLIPS.splash.fps);
         put(c, splash(n), x - 11, feet + 1);
         put(c, splash(n), x + 11, feet + 1);
      }
      // the dash leaves two fading copies of her behind
      if (biting && bite < v.hippo.dur + 60 && (v.hippo.from.x !== v.hippo.to.x || v.hippo.from.y !== v.hippo.to.y) && !v.rm)
         for (let k = 2; k >= 1; k--) {
            c.globalAlpha = k === 2 ? 0.2 : 0.38;
            drawHippo(c, x - d.x * k * 8, feet - d.y * k * 8, s.facing, v.faceLeft, clip, t);
         }
      if (fast && walking && !v.rm) {
         // streaks trailing behind her
         c.save();
         c.translate(x, feet - 13);
         c.rotate(Math.atan2(d.y, d.x));
         c.globalAlpha = 0.9;
         put(c, speedLines(Math.floor(sec * EFFECT_CLIPS.speedLines.fps)), -9, 0);
         c.restore();
      }
      c.globalAlpha = sore && hitAge >= 420 ? (v.rm ? 0.75 : Math.floor(at / 90) % 2 ? 0.5 : 1) : 1;
      const stretch = biting && bite < 120 ? 1.06 : 1;
      drawHippo(c, x, feet, s.facing, v.faceLeft, clip, t, size * (d.x ? stretch : 1), size * (d.y ? stretch : 1), 0);
      c.globalAlpha = 1;
      if (size === 1) shins(c, x, feet, sec, v.rm);

      if (at < s.shieldUntil) {
         // the halo-halo shield, blinking in its last second
         const leftMs = s.shieldUntil - at;
         c.globalAlpha = leftMs < 1000 && Math.floor(at / 110) % 2 ? 0.35 : 0.95;
         put(c, bubble(v.rm ? 0 : Math.floor(sec * 4)), x, feet - 14);
         c.globalAlpha = 1;
      }
   };

   /** A beaten shark tumbles away from her in a little arc. */
   const TUMBLE_MS = 500;
   const tumbleFar = (age: number) => 8 + ease.out(Math.min(1, age / TUMBLE_MS)) * 38;
   const tumbleX = (f: Fx, age: number) => (f.dx ?? 0) * tumbleFar(age);
   const tumbleY = (f: Fx, age: number) =>
      (f.dy ?? 0) * tumbleFar(age) - Math.sin(Math.min(1, age / TUMBLE_MS) * Math.PI) * (f.dy === 1 ? 3 : f.dy ? 13 : 6);
   /** Beaten sharks go in just before her, so they never cover her face. */
   const beatenIn = (c: Ctx, v: LagoonView) => {
      for (const f of v.fx) {
         const age = v.at - f.start;
         if (f.kind !== 'poof' || age < 0 || age >= TUMBLE_MS) continue;
         drawShark(c, f.at.x * T + 12 + tumbleX(f, age), f.at.y * T + 22 + tumbleY(f, age), f.flip ? 'right' : 'left', 'poof', age / 1000);
      }
   };

   // ── the whole lagoon, in art pixels ────────────────────────────────────────────────────────────
   const scene = (c: Ctx, v: LagoonView, { ground, tall, crabs }: Place, dt: number) => {
      const { s, at, rm } = v;
      const sec = (at % 3_600_000) / 1000;
      const still = rm ? 0 : sec;
      const day = dayOf(s.wave);
      c.fillStyle = '#63aa44';
      c.fillRect(0, 0, AW + 1, AH + 1);
      c.save();
      if (shake) c.translate(shake.x(), shake.y());
      if (ground) c.drawImage(ground, 0, 0);
      const gl = glints.length ? glints[rm ? 0 : Math.floor(sec * 3.4) % glints.length] : null;
      if (gl) c.drawImage(gl, 0, 0);
      if (!rm) quietLife(c, s, sec);

      // rings spreading behind everyone who is moving
      for (const r of rings) {
         if (!r.on) continue;
         r.t += dt;
         const u = r.t / 0.75;
         if (u >= 1) {
            r.on = false;
            continue;
         }
         c.globalAlpha = 0.75 * (1 - u);
         put(c, ripple(Math.min(RING_SIZES - 1, Math.floor(u * RING_SIZES))), r.x, r.y);
      }
      c.globalAlpha = 1;

      // who is where
      const me = actors[0];
      place(me, v.hippo, at);
      me.shark = null;
      order.length = 0;
      order.push(me);
      for (let i = 0; i < s.sharks.length && i + 1 < actors.length; i++) {
         const k = s.sharks[i];
         const a = actors[i + 1];
         const g = v.sharks.get(k.id);
         if (g) place(a, g, at);
         else {
            a.x = k.x;
            a.y = k.y;
            a.swim = false;
         }
         a.shark = k;
         // kept in order from far to near (an insertion sort: they are almost sorted already)
         let j = order.length;
         order.push(a);
         while (j > 0 && order[j - 1].y > a.y) {
            order[j] = order[j - 1];
            j--;
         }
         order[j] = a;
      }
      if (!rm) {
         ringBeat += dt;
         if (ringBeat > 0.2) {
            ringBeat = 0;
            for (const a of order) if (a.swim) ring(a.x * T + 12, a.y * T + 21);
         }
      }

      if (s.portal) put(c, spill(rm ? 0 : Math.floor(sec * 3)), s.portal.x * T + 12, s.portal.y * T + 21);

      // row by row, far to near, so whoever is lower on the screen stands in front
      let next = 0;
      for (let y = 0; y < ROWS; y++) {
         if (tall) c.drawImage(tall, 0, y * STRIP, AW, STRIP, 0, (y - 1) * T, AW, STRIP);
         crabsOn(c, crabs, y, sec, rm, me);
         if (y === 0) mayaOn(c, sec, rm);
         if (y === ROWS - 1) put(c, cat(rm ? 0 : Math.floor(sec * CRITTER_CLIPS.cat.fps)), 8 * T + 26, AH - 4);
         for (let x = 1; x < COLS - 1; x++) {
            const cell = s.grid[y][x];
            if (cell === 'weed') {
               const wave = Math.sin(still * 1.7 + x * 0.9 + y * 1.7) + 0.4 * Math.sin(still * 3.1 + x * 2.3);
               // it leans away from whoever swims past
               const by = Math.abs(me.y - y) < 1.2 && Math.abs(me.x - x) < 1.3 && me.swim ? (me.x < x ? 1 : -1) : 0;
               const sway = Math.max(0, Math.min(4, 2 + by + Math.round(wave * 1.3)));
               put(c, kelp(Math.floor(hash(x, y, s.wave) * KELP_KINDS), sway, day), x * T + 12, y * T + 25);
            } else if (isFood(cell)) {
               const bob = rm ? 0 : Math.round(Math.sin(sec * 3.2 + x + y) * 1.6);
               put(c, glowDisc(), x * T + 12, y * T + 19);
               drawFood(c, cell, x * T + 12, y * T + 10 + bob);
               const tw = (sec * 1.4 + x * 0.3) % 1;
               if (!rm && tw < 0.3) put(c, spark(tw < 0.15 ? 1 : 0), x * T + 19 - ((x + y) % 2) * 14, y * T + 4);
            }
         }
         if (s.portal && s.portal.y === y) {
            const px = s.portal.x * T + 12;
            const py = y * T + 24;
            put(c, hut(rm ? 1 : Math.round(1 + Math.sin(sec * 4))), px, py);
            if (!s.inHouse) put(c, pointer(), px, py - 41 + (rm ? 0 : Math.round(Math.sin(sec * 6) * 2)));
         }
         for (; next < order.length && (y === ROWS - 1 || Math.round(order[next].y) <= y); next++) {
            const a = order[next];
            if (a.shark) sharkIn(c, a, a.shark, me, v, sec);
            else {
               beatenIn(c, v);
               hippoIn(c, a, v, sec);
            }
         }
      }

      // effects on top
      for (const f of v.fx) {
         const age = at - f.start;
         const u = age / FX_MS[f.kind];
         if (age < 0 || u >= 1) continue;
         const x = f.at.x * T + 12;
         const y = f.at.y * T + 13;
         if (f.kind === 'poof') {
            const px = x + tumbleX(f, age);
            const py = y + tumbleY(f, age);
            for (let i = 0; i < 6; i++) {
               const a = (i / 6) * Math.PI * 2 + u * 1.4;
               const r = 9 + ease.out(u) * 12;
               if (u < 0.85) put(c, spark(u > 0.5 ? 1 : (i + Math.floor(age / 80)) & 1), px + Math.cos(a) * r, py + Math.sin(a) * r);
            }
         } else if (f.kind === 'chomp') {
            // hearts and sparkles puff out of the bite, away from her face
            const way = Math.atan2(f.dy ?? 0, f.dx ?? 1);
            for (let i = 0; i < 5; i++) {
               const a = way + (i - 2) * 0.62;
               const r = 8 + ease.out(u) * 17;
               if (u > 0.92) continue;
               put(c, i % 2 ? spark(u > 0.55 ? 1 : 0) : heart(), x + Math.cos(a) * r, y + Math.sin(a) * r - u * 5);
            }
         } else {
            const k = Math.min(5, Math.floor((age / 420) * 6));
            const door = s.portal && f.at.x === s.portal.x && f.at.y === s.portal.y;
            if (age < 420) put(c, popRing(f.kind === 'hit' ? 'red' : door ? 'warm' : 'gold', k), x, y);
         }
      }
      bits.draw(c);

      // things in the air
      if (!rm) {
         if (day === 'dusk' || day === 'night')
            for (let k = 0; k < FLIES; k++) put(c, firefly(Math.floor(sec * 5 + k * 1.7)), flyX(k, sec), flyY(k, sec));
         else {
            // butterflies along two banks, a dragonfly over the water
            put(
               c,
               butterfly('gold', Math.floor(sec * CRITTER_CLIPS.butterfly.fps)),
               40 + ((sec * 6) % (AW - 80)),
               AH - 12 + Math.sin(sec * 2.1) * 5
            );
            put(
               c,
               butterfly('blue', Math.floor(sec * CRITTER_CLIPS.butterfly.fps) + 2),
               AW - 12 + Math.sin(sec * 0.8) * 5,
               60 + ((sec * 5) % (AH - 120))
            );
            const dart = (sec * 22) % (AW + 160);
            put(
               c,
               dragonfly(Math.floor(sec * CRITTER_CLIPS.dragonfly.fps)),
               dart - 20,
               50 + ((Math.floor((sec * 22) / (AW + 160)) * 67) % 200) + Math.sin(sec * 2.3) * 7
            );
            // a cloud's shadow drifts over
            const cx = ((sec * 5) % (AW + 220)) - 110;
            put(c, cloudShade(), cx, 60 + ((Math.floor((sec * 5) / (AW + 220)) * 83) % 190));
         }
      }
      c.restore();
   };

   const FLIES = 9;
   const flyX = (k: number, sec: number) => AW * hash(k, 1, 51) + Math.sin(sec * (0.3 + hash(k, 2, 51) * 0.3) + k) * 26;
   const flyY = (k: number, sec: number) => AH * hash(k, 3, 51) + Math.cos(sec * (0.25 + hash(k, 4, 51) * 0.3) + k * 2) * 20;

   /** Smooth light over the pixels, in screen units. */
   const light = (x: Ctx, W: number, H: number, unit: number, v: LagoonView) => {
      const { s, at, rm } = v;
      const sec = (at % 3_600_000) / 1000;
      const day = dayOf(s.wave);
      const dark = day === 'dusk' || day === 'night';
      lights.length = 0;
      const u = unit;
      if (day !== 'morning' && day !== 'noon')
         for (let i = 0; i < LANTERNS.length; i++) {
            const flick = rm ? 0 : Math.sin(sec * 5.3 + i * 2) * 1.5 + Math.sin(sec * 11 + i) * 0.8;
            lamp(LANTERNS[i][0] * u, LANTERNS[i][1] * u, (dark ? 46 + flick : 26) * u, dark ? 0.85 : 0.5, '#ff9d4d');
         }
      if (dark) {
         const me = actors[0];
         lamp((me.x * T + 12) * u, (me.y * T + 10) * u, 40 * u, 1);
         for (let i = 0; i < s.sharks.length && i + 1 < actors.length; i++)
            lamp((actors[i + 1].x * T + 12) * u, (actors[i + 1].y * T + 9) * u, 24 * u, 0.85);
         for (let y = 1; y < ROWS - 1; y++)
            for (let k = 1; k < COLS - 1; k++) if (isFood(s.grid[y][k])) lamp((k * T + 12) * u, (y * T + 11) * u, 26 * u, 0.6, '#ffe08a');
         if (!rm)
            for (let k = 0; k < FLIES; k++)
               lamp(flyX(k, sec) * u, flyY(k, sec) * u, 12 * u, 0.42 + 0.2 * Math.sin(sec * 3 + k * 1.9), '#e8ff8a');
      }
      if (s.portal) {
         const open = Math.max(0, 1 - (at - portalAt) / 900);
         const pulse = rm ? 0 : Math.sin(sec * 4) * 4;
         lamp((s.portal.x * T + 12) * u, (s.portal.y * T + 14) * u, (52 + pulse + open * 50) * u, 1, '#ffc060');
      }
      sky.edge = dark ? 0.34 : 0.2;
      sky.shafts = day === 'morning' ? 0.1 : day === 'gold' ? 0.13 : 0;
      sky.t = sec;
      sky.rm = rm;
      lighting.draw(x, W, H, MOODS[day], lights, sky);
   };

   /** Floating words, on the screen canvas so the letters stay sharp. */
   const words = (x: Ctx, W: number, t: number, v: LagoonView) => {
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.lineJoin = 'round';
      for (const f of v.fx) {
         const word = f.kind === 'chomp' ? 'nom!' : f.text;
         if (!word || f.kind === 'hit') continue;
         const u = (v.at - f.start) / FX_MS[f.kind];
         if (u < 0 || u >= 1) continue;
         const size = Math.floor(t * (f.kind === 'pickup' ? 0.5 : 0.52));
         // a snack picked up in the same bite: its words go above the nom
         let lift = f.kind === 'chomp' ? (f.dy === 1 ? 1.5 : 1.2) : f.kind === 'poof' ? (f.dx ? 1.3 : 0.6) : 0.95;
         if (f.kind === 'pickup') for (const o of v.fx) if (o.kind === 'chomp' && Math.abs(o.start - f.start) < 60) lift = 1.75;
         x.save();
         x.font = `900 ${size}px ${FONT}`;
         const half = x.measureText(word).width / 2 + t * 0.2;
         const rise = v.rm ? 0 : ease.out(u) * t * 0.6;
         const k = v.rm ? 1 : u < 0.16 ? 0.4 + ease.back(u / 0.16) * 0.6 : 1;
         // points float beside the nom, clear of her face and of the tumbling shark
         const side = f.kind !== 'poof' ? 0 : f.dx ? f.dx * t * 0.75 : (f.at.x > COLS / 2 ? -1 : 1) * t * 1.05;
         x.translate(Math.min(W - half, Math.max(half, f.at.x * t + t / 2 + side)), Math.max(size, f.at.y * t + t / 2 - t * lift - rise));
         x.scale(k, k);
         x.globalAlpha = u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35;
         x.lineWidth = Math.max(3, size * 0.26);
         x.strokeStyle = f.kind === 'chomp' ? '#ffffff' : '#4a35c9';
         x.strokeText(word, 0, 0);
         x.fillStyle = f.kind === 'chomp' ? '#f0609b' : f.kind === 'poof' ? '#ffe08a' : '#ffffff';
         x.fillText(word, 0, 0);
         x.restore();
      }
      x.globalAlpha = 1;
   };

   return {
      draw(x, W, H, v) {
         const { s, at, fx } = v;
         const unit = W / AW;
         if (!shake) shake = createShake(v.rm, 4);
         const dt = Math.min(0.05, Math.max(0, (at - last) / 1000));
         last = at;
         const spot = prepare(s);
         if (watchGrid(s, v.rm)) shake.kick(1.6);
         // finished effects drop out of the list, in place
         let kept = 0;
         for (const f of fx) if (at - f.start < FX_MS[f.kind]) fx[kept++] = f;
         fx.length = kept;
         for (const f of fx) if (!f.told) setOff(f, v);
         bits.step(dt);
         shake.step(dt);

         stage.scene(x, W, H, unit, (c) => {
            scene(c, v, spot, dt);
            // lit while it is still small: a phone without a graphics chip fills the screen only once
            c.save();
            c.scale(1 / unit, 1 / unit);
            light(c, W, H, unit, v);
            c.restore();
         });
         for (const f of fx) {
            const age = at - f.start;
            if (f.kind !== 'hit' || age > 260) continue;
            x.fillStyle = `rgba(255,60,90,${0.2 * (1 - age / 260)})`;
            x.fillRect(0, 0, W, H);
         }
         words(x, W, W / COLS, v);
      }
   };
}
