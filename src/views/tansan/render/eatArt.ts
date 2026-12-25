// What the two eating races (Bamboo Munch, Big Bite) share: how a pixel scene is laid over the canvas so the
// play field lands on whole art pixels, small scenery painted by code, hard-edged draw helpers, and the cast
// (which picture is drawn for Moodeng, her friends and the food). Picture only: nothing here reads input or
// changes a sim.
import { at, dust, EFFECT_CLIPS, ended } from '@/games/pixel/art/effects';
import { friendAt, friendHead } from '@/games/pixel/chars/friends';
import { moodengAt } from '@/games/pixel/chars/moodeng';
import { type Frame, frame, fromRows, Grid, mix, put, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';
import type { Ctx } from '@/games/pixel/stage';
import type { RivalId } from '@/views/tansan/config';
import type { FoodType } from '@/views/tansan/sims/bite';

/** A set of pictures asked for by number: each is made once and kept, and looking one up makes nothing new. */
export function kept(make: (i: number) => Frame): (i: number) => Frame {
   const have: (Frame | undefined)[] = [];
   return (i) => (have[i] ??= make(i));
}

/** Screen (logical) units per art pixel: the 320-wide field is 160 art pixels. */
export const U = 2;

/**
 * Where a scene sits on the canvas. The play field starts at logical (ox, oy), which is rarely a whole art
 * pixel, so the scene is drawn shifted by (sx, sy) (less than one art pixel, up and left) and is that much
 * bigger; the field's corner is then art pixel (fx, fy) exactly, and art x = fx + logical x / U.
 */
export type Fit = { sx: number; sy: number; fx: number; fy: number };
export const newFit = (): Fit => ({ sx: -U, sy: -U, fx: 1, fy: 1 });
export function fitScene(f: Fit, ox: number, oy: number): void {
   f.fx = Math.floor(ox / U) + 1;
   f.fy = Math.floor(oy / U) + 1;
   f.sx = ox - f.fx * U;
   f.sy = oy - f.fy * U;
}
/** The field's art column for a scene `w` art pixels wide (the same number fitScene gives; used by painters). */
export const fieldX = (w: number) => Math.floor((w - 161) / 2) + 1;

/** A steady "random" number 0..1 for a place: the same picture every time. */
export const hash = (x: number, y: number) => {
   const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
   return s - Math.floor(s);
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** A sky in flat bands stepping through `stops` (top to bottom); the lower half of each band is dithered into the next. */
export function paintSky(g: Grid, y0: number, y1: number, stops: readonly string[], perStop = 3): void {
   const n = (stops.length - 1) * perStop;
   const band = (i: number) => {
      const k = Math.min(n, Math.max(0, i));
      const s = Math.min(stops.length - 2, Math.floor(k / perStop));
      return mix(stops[s], stops[s + 1], (k - s * perStop) / perStop);
   };
   for (let y = Math.max(0, y0); y < Math.min(g.h, y1); y++) {
      const u = ((y - y0) / Math.max(1, y1 - y0)) * n;
      const k = Math.floor(u);
      const a = band(k);
      const b = band(k + 1);
      const t = (u - k - 0.5) * 2;
      for (let x = 0; x < g.w; x++) g.set(x, y, t > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? b : a);
   }
}

/** Everything under a rolling line filled; the line itself gets `rim` (a lit edge). */
export function paintRidge(g: Grid, yAt: (x: number) => number, fill: string, rim: string | null, bottom = g.h): void {
   for (let x = 0; x < g.w; x++) {
      const y = Math.round(yAt(x));
      g.rect(x, y, 1, bottom - y, fill);
      if (rim) g.set(x, y, rim);
   }
}

/** One slim leaf from (x, y) along `ang`, two pixels thick in the middle. */
export function paintLeaf(g: Grid, x: number, y: number, ang: number, len: number, top: string, under: string): void {
   const dx = Math.cos(ang);
   const dy = Math.sin(ang);
   for (let s = 0; s <= len; s++) {
      const px = Math.floor(x + dx * s);
      const py = Math.floor(y + dy * s);
      g.set(px, py, top);
      if (s > len * 0.2 && s < len * 0.75) g.set(px, py + 1, under);
   }
}

/** A bamboo twig with a fan of leaves growing to one side (dir = 1 right, -1 left). tones = dark, mid, light. */
export function paintSpray(
   g: Grid,
   x: number,
   y: number,
   dir: number,
   seed: number,
   tones: readonly [string, string, string],
   size = 1
): void {
   const n = 3 + Math.floor(hash(seed, 3) * 3);
   for (let i = 0; i < n; i++) {
      const a = -1.0 + (i / Math.max(1, n - 1)) * 1.7 + (hash(seed, i) - 0.5) * 0.4;
      const len = (5 + hash(seed + 9, i) * 4) * size;
      const ang = dir > 0 ? a : Math.PI - a;
      paintLeaf(g, x + dir * (i % 2), y + (i % 3) - 1, ang, len, i < n / 2 ? tones[2] : tones[1], i < n / 2 ? tones[1] : tones[0]);
   }
}

/** A puffy cloud with a flat belly, `w` wide: lit on top, shaded underneath. */
export function cloudGrid(w: number, h: number, seed: number, lit: string, body: string, under: string): Grid {
   const g = new Grid(w, h);
   const base = h - 2;
   const n = Math.max(4, Math.round(w / 8));
   const lump = (i: number, dx: number, dy: number, k: number, c: string, only: boolean) => {
      const u = (i + 0.5) / n;
      const peak = Math.sin(u * Math.PI) * (0.55 + 0.45 * hash(seed, i));
      const r = h * (0.17 + 0.17 * peak) * k;
      g.ellipse(2 + u * (w - 4) + dx, base - peak * h * 0.5 - h * 0.12 + dy, r * 1.35, r, c, only);
   };
   for (let i = 0; i < n; i++) lump(i, 0, 0, 1, under, false);
   // every column is filled down to the flat belly
   for (let x = 0; x < w; x++) {
      let y = 0;
      while (y < base && !g.has(x, y)) y++;
      if (y < base) g.rect(x, y, 1, base - y, under);
   }
   for (let i = 0; i < n; i++) lump(i, -0.5, -1.4, 1, body, true);
   for (let i = 0; i < n; i++) lump(i, -1.5, -2.6, 0.72, lit, true);
   g.rect(0, base, w, h - base, null);
   return g;
}

// ───────────────────────── hard-edged drawing on the stage ─────────────────────────

/** A filled ellipse in whole pixel rows (no soft edge), centred on (cx, cy). Uses the current fillStyle / alpha. */
export function blob(c: Ctx, cx: number, cy: number, rx: number, ry: number): void {
   const x0 = Math.round(cx);
   const y0 = Math.round(cy);
   const n = Math.max(0, Math.round(ry));
   for (let j = -n; j <= n; j++) {
      const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (j * j) / ((n + 0.5) * (n + 0.5)))));
      if (half > 0) c.fillRect(x0 - half, y0 + j, half * 2, 1);
   }
}

const SHADE = 'rgb(30,22,52)';
/** A flat shadow on the ground. */
export function groundShadow(c: Ctx, cx: number, cy: number, rx: number, ry: number, alpha: number): void {
   c.globalAlpha = alpha;
   c.fillStyle = SHADE;
   blob(c, cx, cy, rx, ry);
   c.globalAlpha = 1;
}

export const FLAGS = [C.chili, C.gold, '#4a9cc7', '#f2a7b5', '#9bd35a', '#f6efdc'] as const;
const FLAG_SHADE = FLAGS.map((f) => mix(f, C.ink, 0.25));
/** How low a string hung from height y0 to height y1 is at u (0..1) of its length. */
export const sagAt = (u: number, y0: number, y1: number, sag: number) => y0 + (y1 - y0) * u + sag * 4 * u * (1 - u);
/** The fiesta flags along a hung string (the string itself is part of the painted background). */
export function drawFlags(c: Ctx, x0: number, x1: number, y0: number, y1: number, sag: number, t: number, rm: boolean, gap = 9): void {
   const n = Math.max(1, Math.floor((x1 - x0) / gap));
   for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const x = Math.round(x0 + (x1 - x0) * u);
      const y = Math.round(sagAt(u, y0, y1, sag)) + 1;
      const k = i % FLAGS.length;
      // the tip swings a pixel either way in the breeze
      const wave = rm ? 0 : Math.round(Math.sin(t * 3.2 + i * 1.3));
      c.fillStyle = FLAGS[k];
      c.fillRect(x - 3, y, 7, 1);
      c.fillRect(x - 2, y + 1, 5, 2);
      c.fillRect(x - 1 + (wave > 0 ? 1 : 0), y + 3, 3, 2);
      c.fillRect(x + wave, y + 5, 1, 2);
      c.fillStyle = FLAG_SHADE[k];
      c.fillRect(x + 2, y + 1, 1, 2);
      c.fillRect(x + 1 + (wave > 0 ? 1 : 0), y + 3, 1, 2);
   }
}
/** The string for drawFlags, painted once into a background. */
export function paintString(g: Grid, x0: number, x1: number, y0: number, y1: number, sag: number, color: string): void {
   for (let x = x0; x <= x1; x++) g.set(x, Math.round(sagAt((x - x0) / Math.max(1, x1 - x0), y0, y1, sag)), color);
}

type Puff = { on: boolean; x: number; y: number; vx: number; t: number; flip: boolean };
/** Drawn puffs of dust (art/effects) in a fixed pool: kicked up on the ground at (x, y), drifting off at `vx`. */
export type Puffs = { add: (x: number, y: number, vx: number) => void; step: (dt: number) => void; draw: (c: Ctx) => void };
export function createPuffs(n: number): Puffs {
   const pool: Puff[] = [];
   for (let i = 0; i < n; i++) pool.push({ on: false, x: 0, y: 0, vx: 0, t: 0, flip: false });
   return {
      add(x, y, vx) {
         let p = pool[0];
         for (let i = 0; i < n; i++) {
            if (!pool[i].on) {
               p = pool[i];
               break;
            }
            if (pool[i].t > p.t) p = pool[i];
         }
         p.on = true;
         p.x = x;
         p.y = y;
         p.vx = vx;
         p.t = 0;
         p.flip = vx < 0;
      },
      step(dt) {
         for (let i = 0; i < n; i++) {
            const p = pool[i];
            if (!p.on) continue;
            p.t += dt;
            p.x += p.vx * dt;
            p.vx *= 1 - Math.min(1, dt * 4);
            if (ended(EFFECT_CLIPS.dust, p.t)) p.on = false;
         }
      },
      draw(c) {
         for (let i = 0; i < n; i++) if (pool[i].on) put(c, dust(at(EFFECT_CLIPS.dust, pool[i].t)), pool[i].x, pool[i].y, pool[i].flip);
      }
   };
}

// ───────────────────────── small pictures typed by hand ─────────────────────────

const lined = (g: Grid): Grid => g.pad(1).outline(shadeOf);

const BIRD_PAL = { b: '#5b4636', w: '#efe3cf' };
const BIRD_ROWS = [
   ['b.....b', '.b...b.', '..bbb..', '...w...'],
   ['.......', '.......', 'bbbbbbb', '...w...'],
   ['.......', '..bbb..', '.b.w.b.', 'b.....b']
];
const birds = kept((k) => frame(`eat:bird:${k}`, () => fromRows(BIRD_ROWS[k], BIRD_PAL), 3, 2));
/** A maya crossing the sky: three wing beats, anchored at its middle. */
export const bird = (i: number): Frame => birds(((Math.floor(i) % 3) + 3) % 3);

const STAR_PAL = { y: C.gold, l: C.goldLight };
/** A small gold star (dizzy stars, the bonus mark), anchored at its middle. */
export const star = (): Frame => frame('eat:star', () => lined(fromRows(['..l..', '.lly.', 'llyyy', '.yyy.', '.y.y.'], STAR_PAL)), 3, 3);

const LAMP_ROWS = [
   '....s....',
   '...ooo...',
   '..oxxxo..',
   '.oxhhxxo.',
   'oxhhxxxxo',
   'oxhxxxxxo',
   'oxxxxxxdo',
   'oxxxxxddo',
   '.oxxxddo.',
   '..oxddo..',
   '...ooo...',
   '....t....',
   '....t....'
];
const LAMP_OFF = { s: C.inkSoft, o: C.inkSoft, x: C.cream, h: C.white, d: C.creamDark, t: C.gold };
const LAMP_ON = { s: C.inkSoft, o: '#8a3b12', x: C.lantern, h: C.goldLight, d: '#e0662b', t: C.chili };
/** A paper lantern hung by its string (anchor = top centre): plain, or lit once a piece has landed. */
export const lamp = (lit: boolean): Frame =>
   frame(lit ? 'eat:lamp:1' : 'eat:lamp:0', () => fromRows(LAMP_ROWS, lit ? LAMP_ON : LAMP_OFF), 4, 0);

const BANG_ROWS = ['rrr', 'hrr', 'hrr', 'hrr', '.r.', '...', 'hrr', 'rrr'];
/** A red "!" (a friend notices she has passed them), anchored at its foot. */
export const bang = (): Frame =>
   frame('eat:bang', () => lined(fromRows(BANG_ROWS, { r: C.chili, h: '#ff8f74' }).pad(1).outline(C.white, true)));

/** A bead of sweat, anchored at its middle. */
export const sweat = (): Frame => frame('eat:sweat', () => fromRows(['.b.', 'bwb', 'bbb'], { b: '#7cc6ec', w: C.white }), 1, 1);

// ───────────────────────── the cast ─────────────────────────

export type HippoClip = 'idle' | 'walk' | 'chomp' | 'munch' | 'cheer' | 'hurt' | 'sad' | 'sit' | 'catch' | 'dizzy';
/** Moodeng's height in art pixels in both races. */
export const HIPPO_H = 52;
/** Moodeng, drawn by the shared rig: the frame of a clip `seconds` after it started. 'side' looks right. */
export const hippo = (clip: HippoClip, seconds: number, facing: 'down' | 'side' = 'down'): Frame => moodengAt(facing, clip, seconds, 'L');

export type FriendClip = 'idle' | 'munch' | 'cheer' | 'sad';
/** A friend's height in art pixels on the bamboo. */
export const FRIEND_H = 24;
export const friend = (id: RivalId, clip: FriendClip, seconds: number): Frame => friendAt(id, clip, seconds);
/** A friend's small face for the score row, anchored at its bottom centre. */
export const friendFace = (id: RivalId): Frame => friendHead(id);

// ───────────────────────── falling food (Big Bite): 24 art pixels for one column, wider for two and three ─────────────────────────

/** A leaf blade as a filled shape with a pale rib, from its stalk end at (x, y). */
function blade(g: Grid, x: number, y: number, ang: number, len: number, wide: number, fill: string, rib: string): void {
   const dx = Math.cos(ang);
   const dy = Math.sin(ang);
   const spot = (along: number, side: number): readonly [number, number] => [
      x + dx * len * along - dy * wide * side,
      y + dy * len * along + dx * wide * side
   ];
   g.poly([spot(0, 0), spot(0.12, 0.5), spot(0.4, 0.42), spot(1, 0), spot(0.4, -0.42), spot(0.12, -0.5)], fill);
   g.line(x, y, x + dx * len * 0.75, y + dy * len * 0.75, rib);
}
const FOOD_MAKE: Record<FoodType, () => Grid> = {
   pandesal: () => {
      const g = new Grid(26, 19);
      g.ellipse(13, 10.5, 12.5, 8.5, C.breadDark);
      g.ellipse(12.4, 9.4, 11.6, 7.4, C.bread, true);
      g.ellipse(10.2, 7.2, 8.2, 4.4, '#e9bd7c', true);
      g.ellipse(8.6, 5.8, 5, 2.4, C.breadLight, true);
      // the split along the top, and a dusting of crumbs
      for (let i = 0; i < 13; i++) g.set(8 + i, 8 + Math.round(Math.sin(i * 0.26) * 2), '#a5651f');
      for (let i = 0; i < 12; i++) g.set(8 + i, 9 + Math.round(Math.sin(i * 0.26) * 2), C.breadLight);
      for (let i = 0; i < 15; i++) {
         const x = 3 + Math.floor(hash(i, 71) * 20);
         const y = 3 + Math.floor(hash(i, 72) * 11);
         if (g.has(x, y)) g.set(x, y, i % 3 ? '#fff0cc' : C.breadDark);
      }
      return g;
   },
   bamboo: () => {
      const g = new Grid(20, 25);
      // sheaths from the root up, each tucked behind the one below
      for (let i = 5; i >= 0; i--) {
         const y = 20 - i * 3.7;
         const r = 9 - i * 1.35;
         g.ellipse(10, y, r, 5.4, i % 2 ? '#a87a3e' : '#c79a55');
         g.ellipse(9.2, y + 0.4, r * 0.86, 4.6, i % 2 ? '#c99c57' : '#e6c88a', true);
         g.ellipse(7.6 + i * 0.25, y + 1, r * 0.42, 3.4, i % 2 ? '#e6c88a' : '#fbeac0', true);
      }
      g.rect(0, 22, 20, 3, null);
      g.rect(4, 21, 12, 1, '#a87a3e');
      g.rect(5, 22, 10, 1, '#fbeac0');
      blade(g, 10, 5, -1.95, 6, 3, C.leaf, C.leafLight);
      blade(g, 10, 5, -1.25, 6, 3, C.leafDark, C.leaf);
      return g;
   },
   mango: () => {
      const g = new Grid(52, 25);
      const one = (cx: number, cy: number, s: number) => {
         g.ellipse(cx, cy, 11.5, 9.6, C.mangoDark);
         g.ellipse(cx + 6 * s, cy + 2.6, 6.4, 5.6, C.mangoDark);
         g.ellipse(cx - 0.8, cy - 0.8, 10.4, 8.4, C.mango, true);
         g.ellipse(cx + 4 * s, cy - 2, 5.4, 4.6, '#f39a3c', true);
         g.ellipse(cx - 3, cy - 3, 5.6, 4, '#ffdc5e', true);
         g.ellipse(cx - 4.6, cy - 4.4, 2.4, 1.6, '#fff3b0', true);
      };
      one(13.5, 14.5, -1);
      one(38, 14.5, 1);
      g.line(14, 6, 26, 1.5, C.woodDark, 2);
      g.line(38, 6, 26, 1.5, C.woodDark, 2);
      blade(g, 26, 3, 0.5, 13, 6, C.leaf, C.leafLight);
      blade(g, 25, 3, Math.PI - 0.62, 13, 6, C.leafDark, C.leaf);
      return g;
   },
   kangkong: () => {
      // one long bundle: cut stems on the left, a straw tie, arrow leaves fanning out to the right
      const g = new Grid(80, 28);
      const leaf = (x: number, y: number, a: number, len: number, back: boolean) => {
         g.line(30, 14, x, y, back ? '#5a9a3a' : '#8ccb5a', 2);
         blade(g, x, y, a, len, len * 0.62, back ? C.leafDark : '#4f9f42', back ? '#5a9a3a' : '#a9dd74');
      };
      leaf(47, 6, -0.42, 17, true);
      leaf(48, 22, 0.42, 17, true);
      leaf(59, 13, -0.12, 20, true);
      leaf(41, 6, -0.75, 13, false);
      leaf(41, 21, 0.75, 13, false);
      leaf(55, 8, -0.3, 18, false);
      leaf(55, 19, 0.3, 18, false);
      leaf(62, 14, 0.04, 17, false);
      const stems = ['#79bb4c', '#b9e684', '#94cf60', '#cdf09a', '#94cf60', '#a9dd74', '#5a9a3a'];
      stems.forEach((c, i) => {
         const y = 10.5 + i;
         g.line(1 + ((i * 5) % 4), y + (i - 3) * 0.9, 27, y, c, 2);
         g.line(27, y, 44, y + (i - 3) * 0.7, c, 2);
         g.rect(1 + ((i * 5) % 4), y + (i - 3) * 0.9 - 1, 2, 2, '#eefac8');
      });
      g.rect(23, 8, 7, 13, C.strawDark);
      g.rect(24, 8, 4, 12, C.straw);
      g.rect(24, 9, 1, 10, C.strawLight);
      g.rect(23, 14, 7, 1, C.strawDark);
      return g;
   },
   chili: () => {
      const g = new Grid(24, 23);
      for (let i = 0; i <= 26; i++) {
         const u = i / 26;
         const x = 17.5 - 13.5 * u;
         const y = 7 + 12.5 * u - Math.sin(u * Math.PI) * 1.2 + u * u * 1.5;
         const r = 4.6 * (1 - u * u * 0.8);
         g.ellipse(x, y, r, r, '#a92c1d');
      }
      for (let i = 0; i <= 26; i++) {
         const u = i / 26;
         g.ellipse(
            16.8 - 13.5 * u,
            6.4 + 12.5 * u - Math.sin(u * Math.PI) * 1.2 + u * u * 1.5,
            3.5 * (1 - u * u * 0.8),
            3.5 * (1 - u * u * 0.8),
            C.chili,
            true
         );
      }
      for (let i = 2; i <= 15; i++) g.set(Math.round(14.6 - 0.5 * i), Math.round(6.4 + 0.46 * i), i < 9 ? '#ffb59c' : '#f2765a');
      g.ellipse(18.4, 5.6, 4.4, 3.2, C.leafDark);
      g.ellipse(17.8, 5, 3.4, 2.2, C.leaf, true);
      g.line(19.5, 4, 22, 1.5, C.leafDark, 2);
      return g;
   }
};
const FOOD_PLAIN: Partial<Record<FoodType, Frame>> = {};
const FOOD_BONUS: Partial<Record<FoodType, Frame>> = {};
/** A falling food, anchored at its bottom centre: a soft dark line and a pale edge (gold for the bonus loaf). */
export function foodIcon(type: FoodType, bonus = false): Frame {
   const have = bonus ? FOOD_BONUS : FOOD_PLAIN;
   let f = have[type];
   if (!f) {
      f = frame(`eat:food:${type}:${bonus ? 1 : 0}`, () =>
         lined(FOOD_MAKE[type]())
            .pad(1)
            .outline(bonus ? C.goldLight : '#fffaf0')
      );
      have[type] = f;
   }
   return f;
}

/**
 * A character rounder in the belly: like putSoft (squash, stretch, lean from the feet), but `belly` (0..1) swells
 * only the rows round her tummy, so head and feet keep their drawn size.
 */
export function putRound(c: Ctx, f: Frame, x: number, y: number, sx: number, sy: number, belly: number, lean = 0, flip = false): void {
   if (!f.cv) return;
   const px = Math.round(x);
   const py = Math.round(y);
   const h = Math.max(1, Math.round(f.ay * sy));
   c.save();
   if (flip) {
      c.translate(px * 2, 0);
      c.scale(-1, 1);
   }
   for (let j = 0; j < h; j++) {
      const src = Math.min(f.ay - 1, Math.floor(((j + 0.5) / h) * f.ay));
      const up = (f.ay - src - 13) / 9;
      const k = sx * (1 + belly * Math.exp(-up * up));
      const w = Math.round((f.w * k) / 2) * 2;
      c.drawImage(f.cv, 0, src, f.w, 1, px - (w >> 1) + Math.round(lean * (1 - j / h)), py - h + j, w, 1);
   }
   c.restore();
}

const HEN_PAL = { r: C.chili, w: '#fbf4e4', s: '#e3d3b4', b: '#c98a4a', k: C.eye, o: C.gold };
const HEN_ROWS = [
   [
      '.........rr..',
      '........www..',
      'b.......wkwoo',
      'bb.....wwwr..',
      '.bwwwwwwww...',
      '.wwwbbbwww...',
      '.wwbbbbbws...',
      '..wwbbbws....',
      '...wwsss.....',
      '....o.o......',
      '...oo.oo.....'
   ],
   [
      '.........rr..',
      '........www..',
      'b.......wkwoo',
      'bb.....wwwr..',
      '.bwwwwwwww...',
      '.wwwbbbwww...',
      '.wwbbbbbws...',
      '..wwbbbws....',
      '...wwsss.....',
      '...o...o.....',
      '..oo...oo....'
   ],
   [
      '.............',
      '.............',
      'b............',
      'bb...........',
      '.bwwwwwww....',
      '.wwwbbbwww...',
      '.wwbbbbbwwr..',
      '..wwbbbwwwwr.',
      '...wwsss.wkw.',
      '....o.o..wwo.',
      '...oo.oo...o.'
   ],
   [
      '.........rr..',
      'b.bb....www..',
      'bb.bbb..wkwoo',
      '.b..bbbwwwr..',
      '.bwwwbbwww...',
      '.wwwwwwwww...',
      '.wwwwwwwws...',
      '..wwwwwws....',
      '...wwsss.....',
      '...o..o......',
      '.............'
   ]
];
/** The hen that wanders behind the game: 0 / 1 = steps, 2 = pecking, 3 = startled (wings up). Faces right. */
const hen = kept((i) => frame(`eat:hen:${i}`, () => lined(fromRows(HEN_ROWS[i], HEN_PAL))));
const CHICK_ROWS = [
   ['..yy.', '..ykO', 'yyyy.', '.yyy.', '.O.O.'],
   ['..yy.', '..ykO', 'yyyy.', '.yyy.', '..O..']
];
const chick = kept((i) => frame(`eat:chick:${i}`, () => lined(fromRows(CHICK_ROWS[i], { y: '#ffd95a', k: C.eye, O: C.lantern }))));

/**
 * The hen and her two chicks strolling between x0 and x1 on row y: they walk, stop to peck, walk on and turn back.
 * `since` = seconds since something startled them (they hop). With reduced motion they stand and peck.
 */
export function drawHens(c: Ctx, x0: number, x1: number, y: number, t: number, rm: boolean, since: number): void {
   const scared = !rm && since >= 0 && since < 0.5;
   const q = (t + 6) % 26;
   const right = q < 13;
   const leg = right ? q : q - 13;
   const pecking = rm || (leg > 4.5 && leg < 6.5) || leg > 11;
   const way = (Math.min(leg, 4.5) + Math.max(0, Math.min(leg - 6.5, 4.5))) / 9;
   const x = right ? x0 + (x1 - x0) * way : x1 + (x0 - x1) * way;
   groundShadow(c, x, y, 5, 1, 0.16);
   const hop = scared ? Math.round(Math.sin((since / 0.5) * Math.PI) * 7) : 0;
   put(c, hen(scared ? 3 : pecking ? (Math.floor(t * 4) % 3 === 0 ? 0 : 2) : Math.floor(t * 7) % 2), x, y - hop, !right);
   for (let i = 0; i < 2; i++) {
      const cx = x + (right ? -1 : 1) * (12 + i * 8);
      const up = scared ? Math.sin(Math.min(1, Math.max(0, since / 0.4 - i * 0.2)) * Math.PI) * 4 : 0;
      groundShadow(c, cx, y + 1, 2, 0, 0.16);
      put(c, chick(pecking ? 0 : Math.floor(t * 8 + i) & 1), cx, y + 1 - Math.round(up), !right);
   }
}

const FLY_ROWS = [
   ['aa.aa', 'aabaa', '.aba.', '.a.a.'],
   ['.a.a.', '.aba.', '.aba.', '..b..']
];
const FLY_TONES = ['#ffffff', '#ffb4c8', '#ffd95a'];
const flies = kept((k) => frame(`eat:fly:${k}`, () => fromRows(FLY_ROWS[k & 1], { a: FLY_TONES[k >> 1], b: C.inkSoft }), 2, 2));
/** A butterfly, wings open (0) or closing (1), in one of three colours; anchored at its middle. */
export const butterfly = (tone: number, i: number): Frame => flies((tone % 3) * 2 + (i & 1));

/** One scratch canvas for flashing a picture a colour (the chili's red): made once, reused every time. */
let tintBuf: { cv: HTMLCanvasElement; x: Ctx } | null | undefined;
const TINTED: Frame = { cv: null, w: 1, h: 1, ax: 0, ay: 0 };
/** `f` with `color` laid over its own pixels at `alpha`. The result is only good until the next call. */
export function tinted(f: Frame, color: string, alpha: number): Frame {
   if (!f.cv || alpha <= 0.01) return f;
   if (tintBuf === undefined) {
      tintBuf = null;
      if (typeof document !== 'undefined') {
         try {
            const cv = document.createElement('canvas');
            const x = cv.getContext('2d');
            if (x) tintBuf = { cv, x };
         } catch {
            tintBuf = null;
         }
      }
   }
   if (!tintBuf) return f;
   const { cv, x } = tintBuf;
   if (cv.width !== f.w || cv.height !== f.h) {
      cv.width = f.w;
      cv.height = f.h;
   }
   x.globalCompositeOperation = 'source-over';
   x.globalAlpha = 1;
   x.clearRect(0, 0, f.w, f.h);
   x.drawImage(f.cv, 0, 0);
   x.globalCompositeOperation = 'source-atop';
   x.globalAlpha = Math.min(1, alpha);
   x.fillStyle = color;
   x.fillRect(0, 0, f.w, f.h);
   x.globalAlpha = 1;
   x.globalCompositeOperation = 'source-over';
   TINTED.cv = cv;
   TINTED.w = f.w;
   TINTED.h = f.h;
   TINTED.ax = f.ax;
   TINTED.ay = f.ay;
   return TINTED;
}
