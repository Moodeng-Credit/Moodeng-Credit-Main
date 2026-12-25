// What lies around Shark Chomp's lagoon: sky, far hills, the sea, a beach with nipa huts and palms, and the grass
// the lagoon itself lies in. One picture behind the whole page, in the lagoon's own art pixels and colours, at the
// lagoon's own hour (dayOf). Shore.tsx puts it on the screen.
//
// The still parts are painted once per level into three see-through sheets (sky, sea, land). A repaint only copies
// them and moves a few small things in between: clouds, birds, a sail, palm leaves, lights. No garbage per repaint.
// Picture only: it knows the size of the screen, where the lagoon lies and the level. Nothing about the game.
import {
   blot,
   bush,
   type DayName,
   DAYS,
   dither,
   GRASS,
   GRASS_DARK,
   GRASS_DEEP,
   GRASS_LIGHT,
   hash,
   SAND,
   SAND_DAMP,
   SAND_DARK,
   SAND_LIGHT
} from '@/app/chomp/lagoonArt';
import { birdFly, cat, CRITTER_CLIPS, firefly, hen, henPeck } from '@/games/pixel/art/critters';
import {
   bananaPlant,
   bangka,
   cloud,
   type CloudKind,
   flower,
   lanternPost,
   lanternPostLit,
   moon,
   nipaHut,
   palm,
   PROP_CLIPS,
   sun
} from '@/games/pixel/art/props';
import { type Frame, frame, fromRows, Grid, mix, pack, put } from '@/games/pixel/grid';
import { MOODS } from '@/games/pixel/light';
import type { Ctx } from '@/games/pixel/stage';

/** The screen in art pixels, and where the lagoon lies in it. */
export type ShoreSize = { w: number; h: number; bx: number; by: number; bw: number; bh: number };
export type Shore = {
   /** Everything, once: the still land round and below the lagoon too. */
   whole: (c: Ctx, sec: number, calm: boolean) => void;
   /** The part above the lagoon, where things move. */
   above: (c: Ctx, sec: number, calm: boolean) => void;
};

type Sky = { sky: readonly string[]; far: string; near: string; sea: readonly string[]; cloud: string; cloudBy: number; star: number };
/** Sky from the top down to the horizon, two rows of hills, the sea, what the clouds are steeped in. */
const SKIES: Record<DayName, Sky> = {
   morning: {
      sky: ['#8ccdee', '#a5daf0', '#c0e6f0', '#dcefe6', '#f6efcf', '#ffe3b4'],
      far: '#a9c6d4',
      near: '#7fb59a',
      sea: ['#c9eee0', '#8fd6dc', '#62bcd6'],
      cloud: '#fff0d2',
      cloudBy: 0.25,
      star: 0
   },
   noon: {
      sky: ['#56b8ee', '#6fc6f2', '#8cd4f5', '#aae1f8', '#c6ecfa', '#def6fb'],
      far: '#8fbfdc',
      near: '#6fb286',
      sea: ['#a8e6ea', '#62c4e0', '#3fa6d2'],
      cloud: '#ffffff',
      cloudBy: 0,
      star: 0
   },
   gold: {
      sky: ['#8a7cc2', '#b487bc', '#dd95aa', '#f7ab8c', '#ffc47e', '#ffe09a'],
      far: '#c3879c',
      near: '#93795f',
      sea: ['#ffe2a4', '#f0ab86', '#c88590'],
      cloud: '#ffb78c',
      cloudBy: 0.55,
      star: 0
   },
   dusk: {
      sky: ['#35306c', '#4a3d82', '#694e96', '#9061a2', '#c0769f', '#ee9a90'],
      far: '#6a5590',
      near: '#4a4a74',
      sea: ['#d59ab0', '#8f72ae', '#5f5e9c'],
      cloud: '#a06aa8',
      cloudBy: 0.7,
      star: 0.5
   },
   night: {
      sky: ['#11163a', '#172049', '#1f2c5b', '#2a3b6e', '#375083', '#4a6896'],
      far: '#2c3d6c',
      near: '#22365a',
      sea: ['#6f98b8', '#38598c', '#26406f'],
      cloud: '#3a4d82',
      cloudBy: 0.78,
      star: 1
   }
};

type Sheet = { cv: HTMLCanvasElement; x: Ctx };
function sheet(w: number, h: number): Sheet | null {
   try {
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, w);
      cv.height = Math.max(1, h);
      const x = cv.getContext('2d');
      if (!x) return null;
      x.imageSmoothingEnabled = false;
      return { cv, x };
   } catch {
      return null;
   }
}
const rgba = (hex: string, a: number) => {
   const n = parseInt(hex.slice(1), 16);
   return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** The same picture with a colour washed over its filled pixels only. */
function washed(f: Frame, washes: ReadonlyArray<readonly [string, number]>): Frame {
   const s = f.cv ? sheet(f.w, f.h) : null;
   if (!f.cv || !s) return f;
   s.x.drawImage(f.cv, 0, 0);
   s.x.globalCompositeOperation = 'source-atop';
   for (const [colour, a] of washes) {
      if (a <= 0) continue;
      s.x.fillStyle = rgba(colour, a);
      s.x.fillRect(0, 0, f.w, f.h);
   }
   return { ...f, cv: s.cv };
}

// a small outrigger with a striped sail, far out on the water
const SAIL = (): Frame =>
   frame('shore/sail', () =>
      fromRows(
         [
            '......k......',
            '.....rk......',
            '.....rkr.....',
            '....yrkry....',
            '....yrkry....',
            '...wyrkryw...',
            '...wyrkryw...',
            '..rwyrkrywr..',
            '..rwyrkrywr..',
            '......k......',
            'bbbbbbbbbbbbb',
            '.bdddddddddb.',
            '..f.f...f.f..',
            '.fffffffffff.'
         ],
         { k: '#5e3b1c', r: '#e2553d', y: '#ffd166', w: '#fff6e0', b: '#8a5a2b', d: '#5e3b1c', f: '#e8f6fb' }
      )
   );
/** A far bird: two strokes, up and down. */
const FAR_BIRD = (n: number): Frame =>
   frame(`shore/bird/${n & 1}`, () => fromRows(n & 1 ? ['..k..', 'kk.kk'] : ['k...k', '.k.k.', '..k..'], { k: '#4b4760' }));
const glow = (r: number, colour: string): Frame | null => {
   const s = sheet(r * 2, r * 2);
   if (!s) return null;
   const g = s.x.createRadialGradient(r, r, 0, r, r, r);
   g.addColorStop(0, rgba(colour, 0.62));
   g.addColorStop(0.4, rgba(colour, 0.24));
   g.addColorStop(1, rgba(colour, 0));
   s.x.fillStyle = g;
   s.x.fillRect(0, 0, r * 2, r * 2);
   return { cv: s.cv, w: r * 2, h: r * 2, ax: r, ay: r };
};

/** The hills' tops: how high above the horizon at column x. */
const hillFar = (x: number, tall: number) =>
   tall * (0.36 + 0.16 * Math.sin(x * 0.021 + 1.2) + 0.1 * Math.sin(x * 0.053 + 4) + 0.04 * Math.sin(x * 0.17));
const hillNear = (x: number, mid: number, tall: number) => {
   // low where the sea shows in the middle, rising to both sides
   const out = Math.min(1, Math.max(0, (Math.abs(x - mid) - 34) / 80));
   return tall * out * (0.42 + 0.16 * Math.sin(x * 0.045 + 2) + 0.07 * Math.sin(x * 0.13));
};

/** One level's surroundings, or null where nothing can be drawn. */
export function createShore(size: ShoreSize, day: DayName, wave: number): Shore | null {
   const { w, h, bx, by, bw, bh } = size;
   const s = SKIES[day];
   const land = DAYS[day];
   const mood = MOODS[day];
   const lit = day === 'gold' || day === 'dusk' || day === 'night';
   const dark = day === 'dusk' || day === 'night';
   const mid = Math.round(bx + bw / 2);

   // where things lie, from the lagoon's far bank up; a short screen gets less of everything
   const ground = Math.round(Math.min(56, Math.max(20, by * 0.21)));
   const beach = 7;
   const water = Math.round(Math.min(34, Math.max(10, by * 0.13)));
   const shoreY = by - ground - beach;
   const horizon = shoreY - water;
   const tall = Math.min(62, Math.max(12, horizon * 0.42));

   const skySheet = sheet(w, Math.max(1, by));
   const farSheet = sheet(w, Math.max(1, by));
   const landSheet = sheet(w, h);
   if (!skySheet || !farSheet || !landSheet) return null;

   // ── sky ─────────────────────────────────────────────────────────────────────────────────────────
   const sunX = day === 'morning' ? mid - 58 : day === 'noon' ? mid + 74 : day === 'gold' ? mid + 8 : mid + 62;
   const sunY =
      day === 'morning'
         ? horizon - tall * 0.95
         : day === 'noon'
           ? Math.max(50, horizon * 0.34)
           : day === 'gold'
             ? horizon - Math.max(16, tall * 0.55)
             : Math.max(54, horizon * 0.42);
   {
      const g = new Grid(w, Math.max(1, by));
      const tones = s.sky.map(pack);
      const span = Math.max(1, horizon);
      for (let y = 0; y < g.h; y++)
         for (let x = 0; x < w; x++) {
            const v = (Math.min(y, span) / span) * (tones.length - 0.4) + dither(x, y) * 0.5;
            g.px[y * w + x] = tones[Math.max(0, Math.min(tones.length - 1, Math.floor(v)))];
         }
      const cv = g.toCanvas();
      if (cv) skySheet.x.drawImage(cv, 0, 0);
      const c = skySheet.x;
      const halo = glow(day === 'gold' ? 62 : 44, day === 'night' ? '#b9cfff' : day === 'dusk' ? '#ffd0e0' : '#fff0b0');
      if (halo) put(c, halo, sunX, sunY);
      put(c, dark ? moon() : sun(), sunX, sunY);
   }

   // ── hills and sea ───────────────────────────────────────────────────────────────────────────────
   {
      const g = new Grid(w, Math.max(1, by));
      const haze = s.sky[s.sky.length - 1];
      const far = pack(s.far);
      const farLow = pack(mix(s.far, haze, 0.4));
      const farLight = pack(mix(s.far, haze, 0.25));
      const near = pack(s.near);
      const nearDark = pack(mix(s.near, '#1d2a4a', 0.2));
      const nearLight = pack(mix(s.near, haze, 0.28));
      const sea = s.sea.map(pack);
      const spark = pack(mix(s.sea[0], '#ffffff', 0.55));
      // a quiet volcano, a perfect cone, off to one side
      const peakX = mid - 40;
      for (let x = 0; x < w; x++) {
         const d = Math.abs(x + 0.5 - peakX);
         // steep at the top, flowing out wide at the foot; a small notch for the mouth
         const cone = d > 70 ? 0 : tall * 1.04 * (1 - d / 70) ** 1.7 - (d < 2 ? 1.5 : 0);
         const hill = hillFar(x, tall);
         const up = Math.max(hill, cone, 0);
         for (let k = 0; k < up; k++) {
            const y = horizon - 1 - k;
            if (y < 0) break;
            let c = k < tall * 0.22 + dither(x, y) * 7 ? farLow : far;
            // the sunny side, its edge running down the ridges
            const ridge = peakX - 1 + 2.4 * Math.sin(y * 0.5) + (horizon - tall - y) * 0.16;
            if (k > hill - 1 && c === far && x < ridge) c = farLight;
            g.px[y * w + x] = c;
         }
         const n = hillNear(x, mid, tall);
         for (let k = 0; k < n; k++) {
            const y = horizon - 1 - k;
            if (y < 0) break;
            // treetops: small round clumps, light above and dark below
            const row = Math.floor((k + (Math.floor(x / 7) & 1) * 3) / 6);
            const cx = ((x + row * 3) % 7) - 3;
            const cy = ((k + (Math.floor((x + row * 3) / 7) & 1) * 2) % 6) - 2;
            g.px[y * w + x] =
               k > n - 1.5 ? nearLight : cy > 1 && Math.abs(cx) < 2 ? nearLight : cy < -1 && Math.abs(cx) > 1 ? nearDark : near;
         }
         for (let y = Math.max(0, horizon); y < Math.min(by, shoreY + 6); y++) {
            const v = (y - horizon) / water + dither(x, y) * 0.3;
            // deep at the horizon, pale over the sand
            let c = v < 0.42 ? sea[2] : v < 0.8 ? sea[1] : sea[0];
            if (y === horizon) c = sea[1];
            if (hash(x >> 2, y, 9) < 0.05 + 0.05 * v) c = spark;
            // the light's road over the water
            const wide = 3 + (y - horizon) * 0.45;
            if (day !== 'noon' && Math.abs(x - sunX) < wide && hash(x >> 1, y, 12) < 0.55) c = spark;
            g.px[y * w + x] = c;
         }
      }
      const cv = g.toCanvas();
      if (cv) farSheet.x.drawImage(cv, 0, 0);
   }

   // ── the land: beach, meadow, and the grass all round the lagoon ─────────────────────────────────
   const soak = (c: string) => pack(land.steep ? mix(c, land.land, land.steep) : c);
   const seed = wave * 17 + 5;
   const beachTop = (x: number) => shoreY + Math.round(1.5 * Math.sin(x * 0.06 + 1) + 1.2 * Math.sin(x * 0.17));
   const grassTop = (x: number) => shoreY + beach + Math.round(1.6 * Math.sin(x * 0.09 + 2) + 1.4 * Math.sin(x * 0.031));
   {
      const g = new Grid(w, h);
      const [grass, grassDark, grassDeep, grassLight] = [GRASS, GRASS_DARK, GRASS_DEEP, GRASS_LIGHT].map(soak);
      const [sand, sandDamp, sandLight, sandDark] = [SAND, SAND_DAMP, SAND_LIGHT, SAND_DARK].map(soak);
      const foam = pack(land.foam);
      const petals = ['#ffffff', '#ffd6e4', '#ffe08a', '#ff9fb8'].map(soak);
      for (let x = 0; x < w; x++) {
         const top = beachTop(x);
         const green = grassTop(x);
         for (let y = Math.max(0, top); y < h; y++) {
            const i = y * w + x;
            const r = hash(x, y, seed);
            if (y < green) {
               g.px[i] = y === top ? foam : y < top + 3 ? sandDamp : r < 0.07 ? sandLight : r > 0.94 ? sandDark : sand;
               continue;
            }
            // a sandy path from the lagoon's fence down to the beach
            if (y < by) {
               const u = (y - shoreY) / Math.max(1, by - shoreY);
               const px = mid + 10 * Math.sin(u * 3.4 + 0.4) + 6;
               const half = 5 + u * 5 + (blot(x, y, 4, 8) - 0.5) * 3;
               const off = Math.abs(x - px);
               if (off < half) {
                  g.px[i] = off > half - 1.4 ? sandDamp : r < 0.06 ? sandLight : r > 0.93 ? sandDark : sand;
                  continue;
               }
            }
            const patch = blot(x, y, 8, seed + 2);
            let c = patch > 0.62 ? grassDark : grass;
            if (y < green + 2) c = grassLight;
            else if (r < 0.06) c = grassLight;
            else if (r > 0.94) c = grassDark;
            else if (hash(x, y, seed + 9) < 0.008) c = petals[Math.floor(hash(x, y, 77) * petals.length)];
            // deeper green close to the lagoon, as on its own bank
            const near = Math.max(bx - x, x - (bx + bw - 1), by - y, y - (by + bh - 1));
            if (near < 6 + dither(x, y) * 6) c = near < 3 ? grassDeep : grassDark;
            g.px[i] = c;
         }
      }
      // bushes hugging the lagoon and along the bottom of the screen, so its edge never shows as a line
      const petal = ['#ff5f8f', null, '#ffd166', null, '#f2f2ff'];
      const hedge = (x0: number, x1: number, foot: number, s0: number) => {
         for (let x = x0; x < x1; ) {
            const bwide = 12 + Math.floor(hash(x, s0, seed) * 13);
            const b = bush(bwide, 6 + Math.floor(hash(x, s0 + 1, seed) * 5), seed + x + s0, petal[Math.floor(hash(x, s0 + 2, seed) * 5)]);
            g.blit(b, x, foot - b.h);
            x += bwide - 1 + (hash(x, s0 + 3, seed) < 0.25 ? 5 : 0);
         }
      };
      hedge(bx - 4, mid - 16, by + 1, 21);
      hedge(mid + 20, bx + bw + 4, by + 1, 22);
      for (const left of [true, false])
         for (let y = by + 12; y < by + bh + 6; y += 13 + Math.floor(hash(y, 5, seed) * 9)) {
            const bwide = 10 + Math.floor(hash(y, left ? 1 : 2, seed) * 6);
            const b = bush(
               bwide,
               9 + Math.floor(hash(y, 3, seed) * 4),
               seed + y + (left ? 0 : 50),
               petal[Math.floor(hash(y, 4, seed) * 5)]
            );
            g.blit(b, left ? bx - bwide + 1 : bx + bw - 3, y - b.h);
         }
      hedge(bx - 6, bx + bw + 6, by + bh + 7, 24);
      hedge(-3, w, h + 2, 23);
      const cv = g.toCanvas();
      if (cv) landSheet.x.drawImage(cv, 0, 0);
   }

   // the hour lies over the land as it does over the lagoon
   const washes: ReadonlyArray<readonly [string, number]> = [
      [land.land, land.steep * 0.7],
      [mood.tint, mood.dark],
      ['#ff9a4a', mood.warm * 0.3]
   ];
   {
      const c = landSheet.x;
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = rgba(mood.tint, mood.dark);
      c.fillRect(0, 0, w, h);
      if (mood.warm) {
         c.fillStyle = rgba('#ff9a4a', mood.warm * 0.3);
         c.fillRect(0, 0, w, h);
      }
      // the lagoon's soft dark corners go on a little way outside it
      const v = c.createLinearGradient(0, by - ground, 0, by + 4);
      v.addColorStop(0, rgba('#1d1438', 0));
      v.addColorStop(1, rgba('#1d1438', dark ? 0.2 : 0.12));
      c.fillStyle = v;
      c.fillRect(0, 0, w, h);
      c.fillStyle = rgba('#1d1438', dark ? 0.14 : 0.03);
      c.fillRect(0, by + 4, w, h);
      if (dark) {
         c.fillStyle = rgba(day === 'dusk' ? '#5a3a8e' : '#1c2f78', 0.16);
         c.fillRect(0, 0, w, h);
      }
      c.globalCompositeOperation = 'source-over';
   }

   // ── what stands on it ───────────────────────────────────────────────────────────────────────────
   const wash = (f: Frame) => washed(f, washes);
   const palms = [0, 1, 2, 3].map((i) => wash(palm(i)));
   const bananas = [0, 1, 2, 3].map((i) => wash(bananaPlant(i)));
   const hut = washed(nipaHut(lit), [
      [land.land, land.steep * 0.4],
      [mood.tint, mood.dark * 0.6]
   ]);
   const mooh = [0, 1, 2, 3].map((i) => wash(hen(i)));
   const pecks = [0, 1, 2, 3].map((i) => wash(henPeck(i)));
   const boat = wash(bangka(0));
   const naps = [0, 1].map((i) => wash(cat(i)));
   const posts = lit ? [0, 1].map((i) => lanternPostLit(i)) : [wash(lanternPost())];
   const lampGlow = lit ? glow(dark ? 24 : 15, '#ff9d4d') : null;
   const hutGlow = lit ? glow(dark ? 34 : 22, '#ffc060') : null;
   const flies = [0, 1, 2, 3].map((i) => firefly(i));
   const cloudOf = (k: CloudKind) => washed(cloud(k), [[s.cloud, s.cloudBy]]);
   const clouds: ReadonlyArray<{ f: Frame; x: number; y: number; v: number }> = [
      { f: cloudOf('long'), x: 0.12, y: 0.3, v: 0.9 },
      { f: cloudOf('small'), x: 0.42, y: 0.5, v: 0.6 },
      { f: cloudOf('medium'), x: 0.7, y: 0.26, v: 1.2 },
      { f: cloudOf('small'), x: 0.9, y: 0.6, v: 0.5 }
   ];
   const sail = washed(SAIL(), [[mood.tint, mood.dark * 0.7]]);
   const maya = [0, 1, 2, 3].map((i) => wash(birdFly(i)));

   const hutX = bx + 44;
   const hut2X = bx + bw - 40;
   const feet = by - Math.round(ground * 0.3);
   const back = by - Math.round(ground * 0.66);
   {
      // things that never move go straight onto the land
      const c = landSheet.x;
      const red = wash(flower('gumamelaBush'));
      const white = wash(flower('sampaguitaBush'));
      if (w > bw + 130) {
         // a wide screen: more of the village to both sides
         put(c, hut, bx - 70, back + 4);
         put(c, hut, bx + bw + 78, back + 6);
         put(c, boat, bx - 150, shoreY + 9);
      }
      put(c, boat, mid + 46, shoreY + 8);
      put(c, hut, hut2X, back + 3, true);
      put(c, hut, hutX, feet - 2);
      put(c, red, hutX - 34, feet + 4);
      put(c, white, hutX + 36, feet + 6);
      put(c, red, hut2X + 34, back + 12);
   }

   type Tree = { x: number; y: number; k: number; banana?: boolean };
   const trees: Tree[] = [
      { x: bx + 4, y: back + 6, k: 0 },
      { x: bx + bw - 6, y: feet + 2, k: 2 },
      { x: bx + bw - 84, y: back - 2, k: 1 },
      { x: bx + 88, y: back, k: 3, banana: true }
   ];
   if (w > bw + 130)
      for (let x = bx - 30, i = 0; x > -20 || i < 12; x -= 52, i++) {
         trees.push({ x, y: feet - (i % 3) * 7, k: i, banana: i % 3 === 1 });
         trees.push({ x: bx + bw + (bx - x), y: feet - ((i + 1) % 3) * 7, k: i + 2, banana: i % 3 === 2 });
      }
   trees.sort((a, b) => a.y - b.y);

   const lamps: ReadonlyArray<readonly [number, number]> = [
      [mid - 18, by - 10],
      [mid + 34, by - 12]
   ];
   const starList: ReadonlyArray<readonly [number, number, number]> = Array.from(
      { length: Math.round((w * Math.max(0, horizon) * s.star) / 420) },
      (_, i) => [Math.floor(hash(i, 1, 91) * w), Math.floor(hash(i, 2, 91) ** 1.3 * (horizon - 8)), hash(i, 3, 91)] as const
   );
   const lampTall = lanternPost().h - 6;

   const above = (c: Ctx, sec: number, calm: boolean) => {
      c.drawImage(skySheet.cv, 0, 0);
      for (const [x, y, k] of starList) {
         const on = calm ? 0.8 : 0.55 + 0.45 * Math.sin(sec * (0.8 + k * 1.6) + k * 40);
         c.globalAlpha = Math.max(0.15, on);
         c.fillStyle = k > 0.8 ? '#ffe9b0' : '#ffffff';
         c.fillRect(x, y, 1, 1);
         if (k > 0.9) {
            c.globalAlpha *= 0.5;
            c.fillRect(x - 1, y, 3, 1);
            c.fillRect(x, y - 1, 1, 3);
         }
      }
      c.globalAlpha = day === 'night' ? 0.75 : 1;
      for (const q of clouds) {
         const run = w + 80;
         put(c, q.f, ((q.x * run + (calm ? 0 : sec * q.v)) % run) - 40, 24 + q.y * (horizon - 24));
      }
      c.globalAlpha = 1;
      // a loose line of far birds, by day
      if (!dark) {
         const run = w + 140;
         const lead = ((calm ? 60 : sec * 7) + 90) % run;
         for (let i = 0; i < 5; i++)
            put(
               c,
               FAR_BIRD(calm ? 0 : Math.floor(sec * 4 + i * 0.7)),
               lead - i * 8 - 20,
               24 + (horizon - 24) * 0.42 + Math.abs(i - 2) * 4 + (calm ? 0 : Math.sin(sec + i) * 2)
            );
      }
      c.drawImage(farSheet.cv, 0, 0);
      // glints wander over the sea
      c.fillStyle = s.star ? '#cfe4f4' : '#ffffff';
      for (let i = 0; i < 16; i++) {
         const beat = calm ? i : Math.floor(sec * 1.4 + i * 0.37);
         const y = horizon + 2 + Math.floor(hash(i, beat, 31) * (water - 4));
         c.globalAlpha = 0.35 + 0.4 * hash(i, beat, 32);
         c.fillRect(Math.floor(hash(i, beat, 33) * w), y, 2 + Math.floor(((y - horizon) / water) * 4), 1);
      }
      c.globalAlpha = 1;
      const sailRun = w + 60;
      put(
         c,
         sail,
         sailRun - ((sec * 1.1 + sailRun * 0.52) % sailRun) - 30,
         horizon + 7 + (calm ? 0 : Math.round(Math.sin(sec * 1.3) * 0.6))
      );

      c.drawImage(landSheet.cv, 0, 0, w, by, 0, 0, w, by);
      if (hutGlow) {
         c.globalCompositeOperation = 'lighter';
         c.globalAlpha = calm ? 0.8 : 0.74 + 0.1 * Math.sin(sec * 2.3);
         put(c, hutGlow, hutX, feet - 16);
         put(c, hutGlow, hut2X, back - 12);
         c.globalAlpha = 1;
         c.globalCompositeOperation = 'source-over';
      }
      for (const t of trees) {
         const f = calm ? 0 : Math.floor(sec * PROP_CLIPS.palm.fps * 0.7 + t.k) & 3;
         put(c, (t.banana ? bananas : palms)[f], t.x, t.y, t.k % 2 === 1);
      }
      // hens by day, a cat asleep by the hut at night
      if (dark) put(c, naps[calm ? 0 : Math.floor(sec * CRITTER_CLIPS.cat.fps) & 1], hutX + 60, feet + 7);
      else {
         const turn = (sec * 0.11) % 2;
         const going = !calm && turn % 1 < 0.7;
         const u = Math.min(1, (turn % 1) / 0.7);
         const left = turn >= 1;
         const x = hutX + 44 + (calm ? 8 : (left ? 1 - u : u) * 22);
         const f = Math.floor(sec * (going ? 6 : 4)) & 3;
         put(c, going ? mooh[f] : pecks[calm ? 0 : f], x, feet + 7, left);
      }
      const post = posts[calm ? 0 : Math.floor(sec * 4) % posts.length];
      for (const [x, y] of lamps) {
         put(c, post, x, y);
         if (!lampGlow) continue;
         c.globalCompositeOperation = 'lighter';
         c.globalAlpha = calm ? 0.9 : 0.85 + 0.12 * Math.sin(sec * 5.1 + x);
         put(c, lampGlow, x, y - lampTall);
         c.globalAlpha = 1;
         c.globalCompositeOperation = 'source-over';
      }
      if (calm) return;
      if (dark)
         for (let i = 0; i < 7; i++)
            put(
               c,
               flies[Math.floor(sec * 5 + i * 1.7) & 3],
               bx + bw * hash(i, 1, 61) + Math.sin(sec * 0.4 + i) * 16,
               by - 8 - hash(i, 2, 61) * (ground + 14) + Math.cos(sec * 0.5 + i * 2) * 6
            );
      else {
         // now and then a maya flits past the huts
         const u = (sec % 13) / 4.2;
         if (u < 1)
            put(c, maya[Math.floor(sec * CRITTER_CLIPS.birdFly.fps) & 3], u * (w + 30) - 15, horizon + 4 - Math.sin(u * Math.PI) * 22);
      }
   };
   return {
      above,
      whole(c, sec, calm) {
         c.clearRect(0, 0, w, h);
         above(c, sec, calm);
         c.drawImage(landSheet.cv, 0, by, w, h - by, 0, by, w, h - by);
      }
   };
}
