// What the two race scenes (Tug of War, Bangka) share: scenery drawn by code (banded sunset skies, clouds,
// palms, bushes, a bangka) and the cast. Scenery is made once as a Grid and then only copied.
// THE CAST: one small function per character hands the scene a Frame. Where a pixel character exists it comes
// from src/games/pixel/chars; until then the plush picture is shrunk onto a small canvas once (it pixelates by
// itself on the stage), so swapping one in is one line here and nothing in the scenes.

import { clamp } from '@/games/pixel/fx';
import { type Frame, frame, Grid, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';
import { RIVALS, type RivalId } from '@/views/tansan/config';
import { img, ready } from '@/views/tansan/render/draw';

/** Logical units per art pixel in the race scenes (the 320-wide field = 160 art pixels). */
export const UNIT = 2;
export const FIELD_ART = 160;

// ── small tools ─────────────────────────────────────────────────────────────────────────────────────

/** A fixed pseudo-random number 0..1 for a whole number (textures, scatter): the same picture every time. */
export function hash(n: number): number {
   let v = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
   v ^= v >>> 13;
   v = Math.imul(v, 0xc2b2ae35);
   v ^= v >>> 16;
   return (v >>> 0) / 4294967296;
}
export const hash2 = (x: number, y: number) => hash(x * 7919 + y * 104729 + 13);

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** True for `amount` (0..1) of the pixels, in a tidy 4 × 4 pattern: the broken edge between two flat bands. */
export const dither = (x: number, y: number, amount: number) => amount * 16 > BAYER[(x & 3) + (y & 3) * 4] + 0.5;

/** Which band a distance falls in, as a number with a fraction: stops[i] ≤ d < stops[i + 1] → i.something. */
export function level(d: number, stops: readonly number[]): number {
   const last = stops.length - 1;
   if (d <= stops[0]) return 0;
   if (d >= stops[last]) return last;
   let i = 0;
   while (i < last && d >= stops[i + 1]) i++;
   return i + (d - stops[i]) / (stops[i + 1] - stops[i]);
}

/** One row of flat colour bands: `v` = level (see above); the last `soft` of a band is dithered into the next. */
export function bandRow(g: Grid, x0: number, x1: number, y: number, cols: readonly string[], v: number, soft = 0.55): void {
   const lv = clamp(v, 0, cols.length - 1);
   const i = Math.floor(lv);
   const fr = lv - i;
   const d = fr <= 1 - soft || i + 1 >= cols.length ? 0 : (fr - (1 - soft)) / soft;
   for (let x = x0; x < x1; x++) g.set(x, y, cols[d > 0 && dither(x, y, d) ? i + 1 : i]);
}

// ── scenery ─────────────────────────────────────────────────────────────────────────────────────────

export type CloudTone = { rim: string; mid: string; glow: string };
/**
 * A cloud from round lumps [x, y, rx, ry], lit from the lower left (a low sun): a cool rim up on the right,
 * a warm glow inside low on the left, and a flat bottom at `flatY`.
 */
export function cloud(w: number, h: number, lumps: readonly (readonly [number, number, number, number])[], tone: CloudTone, flatY: number): Grid {
   const g = new Grid(w, h);
   for (const [x, y, rx, ry] of lumps) g.ellipse(x + 1, y - 1, rx, ry, tone.rim);
   for (const [x, y, rx, ry] of lumps) g.ellipse(x - 0.5, y + 0.5, rx, ry, tone.mid);
   for (const [x, y, rx, ry] of lumps) if (rx > 4) g.ellipse(x - 1.5, y + 2, rx - 2.5, ry - 2.5, tone.glow, true);
   g.rect(0, flatY, w, h - flatY, null);
   // a broken underside instead of a ruler line
   for (let x = 0; x < w; x++) if (hash(x * 31 + w) < 0.35) g.set(x, flatY - 1, null);
   return g;
}

const PALM = {
   trunk: '#a6713f',
   trunkDark: '#6e4526',
   trunkLight: '#d59c5c',
   back: '#2f6a3a',
   spine: '#2d6b2a',
   leaf: '#4f9a32',
   light: '#93cf52',
   warm: '#d7d86a',
   nut: '#5e3b1c'
};

/** A palm trunk drawn straight onto a picture: from the foot (x, y) up `tall` pixels, bending `lean` at the top. Returns the top. */
export function palmTrunk(g: Grid, x: number, y: number, tall: number, lean: number): readonly [number, number] {
   for (let s = 0; s <= tall; s++) {
      const u = s / tall;
      const cx = Math.round(x + lean * u * u);
      const wide = u < 0.25 ? 3 : 2;
      const ring = s % 4 === 3;
      for (let k = 0; k < wide; k++) g.set(cx + k, y - s, ring ? PALM.trunkDark : k === 0 ? PALM.trunkLight : k === wide - 1 && wide > 2 ? PALM.trunkDark : PALM.trunk);
   }
   // a flared foot
   g.set(Math.round(x) - 1, y, PALM.trunk);
   g.set(Math.round(x) + 3, y, PALM.trunkDark);
   return [Math.round(x + lean) + 1, y - tall];
}

/**
 * A palm crown about 2r wide, anchored where it sits on the trunk. `sway` -1 / 0 / 1 swings the tips of the
 * fronds (three frames make a slow breeze). The low sun is on the left, so the left fronds catch warm light.
 */
export function palmCrown(key: string, r: number, sway: number): Frame {
   return frame(`race:palm:${key}:${r}:${sway}`, () => {
      const w = r * 2 + 8;
      const h = Math.round(r * 1.7) + 6;
      const g = new Grid(w, h);
      const cx = r + 4;
      const cy = Math.round(r * 0.75) + 2;
      const fronds: readonly (readonly [number, number, boolean])[] = [
         [118, 0.7, true],
         [62, 0.72, true],
         [200, 0.92, true],
         [-20, 0.9, true],
         [168, 1, false],
         [12, 1, false],
         [138, 0.95, false],
         [42, 0.95, false],
         [95, 0.8, false],
         [225, 0.7, false],
         [-45, 0.68, false]
      ];
      for (const [deg, k, back] of fronds) {
         const a = (deg * Math.PI) / 180;
         const len = r * k;
         const droop = r * 0.62;
         const lit = Math.cos(a) < -0.15;
         const n = Math.ceil(len * 1.6);
         for (let i = 0; i <= n; i++) {
            const s = i / n;
            const px = Math.round(cx + Math.cos(a) * len * s + sway * s * s * 1.6);
            const py = Math.round(cy - Math.sin(a) * len * s + droop * s * s);
            const hang = s < 0.12 ? 0 : Math.max(1, Math.round((back ? 2.2 : 3.2) * Math.sin(s * Math.PI) + 0.4));
            for (let d = 1; d <= hang; d++) g.set(px, py + d, back ? PALM.back : d === hang && hash(px * 7 + py) < 0.5 ? PALM.spine : PALM.leaf);
            g.set(px, py, back ? PALM.back : PALM.spine);
            if (!back && s > 0.1) g.set(px, py - 1, lit ? (s > 0.45 ? PALM.warm : PALM.light) : PALM.leaf);
         }
      }
      g.ellipse(cx - 1.5, cy + 1.5, 1.6, 1.6, PALM.nut);
      g.ellipse(cx + 2, cy + 2.5, 1.6, 1.6, PALM.nut);
      g.set(cx - 2, cy + 1, PALM.trunk);
      return g;
   }, r + 4, Math.round(r * 0.75) + 2);
}

const BUSH = { deep: '#285a40', dark: '#2f6f3c', mid: '#4a9440', light: '#83c452', warm: '#c9d264' };
/** A row of round bushes along y = base from x0 to x1 (lumps `lo`..`hi` pixels across); back = the darker far row. */
export function bushes(g: Grid, x0: number, x1: number, base: number, lo: number, hi: number, seed: number, back = false): void {
   let x = x0;
   let i = 0;
   while (x < x1) {
      const r = lo + hash(seed + i * 17) * (hi - lo);
      const cx = x + r * 0.7;
      const cy = base - r * 0.55 + (hash(seed + i * 29) - 0.5) * 2;
      g.ellipse(cx, cy, r, r * 0.82, back ? BUSH.deep : BUSH.dark);
      g.ellipse(cx - r * 0.2, cy - r * 0.22, r * 0.68, r * 0.5, back ? BUSH.dark : BUSH.mid);
      if (!back) g.ellipse(cx - r * 0.36, cy - r * 0.4, r * 0.36, r * 0.24, BUSH.light);
      else g.ellipse(cx - r * 0.36, cy - r * 0.42, r * 0.3, r * 0.2, BUSH.mid);
      if (!back && r > 4.5) {
         g.set(cx - r * 0.55, cy - r * 0.52, BUSH.warm);
         g.set(cx + r * 0.2, cy + r * 0.1, BUSH.dark);
         g.set(cx + r * 0.4, cy - r * 0.2, BUSH.dark);
      }
      x += r * 1.25;
      i++;
   }
}

/**
 * A bangka seen from the side: a slim hull with upturned ends, a cream rail, and a bamboo outrigger held out
 * on two arms. `len` pixels long, bow to the right. The anchor is the middle of the waterline.
 */
export function bangka(len: number, hull: string, rail: string = C.cream): Frame {
   return frame(`race:bangka:${len}:${hull}:${rail}`, () => {
      const deep = Math.max(4, Math.round(len * 0.1) + 2);
      const g = new Grid(len, deep + 7);
      const top = 2;
      g.poly(
         [
            [0, top - 1],
            [3, top + 1],
            [len - 5, top + 1],
            [len, top - 2],
            [len - 2, top + 2],
            [len - 3 - deep, top + deep],
            [deep + 2, top + deep],
            [1, top + 2]
         ],
         hull
      );
      // light along the rail, shade under the belly
      for (let x = 3; x < len - 4; x++) {
         g.set(x, top + 1, rail);
         if (g.has(x, top + deep - 1)) g.set(x, top + deep - 1, mixDark(hull));
      }
      g.set(len - 2, top - 1, rail);
      g.set(len - 1, top - 2, rail);
      g.set(1, top, rail);
      // the outrigger: two arms and a bamboo float riding beside the hull
      const fy = top + deep + 3;
      const a1 = Math.round(len * 0.28);
      const a2 = Math.round(len * 0.7);
      for (let y = top + deep; y < fy; y++) {
         g.set(a1, y, C.woodLight);
         g.set(a2, y, C.woodLight);
      }
      for (let x = Math.round(len * 0.1); x < Math.round(len * 0.9); x++) {
         g.set(x, fy, '#e3c56a');
         g.set(x, fy + 1, '#b9963f');
      }
      return g.pad(1).outline(shadeOf);
   }, Math.floor(len / 2) + 1, Math.max(4, Math.round(len * 0.1) + 2) + 2);
}
const mixDark = (hex: string) => {
   const n = parseInt(hex.slice(1), 16);
   const k = (v: number) => Math.round(v * 0.72);
   return `#${((1 << 24) | (k((n >> 16) & 255) << 16) | (k((n >> 8) & 255) << 8) | k(n & 255)).toString(16).slice(1)}`;
};

// ── the cast ────────────────────────────────────────────────────────────────────────────────────────

const STAND = new Map<string, Frame>();
/** A plush picture shrunk to `tall` art pixels, as a Frame standing on its feet (ax = where the feet are, 0..1 of its width). */
function standIn(name: string, tall: number, ax = 0.5): Frame | null {
   const have = STAND.get(name);
   if (have) return have;
   const im = img(name);
   if (!ready(im) || typeof document === 'undefined') return null;
   const w = Math.max(1, Math.round((tall * im.naturalWidth) / im.naturalHeight));
   const cv = document.createElement('canvas');
   cv.width = w;
   cv.height = tall;
   const x = cv.getContext('2d');
   if (!x) return null;
   x.drawImage(im, 0, 0, w, tall);
   const f: Frame = { cv, w, h: tall, ax: Math.round(w * ax), ay: tall };
   STAND.set(name, f);
   return f;
}

export type MooClip = 'idle' | 'pull' | 'cheer' | 'sad' | 'hurt';
export type SharkPose = 'pull' | 'strain' | 'yanked' | 'smug';
/** A character's picture plus how the scene must draw it. */
export type Actor = {
   /** the picture, or null while it is not there yet */
   f: Frame | null;
   /** mirror it so it faces left */
   flip: boolean;
   /** where it holds the rope, from its anchor, as drawn (after the flip) */
   hx: number;
   hy: number;
};
const MOO: Actor = { f: null, flip: false, hx: 0, hy: 0 };
const SHARK: Actor = { f: null, flip: false, hx: 0, hy: 0 };

/** Moodeng on the beach (stands on her feet, faces left toward the water). The same object is handed back every time. */
export function moodeng(clip: MooClip, seconds: number): Actor {
   // STAND-IN (plush picture): replace with moodengAt('side', clip, seconds, 'L') + MOO_PULL_HAND when it lands
   void seconds;
   if (clip === 'pull' || clip === 'hurt') {
      MOO.f = standIn('h-pull.webp', 46, 0.66);
      MOO.hx = -42;
      MOO.hy = -23;
   } else if (clip === 'cheer') {
      MOO.f = standIn('hop-3.webp', 52);
      MOO.hx = -14;
      MOO.hy = -22;
   } else if (clip === 'sad') {
      MOO.f = standIn('h-think.webp', 48);
      MOO.hx = -14;
      MOO.hy = -20;
   } else {
      MOO.f = standIn('hop-1.webp', 48);
      MOO.hx = -14;
      MOO.hy = -20;
   }
   MOO.flip = false;
   return MOO;
}

/** The loan shark chest-up in the water (anchor at the waterline, faces right toward the beach). */
export function sharkTug(pose: SharkPose, n: number): Actor {
   // STAND-IN (plush picture): replace with sharkTug(pose, n) + SHARK_TUG_HAND from chars/shark when it lands
   void pose;
   void n;
   SHARK.f = standIn('shark.webp', 30, 0.5);
   if (SHARK.f) SHARK.f.ay = 24;
   SHARK.flip = true;
   SHARK.hx = 24;
   SHARK.hy = -9;
   return SHARK;
}

export type FriendClip = 'idle' | 'cheer' | 'sad' | 'paddle';
/** A friend's whole body (stands on its feet, faces right). */
export function friend(id: RivalId, clip: FriendClip, seconds: number): Frame | null {
   // STAND-IN (plush picture): replace with friendAt(id, clip, seconds) from chars/friends when it lands
   void clip;
   void seconds;
   return standIn(RIVALS[id].img, 18);
}
/** A friend's face for a score tag, anchored at its bottom centre. */
export function friendFace(id: RivalId): Frame | null {
   // STAND-IN (plush picture): replace with friendHead(id) from chars/friends when it lands
   return standIn(RIVALS[id].img, 18);
}
