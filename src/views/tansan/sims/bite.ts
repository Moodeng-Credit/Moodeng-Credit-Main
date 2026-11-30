// MOODENG'S BIG BITE (prototype Bite): 30 s. Food falls in 5 columns, pieces 1–3 columns wide; she slides
// under it (drag, or tap where to go: she snaps to half-column stops) and swallows what reaches her mouth.
// A bonus loaf is worth 2, a rare chili takes 2 off. Three pieces on the ground ends the round.
// The sim owns its geometry (a 320 × SIM_H field, fixed at start) so every phone gets the same fall time;
// the renderer only scales. Spawns use the race's own seeded generator (seed from game_start).

import { BITE, DT } from '@/views/tansan/config';
import { createRace, type RivalPace, type Rng, seededRng } from '@/views/tansan/sims/race';

export const SIM_W = 320;
export const SIM_H = 520;
/** The ground line and the mouth line in sim units. */
export const GROUND_Y = SIM_H - 34;
export const MOUTH_Y = GROUND_Y - BITE.hippoH * 0.62;

export type FoodType = 'pandesal' | 'bamboo' | 'mango' | 'kangkong' | 'chili';
export type Piece = { col: number; w: number; x: number; y: number; v: number; type: FoodType; bonus: boolean; chili: boolean; missed: boolean };

export type BiteSim = ReturnType<typeof createBite>;

const lerp = (a: number, b: number, u: number) => a + (b - a) * Math.max(0, Math.min(1, u));

export function snapX(x: number) {
   const half = BITE.colW / 2;
   const k = Math.max(1, Math.min(BITE.cols * 2 - 1, Math.round((x - BITE.x0) / half)));
   return BITE.x0 + k * half;
}

export function createBite(rivals: RivalPace[], opts: { seed?: number; rng?: Rng } = {}) {
   const core = createRace('bite', rivals);
   const rnd = opts.rng ?? seededRng(opts.seed ?? 1);
   const S = {
      hx: 160,
      tx: 160,
      touched: false,
      pieces: [] as Piece[],
      landed: 0,
      blocks: [] as Piece[],
      next: 0.4,
      gulp: -9,
      colCounts: Array.from({ length: BITE.cols }, () => 0),
      spawned: 0,
      speed: BITE.fall[0] as number,
      chili: 0,
      /** Points swallowed and pieces landed in each second (contract v1 #20 Big Bite trace). */
      swallowed: [] as number[],
      landedPerSec: [] as number[],
      /** One-shot cues for sound: 'gulp' | 'bonus' | 'chili' | 'thud'. */
      cues: [] as string[]
   };
   const held = new Set<number>();
   const bump = (arr: number[], n: number) => {
      const i = Math.max(0, Math.floor(core.R.t));
      while (arr.length <= i) arr.push(0);
      arr[i] += n;
   };

   function spawn() {
      const R = core.R;
      const u = R.t / R.secs;
      const r = rnd();
      const w = r < 0.6 ? 1 : r < 0.88 ? 2 : 3;
      const col = Math.floor(rnd() * (BITE.cols - w + 1));
      let type: FoodType = w === 3 ? 'kangkong' : w === 2 ? 'mango' : rnd() < 0.5 ? 'pandesal' : 'bamboo';
      let bonus = false;
      let chili = false;
      if (w === 1) {
         const q = rnd();
         if (R.t > 6 && q < 0.07) {
            chili = true;
            type = 'chili';
         } else if (q < 0.2) {
            bonus = true;
            type = 'pandesal';
         }
      }
      S.speed = lerp(BITE.fall[0], BITE.fall[1], u);
      for (let i = 0; i < w; i++) S.colCounts[col + i]++;
      S.spawned++;
      S.pieces.push({ col, w, x: BITE.x0 + (col + w / 2) * BITE.colW, y: -30, v: S.speed, type, bonus, chili, missed: false });
      S.next = R.t + lerp(BITE.gap[0], BITE.gap[1], u);
   }

   const step = (dt: number = DT) => {
      core.base(dt);
      const R = core.R;
      if (!R.running) return;
      S.hx += (S.tx - S.hx) * Math.min(1, dt * 24);
      if (R.t >= S.next && R.t < R.secs - 0.9) spawn();
      for (let i = S.pieces.length - 1; i >= 0; i--) {
         const p = S.pieces[i];
         p.y += p.v * dt;
         if (!p.missed && p.y >= MOUTH_Y) {
            if (S.touched && Math.abs(S.hx - p.x) <= BITE.colW / 2 + 4) {
               S.pieces.splice(i, 1);
               S.gulp = R.t;
               if (p.chili) {
                  core.addScore(-2);
                  S.chili++;
                  S.cues.push('chili');
               } else {
                  core.addScore(p.bonus ? 2 : 1);
                  bump(S.swallowed, p.bonus ? 2 : 1);
                  R.hits.push(R.t);
                  R.lastHit = R.t;
                  S.cues.push(p.bonus ? 'bonus' : 'gulp');
               }
               continue;
            }
            p.missed = true;
         }
         if (p.y >= GROUND_Y - 10) {
            S.pieces.splice(i, 1);
            if (p.chili) continue;
            S.landed = Math.min(BITE.maxLanded, S.landed + 1);
            bump(S.landedPerSec, 1);
            S.blocks.push(p);
            S.cues.push('thud');
            if (S.landed >= BITE.maxLanded) {
               R.out = true;
               core.finish();
               return;
            }
         }
      }
   };

   const aim = (x: number) => {
      if (!core.R.running) {
         core.log('aim', false, Math.round(x));
         return;
      }
      S.touched = true;
      S.tx = snapX(x);
      core.log('aim', true, Math.round(S.tx));
   };
   /** Pointer in sim units (x 0..320). Down or drag both aim; a tap is a down. */
   const down = (id: number, x: number) => {
      held.add(id);
      aim(x);
   };
   const move = (id: number, x: number) => {
      if (!held.has(id)) return;
      // a drag aims without logging every pixel: only a change of stop goes in the trace
      if (snapX(x) !== S.tx) aim(x);
   };
   const up = (id: number) => {
      held.delete(id);
   };
   const drainCues = () => S.cues.splice(0, S.cues.length);
   return { game: 'bite' as const, core, S, step, down, move, up, drainCues };
}
