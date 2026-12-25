// Shark Chomp's lagoon, the painted part: everything here is made once (per level, or once for good) and then
// only copied by lagoon.ts. One tile = 24 art pixels, so the whole lagoon is 264 x 312.
//
//    ground   water with depth and sandy shallows, the sand and grass of the bank (flat things)
//    tall     boulders, fence, lantern posts, palms, bushes, the boat: things that stand up. Kept as one strip
//             per row so the swimmers can pass behind and in front of them
//    glints   a few see-through frames of moving sparkle and light on the water, cycled
//    kelp, the hut door, small creatures: little pictures made on first use
//
// Picture only. Nothing here knows the rules; it reads the grid to see where rocks are.
import { type Frame, frame, fromRows, Grid, mix, pack, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';
import { COLS, ROWS, type Tile } from '@/lib/sharkChomp';

export const T = 24;
export const AW = COLS * T;
export const AH = ROWS * T;
/** A row's strip of tall things reaches one tile above the row (a boulder's top, a lantern post). */
export const STRIP = T * 2;
export const GLINT_FRAMES = 6;

/** A steady 0..1 from whole numbers: the same place always gets the same detail. */
export const hash = (x: number, y: number, s = 0): number => {
   let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
   n = Math.imul(n ^ (n >>> 13), 1274126177);
   return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

/** Soft blotchy noise, 0..1, `cell` pixels across. */
export const blot = (x: number, y: number, cell: number, s: number): number => {
   const gx = x / cell;
   const gy = y / cell;
   const x0 = Math.floor(gx);
   const y0 = Math.floor(gy);
   const fx = gx - x0;
   const fy = gy - y0;
   const sx = fx * fx * (3 - 2 * fx);
   const sy = fy * fy * (3 - 2 * fy);
   const a = hash(x0, y0, s);
   const b = hash(x0 + 1, y0, s);
   const c = hash(x0, y0 + 1, s);
   const d = hash(x0 + 1, y0 + 1, s);
   return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
};

// 4 x 4 ordered dither, -0.5..0.5: bands of colour meet in a pixel pattern instead of a smooth blend
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const dither = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5;

const isShore = (x: number, y: number) => x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1;

// ── colours of the place ──────────────────────────────────────────────────────────────────────────
const WATER = ['#d2f3e4', '#a6e6df', '#7dd3e2', '#62c0dd', '#51aed6'];
const FOAM = '#f4feff';
const WATER_SHADE = '#2c5c96';
const SEAGRASS = '#4aa3c4';
const SAND_WET = '#cdb679';
export const SAND_DAMP = '#decb92';
export const SAND = '#f0e0ad';
export const SAND_LIGHT = '#f9f0cf';
export const SAND_DARK = '#d3bf83';
export const GRASS = '#84c456';
export const GRASS_DARK = '#63aa44';
export const GRASS_DEEP = '#4a8f39';
export const GRASS_LIGHT = '#a9db6c';
const ROCK_TOP = '#a59fbe';
const ROCK_LIGHT = '#c6c1da';
const ROCK_FRONT = '#746c8f';
const ROCK_LOW = '#59526f';
const ROCK_WET = '#443d5a';
const MOSS = '#7fae48';
const MOSS_LIGHT = '#a8d163';
const MOSS_DARK = '#5a8838';
const BAMBOO = '#e0c97f';
const BAMBOO_DARK = '#b1984f';
const BAMBOO_SHADE = '#8f7940';

// ── where the water is ─────────────────────────────────────────────────────────────────────────────
// The bank's edge wanders a little into its own tiles (never into the water tiles), the same every level.
const edge = (k: number, i: number) =>
   Math.max(0, Math.min(4, Math.round(1.6 + 1.3 * Math.sin(i * 0.23 + k * 2.1) + 0.9 * Math.sin(i * 0.071 + k * 5.3))));

type Field = {
   /** 0 water, 1 bank, 2 under a boulder. */
   land: Uint8Array;
   /** For water: pixels to the nearest land. */
   toLand: Float32Array;
   /** For land: pixels to the nearest water. */
   toWater: Float32Array;
};

function spread(start: (i: number) => boolean): Float32Array {
   const d = new Float32Array(AW * AH);
   for (let i = 0; i < d.length; i++) d[i] = start(i) ? 0 : 1e4;
   for (let y = 0; y < AH; y++)
      for (let x = 0; x < AW; x++) {
         const i = y * AW + x;
         let v = d[i];
         if (!v) continue;
         if (x > 0) v = Math.min(v, d[i - 1] + 1);
         if (y > 0) {
            v = Math.min(v, d[i - AW] + 1);
            if (x > 0) v = Math.min(v, d[i - AW - 1] + 1.414);
            if (x < AW - 1) v = Math.min(v, d[i - AW + 1] + 1.414);
         }
         d[i] = v;
      }
   for (let y = AH - 1; y >= 0; y--)
      for (let x = AW - 1; x >= 0; x--) {
         const i = y * AW + x;
         let v = d[i];
         if (!v) continue;
         if (x < AW - 1) v = Math.min(v, d[i + 1] + 1);
         if (y < AH - 1) {
            v = Math.min(v, d[i + AW] + 1);
            if (x < AW - 1) v = Math.min(v, d[i + AW + 1] + 1.414);
            if (x > 0) v = Math.min(v, d[i + AW - 1] + 1.414);
         }
         d[i] = v;
      }
   return d;
}

let FIELD: Field | null = null;
/** Where land and water are, pixel by pixel. The rocks never move, so this is worked out once. */
function fieldOf(grid: Tile[][]): Field {
   if (FIELD) return FIELD;
   const land = new Uint8Array(AW * AH);
   for (let y = 0; y < AH; y++)
      for (let x = 0; x < AW; x++)
         if (x < T - edge(0, y) || x >= AW - T + edge(1, y) || y < T - edge(2, x) || y >= AH - T + edge(3, x)) land[y * AW + x] = 1;
   for (let ty = 1; ty < ROWS - 1; ty++)
      for (let tx = 1; tx < COLS - 1; tx++) {
         if (grid[ty]?.[tx] !== 'rock') continue;
         const cx = tx * T + 12;
         const cy = ty * T + 16;
         for (let y = cy - 8; y <= cy + 8; y++)
            for (let x = cx - 11; x <= cx + 11; x++) {
               const dx = (x + 0.5 - cx) / 10.5;
               const dy = (y + 0.5 - cy) / 7.5;
               if (dx * dx + dy * dy <= 1) land[y * AW + x] = 2;
            }
      }
   FIELD = { land, toLand: spread((i) => land[i] !== 0), toWater: spread((i) => land[i] === 0) };
   return FIELD;
}

// ── the ground: water, sand, grass ─────────────────────────────────────────────────────────────────
export type DayName = 'morning' | 'noon' | 'gold' | 'dusk' | 'night';
/**
 * The water by time of day, shallow to deep, and what the land is steeped in. The place itself changes colour, so
 * the light on top can stay gentle and whoever swims in it stays easy to see.
 */
export const DAYS: Record<DayName, { water: readonly string[]; foam: string; weed: string; land: string; steep: number }> = {
   morning: {
      water: ['#d9f4dc', '#aee8d8', '#86d6dc', '#6cc4d9', '#5ab2d2'],
      foam: '#fbfff4',
      weed: '#50a8c0',
      land: '#ffe9b0',
      steep: 0.08
   },
   noon: { water: WATER, foam: FOAM, weed: SEAGRASS, land: '#ffffff', steep: 0 },
   gold: { water: ['#ffeab4', '#ffd394', '#f2b487', '#d3968c', '#ae8098'], foam: '#fff8e0', weed: '#9a7092', land: '#ff9a4a', steep: 0.2 },
   dusk: { water: ['#d9b6c8', '#b394c2', '#8c7dbb', '#6e6db0', '#5a60a4'], foam: '#f6dcec', weed: '#4d5597', land: '#7a4a90', steep: 0.34 },
   night: { water: ['#7fa8bf', '#5a87b0', '#42699c', '#335688', '#294777'], foam: '#c6e2f2', weed: '#233f6c', land: '#1f2c5c', steep: 0.5 }
};
export function paintGround(grid: Tile[][], wave: number, day: DayName = 'noon'): Grid {
   const { water: tones, foam: foamHex, weed, land, steep } = DAYS[day];
   const soak = (c: string) => pack(steep ? mix(c, land, steep) : c);

   const f = fieldOf(grid);
   const g = new Grid(AW, AH);
   const seed = wave * 7 + 3;
   const water = tones.map(pack);
   const shaded = tones.map((c) => pack(mix(c, WATER_SHADE, 0.3)));
   const foam = pack(foamHex);
   const seagrass = pack(weed);
   const sandWet = soak(SAND_WET);
   const sandDamp = soak(SAND_DAMP);
   const sand = soak(SAND);
   const sandLight = soak(SAND_LIGHT);
   const sandDark = soak(SAND_DARK);
   const grass = soak(GRASS);
   const grassDark = soak(GRASS_DARK);
   const grassDeep = soak(GRASS_DEEP);
   const grassLight = soak(GRASS_LIGHT);
   const under = pack(mix(tones[4], WATER_SHADE, 0.45));
   const petals = ['#ffffff', '#ffd6e4', '#ffe08a', '#ff9fb8'].map(soak);

   // a soft shadow on the water in front of every boulder
   const shade = new Uint8Array(AW * AH);
   for (let ty = 1; ty < ROWS - 1; ty++)
      for (let tx = 1; tx < COLS - 1; tx++) {
         if (grid[ty]?.[tx] !== 'rock') continue;
         const cx = tx * T + 13.5;
         const cy = ty * T + 21;
         for (let y = Math.floor(cy - 6); y <= cy + 6; y++)
            for (let x = Math.floor(cx - 12); x <= cx + 12; x++) {
               const dx = (x + 0.5 - cx) / 11.5;
               const dy = (y + 0.5 - cy) / 5.5;
               if (dx * dx + dy * dy <= 1 && y < AH && x < AW) shade[y * AW + x] = 1;
            }
      }

   const midX = AW / 2;
   const midY = AH / 2;
   for (let y = 0; y < AH; y++)
      for (let x = 0; x < AW; x++) {
         const i = y * AW + x;
         const kind = f.land[i];
         const b = dither(x, y);
         if (kind === 2) {
            g.px[i] = under;
         } else if (kind === 1) {
            const d = f.toWater[i] + (blot(x, y, 9, 31) - 0.5) * 3.2;
            const rim = Math.min(x, y, AW - 1 - x, AH - 1 - y);
            const h = hash(x, y, seed);
            if (d < 1.3) g.px[i] = sandWet;
            else if (d < 3.2 + b) g.px[i] = sandDamp;
            else if (d < 10.5 + b * 2.4) {
               g.px[i] = h < 0.06 ? sandLight : h > 0.955 ? sandDark : sand;
               // faint ripple lines the water left in the sand
               if ((Math.floor(d) & 3) === 0 && hash(x >> 2, y >> 1, 5) < 0.3) g.px[i] = sandDark;
            } else {
               const patch = blot(x, y, 7, seed + 2);
               let c = patch > 0.6 ? grassDark : grass;
               if (rim < 3 + b * 2) c = grassDeep;
               else if (h < 0.07) c = grassLight;
               else if (h > 0.93) c = grassDark;
               if (d > 13 && rim > 2 && hash(x, y, seed + 9) < 0.012) c = petals[Math.floor(hash(x, y, 77) * petals.length)];
               g.px[i] = c;
            }
         } else {
            const dl = f.toLand[i];
            // deeper toward the middle of the lagoon
            const far = Math.min(1, Math.max(Math.abs(x - midX) / (midX - T), Math.abs(y - midY) / (midY - T)));
            const v = dl + 9 * (1 - far) + (blot(x, y, 14, 17) - 0.5) * 5 + b * 2.4;
            let tone = v < 4.6 ? 0 : v < 9 ? 1 : v < 15 ? 2 : v < 24 ? 3 : 4;
            // short brush strokes of the next lighter water
            if (tone > 0 && hash(x >> 1, y, 5) < 0.04) tone--;
            let c = shade[i] ? shaded[tone] : water[tone];
            if (tone >= 3 && !shade[i] && blot(x, y, 6, 23) > 0.7 && ((x + y) & 1) === 0) c = seagrass;
            if (dl < 1.6 && hash(x, y, 3) > 0.28) c = foam;
            g.px[i] = c;
         }
      }

   // pebbles and shells on the sand, a few stones in the shallows
   for (let k = 0; k < 46; k++) {
      const x = Math.floor(hash(k, 1, seed) * AW);
      const y = Math.floor(hash(k, 2, seed) * AH);
      const i = y * AW + x;
      if (f.land[i] === 1 && f.toWater[i] > 3 && f.toWater[i] < 9) {
         const shell = hash(k, 3, seed);
         g.set(x, y, shell < 0.35 ? '#ffd6e4' : shell < 0.6 ? '#ffffff' : '#b8a67a');
         g.set(x + 1, y, shell < 0.35 ? '#f2a7b5' : shell < 0.6 ? '#e6dcc0' : '#9c8a5e');
      } else if (f.land[i] === 0 && f.toLand[i] > 2 && f.toLand[i] < 6 && hash(k, 4, seed) < 0.5) {
         g.set(x, y, '#8fbcc4');
         g.set(x + 1, y, '#7aa9b3');
      }
   }
   return g;
}

// ── moving light on the water ──────────────────────────────────────────────────────────────────────
const rgba = (r: number, g: number, b: number, a: number) => ((Math.round(a * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0;

/** One see-through frame of sparkle, wavy light and lapping foam; only ever over water. */
export function paintGlints(grid: Tile[][], n: number): Grid {
   const f = fieldOf(grid);
   const g = new Grid(AW, AH);
   const ph = (n / GLINT_FRAMES) * Math.PI * 2;
   const ox = Math.sin(ph) * 1.3;
   const oy = Math.cos(ph) * 1.3;
   const light = rgba(255, 255, 255, 0.2);
   const lap = rgba(244, 254, 255, 0.85);
   const dot = rgba(255, 255, 255, 0.75);
   const dash = rgba(255, 255, 255, 0.95);
   for (let y = T - 4; y < AH - T + 4; y++)
      for (let x = T - 4; x < AW - T + 4; x++) {
         const i = y * AW + x;
         if (f.land[i]) continue;
         const dl = f.toLand[i];
         // foam breathing in and out along every edge
         if (dl >= 1.6 && dl < 3.4) {
            const reach = 2.1 + 0.9 * Math.sin(ph + (x + y) * 0.13);
            if (dl < reach && hash(x >> 1, y, n & 1) > 0.45) g.px[i] = lap;
            continue;
         }
         if (dl < 5) continue;
         // a wobbling net of light, as on the floor of a shallow sea
         const a = Math.sin((x + ox) * 0.21 + Math.sin((y + oy) * 0.12) * 2.2);
         const c = Math.sin((y + oy) * 0.25 + Math.sin((x - ox) * 0.14) * 2.0);
         if (Math.abs(a + c) < 0.13 && ((x + y) & 1) === 0) g.px[i] = light;
      }
   // sparkles: each has its own beat, off most of the time
   const cw = 13;
   const ch = 11;
   for (let cy = 0; cy * ch < AH; cy++)
      for (let cx = 0; cx * cw < AW; cx++) {
         if (hash(cx, cy, 41) > 0.6) continue;
         const x = cx * cw + Math.floor(hash(cx, cy, 42) * (cw - 4));
         const y = cy * ch + Math.floor(hash(cx, cy, 43) * ch);
         const beat = (n + Math.floor(hash(cx, cy, 44) * GLINT_FRAMES)) % GLINT_FRAMES;
         if (beat < 2 || x < T || y < T || x >= AW - T - 4 || y >= AH - T) continue;
         const len = beat === 3 || beat === 4 ? 2 + Math.floor(hash(cx, cy, 45) * 3) : 1;
         for (let k = 0; k < len; k++) {
            const i = y * AW + x + k;
            if (!f.land[i] && f.toLand[i] > 4) g.px[i] = len === 1 ? dot : dash;
         }
      }
   return g;
}

// ── boulders ──────────────────────────────────────────────────────────────────────────────────────
/** One stone: a lit top and a dark front face. `drop` = how much front shows. Painted into `b`. */
function stone(b: Grid, cx: number, cy: number, rx: number, ry: number, drop: number, seed: number): void {
   const body = new Grid(b.w, b.h);
   body.ellipse(cx, cy + drop * 0.62, rx + 0.4, ry + drop * 0.42, ROCK_FRONT);
   // darker toward the water, wet at the very bottom
   const low = cy + drop * 0.62 + (ry + drop * 0.42);
   for (let y = 0; y < body.h; y++)
      for (let x = 0; x < body.w; x++) {
         if (!body.has(x, y)) continue;
         if (y >= low - 1.6) body.set(x, y, ROCK_WET);
         else if (y >= low - 4.2 + dither(x, y)) body.set(x, y, ROCK_LOW);
         else if (x < cx - rx * 0.45 && hash(x, y, seed) < 0.5) body.set(x, y, mix(ROCK_FRONT, ROCK_TOP, 0.35));
      }
   // a crack or two
   const cr = Math.round(cx + (hash(seed, 1) - 0.5) * rx);
   body.line(cr, cy + ry * 0.7, cr + 1, cy + ry + drop * 0.5, ROCK_WET, 1);
   // barnacles near the waterline
   if (hash(seed, 2) < 0.6)
      for (let k = 0; k < 4; k++) {
         const x = Math.round(cx + (hash(seed, 10 + k) - 0.5) * rx * 1.5);
         const y = Math.round(low - 2.5 - hash(seed, 20 + k) * 2);
         if (body.has(x, y)) body.set(x, y, '#d9d4c4');
      }
   const top = new Grid(b.w, b.h);
   top.ellipse(cx, cy, rx, ry, ROCK_TOP);
   top.ellipse(cx - rx * 0.22, cy - ry * 0.25, rx * 0.62, ry * 0.52, ROCK_LIGHT, true);
   // shade on the side away from the sun
   for (let y = 0; y < top.h; y++)
      for (let x = 0; x < top.w; x++) {
         if (!top.has(x, y)) continue;
         const dx = (x + 0.5 - cx) / rx;
         const dy = (y + 0.5 - cy) / ry;
         if (dx * 0.7 + dy * 0.9 > 0.62 + dither(x, y) * 0.2) top.set(x, y, mix(ROCK_TOP, ROCK_FRONT, 0.55));
      }
   // moss: a cap from the upper left, thicker on some stones
   const mossy = hash(seed, 3);
   if (mossy > 0.12) {
      const n = 2 + Math.floor(mossy * 4);
      for (let k = 0; k < n; k++) {
         const mx = cx + (hash(seed, 30 + k) - 0.62) * rx * 1.3;
         const my = cy + (hash(seed, 40 + k) - 0.62) * ry * 1.2;
         const mr = 1.8 + hash(seed, 50 + k) * rx * 0.3;
         top.ellipse(mx, my, mr, mr * 0.62, MOSS, true);
         top.ellipse(mx - 0.8, my - 0.6, mr * 0.5, mr * 0.3, MOSS_LIGHT, true);
      }
      for (let y = 0; y < top.h; y++)
         for (let x = 0; x < top.w; x++)
            if (top.at(x, y) === pack(MOSS) && !top.has(x, y + 1) && hash(x, y, seed) < 0.55) body.set(x, y + 1, MOSS_DARK);
   }
   b.blit(body, 0, 0).blit(top, 0, 0);
}

const STARFISH = fromRows(['..o..', 'ooOoo', '.oOo.', '.o.o.'], { o: '#f28a3a', O: '#ffc070' });
const TUFT = fromRows(['g...G', '.g.G.', '.gGg.'], { g: MOSS_DARK, G: MOSS_LIGHT });
const BLOOM = fromRows(['.p.', 'pyp', '.g.'], { p: '#ff9fb8', y: '#ffe08a', g: MOSS_DARK });

/** A boulder for one tile, 26 x 32 with the tile's top-left at (1, 7). */
function boulder(seed: number): Grid {
   const b = new Grid(26, 32);
   const kind = hash(seed, 0);
   const wob = (hash(seed, 5) - 0.5) * 2;
   let tx = 13;
   let ty = 17;
   if (kind < 0.46) {
      stone(b, 13 + wob, 18, 9.6, 6.4, 7, seed);
      tx = 13 + wob;
      ty = 17;
   } else if (kind < 0.74) {
      stone(b, 13.5 + wob, 15, 8.6, 5.8, 10, seed);
      stone(b, 5.5, 26.5, 3.4, 2.2, 3, seed + 7);
      tx = 13.5 + wob;
      ty = 14;
   } else {
      stone(b, 9.5, 17, 7.4, 5.2, 7, seed);
      stone(b, 19, 21.5, 5.6, 3.8, 6, seed + 7);
      tx = 9.5;
      ty = 16;
   }
   const extra = hash(seed, 6);
   if (extra < 0.16) b.blit(STARFISH, tx + 1, ty);
   else if (extra < 0.38) b.blit(TUFT, tx - 5, ty - 7);
   else if (extra < 0.52) b.blit(BLOOM, tx + 2, ty - 5);
   return b.outline(shadeOf);
}

// ── things on the bank ─────────────────────────────────────────────────────────────────────────────
/** Where the lantern lights are, in art pixels (the same every level). */
export const LANTERNS: ReadonlyArray<readonly [number, number]> = [
   [2 * T + 16, 13],
   [5 * T + 16, 13],
   [8 * T + 16, 13],
   [3 * T + 16, AH - 15],
   [7 * T + 16, AH - 15],
   [16, 4 * T + 9],
   [AW - 14, 8 * T + 9]
];

function lantern(lit: boolean): Grid {
   const g = new Grid(13, 24);
   // post and arm
   g.rect(2, 3, 2, 20, C.wood);
   g.rect(2, 3, 1, 20, C.woodLight);
   g.rect(1, 22, 4, 1, C.woodDark);
   g.rect(2, 3, 8, 1, C.woodDark);
   g.rect(2, 2, 2, 1, C.woodLight);
   g.set(8, 4, C.woodDark);
   // the paper lantern
   g.rect(6, 5, 5, 1, '#7a2f2f');
   const body = lit ? ['#ff9d4d', '#ffd27a', '#fff3c4', '#ffd27a', '#ff9d4d'] : ['#c94f38', '#e8744a', '#f08d5d', '#e8744a', '#c94f38'];
   for (let k = 0; k < 5; k++) g.rect(6 + k, 6, 1, 6, body[k]);
   g.set(6, 6, null).set(10, 6, null).set(6, 11, null).set(10, 11, null);
   g.rect(7, 12, 3, 1, '#7a2f2f');
   g.set(8, 13, '#d8452b').set(8, 14, '#d8452b');
   return g.pad(1).outline(shadeOf);
}

export function palmCrown(seed: number): Grid {
   const g = new Grid(34, 30);
   const cx = 17;
   const cy = 15;
   const n = 8;
   for (let pass = 0; pass < 2; pass++)
      for (let k = pass; k < n; k += 2) {
         const a = (k / n) * Math.PI * 2 + hash(seed, k) * 0.3;
         const len = 12 + hash(seed, k + 9) * 4;
         const ex = cx + Math.cos(a) * len;
         const ey = cy + Math.sin(a) * len * 0.72;
         const nx = -Math.sin(a) * 2.6;
         const ny = Math.cos(a) * 2.1;
         const mx = cx + Math.cos(a) * len * 0.5;
         const my = cy + Math.sin(a) * len * 0.36;
         g.poly(
            [
               [cx, cy],
               [mx + nx, my + ny],
               [ex, ey],
               [mx - nx, my - ny]
            ],
            pass ? C.leaf : C.leafDark
         );
         g.line(cx, cy, ex, ey, pass ? C.leafLight : C.leaf, 1);
      }
   g.ellipse(cx, cy, 2.6, 2.2, C.wood);
   g.set(cx - 1, cy - 1, C.woodLight)
      .set(cx + 1, cy, C.woodDark)
      .set(cx, cy + 1, C.woodDark);
   return g.outline(shadeOf);
}

export function bush(w: number, h: number, seed: number, flowers: string | null): Grid {
   const g = new Grid(w + 2, h + 2);
   const lumps = Math.max(2, Math.round(w / 6));
   for (let k = 0; k < lumps; k++) {
      const x = 1 + ((k + 0.5) / lumps) * w;
      const r = h * (0.42 + hash(seed, k) * 0.16);
      g.ellipse(x, 1 + h - r, Math.max(3.4, w / lumps) * 0.78, r, C.leafDark);
   }
   for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) {
         if (!g.has(x, y)) continue;
         const up = !g.has(x, y - 2);
         const h1 = hash(x, y, seed);
         if (up && h1 < 0.8) g.set(x, y, C.leaf);
         else if (h1 < 0.16) g.set(x, y, C.leaf);
         else if (h1 > 0.9) g.set(x, y, GRASS_DEEP);
         if (up && h1 < 0.22) g.set(x, y, C.leafLight);
      }
   if (flowers)
      for (let k = 0; k < Math.round(w / 5); k++) {
         const x = 2 + Math.floor(hash(seed, 60 + k) * (w - 2));
         const y = 2 + Math.floor(hash(seed, 70 + k) * (h - 3));
         if (g.has(x, y) && g.has(x, y + 1)) g.set(x, y, flowers).set(x + 1, y, mix(flowers, '#ffffff', 0.45));
      }
   return g.outline(shadeOf);
}

function boat(): Grid {
   const g = new Grid(40, 13);
   // hull, seen a little from above
   g.poly(
      [
         [1, 5],
         [6, 3],
         [33, 3],
         [39, 5],
         [33, 9],
         [6, 9]
      ],
      C.wood
   );
   g.poly(
      [
         [5, 5],
         [8, 4],
         [31, 4],
         [35, 5],
         [31, 7],
         [8, 7]
      ],
      C.woodLight
   );
   g.rect(6, 8, 28, 1, C.woodDark);
   g.rect(7, 3, 26, 1, '#f7f8fb');
   g.rect(13, 3, 4, 1, '#3f7fd6').rect(23, 3, 4, 1, '#d8452b');
   g.rect(13, 4, 1, 4, C.woodDark).rect(25, 4, 1, 4, C.woodDark);
   // outrigger: two poles and a bamboo float
   g.rect(11, 9, 1, 3, BAMBOO_DARK).rect(27, 9, 1, 3, BAMBOO_DARK);
   g.rect(7, 11, 25, 1, BAMBOO).rect(7, 12, 25, 1, BAMBOO_DARK);
   return g.pad(1).outline(shadeOf);
}

const STUMP = fromRows(['.lll.', 'lwwwd', 'wwwwd', '.ddd.'], { l: C.woodLight, w: C.wood, d: C.woodDark });

/** Mixes every colour of a picture toward one (the colour of the hour). */
function steepIn(g: Grid, land: string, k: number): Grid {
   if (k <= 0) return g;
   const seen = new Map<number, number>();
   for (let i = 0; i < g.px.length; i++) {
      const v = g.px[i];
      if (!v) continue;
      let to = seen.get(v);
      if (to === undefined) {
         // packed pixels are blue-green-red; mix() wants '#rrggbb'
         const hex = `#${((1 << 24) | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)).toString(16).slice(1)}`;
         to = pack(mix(hex, land, k));
         seen.set(v, to);
      }
      g.px[i] = to;
   }
   return g;
}

export type TallInfo = {
   g: Grid;
   /** Boulders a crab lives on this level: tile x, tile y. */
   crabs: Array<readonly [number, number]>;
};

/**
 * Everything that stands up, one strip per row stacked in one picture: row r is at y = r * STRIP, and shows the
 * lagoon from one tile above the row to the row's bottom edge.
 */
export function paintTall(grid: Tile[][], wave: number, day: DayName): TallInfo {
   const lit = day === 'gold' || day === 'dusk' || day === 'night';
   const g = new Grid(AW, ROWS * STRIP);
   const seed = wave * 13 + 5;
   const crabs: Array<readonly [number, number]> = [];
   /** y in the picture for lagoon pixel y, drawn as part of row r. */
   const at = (r: number, y: number) => r * STRIP + T + (y - r * T);
   /** Stands a picture in row r, cut off where the row's strip ends (else its last line shows up in the next strip). */
   const stand = (r: number, src: Grid, x: number, y: number) => {
      const y0 = at(r, y);
      for (let j = 0; j < src.h; j++) {
         const yy = y0 + j;
         if (yy < r * STRIP || yy >= (r + 1) * STRIP) continue;
         for (let i = 0; i < src.w; i++)
            if (src.px[j * src.w + i] && x + i >= 0 && x + i < AW) g.px[yy * AW + x + i] = src.px[j * src.w + i];
      }
   };

   // ── the far bank: flower hedge, bamboo fence, palms in the corners, lanterns
   for (let x = 26; x < AW - 26; ) {
      const w = 12 + Math.floor(hash(x, 1, seed) * 12);
      const flowers = ['#ff5f8f', '#ffd166', '#ff9fb8', null, '#f2f2ff'][Math.floor(hash(x, 2, seed) * 5)];
      stand(0, bush(w, 6 + Math.floor(hash(x, 3, seed) * 3), seed + x, flowers), x, -2);
      x += w - 1;
   }
   for (let x = 22; x < AW - 22; x++) {
      const k = (x - 22) % 7;
      const y0 = at(0, 6);
      if (k < 2) {
         g.rect(x, y0 - 1, 1, 10, k ? BAMBOO_DARK : BAMBOO);
         g.set(x, y0 + 3, BAMBOO_SHADE);
         g.set(x, y0 + 9, BAMBOO_SHADE);
      } else {
         g.set(x, y0 + 1, BAMBOO).set(x, y0 + 2, BAMBOO_DARK);
         g.set(x, y0 + 6, BAMBOO).set(x, y0 + 7, BAMBOO_DARK);
      }
   }
   // an outline under and over the fence so it stands off the grass
   for (let x = 22; x < AW - 22; x++) {
      const y0 = at(0, 6);
      for (const y of [y0, y0 + 3, y0 + 5, y0 + 8]) if (!g.has(x, y)) g.set(x, y, mix(GRASS_DEEP, C.ink, 0.35));
   }
   stand(0, palmCrown(seed + 1), -5, -5);
   stand(0, palmCrown(seed + 2), AW - 29, -4);

   // ── the side banks: bushes along the outer edge, a stump, stones
   for (let ty = 1; ty < ROWS - 1; ty++) {
      for (const side of [0, 1]) {
         const h1 = hash(ty, side, seed);
         const w = 9 + Math.floor(h1 * 5);
         const flowers = h1 < 0.3 ? '#ff5f8f' : h1 < 0.5 ? '#ffd166' : null;
         const b = bush(w, 9 + Math.floor(hash(ty, side + 2, seed) * 5), seed + ty * 3 + side, flowers);
         const y = ty * T + 14 + Math.floor(hash(ty, side + 4, seed) * 8) - b.h;
         stand(ty, b, side ? AW - w + 2 - Math.floor(h1 * 3) : -3 + Math.floor(h1 * 3), y);
         if (hash(ty, side + 6, seed) < 0.22) stand(ty, STUMP, side ? AW - 16 : 11, ty * T + 16);
      }
   }

   // ── the near bank: bushes at the very bottom, the boat pulled up on the sand
   for (let x = -2; x < AW; ) {
      const w = 11 + Math.floor(hash(x, 5, seed) * 12);
      const flowers = ['#ff5f8f', null, '#ffd166', null][Math.floor(hash(x, 6, seed) * 4)];
      const b = bush(w, 6 + Math.floor(hash(x, 7, seed) * 4), seed + x * 5, flowers);
      stand(ROWS - 1, b, x, AH + 2 - b.h);
      x += w - 2;
   }
   const boatX = hash(seed, 8) < 0.5 ? 4 * T + 14 : 5 * T + 2;
   stand(ROWS - 1, boat(), boatX, AH - 19);
   stand(ROWS - 1, palmCrown(seed + 3), -8, AH - 20);
   stand(ROWS - 1, palmCrown(seed + 4), AW - 27, AH - 18);

   // ── boulders
   const hosts: Array<readonly [number, number]> = [];
   for (let ty = 1; ty < ROWS - 1; ty++)
      for (let tx = 1; tx < COLS - 1; tx++) {
         if (grid[ty]?.[tx] !== 'rock' || isShore(tx, ty)) continue;
         const s = seed + tx * 31 + ty * 57;
         stand(ty, boulder(s), tx * T - 1, ty * T - 8);
         if (hash(s, 0) < 0.46 && hash(s, 6) >= 0.52) hosts.push([tx, ty]);
      }
   for (let k = 0; k < 2 && hosts.length; k++) crabs.push(hosts.splice(Math.floor(hash(seed, 90 + k) * hosts.length), 1)[0]);

   // everything so far takes the colour of the hour (the lanterns, painted next, shine through it)
   steepIn(g, DAYS[day].land, DAYS[day].steep * 0.7);

   // ── lanterns last: they stand in front of the fence
   const post = lantern(lit);
   for (const [lx, ly] of LANTERNS) {
      const row = Math.max(0, Math.min(ROWS - 1, Math.floor((ly + 12) / T)));
      stand(row, post, lx - 9, ly - 10);
   }
   return { g, crabs };
}

// ── kelp ───────────────────────────────────────────────────────────────────────────────────────────
export const KELP_KINDS = 3;
const KELP_DARK = '#2c7a52';
const KELP = '#46a862';
const KELP_LIGHT = '#8adc74';
const KELP_BULB = '#d6e86a';

function kelpGrid(kind: number, sway: number): Grid {
   const g = new Grid(24, 30);
   const s = sway - 2;
   // the dark of its roots under the water
   for (let y = 24; y < 29; y++)
      for (let x = 2; x < 22; x++) {
         const dx = (x + 0.5 - 12) / 10;
         const dy = (y + 0.5 - 26) / 2.6;
         if (dx * dx + dy * dy <= 1 && ((x + y) & 1) === 0) g.set(x, y, '#3f93ad');
      }
   const blades: Array<[number, number, string, number]> =
      kind === 0
         ? [
              [-6, 15, KELP_DARK, -2],
              [6, 17, KELP_DARK, 2],
              [0, 22, KELP, 0],
              [-3, 14, KELP, -1],
              [4, 12, KELP, 1]
           ]
         : kind === 1
           ? [
                [-4, 19, KELP_DARK, -1],
                [5, 14, KELP_DARK, 2],
                [2, 21, KELP, 1],
                [-6, 12, KELP, -2],
                [7, 9, KELP, 2],
                [-1, 11, KELP, 0]
             ]
           : [
                [-7, 12, KELP_DARK, -2],
                [0, 18, KELP_DARK, 0],
                [7, 13, KELP_DARK, 2],
                [-3, 20, KELP, -1],
                [4, 17, KELP, 1]
             ];
   for (const [dx, h, col, lean] of blades) {
      const bx = 12 + dx;
      const by = 27;
      const steps = Math.max(4, Math.round(h / 2));
      let px = bx;
      let py = by;
      for (let k = 1; k <= steps; k++) {
         const u = k / steps;
         // an S-shaped blade whose top third follows the sway
         const x = bx + lean * u * 1.4 + Math.sin(u * 3.1 + dx) * 1.1 + s * u * u * 1.6;
         const y = by - h * u;
         g.line(px, py, x, y, col, u < 0.55 ? 3 : u < 0.85 ? 2 : 1);
         px = x;
         py = y;
      }
      if (col === KELP) {
         // a light edge on the front blades, a little float near the top of the tall ones
         px = bx;
         py = by;
         for (let k = 1; k <= steps; k++) {
            const u = k / steps;
            const x = bx + lean * u * 1.4 + Math.sin(u * 3.1 + dx) * 1.1 + s * u * u * 1.6;
            const y = by - h * u;
            if (u > 0.2) g.line(px - 1, py, x - 1, y, KELP_LIGHT, 1);
            px = x;
            py = y;
         }
         if (h > 16) g.set(Math.round(px) + 1, Math.round(py) + 4, KELP_BULB);
      }
   }
   return g.pad(1).outline(shadeOf);
}

/** A clump of kelp, feet at the bottom centre of its tile. kind 0..2, sway 0..4 (2 = upright). */
export const kelp = (kind: number, sway: number, day: DayName = 'noon'): Frame =>
   frame(`chomp/kelp/${day}/${kind}/${sway}`, () => steepIn(kelpGrid(kind, sway), DAYS[day].land, DAYS[day].steep * 0.6), 13, 31);

// ── the door to Moodeng's House ────────────────────────────────────────────────────────────────────
function hutGrid(glow: number): Grid {
   const g = new Grid(30, 38);
   const thatch = [C.strawLight, C.straw, '#c18a2e', C.strawDark];
   // stilts and the ladder
   g.rect(5, 29, 2, 8, C.woodDark).rect(23, 29, 2, 8, C.woodDark);
   g.rect(5, 29, 1, 8, C.wood).rect(23, 29, 1, 8, C.wood);
   g.rect(12, 30, 1, 7, C.wood).rect(17, 30, 1, 7, C.wood);
   g.rect(12, 32, 6, 1, C.woodLight).rect(12, 35, 6, 1, C.woodLight);
   // floor
   g.rect(2, 27, 26, 2, C.straw).rect(2, 29, 26, 1, C.strawDark);
   for (let x = 4; x < 28; x += 4) g.set(x, 27, C.strawDark);
   // woven bamboo walls
   for (let y = 15; y < 27; y++) for (let x = 4; x < 26; x++) g.set(x, y, ((x >> 1) + (y >> 1)) & 1 ? '#e6c98a' : '#cda85a');
   g.rect(4, 15, 1, 12, C.woodDark).rect(25, 15, 1, 12, C.woodDark);
   // the doorway: warm light, brightest in the middle
   const warm = ['#ffb347', '#ffd27a', '#fff3c4', '#ffffff'];
   g.rect(9, 17, 12, 10, C.woodDark);
   g.ellipse(15, 18.5, 6, 4, C.woodDark);
   g.rect(10, 18, 10, 9, warm[Math.min(3, glow)]);
   g.ellipse(15, 19, 5, 3.4, warm[Math.min(3, glow)]);
   g.rect(11, 20, 8, 7, warm[Math.min(3, glow + 1)]);
   g.rect(13, 22, 4, 5, warm[Math.min(3, glow + 2)]);
   // a little window with a shutter
   g.rect(21, 19, 3, 3, warm[Math.min(3, glow)]).rect(21, 19, 3, 1, C.woodDark);
   // nipa roof: rows of thatch, ragged at the eaves
   for (let y = 3; y <= 15; y++) {
      const half = 5 + (y - 3) * 0.9;
      for (let x = Math.round(15 - half); x < Math.round(15 + half); x++) {
         const row = Math.floor((y - 3) / 3);
         let c = thatch[1 + ((row + (hash(x, y, 9) < 0.25 ? 1 : 0)) % 3)];
         if ((y - 3) % 3 === 0) c = thatch[0];
         if (y === 15 && (x & 1) === 0) continue;
         g.set(x, y, c);
      }
   }
   g.rect(10, 2, 10, 2, C.strawDark).rect(11, 1, 8, 1, C.woodDark);
   return g.pad(1).outline(shadeOf);
}
/** The hut's door, feet at the bottom centre of its tile. glow 0..2 (it pulses). */
export const hut = (glow: number): Frame => frame(`chomp/hut/${glow}`, () => hutGrid(glow), 16, 39);

// ── small living things ────────────────────────────────────────────────────────────────────────────
const CRAB_PAL = { r: '#e2553a', d: '#a8341f', l: '#ff8a6a', w: '#ffffff', k: C.eye };
const CRAB_ROWS = [
   ['.w...w.', '.k...k.', 'rrrrrrr', 'rlrrrdr', 'd.d.d.d'],
   ['.w...w.', '.k...k.', 'rrrrrrr', 'rlrrrdr', '.d.d.d.'],
   ['.......', '.......', '.w...w.', '.k...k.', '.ddddd.']
];
/** A crab: frames 0 and 1 scuttle, 2 = hiding (just its eyes). */
export const crab = (f: number): Frame => frame(`chomp/crab/${f}`, () => fromRows(CRAB_ROWS[f], CRAB_PAL).pad(1).outline(shadeOf));

const FISH_PAL = { o: '#ff9d4d', w: '#ffffff', k: C.eye, y: '#ffd166' };
const FISH_ROWS = [
   ['o..oowo.', 'ooowoyok', 'o..oowo.'],
   ['.o.oowo.', '.oowoyok', '.o.oowo.']
];
/** A little striped fish swimming right. */
export const fish = (f: number): Frame =>
   frame(
      `chomp/fish/${f}`,
      () =>
         fromRows(FISH_ROWS[f & 1], FISH_PAL)
            .pad(1)
            .outline(shadeOf),
      5,
      3
   );

const SHADE_ROWS = [
   ['s...sss..', 'ss.sssss.', '.sssssssx', 'ss.sssss.', 's...sss..'],
   ['.s..sss..', '.s.sssss.', '.sssssssx', '.s.sssss.', '.s..sss..']
];
/** A fish under the water: only its shadow. Swims right. */
export const fishShade = (f: number): Frame =>
   frame(`chomp/fishshade/${f}`, () => fromRows(SHADE_ROWS[f & 1], { s: '#3d8fb8', x: '#3d8fb8' }), 4, 2);

/** Rings on the water, small to wide. */
export const RING_SIZES = 6;
function ringGrid(rx: number, ry: number, colour: string, gaps: number): Grid {
   const g = new Grid(Math.ceil(rx * 2) + 3, Math.ceil(ry * 2) + 3);
   const cx = g.w / 2;
   const cy = g.h / 2;
   g.ellipse(cx, cy, rx, ry, colour);
   g.ellipse(cx, cy, rx - 1.1, ry - 1.1, null);
   // wider rings break up as they fade
   if (gaps > 0) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.has(x, y) && hash(x, y, 7) < gaps) g.set(x, y, null);
   return g;
}
/** A picture anchored at its middle, made once per key. */
const KEPT = new Map<string, Frame>();
function centred(key: string, make: () => Grid): Frame {
   let f = KEPT.get(key);
   if (!f) {
      const g = make();
      f = frame(key, () => g, g.w >> 1, g.h >> 1);
      KEPT.set(key, f);
   }
   return f;
}
/** A ripple ring lying on the water, k = 0..5 (small to wide). */
export const ripple = (k: number): Frame =>
   centred(`chomp/ripple/${k}`, () => ringGrid(3 + k * 1.9, (3 + k * 1.9) * 0.42, FOAM, Math.max(0, k - 2) * 0.16));
/** The water lapping round someone's feet, two sizes. */
export const wake = (f: number): Frame => centred(`chomp/wake/${f & 1}`, () => ringGrid(f & 1 ? 11.5 : 10, f & 1 ? 4.2 : 3.6, FOAM, 0.18));
/** A round pop ring (pickup = gold, hit = red, door = warm white), k = 0..5. */
export const popRing = (kind: 'gold' | 'red' | 'warm', k: number): Frame =>
   centred(`chomp/pop/${kind}/${k}`, () =>
      ringGrid(
         4 + k * 2.4,
         (4 + k * 2.4) * 0.9,
         kind === 'gold' ? '#ffd166' : kind === 'red' ? '#ff4d6d' : '#fff3c4',
         Math.max(0, k - 3) * 0.2
      )
   );

/** A soft dark patch on the water under a swimmer. */
export const shade = (): Frame =>
   centred('chomp/shade', () => {
      const g = new Grid(19, 7);
      const dark = rgba(30, 40, 90, 0.26);
      for (let y = 0; y < 7; y++)
         for (let x = 0; x < 19; x++) {
            const dx = (x + 0.5 - 9.5) / 9.5;
            const dy = (y + 0.5 - 3.5) / 3.5;
            if (dx * dx + dy * dy <= 1) g.px[y * 19 + x] = dark;
         }
      return g;
   });

/** Warm light lying on the water under a snack. */
export const glowDisc = (): Frame =>
   centred('chomp/glowdisc', () => {
      const g = new Grid(21, 9);
      for (let y = 0; y < 9; y++)
         for (let x = 0; x < 21; x++) {
            const dx = (x + 0.5 - 10.5) / 10.5;
            const dy = (y + 0.5 - 4.5) / 4.5;
            const d = dx * dx + dy * dy;
            if (d <= 1 && (d < 0.45 || ((x + y) & 1) === 0)) g.px[y * 21 + x] = rgba(255, 244, 180, d < 0.45 ? 0.55 : 0.4);
         }
      return g;
   });

/** The door's light spilling toward us across the water, two frames of shimmer. */
export const spill = (f: number): Frame =>
   frame(
      `chomp/spill/${f & 1}`,
      () => {
         const g = new Grid(34, 18);
         for (let y = 0; y < 18; y++) {
            const half = 6 + y * 0.6;
            for (let x = 0; x < 34; x++) {
               if (Math.abs(x + 0.5 - 17) > half) continue;
               const on = y < 3 ? true : ((x + y * 3 + (f & 1) * 2) & 3) < 2 && (y & 1) === 0;
               if (on) g.px[y * 34 + x] = rgba(255, 214, 120, 0.62 * (1 - y / 19));
            }
         }
         return g;
      },
      17,
      0
   );

const HEART = fromRows(['.p.p.', 'pPpPp', 'ppppp', '.ppp.', '..p..'], { p: '#ff7aa8', P: '#ffd6e4' });
const SPARK = [
   fromRows(['..w..', '..w..', 'wwyww', '..w..', '..w..'], { w: '#ffffff', y: '#ffe08a' }),
   fromRows(['.....', '..w..', '.wyw.', '..w..', '.....'], { w: '#ffffff', y: '#ffe08a' })
];
export const heart = (): Frame => frame('chomp/heart', () => HEART.pad(1).outline(shadeOf), 3, 3);
export const spark = (f: number): Frame => frame(`chomp/spark/${f & 1}`, () => SPARK[f & 1], 2, 2);

/** The halo-halo shield: a pastel bubble round her, two frames of wobble. */
function bubbleGrid(f: number): Grid {
   const g = new Grid(40, 40);
   const r = 18;
   for (let y = 0; y < 40; y++)
      for (let x = 0; x < 40; x++) {
         const dx = x + 0.5 - 20;
         const dy = (y + 0.5 - 20) * (f ? 1.04 : 0.97);
         const d = Math.hypot(dx, dy);
         if (d > r || d < r - 3) continue;
         const a = Math.atan2(dy, dx);
         // a thin rim, thicker and whiter up left; pastel bands round the rest
         const lit = Math.cos(a + 2.3);
         if (d > r - 1.2)
            g.set(x, y, lit > 0.3 ? '#ffffff' : ['#d7c6ff', '#ffc4d6', '#bfe9ff'][Math.floor(((a + Math.PI) / (Math.PI * 2)) * 6 + f) % 3]);
         else if (lit > 0.72 && d > r - 2.4) g.set(x, y, '#ffffff');
         else if (((x + y + f) & 3) === 0 && d > r - 2.2) g.set(x, y, '#efe6ff');
      }
   g.rect(11, 8, 2, 1, '#ffffff').set(9, 10, '#ffffff').set(10, 9, '#ffffff');
   g.set(29, 30, '#ffffff').set(30, 29, '#ffffff');
   return g;
}
export const bubble = (f: number): Frame => frame(`chomp/bubble/${f & 1}`, () => bubbleGrid(f & 1), 20, 20);

/** A small gold arrow that bobs over the door: this way. */
export const pointer = (): Frame =>
   frame('chomp/pointer', () =>
      fromRows(['.lgggo.', '.lgggo.', 'lggggoo', '.lgggo.', '..lgo..', '...o...'], { l: '#fff3c4', g: '#ffd166', o: '#f2a21e' })
         .pad(1)
         .outline(shadeOf)
   );

/** The shadow of a passing cloud, a loose pixel pattern so the water still shows. */
export const cloudShade = (): Frame =>
   centred('chomp/cloudshade', () => {
      const g = new Grid(120, 62);
      const dark = rgba(40, 60, 120, 0.13);
      const lumps = [
         [38, 34, 34, 20],
         [70, 26, 30, 22],
         [90, 38, 26, 17],
         [58, 44, 38, 15]
      ];
      for (let y = 0; y < g.h; y++)
         for (let x = 0; x < g.w; x++) {
            let d = 9;
            for (const [cx, cy, rx, ry] of lumps) d = Math.min(d, Math.hypot((x - cx) / rx, (y - cy) / ry));
            if (d < 0.86 || (d < 1 && ((x + y) & 1) === 0)) g.px[y * g.w + x] = dark;
         }
      return g;
   });
