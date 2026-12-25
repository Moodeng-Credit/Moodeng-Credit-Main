// Tug of War as a living pixel scene: a beach at sunset, the loan shark in the sea on the left, Moodeng dug
// into the sand on the right, one rope between them. The background is painted once; waves, palms, rope,
// characters and flying sand are drawn over it each frame from fixed pools. The numbers go on last, sharp.
// Picture only: where the flag is, each pull and who won all come from the sim and are never changed here.
import { dizzyStar, dust, sparkle, sweat as sweatDrops } from '@/games/pixel/art/effects';
import { clayPot, crate, lanternPostLit } from '@/games/pixel/art/props';
import { MOO_PULL_HAND, type MooClip, moodeng, moodengAt } from '@/games/pixel/chars/moodeng';
import { SHARK_TUG_HAND, sharkTug, type TugPose } from '@/games/pixel/chars/shark';
import { clamp, createBits, createShake, createSpring, ease } from '@/games/pixel/fx';
import { type Frame, frame, fromRows, Grid, mix, put, shadeOf } from '@/games/pixel/grid';
import { createLighting, type Light, MOODS, type Sky } from '@/games/pixel/light';
import { C } from '@/games/pixel/palette';
import { createStage, type Ctx, putSoft } from '@/games/pixel/stage';
import { END_HOLD } from '@/views/tansan/config';
import type { DebugBox } from '@/views/tansan/debug';
import { FONT, pill } from '@/views/tansan/render/draw';
import { bird, createPuffs, fieldX, fitScene, friendFace, groundShadow, kept, newFit, U } from '@/views/tansan/render/eatArt';
import type { Renderer } from '@/views/tansan/render/games';
import { bangka, bushes, cloud, type CloudTone, dither, hash, hash2, palmCrown, palmTrunk } from '@/views/tansan/render/raceArt';
import { FLOP_HAND_X, tugSharkFlop } from '@/views/tansan/render/tugShark';
import type { TugSim } from '@/views/tansan/sims/tug';

const FIELD = 320;
const MID = 83; // the middle line, art pixels from the field's left edge
const SHARK_X = 37;
const MOO_X = 121;
const WIN_X = 79; // where he ends up on the sand
const BOAT_X = 142; // the beached bangka behind her
const BOAT_UP = 13;
const LAMP_Y = 36; // the lantern stands this far in front of the rope
const LOSE_X = 56; // where she ends up in the shallows
const SCORE_FONT = `900 40px ${FONT}`;

// ───────────────────────── colours of the hour ─────────────────────────
const SKY = ['#5a6db0', '#8d84bd', '#c98fb4', '#f0a08f', '#ffbd80', '#ffdc9a'];
const SEA = ['#f7b98a', '#c993a0', '#8f86b0', '#5f7db0', '#437aad', '#34699f', '#2b598f'];
const SAND = ['#f7dca4', '#efcb8f', '#e4b97c', '#d3a26b'];
const WET = ['#c3936f', '#a97f70', '#8f7480'];
const CLOUD: CloudTone = { rim: '#d99bb4', mid: '#f6bba4', glow: '#ffe0ae' };
const CLOUD_FAR: CloudTone = { rim: '#b88fbb', mid: '#dfa4b4', glow: '#f7c3a4' };
const ROPE = '#d8ab66';
const ROPE_L = '#f6dba0';
const ROPE_D = '#8a5a33';
const ROPE_LINE = '#4c2f33';
const SAND_BITS = ['#f7dca4', '#d3a26b', '#fff0c8'];
const WATER_BITS = ['#ffffff', '#bfe6fb', '#7cc6ec'];
/** The three flags on the bamboo pole: cloth, and where it folds into the light. */
const WAVED = [
   ['#7a5ad0', '#a18bf0'],
   ['#2f9c95', '#62c7b6'],
   ['#f2b632', '#ffe08a']
] as const;
const PARTY = [C.gold, '#f2a7b5', '#9bd35a', '#7cc6ec', C.chili, '#a99bff'];

// ───────────────────────── small pictures ─────────────────────────
const CRAB = [
   ['oo.......oo', 'ro.w...w.or', '.r.r...r.r.', '..rrrrrrr..', '.rrhrrrhrr.', '..rrrrrrr..', '.r.r...r.r.'],
   ['oo.......oo', 'ro.w...w.or', '.r.r...r.r.', '..rrrrrrr..', '.rrhrrrhrr.', '..rrrrrrr..', '..r.r.r.r..']
];
const crab = kept((i) =>
   frame(`tug:crab:${i}`, () => fromRows(CRAB[i], { r: '#d8452b', o: '#f07a4a', h: '#f79a6a', w: C.ink }).pad(1).outline(shadeOf), 6, 8)
);

/** A paraw far out on the water: a slim hull under one bright sail. */
const paraw = (): Frame =>
   frame(
      'tug:paraw',
      () => {
         const g = new Grid(18, 17);
         g.poly(
            [
               [9, 0],
               [16, 12],
               [9, 12]
            ],
            '#e8674a'
         ).poly(
            [
               [8, 2],
               [8, 12],
               [3, 12]
            ],
            '#ffd27a'
         );
         g.rect(8, 0, 1, 14, '#6e4526').poly(
            [
               [1, 13],
               [17, 13],
               [14, 16],
               [4, 16]
            ],
            '#5b4a6e'
         );
         return g;
      },
      9,
      16
   );

const BIG_W = 68;
const BIG_H = 46;
/** The big side-on splash when she goes in: a crown of water that jumps up, opens and falls. Frames 0..6. */
const bigSplash = kept((i) =>
   frame(
      `tug:splash:${i}`,
      () => {
         const g = new Grid(BIG_W, BIG_H);
         const u = i / 6;
         const up = Math.sin(Math.PI * (0.16 + u * 0.8));
         const base = BIG_H;
         // three passes over the same jets (shade, body, light), so they read as one sheet of water
         for (let pass = 0; pass < 3; pass++)
            for (let k = 0; k < 9; k++) {
               const a = (k - 4) / 4;
               const tall = (40 - Math.abs(a) * 13 + (k % 2) * 5) * up;
               const reach = a * (14 + u * 18);
               const thick = (8.5 - Math.abs(a) * 2) * (1 - u * 0.55);
               for (let s = 0; s <= 40; s++) {
                  const v = s / 40;
                  // late frames break into drops, a clump at a time
                  if (u > 0.45 && hash(k * 41 + (s >> 2) * 7 + i) < (u - 0.45) * 1.6 * v) continue;
                  const x = BIG_W / 2 + a * 9 + reach * v * v;
                  const y = base - tall * (1 - (1 - v) * (1 - v)) + (u > 0.5 ? (u - 0.5) * 22 * v : 0);
                  const r = Math.max(0.7, thick * (1 - v * 0.8) * 0.5);
                  if (pass === 0) g.ellipse(x + 1, y + 0.6, r, r, '#5fa9dc');
                  else if (pass === 1) g.ellipse(x, y, r * 0.86, r, '#bfe6fb');
                  else if (r > 1.3) g.ellipse(x - r * 0.35, y, Math.max(0.6, r * 0.4), r, C.white);
               }
            }
         const w = 17 + u * 14;
         g.ellipse(BIG_W / 2, base, w, 5.5 * (1 - u * 0.5), '#cdeefc').ellipse(BIG_W / 2 - 2, base, w * 0.8, 3.4 * (1 - u * 0.5), C.white);
         return g;
      },
      BIG_W / 2,
      BIG_H - 1
   )
);

/** The wing beats of a bird. */
const BEAT = [0, 1, 2, 1];
/** Pictures the race needs later, drawn one a frame during the countdown so nothing has to be made mid-pull. */
const WARM = 50;
const AIR: Sky = { edge: 0.28 };
const warm = (i: number): void => {
   if (i < 7) bigSplash(i);
   else if (i < 10) tugSharkFlop(i - 7);
   else if (i < 14) sharkTug('strain', i);
   else if (i < 18) sharkTug('smug', i);
   else if (i < 21) sharkTug('yanked', i);
   else if (i < 24) sharkTug('pull', i);
   else if (i < 30) moodeng('down', 'cheer', i, 'L');
   else if (i < 34) moodeng('down', 'sad', i, 'L');
   else if (i < 38) moodeng('side', 'hurt', i - 34, 'L');
   else if (i < 42) moodeng('side', 'pullLosing', i - 38, 'L');
   else if (i < 46) moodeng('side', 'pull', i - 42, 'L');
   else sharkTug('leave', i);
};

type Crown = { x: number; y: number; r: number; ph: number };

// ───────────────────────── the painted beach ─────────────────────────
/** The middle line on the sand: a dashed chalk stripe running toward us (dy = rows from the ground line). */
const lineX = (dy: number) => Math.round(MID - dy * 0.16);
const onDash = (dy: number) => (dy + 40) % 8 < 6;
const LINE_TOP = -10;
const LINE_END = 23;
/** Where the stick at its near end stands. */
const STAKE_Y = 38;
/** The striped stick that marks the near end of the middle line: red and white, red and gold while the flag is on her side. */
const stake = kept((k) =>
   frame(
      `tug:stake:${k}`,
      () => {
         const g = new Grid(6, 18);
         for (let y = 1; y < 17; y++) {
            const red = ((y - 1) >> 2) % 2 === 0;
            g.rect(1, y, 4, 1, red ? '#e0563c' : k ? '#ffd84a' : '#fffdf0').set(4, y, red ? '#a93a2a' : k ? '#d99a2a' : '#d9cdb8');
         }
         return g.outline('#4c2f33');
      },
      3,
      17
   )
);
/** The shoreline: how far right the sea reaches on each row (art pixels from the field's left edge). */
function shoreAt(y: number, hz: number, gy: number): number {
   const u = (y - hz) / Math.max(1, gy + 4 - hz);
   const x = u < 1 ? 108 - 36 * Math.pow(u, 0.7) : 72 - 26 * (1 - Math.exp(-(u - 1) * 0.9));
   return x + Math.sin(y * 0.13) * 1.6 + Math.sin(y * 0.31 + 2) * 0.9;
}

function paintBeach(g: Grid, gy: number, hz: number, shore: Int16Array, crowns: Crown[]): void {
   const w = g.w;
   const h = g.h;
   const fx = fieldX(w);
   const sunX = fx + 64;
   const sunY = hz - 9;

   // sky: flat bands, warmer round the sun
   for (let y = 0; y < hz; y++) {
      const v0 = Math.pow(y / hz, 1.15) * (SKY.length - 1);
      for (let x = 0; x < w; x++) {
         const d = Math.hypot(x - sunX, (y - sunY) * 1.25);
         const v = clamp(v0 + Math.max(0, 1 - d / 62) * 1.5, 0, SKY.length - 1) * 3;
         const k = Math.floor(v);
         const kk = Math.min((SKY.length - 1) * 3, v - k > 0.5 && dither(x, y, (v - k - 0.5) * 2) ? k + 1 : k);
         const s = Math.min(SKY.length - 2, Math.floor(kk / 3));
         g.set(x, y, mix(SKY[s], SKY[s + 1], (kk - s * 3) / 3));
      }
   }
   // the low sun, and long thin bars of cloud across it
   g.ellipse(sunX, sunY, 15, 15, '#ffe2a0').ellipse(sunX, sunY, 12.5, 12.5, '#fff0b8').ellipse(sunX, sunY, 10.5, 10.5, '#fffbe0');
   for (const [dx, dy, len, c] of [
      [-26, -5, 26, '#ffcf96'],
      [-2, 1, 30, '#ffc590'],
      [-34, 4, 34, '#f8b48c'],
      [12, -8, 22, '#ffd6a0']
   ] as const) {
      g.rect(sunX + dx, sunY + dy, len, 1, c).rect(sunX + dx + 4, sunY + dy + 1, len - 10, 1, c);
   }
   // big evening clouds: one tower on the right, one low bank on the left
   const tower = cloud(
      92,
      60,
      [
         [20, 48, 18, 13],
         [38, 38, 20, 17],
         [56, 27, 17, 17],
         [66, 42, 20, 15],
         [46, 17, 11, 11],
         [82, 50, 14, 10]
      ],
      CLOUD,
      55
   );
   const bank = cloud(
      74,
      30,
      [
         [12, 22, 12, 8],
         [28, 15, 14, 12],
         [46, 19, 14, 10],
         [62, 23, 11, 7]
      ],
      CLOUD_FAR,
      27
   );
   g.blit(tower, fx + 84, Math.max(8, hz - 74));
   g.blit(bank, fx - 22, Math.max(16, hz - 44));
   if (hz > 120)
      g.blit(
         cloud(
            52,
            18,
            [
               [10, 12, 9, 5],
               [24, 8, 12, 7],
               [40, 12, 10, 5]
            ],
            CLOUD_FAR,
            15
         ),
         fx + 28,
         hz - 96
      );
   for (let x = -120; x < w + 120; x += 150) if (x < fx - 60 || x > fx + 190) g.blit(bank, x, hz - 40);

   // far islands
   for (let x = 0; x < w; x++) {
      const a = fx + 6 - x;
      const t1 = Math.max(0, 11 - Math.abs(a) * 0.34) + Math.sin(x * 0.5) * 0.7;
      const t2 = Math.max(0, 7 - Math.abs(fx - 34 - x) * 0.16) + Math.sin(x * 0.37 + 1) * 0.6;
      if (t2 > 0.8) g.rect(x, hz - t2, 1, t2, '#b48cae');
      if (t1 > 0.8) g.rect(x, hz - t1, 1, t1, '#8a78a8').set(x, Math.round(hz - t1), '#c08fa8');
   }

   // sea and sand, row by row
   for (let y = hz; y < h; y++) {
      const edge = fx + Math.round(shoreAt(y, hz, gy));
      shore[y] = edge;
      const deep = Math.pow((y - hz) / Math.max(1, h - hz), 0.55) * (SEA.length - 1);
      const back = (y - hz) / Math.max(1, gy - hz);
      for (let x = 0; x < w; x++) {
         if (x < edge) {
            const glare = Math.max(0, 1 - Math.abs(x - sunX) / (7 + (y - hz) * 0.42)) * (1.9 - Math.min(1.2, (y - hz) / 60));
            const shallow = Math.max(0, 1 - (edge - x) / 15) * 1.5;
            const v = clamp(deep - glare - shallow * Math.min(1, back), 0, SEA.length - 1);
            const k = Math.floor(v);
            g.set(x, y, SEA[Math.min(SEA.length - 1, v - k > 0.45 && dither(x, y, (v - k - 0.45) / 0.55) ? k + 1 : k)]);
         } else {
            const wet = 6 + Math.min(12, (y - hz) * 0.16);
            const d = x - edge;
            if (d < wet) {
               const v = (d / wet) * WET.length;
               const k = Math.floor(v);
               g.set(x, y, WET[WET.length - 1 - Math.min(WET.length - 1, dither(x, y, v - k - 0.5) ? k + 1 : k)]);
            } else {
               const v = clamp(
                  0.4 + (y - gy) / 42 + (hash2(x >> 2, y >> 1) - 0.5) * 0.7 - Math.min(0.5, (d - wet) / 80),
                  0,
                  SAND.length - 1
               );
               const k = Math.floor(v);
               g.set(x, y, SAND[Math.min(SAND.length - 1, dither(x, y, (v - k - 0.3) / 0.7) ? k + 1 : k)]);
            }
         }
      }
   }
   // the sun lies along the wet sand
   for (let y = hz + 4; y < h; y += 2)
      for (let k = 0; k < 2; k++)
         if (hash2(y, k) < 0.5) g.rect(shore[y] + 2 + hash2(y, k + 9) * 7, y, 2 + hash2(y, k + 4) * 4, 1, '#f0bd92');

   // the wood behind the beach
   const line = hz + 7;
   bushes(g, fx + 116, w + 12, line + 1, 6, 11, 5, true);
   const palm = (x: number, y: number, tall: number, lean: number, r: number, ph: number) => {
      const [tx, ty] = palmTrunk(g, x, y, tall, lean);
      crowns.push({ x: tx, y: ty, r, ph });
   };
   palm(fx + 120, line + 1, Math.min(46, hz - 62), -8, 14, 0.4);
   palm(fx + 152, line + 5, Math.min(74, hz - 34), -16, 21, 1.7);
   if (w > 200) palm(fx + 196, line + 4, 62, 12, 19, 2.6);
   if (w > 270) palm(fx + 232, line + 8, 78, -10, 22, 3.3);
   bushes(g, fx + 124, w + 12, line + 5, 4, 8, 11);
   // sand comes back over the foot of the bushes
   for (let x = fx + 112; x < w; x++) {
      const y0 = line + 5 + Math.round(Math.sin(x * 0.21) * 1.2 + hash(x >> 1) * 1.4);
      for (let y = y0; y < line + 9; y++) g.set(x, y, SAND[y === y0 ? 2 : 0]);
      if (hash(x * 3) < 0.4) g.rect(x, y0 - 2, 1, 2 + hash(x) * 2, hash(x * 5) < 0.5 ? '#83b94a' : '#4a8c3c');
   }

   // a bangka pulled up on the sand, with the day's things beside it
   g.rect(fx + BOAT_X - 27, gy - BOAT_UP + 5, 55, 3, '#c79560');

   // footprints from the wood down to the rope
   for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const px = fx + 156 - u * 26 + (i % 2) * 3;
      const py = gy + 30 - u * 24;
      g.rect(px, py, 3, 2, '#d3a26b').rect(px, py + 2, 3, 1, '#fbe6b6');
   }
   // shells, stones, a starfish and drift grass on the near sand
   for (let i = 0; i < 26 + w / 12; i++) {
      const y = gy + 9 + hash(i * 13 + 1) * (h - gy - 10);
      const x = (shore[Math.min(h - 1, Math.floor(y))] ?? 0) + 20 + hash(i * 7 + 3) * (w - fx - 50);
      const kind = hash(i * 5);
      if (kind < 0.35) g.rect(x, y, 2, 1, '#b98a5e').set(x, y - 1, '#fbe6b6');
      else if (kind < 0.6) g.rect(x, y, 3, 1, '#c79560');
      else if (kind < 0.76)
         g.rect(x, y, 3, 2, '#fff3e2')
            .set(x + 1, y + 1, '#e7a79a')
            .set(x, y, '#ffd9cf');
      else if (kind < 0.86) g.rect(x, y, 2, 2, C.rock).set(x, y, C.rockLight);
   }
   const star = [fx + 104, Math.min(h - 8, gy + 27)] as const;
   for (const [i, j] of [
      [0, -2],
      [0, -1],
      [-2, 0],
      [-1, 0],
      [0, 0],
      [1, 0],
      [2, 0],
      [-1, 1],
      [0, 1],
      [1, 1],
      [-2, 2],
      [2, 2]
   ])
      g.set(star[0] + i, star[1] + j, j < 0 ? '#ffa06a' : '#ea6f4c');
   for (let i = 0; i < 6; i++) {
      const x = fx + 128 + i * 7 + hash(i) * 4;
      const y = Math.min(h - 2, gy + 22 + hash(i * 9) * 26);
      for (let k = -2; k <= 2; k++) g.line(x + k * 0.6, y, x + k * 1.6, y - 3 - hash(i * 3 + k) * 3, k < 0 ? '#a9c65a' : '#6d9a45', 1);
   }
}
// ───────────────────────── the scene ─────────────────────────
export function createTugScene(sim: TugSim, rm: boolean): Renderer {
   const R = sim.core.R;
   const boxes: DebugBox[] = [];
   const stage = createStage();
   const lighting = createLighting();
   const bits = createBits(72);
   const puffs = createPuffs(5);
   const shake = createShake(rm, 5);
   const fit = newFit();
   const crowns: Crown[] = [];
   let shore = new Int16Array(1);

   const flagX = createSpring(0, 420, 26); // the flag along the rope, chasing sim.flag()
   const lean = createSpring(0, 420, 17); // her upper body, thrown back by each pull
   const sag = createSpring(6, 260, 9); // the rope's belly: snaps tight, then settles
   const grip = createSpring(0, 160, 15); // 0 = the rope lies on the sand, 1 = in her hands
   const pop = createSpring(0, 500, 16);

   let warmed = 0;
   let last = R.t;
   let seen = R.hits.length;
   let lastCount = 9;
   let pullAt = -9;
   let yankAt = -9;
   let crossAt = -9;
   let side = 0;
   let twang = 0;
   let sweatAt = 0;
   let puffAt = -9;
   let worried = false;
   let gy = 0;
   let hz = 0;
   let wl = 0;
   let mooMin = MOO_X;
   let mooMax = MOO_X;
   let mooX = MOO_X;
   let sharkX = SHARK_X;
   let endMoo = MOO_X;
   let endShark = SHARK_X;
   let landed = false;
   let dunked = false;
   let wasOver = false;
   let scoreN = -1;
   let scoreStr = '0';
   const rivalN = [-1, -1, -1];
   const rivalStr = ['0', '0', '0'];
   const passAt = [-9, -9, -9];
   const behind = [false, false, false];

   const sun: Light = { x: 0, y: 0, r: 190, color: '#ffc06a', power: 0.9 };
   const lamp: Light = { x: 0, y: 0, r: 34, color: '#ff9d4d', power: 0.8 };
   const mark: Light = { x: 0, y: 0, r: 40, color: C.glow, power: 0 };
   const lights = [sun, lamp, mark];

   const back = (c: Ctx, w: number, h: number) => {
      const g = new Grid(w, h);
      crowns.length = 0;
      shore = new Int16Array(h);
      paintBeach(g, gy, hz, shore, crowns);
      const cv = g.toCanvas();
      if (cv) c.drawImage(cv, 0, 0);
      const x0 = fieldX(w);
      const y0 = gy - BOAT_UP;
      put(c, crate(), x0 + 116, y0 + 3);
      put(c, bangka(58, '#2f9c95'), x0 + BOAT_X, y0);
      put(c, clayPot(), x0 + 158, y0 + 11);
   };

   /** Rolling lines of swell coming in, and the sheet of foam that runs up the sand and slides back. */
   const sea = (c: Ctx, h: number, t: number) => {
      const fx = fit.fx;
      const deep = h - hz;
      // glitter under the sun
      for (let i = 0; i < 22; i++) {
         const y = hz + 1 + Math.floor(hash(i * 3) * Math.min(40, deep));
         const on = rm ? hash(i) : 0.5 + 0.5 * Math.sin(t * (2 + hash(i * 7) * 2) + i * 2.4);
         if (on < 0.45) continue;
         const wide = 2 + Math.round(hash(i * 11) * 3 + on * 3);
         const x = fx + 64 + Math.round((hash(i * 5) - 0.5) * (12 + (y - hz) * 0.9));
         if (x + wide >= shore[y]) continue;
         c.fillStyle = on > 0.8 ? '#fff6d2' : '#ffd79a';
         c.fillRect(x - (wide >> 1), y, wide, 1);
      }
      for (let i = 0; i < 6; i++) {
         const run = t * 0.13 + i / 6;
         const p = run - Math.floor(run);
         const y = Math.round(hz + 3 + Math.pow(p, 1.7) * (deep - 3));
         if (y >= h - 1) continue;
         const edge = shore[y];
         const n = (Math.floor(run) * 7 + i * 13) | 0;
         const big = y > hz + 18;
         c.globalAlpha = Math.min(1, p * 6) * 0.9;
         for (let x = -8 + ((n * 5) % 9), k = 0; x < edge - 3; k++) {
            const len = Math.round(5 + hash(n * 31 + k) * (big ? 15 : 8));
            const gap = Math.round(4 + hash(n * 17 + k * 3) * 14);
            const y1 = y + (hash(n + k * 7) < 0.4 ? 1 : 0);
            const L = Math.min(len, edge - 2 - x);
            c.fillStyle = big ? '#cfe4f2' : '#f3c3a6';
            c.fillRect(x, y1, L, 1);
            c.fillStyle = big ? '#2b5488' : '#a07ea0';
            c.fillRect(x + 1, y1 + 1, L, 1);
            if (big && L > 9) {
               c.fillStyle = '#7fb4d6';
               c.fillRect(x + 2, y1 - 1, L - 5, 1);
            }
            x += len + gap;
         }
      }
      c.globalAlpha = 1;
      for (let y = hz + 2; y < h; y++) {
         const near = Math.min(1, (y - hz) / 34);
         const s = Math.sin(t * 1.15 + Math.sin(y * 0.045) * 1.6);
         const tip = Math.round(shore[y] + (s * 4 + 1 + Math.sin(y * 0.4) * 1.1) * near);
         c.fillStyle = 'rgba(166,196,222,.42)';
         c.fillRect(shore[y] - 6, y, Math.max(1, tip - shore[y] + 6), 1);
         c.fillStyle = '#fffaf0';
         c.fillRect(tip, y, near > 0.6 ? 2 : 1, 1);
         if (near > 0.3 && (y * 7) % 11 < 6) c.fillRect(tip - 6 - Math.round(Math.sin(y * 0.5) * 2), y, 1, 1);
      }
   };

   /** The foam ring where something stands in the water. */
   const collar = (c: Ctx, x: number, y: number, r: number, t: number) => {
      const wob = rm ? 0 : Math.round(Math.sin(t * 5));
      const l = Math.round(x - r - 1 - wob);
      const e = Math.round(x + r + 1 + wob);
      // a flat ring seen from the side: its two ends sit higher than the front of it
      c.fillStyle = '#4f86b4';
      c.fillRect(l + 3, y + 3, e - l - 6, 1);
      c.fillStyle = '#cdeefc';
      c.fillRect(l + 2, y + 1, e - l - 4, 1);
      c.fillStyle = '#fffaf0';
      c.fillRect(l - 1, y - 1, 3, 1);
      c.fillRect(e - 2, y - 1, 3, 1);
      c.fillRect(l, y, 4, 1);
      c.fillRect(e - 4, y, 4, 1);
      c.fillRect(l + 5 + wob, y + 2, Math.round(r * 0.7), 1);
      c.fillRect(Math.round(x + 2) - wob, y + 2, Math.round(r * 0.6), 1);
   };

   /** A picture standing in the sea: whole above the waterline, its reflection wavering below. */
   const wade = (c: Ctx, f: Frame, x: number, y: number, rows: number, t: number, flip = false) => {
      if (!f.cv) return;
      c.save();
      if (flip) {
         c.translate(Math.round(x) * 2, 0);
         c.scale(-1, 1);
      }
      const px = Math.round(x) - f.ax;
      c.drawImage(f.cv, 0, 0, f.w, rows, px, y - rows, f.w, rows);
      for (let j = 0; j < 16; j++) {
         c.globalAlpha = 0.34 * (1 - j / 16);
         c.drawImage(
            f.cv,
            0,
            rows - 2 - j,
            f.w,
            1,
            px + Math.round(Math.sin((rm ? 0 : t * 3.4) + j * 0.9) * (0.4 + j * 0.11)),
            y + 1 + j,
            f.w,
            1
         );
      }
      c.restore();
   };

   /** The rope, one column at a time: a dark line, a tan body and light strands that travel with it. */
   const rope = (c: Ctx, x0: number, y0: number, x1: number, y1: number, belly: number, floor: number, roll: number, wave: number) => {
      const a = Math.round(x0);
      const b = Math.round(x1);
      const span = Math.max(1, b - a);
      let was = Math.round(y0);
      for (let x = a; x <= b; x++) {
         const u = (x - a) / span;
         const y = Math.min(
            floor,
            Math.round(y0 + (y1 - y0) * u + belly * 4 * u * (1 - u) + (wave ? Math.sin(u * Math.PI * 4) * wave : 0))
         );
         const top = Math.min(y, was + 1);
         const tall = Math.max(3, Math.abs(y - was) + 2);
         c.fillStyle = ROPE_LINE;
         c.fillRect(x, top - 1, 1, tall + 2);
         c.fillStyle = ROPE;
         c.fillRect(x, top, 1, tall);
         const k = (((x - roll) % 5) + 5) % 5;
         c.fillStyle = ROPE_L;
         c.fillRect(x, top, 1, 1);
         c.fillStyle = ROPE_D;
         if (k < 3) c.fillRect(x, top + 2 - k, 1, 1);
         was = y;
      }
   };

   const paint = (c: Ctx, w: number, h: number) => {
      const t = rm ? 3.1 : R.t + 2.4;
      const fx = fit.fx;
      const e = R.over ? R.t - (R.endAt - END_HOLD) : -1;
      const win = R.over && sim.S.shark === true;
      const lose = R.over && sim.S.shark === false;
      const f = flagX.v;
      const qx = shake.x();
      const qy = shake.y();
      const bg = stage.layer('tug', w, h, back);
      if (!bg) {
         c.fillStyle = SKY[3];
         c.fillRect(0, 0, w, hz);
         c.fillStyle = SEA[4];
         c.fillRect(0, hz, w, h - hz);
         c.fillStyle = SAND[1];
         c.fillRect(fx + 72, hz, w, h - hz);
         if (shore.length !== h) shore = new Int16Array(h).fill(fx + 72);
      } else c.drawImage(bg, 0, 0);
      c.save();
      if (qx || qy) {
         c.translate(qx, qy);
         if (bg) c.drawImage(bg, 0, 0);
      }

      // far away: a sail, two birds, the breeze in the palms
      put(c, paraw(), fx + 20 + (rm ? 0 : ((t * 1.6) % 60) - 8), hz + 3 + (rm ? 0 : Math.round(Math.sin(t * 1.3) * 0.6)));
      if (!rm) {
         const bx = w + 20 - ((t * 15) % (w + 70));
         put(c, bird(BEAT[Math.floor(t * 6) % 4]), bx, hz - 52 + Math.sin(t) * 4);
         put(c, bird(BEAT[Math.floor(t * 6 + 1) % 4]), bx + 13, hz - 46 + Math.sin(t + 1) * 4);
      }
      for (let i = 0; i < crowns.length; i++) {
         const k = crowns[i];
         put(c, palmCrown(k.r, rm ? 0 : Math.round(Math.sin(t * 1.1 + k.ph) * 1.3)), k.x, k.y);
      }
      // the bamboo pole with its three pennants
      const px = fx + 101;
      const py = gy - 17;
      c.fillStyle = '#7d5a2c';
      c.fillRect(px + 1, py - 52, 1, 52);
      c.fillStyle = '#e0b45c';
      c.fillRect(px, py - 53, 1, 53);
      c.fillStyle = '#7d5a2c';
      for (let k = 6; k < 52; k += 9) c.fillRect(px, py - k, 2, 1);
      for (let k = 0; k < 3; k++) {
         for (let j = 0; j < 11; j++) {
            const y = py - 51 + k * 9 + Math.round((rm ? 0.4 : Math.sin(t * 6 - j * 0.7 + k)) * (j / 11) * 1.8);
            const fold = rm ? 0 : Math.cos(t * 6 - j * 0.7 + k);
            c.fillStyle = fold > 0.55 ? WAVED[k][1] : WAVED[k][0];
            c.fillRect(px + 2 + j, y, 1, 7 - (j >> 2));
         }
      }

      sea(c, h, t);

      // the middle line: chalk, gold while the flag is on her side, and a flash as it goes over
      const flash = rm ? 0 : Math.max(0, 1 - (R.t - crossAt) / 0.5);
      const hers = R.running && f > 0.02;
      const thick = flash > 0.4 ? 7 : 5;
      const chalk = flash > 0 && side < 0 ? '#cfeeff' : hers ? (flash > 0 ? '#fff3b0' : '#ffd84a') : '#fffdf0';
      for (let dy = LINE_TOP - 1; dy <= LINE_END; dy++) {
         // a dark edge all round each stroke, so it reads on wet and on dry sand
         const x = fx + lineX(dy) - (thick >> 1);
         if (onDash(dy) || onDash(dy - 1) || onDash(dy + 1)) {
            c.fillStyle = '#6b4248';
            c.fillRect(x - 1, gy + dy, thick + 2, 1);
         }
         if (dy < LINE_TOP || dy === LINE_END || !onDash(dy)) continue;
         c.fillStyle = chalk;
         c.fillRect(x, gy + dy, thick, 1);
      }
      put(c, stake(hers ? 1 : 0), fx + lineX(STAKE_Y), gy + STAKE_Y);

      // a crab minding its own business, until the pulling starts
      const gone = Math.max(0, R.t);
      const cx = fx + 104 + (rm ? 0 : R.t < 0 ? Math.round(Math.sin(t * 2.2) * 3) : gone * 62);
      if (cx < w + 10 && (!rm || R.t < 0))
         put(c, crab(rm ? 0 : Math.floor(t * (R.t < 0 ? 5 : 16)) & 1), cx, gy + 19 + (rm ? 0 : Math.round(gone * 6)));

      // the two marks her heels have cut
      if (R.t > 0) {
         c.fillStyle = '#c08d5c';
         c.fillRect(fx + Math.round(mooMin) - 17, gy + 1, Math.round(mooMax - mooMin) + 5, 1);
         c.fillRect(fx + Math.round(mooMin) - 13, gy + 3, Math.round(mooMax - mooMin) + 5, 1);
         c.fillStyle = '#fbe6b6';
         c.fillRect(fx + Math.round(mooX) - 22, gy, 4, 2);
         c.fillRect(fx + Math.round(mooX) - 21, gy - 1, 2, 1);
      }

      const mx = fx + mooX;
      const sx = fx + sharkX;
      if (win) endWin(c, mx, e, t);
      else if (lose) endLose(c, e, t);
      else {
         // ── him ──
         const n = rm ? 0 : Math.floor(t * 7);
         let pose: TugPose = 'pull';
         if (R.t < -0.8) pose = 'smug';
         else if (R.t - yankAt < 0.2 && !rm) pose = 'yanked';
         else if (R.running && f > 0.22) pose = 'strain';
         else if (R.running && f < -0.3) pose = 'smug';
         const sf = sharkTug(pose, pose === 'smug' ? n >> 1 : n);
         wade(c, sf, sx, wl, sf.ay, t);
         collar(c, sx - 1, wl, 13, t);

         // ── her ──
         const g = grip.v;
         const holding = g > 0.4;
         let clip: MooClip = 'idle';
         let clock = t;
         if (holding) {
            clip = worried ? 'pullLosing' : 'pull';
            const since = R.t - pullAt;
            // each pull plays the heave once, then she holds and trembles
            clock = rm ? 0 : since < 0.34 ? 0.125 + since * 1.1 : (Math.floor(t * 5) % 2) * 0.375;
         }
         const L = holding ? lean.v : 0;
         const mf = moodengAt('side', clip, clock, 'L');
         groundShadow(c, mx - 2, gy + 2, 19, 2, 0.24);
         const hand = MOO_PULL_HAND.L;
         const hxr = mx - hand[0] - Math.round((L * -hand[1]) / mf.ay);
         const by = holding ? gy + 2 + hand[1] : gy + 3;
         const bx = holding ? hxr + 1 : mx - 19;
         const ax = sx + SHARK_TUG_HAND[0];
         const ay = wl + SHARK_TUG_HAND[1];
         const slack = holding ? sag.v : 9;
         const wave = twang * (Math.floor(t * 30) % 2 ? 1 : -1);
         rope(c, ax - 1, ay, bx, by, slack, gy + 5, Math.round(f * 14), wave);
         if (holding) {
            // the loose end behind her hands
            c.fillStyle = ROPE_LINE;
            c.fillRect(bx + 1, by - 1, 2, 5);
         }
         putSoft(c, mf, mx, gy + 2, 1, 1, L, true);
         // her hand closes over the rope
         if (holding) {
            const fxp = clamp(fx + MID + f * 15, ax + 8, bx - 6);
            const u = (fxp - ax) / Math.max(1, bx - ax);
            const fy = Math.round(ay + (by - ay) * u + slack * 4 * u * (1 - u));
            ribbon(c, Math.round(fxp), fy, t);
         }
         // sweat flies off her when he is winning
         if (R.running && f < -0.22) {
            const k = rm ? 1 : Math.floor(((t * 1.7) % 1.6) * 8);
            if (k < 3) put(c, sweatDrops(k), mx + 15, gy - 47, true);
         }
      }
      groundShadow(c, fx + 150, gy + LAMP_Y, 6, 1, 0.25);
      put(c, lanternPostLit(rm ? 0 : Math.floor(t * 4) % 2), fx + 149, gy + LAMP_Y);
      puffs.draw(c);
      bits.draw(c);
      heads(c, fx);
      c.restore();
   };

   /** The marker on the rope: a purple pennant with a gold knot. */
   const ribbon = (c: Ctx, x: number, y: number, t: number) => {
      c.fillStyle = C.ink;
      c.fillRect(x - 6, y + 2, 13, 5);
      c.fillStyle = C.purple;
      for (let j = 0; j < 14; j++) {
         const half = Math.max(0, Math.round(5 - j * 0.38));
         const sway = rm ? 0 : Math.round(Math.sin(t * 9 - j * 0.45) * (j / 14) * 2.6 - clamp(flagX.vel * 0.7, -2, 2) * (j / 14));
         c.fillStyle = C.ink;
         c.fillRect(x - half - 1 + sway, y + 2 + j, half * 2 + 3, 1);
         c.fillStyle = j < 2 ? '#a99bff' : C.purple;
         c.fillRect(x - half + sway, y + 2 + j, half * 2 + 1, 1);
         c.fillStyle = C.purpleDark;
         c.fillRect(x + half + sway, y + 2 + j, 1, 1);
      }
      c.fillStyle = C.goldDark;
      c.fillRect(x - 2, y - 2, 5, 6);
      c.fillStyle = C.gold;
      c.fillRect(x - 1, y - 2, 3, 5);
      c.fillStyle = C.goldLight;
      c.fillRect(x - 1, y - 2, 1, 3);
   };

   /** She wins: he flies out of the sea and lands on the sand; she jumps for joy. */
   const endWin = (c: Ctx, mx: number, e0: number, t: number) => {
      const fx = fit.fx;
      const e = rm ? 1.3 : e0;
      const fly = clamp((e - 0.06) / 0.42, 0, 1);
      const x = fx + endShark + (WIN_X - endShark) * ease.out(fly);
      const lift = Math.sin(fly * Math.PI) * 34;
      const after = e - 0.48;
      const down = after >= 0;
      const hop = down && !rm ? Math.abs(Math.sin(after * 13)) * 5 * Math.exp(-after * 4) : 0;
      const y = wl + 3 + (gy + 11 - wl - 3) * fly - lift - hop;
      if (e < 0.45 && e > 0.02) put(c, bigSplash(Math.min(6, Math.floor(e / 0.07))), fx + endShark, wl + 1);
      const f = tugSharkFlop(down ? 1 + (rm ? 0 : Math.floor(after * 7) % 2) : 0);
      groundShadow(c, x, gy + 12, 28 * (0.6 + 0.4 * (1 - lift / 34)), 2, 0.24);
      const cheerAt = e - 0.3;
      const clip: MooClip = cheerAt > 0 ? 'cheer' : 'pull';
      groundShadow(c, mx + 9, gy + 3, 15, 2, 0.24);
      // the rope falls slack between them
      if (down) rope(c, x + FLOP_HAND_X - 1, gy + 9, mx - 6, gy + 5, 3, gy + 9, 0, 0);
      else rope(c, x + FLOP_HAND_X - 1, y - 6, mx - 15, gy - 18, 2 + fly * 5, gy + 6, 0, 0);
      put(
         c,
         moodengAt(cheerAt > 0 ? 'down' : 'side', clip, rm ? 0.25 : Math.max(0, cheerAt), 'L'),
         cheerAt > 0 ? mx + 9 : mx,
         gy + 3,
         cheerAt <= 0
      );
      put(c, f, x, y);
      if (down) {
         const puff = Math.floor(after * 11);
         if (!rm && puff < 5) for (let i = 0; i < 4; i++) put(c, dust(puff), x - 30 + i * 21, gy + 12 + (i & 1), i > 1);
         // stars round his head
         for (let i = 0; i < 3; i++) {
            const a = (rm ? 0.6 : t * 5) + (i * Math.PI * 2) / 3;
            put(c, dizzyStar(rm ? 0 : Math.floor(t * 8 + i)), x + 11 + Math.cos(a) * 13, y - 36 + Math.sin(a) * 3);
         }
         for (let i = 0; i < 5; i++) {
            const k = rm ? 1 : Math.floor((after * 2.2 + i * 0.37) * 4) % 7;
            if (k < 4) put(c, sparkle(i % 2 ? 'medium' : 'large', k), mx + 9 + (hash(i * 7) - 0.5) * 60, gy - 64 + hash(i * 3) * 42);
         }
      }
   };

   /**
    * He wins: she is pulled off her feet into the shallows and comes up sitting, wet, but soon herself again. He has
    * turned his back by then and simply swims home: no grin and no waving at her.
    */
   const endLose = (c: Ctx, e0: number, t: number) => {
      const fx = fit.fx;
      const e = rm ? 1.3 : e0;
      const run = clamp(e / 0.36, 0, 1);
      const away = clamp((e - 0.55) / 0.75, 0, 1);
      const sx = fx + endShark - 6 * run - 52 * ease.in(away);
      const sf = sharkTug(run < 1 ? 'strain' : 'leave', rm ? 0 : Math.floor(t * 4));
      wade(c, sf, sx, wl, sf.ay, t, run >= 1);
      collar(c, sx - 1, wl, 13, t);
      const x = fx + endMoo + (LOSE_X - endMoo) * ease.in(run);
      const wy = wl + 5;
      if (run < 1) {
         const y = gy + 2 + 3 * run - Math.sin(run * Math.PI) * 9;
         groundShadow(c, x, gy + 3, 16, 2, 0.24);
         rope(c, sx + SHARK_TUG_HAND[0], wl + SHARK_TUG_HAND[1], x - 14, y - 20, 1, gy + 5, Math.round(e * 60), 0);
         putSoft(c, moodengAt('side', 'hurt', e, 'L'), x, y, 1, 1, 5 * run, true);
      } else {
         const up = rm ? 1 : clamp((e - 0.6) / 0.28, 0, 1);
         if (up > 0) {
            const bob = rm ? 0 : Math.round(Math.sin(t * 2.6) * 0.8);
            const rows = Math.round(8 + 42 * ease.back(up)) + bob;
            const f = moodengAt('down', e < 1 ? 'sad' : 'idle', rm ? 0 : t, 'L');
            const top = 14; // clear rows above her beret
            wade(c, f, x, wy, Math.min(f.ay - 6, top + rows), t);
            collar(c, x, wy, 16, t);
            // drops run off her hat
            if (!rm) {
               c.fillStyle = '#cdeefc';
               for (let i = 0; i < 4; i++) {
                  const k = (t * 1.4 + i * 0.27) % 1;
                  c.fillRect(Math.round(x - 16 + i * 10), Math.round(wy - 40 + k * k * 36), 1, 2);
               }
            }
         }
         const k = Math.floor((e - 0.36) / 0.075);
         if (!rm && k >= 0 && k < 7) put(c, bigSplash(k), x, wy + 2);
      }
   };

   /** The three friends' faces beside their scores. */
   const heads = (c: Ctx, fx: number) => {
      for (let i = 0; i < R.rivals.length; i++) {
         const f = friendFace(R.rivals[i].id);
         const hop = !rm && R.t - passAt[i] < 0.4 && R.t > 0 ? Math.round(Math.sin(((R.t - passAt[i]) / 0.4) * Math.PI) * 3) : 0;
         put(c, f, fx + 24 + i * 49, 53 + fit.fy - hop);
      }
   };

   const kickSand = (n: number, power: number) => {
      const x = fit.fx + mooX - 16;
      for (let i = 0; i < n; i++)
         bits.spawn(
            0,
            x + Math.random() * 6,
            gy + 1,
            -20 - Math.random() * 55 * power,
            -35 - Math.random() * 60 * power,
            0.3 + Math.random() * 0.25,
            i % 3 ? 1 : 2,
            SAND_BITS[i % 3]
         );
      // one drawn puff at her heels, not a string of them while she pulls fast
      if (R.t - puffAt > 0.3) {
         puffAt = R.t;
         puffs.add(x - 3, gy + 3, -22 * power);
      }
   };

   /** Everything that reacts: read what the sim did since the last frame. */
   const react = (dt: number) => {
      const f = sim.flag();
      if (rm) flagX.set(f);
      else {
         flagX.to = f;
         flagX.step(dt);
      }
      const holding = R.t > -0.85;
      if (rm) grip.set(holding ? 1 : 0);
      else {
         grip.to = holding ? 1 : 0;
         grip.step(dt);
      }
      // she leans further back the more she is winning, and is dragged upright when she is not
      lean.to = !holding ? 0 : R.running ? -2 - 4 * Math.max(0, f) + 7 * Math.max(0, -f) : -1;
      sag.to = holding ? (R.running ? 1 : 4) : 6;
      if (R.hits.length > seen) {
         seen = R.hits.length;
         pullAt = R.t;
         pop.kick(3.4);
         if (!rm) {
            const rate = sim.core.rate();
            lean.kick(-60);
            sag.kick(-60);
            twang = 1.6;
            kickSand(4 + Math.min(4, rate >> 1), 0.8 + rate * 0.06);
            if (rate >= 5 && R.t - yankAt > 0.45) {
               yankAt = R.t;
               shake.kick(1.5 + (rate - 5) * 0.4);
               const wx = fit.fx + sharkX + 12;
               for (let i = 0; i < 6; i++)
                  bits.spawn(
                     0,
                     wx + Math.random() * 8 - 4,
                     wl,
                     10 + Math.random() * 45,
                     -40 - Math.random() * 60,
                     0.4,
                     i % 2 ? 1 : 2,
                     WATER_BITS[i % 3]
                  );
            }
         }
      }
      // her face follows who is ahead, with some slack so it does not flicker around the middle
      if (!R.running) worried = false;
      else if (f < -0.14) worried = true;
      else if (f > -0.02) worried = false;
      const now = f > 0.02 ? 1 : f < -0.02 ? -1 : side;
      if (now !== side) {
         if (R.running && (side !== 0 || now > 0)) crossAt = R.t;
         side = now;
      }
      const count = R.t < 0 ? Math.min(3, Math.ceil(-R.t / 0.8)) : 0;
      if (count !== lastCount) {
         if (!rm && lastCount !== 9 && !R.over) {
            if (count <= 1) lean.kick(count === 0 ? -60 : -35);
            if (count === 0) {
               kickSand(8, 1.1);
               shake.kick(1.5);
            }
         }
         lastCount = count;
      }
      if (rm) {
         lean.set(lean.to);
         sag.set(sag.to);
         pop.set(0);
         twang = 0;
      } else {
         lean.step(dt);
         sag.step(dt);
         pop.step(dt);
         twang = twang < 0.4 ? 0 : twang * Math.exp(-dt * 9);
         // his pull drags spray out of the sea; her heels slip when he is ahead
         if (R.running && f < -0.2 && R.t > sweatAt) {
            sweatAt = R.t + 0.22;
            kickSand(2, 0.5);
         }
      }
      const lz = rm ? 0 : sim.S.lurch;
      if (!R.over) {
         mooX = MOO_X + flagX.v * 6 + lz * 2;
         sharkX = SHARK_X + flagX.v * 20 + lz * 2.5;
         if (R.running) {
            mooMin = Math.min(mooMin, mooX);
            mooMax = Math.max(mooMax, mooX);
         }
      } else if (!wasOver) {
         wasOver = true;
         endMoo = mooX;
         endShark = sharkX;
         shake.kick(2.5);
      }
      const e = R.over ? R.t - (R.endAt - END_HOLD) : -1;
      if (R.over && !rm) {
         const fx = fit.fx;
         if (sim.S.shark === true) {
            if (!landed && e >= 0.48) {
               landed = true;
               shake.kick(4.5);
               for (let i = 0; i < 14; i++)
                  bits.spawn(
                     0,
                     fx + WIN_X - 26 + Math.random() * 60,
                     gy + 10,
                     Math.random() * 90 - 45,
                     -50 - Math.random() * 70,
                     0.45,
                     i % 2 ? 2 : 1,
                     SAND_BITS[i % 3]
                  );
               for (let i = 0; i < 22; i++)
                  bits.spawn(
                     0,
                     fx + MOO_X + 8 + Math.random() * 20 - 10,
                     gy - 40,
                     Math.random() * 130 - 65,
                     -70 - Math.random() * 70,
                     0.55 + Math.random() * 0.25,
                     3,
                     PARTY[i % PARTY.length],
                     110
                  );
            }
         } else if (!dunked && e >= 0.36) {
            dunked = true;
            shake.kick(4);
            for (let i = 0; i < 30; i++)
               bits.spawn(
                  0,
                  fx + LOSE_X + Math.random() * 30 - 15,
                  wl + 3,
                  Math.random() * 130 - 65,
                  -80 - Math.random() * 110,
                  0.6 + Math.random() * 0.35,
                  i % 3 ? 2 : 1,
                  WATER_BITS[i % 3]
               );
         }
      }
      bits.step(dt);
      puffs.step(dt);
      shake.step(dt);
   };

   return {
      boxes,
      draw(x, W, H, ox) {
         boxes.length = 0;
         const dt = clamp(R.t - last, 0, 0.1);
         last = R.t;
         fitScene(fit, ox, 0);
         const h = Math.ceil((H - fit.sy) / U);
         gy = Math.round(h * 0.74);
         hz = gy - 34;
         wl = gy + 6;
         react(dt);
         if (warmed < WARM && dt > 0) warm(warmed++);
         for (let i = 0; i < R.rivals.length; i++) {
            const n = sim.core.rivalNow(R.rivals[i]);
            if (n !== rivalN[i]) {
               rivalN[i] = n;
               rivalStr[i] = String(n);
            }
            const now = R.score > n;
            if (now && !behind[i]) passAt[i] = R.t;
            behind[i] = now;
         }
         if (R.score !== scoreN) {
            scoreN = R.score;
            scoreStr = String(R.score);
         }

         x.save();
         x.translate(fit.sx, fit.sy);
         stage.scene(x, W - fit.sx, H - fit.sy, U, (c, cw, ch) => {
            paint(c, cw, ch);
            // evening light: the low sun, the lantern, and the middle line as the flag goes over
            sun.x = fit.sx + (fit.fx + 64) * U;
            sun.y = fit.sy + (hz - 9) * U;
            lamp.x = fit.sx + (fit.fx + 149) * U;
            lamp.y = fit.sy + (gy + LAMP_Y - 15) * U;
            lamp.power = rm ? 0.8 : 0.72 + 0.1 * Math.sin(R.t * 7) * Math.sin(R.t * 3.1);
            mark.x = fit.sx + (fit.fx + MID) * U;
            mark.y = fit.sy + (gy + 2) * U;
            mark.power = rm ? 0 : Math.max(0, 1 - (R.t - crossAt) / 0.5) * 0.9;
            // lit while it is still small: a phone without a graphics chip fills the screen only once
            c.save();
            c.scale(1 / U, 1 / U);
            c.translate(-fit.sx, -fit.sy);
            lighting.draw(c, W, H, MOODS.gold, lights, AIR);
            c.restore();
         });
         x.restore();

         // numbers, sharp, on top
         x.save();
         x.translate(ox, 0);
         const k = rm ? 1 : 1 + clamp(pop.v, -0.08, 0.28);
         x.save();
         x.translate(FIELD / 2, 50);
         x.scale(k, k);
         x.font = SCORE_FONT;
         x.textAlign = 'center';
         x.textBaseline = 'middle';
         x.lineJoin = 'round';
         x.lineWidth = 40 / 6;
         x.strokeStyle = '#fff';
         x.strokeText(scoreStr, 0, 0);
         x.fillStyle = '#2b2340';
         x.fillText(scoreStr, 0, 0);
         x.restore();
         for (let i = 0; i < R.rivals.length; i++) {
            const rx = 62 + i * 98;
            pill(x, rivalStr[i], rx + 14, 94, 13, 'rgba(255,255,255,.94)', '#4b4760');
            boxes.push({ n: `rival-${R.rivals[i].id}`, x: rx - 30, y: 80, w: 62, h: 28 });
         }
         boxes.push({ n: 'you', x: mooX * U - 70, y: (gy - fit.fy) * U - 100, w: 100, h: 100 });
         x.restore();
      }
   };
}
