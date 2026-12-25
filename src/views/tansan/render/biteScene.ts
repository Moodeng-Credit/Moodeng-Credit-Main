// Moodeng's Big Bite as a pixel scene: a fiesta orchard at noon. Food tumbles out of a mango tree's leaves,
// she runs under it with her mouth open, chomps, fills up, and tips over when a chili gets her.
// The scene is drawn in whole art pixels (2 logical units each) through the pixel stage; the numbers and the
// "+1"s are drawn afterwards on the screen canvas, so they stay sharp. Everything that matters to play
// (her x, the pieces, the ground) sits exactly where the sim says. Picture only: the sim is read, never written.
// Particles live in one fixed pool, so a frame allocates nothing new. Reduced motion: same poses, no bobbing,
// tumbling, shaking, drifting bits or moving light.
import { clamp, createBits, createPops, createShake, createSpring, ease, lerp } from '@/games/pixel/fx';
import { frame, Grid, mix, put } from '@/games/pixel/grid';
import { createLighting, type Light, MOODS, type Sky } from '@/games/pixel/light';
import { C } from '@/games/pixel/palette';
import { createStage, type Ctx, putSoft } from '@/games/pixel/stage';
import { BITE, END_HOLD } from '@/views/tansan/config';
import type { DebugBox } from '@/views/tansan/debug';
import { FONT, label } from '@/views/tansan/render/draw';
import {
   bird,
   blob,
   butterfly,
   cloudGrid,
   createPuffs,
   drawFlags,
   drawHens,
   fitScene,
   foodIcon,
   friendFace,
   groundShadow,
   hash,
   hippo,
   type HippoClip,
   kept,
   lamp,
   newFit,
   paintLeaf,
   paintRidge,
   paintSky,
   paintString,
   putRound,
   star,
   sweat,
   tinted,
   U
} from '@/views/tansan/render/eatArt';
import type { Renderer } from '@/views/tansan/render/games';
import { type BiteSim, type FoodType, GROUND_Y, MOUTH_Y, type Piece, SIM_H, SIM_W } from '@/views/tansan/sims/bite';

/** How long a chili knocks her over (sim seconds). GameLayer holds her aims for the same time. */
export const BITE_TUMBLE = 0.6;
/** Points swallowed at which she is as full as she gets. */
const FULL_AT = 32;
const CHOMP = 0.34;
/** She keeps chewing this long after a bite. */
const CHEW = 1.1;
const GULP = 0.09;
/** Pieces nearer than this to her mouth (sim units) and in reach: she looks up and opens wide. */
const LOOK = 190;
/** From this far above her mouth (sim units) a piece she is about to catch narrows, until it fits between her eyes. */
const FUNNEL = 66;
/** ...to this many art pixels wide at the moment the sim says she has it. */
const BITE_W = 11;
/** Her open mouth, art pixels above her feet. */
const LIPS = 25;
const FLOOR = GROUND_Y / U;
const QUARTER = Math.PI / 2;
/** Her middle, in art pixels above her feet, and half her size: what she turns about when she tips over. */
const MID = 25;
const HALF_W = 20;

const CRUMB: Record<FoodType, readonly string[]> = {
   pandesal: ['#f3d39a', '#d9a35a', '#fff0cc'],
   bamboo: ['#fbeac0', '#c99c57', '#9bd35a'],
   mango: ['#f7c331', '#ffdc5e', '#f39a3c'],
   kangkong: ['#7cc24a', '#a9dd74', '#4f9a32'],
   chili: ['#ff7a3c', '#ffd27a', '#d8452b']
};
const LEAVES = ['#4f9a3a', '#7cc24a', '#3d7a2f'] as const;

/** Everything far away is mixed toward the noon sky, so the falling food always stands out. */
const HAZE = '#d3edf0';
const far = (c: string, k: number) => mix(c, HAZE, k);

type Tones = readonly [string, string, string, string];
const CANOPY: Tones = ['#23602f', '#357f38', '#4f9f42', '#86c955'];

/** A mass of leaves: dark underneath, lit from the upper left, with loose leaves round the edge. */
function foliage(g: Grid, cx: number, cy: number, rx: number, ry: number, seed: number, t: Tones): void {
   const n = Math.max(5, Math.round((rx * ry) / 34));
   for (let pass = 0; pass < 3; pass++)
      for (let i = 0; i < n; i++) {
         const a = hash(seed + i, 1) * Math.PI * 2;
         const d = Math.sqrt(hash(seed + i, 2));
         const x = cx + Math.cos(a) * d * rx * 0.8 - pass * 1.6;
         const y = cy + Math.sin(a) * d * ry * 0.72 - pass * 2;
         const r = 3.5 + hash(seed + i, 3) * 3.4 - pass * 1.1;
         g.ellipse(x, y, r * 1.35, r, t[pass], pass > 0);
      }
   const m = Math.round((rx + ry) * 0.9);
   for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2 + hash(seed, i) * 0.4;
      const x = cx + Math.cos(a) * rx * (0.6 + hash(i, seed) * 0.45);
      const y = cy + Math.sin(a) * ry * (0.6 + hash(i + 9, seed) * 0.4);
      const up = Math.sin(a) < -0.1;
      paintLeaf(g, x, y, up ? -0.5 + hash(i, 4) : 1.1 + hash(i, 5) * 0.9, 4 + hash(i, 6) * 3, up ? t[3] : t[2], up ? t[2] : t[0]);
   }
}

/** A small hanging mango. */
function mangoOn(g: Grid, x: number, y: number, dark: string, mid: string, light: string): void {
   g.rect(x, y - 3, 1, 3, '#2f6b33');
   g.ellipse(x + 0.5, y + 3.5, 3, 4, dark);
   g.ellipse(x, y + 3, 2.4, 3.2, mid, true);
   g.rect(x - 1, y + 1, 1, 2, light);
}

/** Bunches of leaves hanging in front of the branch: they stir in the breeze. */
const bunch = kept((k) =>
   frame(
      `bite:bunch:${k}`,
      () => {
         const g = new Grid(54, 40);
         foliage(g, 27, 13, 22, 11, 300 + k * 41, CANOPY);
         mangoOn(g, 17 + k * 4, 21, '#d98a2a', '#f7c331', '#fff0a0');
         mangoOn(g, 36 - k * 3, 23, '#d98a2a', '#f4a83a', '#ffe07a');
         return g.outline('#1d4f2b');
      },
      27,
      0
   )
);

/** Moving clouds: made once, whiter than the painted ones behind them. */
const puff = kept((k) =>
   frame(
      `bite:cloud:${k}`,
      () => cloudGrid([46, 34, 60][k], [16, 12, 19][k], 50 + k * 7, '#ffffff', '#f1fbff', '#c9e6f3'),
      [23, 17, 30][k],
      [16, 12, 19][k]
   )
);

/** The orchard, painted once per canvas size: `fx` = the field's left column, `gy` = the ground row. */
function paintOrchard(g: Grid, fx: number, gy: number): void {
   const w = g.w;
   const h = g.h;
   const hy = gy - 58;
   paintSky(g, 0, hy + 4, ['#57b2e6', '#8bd0ee', '#bfe8f0', '#edf8e2'], 3);
   g.rect(0, hy + 4, w, h, '#edf8e2');
   // tall fair-weather clouds standing on the hills
   g.blit(cloudGrid(76, 34, 3, '#ffffff', '#f4fbfb', '#d3eaf0'), fx + 88, hy - 46);
   g.blit(cloudGrid(58, 26, 9, '#ffffff', '#f4fbfb', '#d3eaf0'), fx - 14, hy - 34);
   paintRidge(g, (x) => hy - 12 + 9 * Math.sin((x - fx) * 0.033 + 0.6) + 4 * Math.sin((x - fx) * 0.085 + 1), '#a5cfdc', '#c4e2e6', gy);
   paintRidge(g, (x) => hy + 2 + 6 * Math.sin((x - fx) * 0.045 + 3.4) + 2 * Math.sin((x - fx) * 0.14), '#a3d0ae', '#c3e4b8', gy);
   // rice terraces: pale steps along the near hill
   const hill = (x: number) => hy + 12 + 6 * Math.sin((x - fx) * 0.04 + 5.4) + 2 * Math.sin((x - fx) * 0.11 + 1);
   paintRidge(g, hill, '#b2db8d', '#d2eea6', gy);
   for (let x = 0; x < w; x++)
      for (let y = Math.round(hill(x)) + 4, k = 0; y < gy - 20; y += 4 + (k++ % 2)) if (hash(x >> 2, y) > 0.16) g.set(x, y, '#98c97b');
   // two nipa huts and a little white chapel up on the terraces
   const hut = (x: number, y: number) => {
      g.poly(
         [
            [x - 2, y - 5],
            [x + 5, y - 11],
            [x + 12, y - 5]
         ],
         far(C.strawDark, 0.25)
      );
      g.rect(x, y - 5, 10, 5, far(C.woodLight, 0.3));
      g.rect(x + 4, y - 4, 2, 4, far(C.wood, 0.25));
      g.rect(x + 1, y, 1, 2, far(C.wood, 0.25));
      g.rect(x + 8, y, 1, 2, far(C.wood, 0.25));
   };
   hut(fx + 40, Math.round(hill(fx + 45)) + 1);
   hut(fx + 62, Math.round(hill(fx + 67)) - 1);
   const cx = fx + 98;
   const cy = Math.round(hill(cx)) + 4;
   g.rect(cx, cy - 8, 12, 9, '#f7f3e6');
   g.poly(
      [
         [cx - 1, cy - 8],
         [cx + 6, cy - 13],
         [cx + 13, cy - 8]
      ],
      '#df9a80'
   );
   g.rect(cx - 5, cy - 15, 5, 16, '#fffdf4');
   g.poly(
      [
         [cx - 6, cy - 15],
         [cx - 2.5, cy - 20],
         [cx + 1, cy - 15]
      ],
      '#df9a80'
   );
   g.rect(cx - 3, cy - 12, 1, 3, '#a9b7c4');
   g.rect(cx + 5, cy - 4, 2, 5, '#c9a27a');
   // the orchard rows: round mango trees, small and hazy, then a hedge
   const tree = (x: number, y: number, r: number, k: number, seed: number) => {
      const t: Tones = [far('#3b8440', k), far('#519a47', k), far('#6fb552', k), far('#a2d468', k)];
      g.rect(x - 1, y - r * 0.6, 3, r * 0.6 + 1, far(C.wood, k));
      foliage(g, x, y - r * 1.15, r, r * 0.74, seed, t);
      for (let i = 0; i < 6; i++) {
         const mx = x + (hash(seed, i + 30) - 0.5) * r * 1.4;
         const my = y - r * 1.15 + (hash(seed, i + 40) - 0.4) * r;
         g.rect(mx, my, 2, 2, far('#f3b53a', k * 0.6));
      }
   };
   for (let i = 0; i < Math.ceil(w / 30) + 1; i++)
      tree(Math.round(i * 30 - 4 + hash(i, 80) * 8), gy - 21 - Math.round(hash(i, 81) * 3), 12 + hash(i, 82) * 3, 0.36, 500 + i * 13);

   // the meadow
   for (let y = gy - 24; y < gy; y++) {
      const u = (y - gy + 24) / 24;
      const row = mix('#b5e07e', '#8ccc55', u);
      const dark = mix('#a0d26c', '#76b947', u);
      for (let x = 0; x < w; x++) {
         if (y < gy - 22 + 1.5 * Math.sin(x * 0.12)) continue;
         const q = hash(x >> 1, y);
         g.set(x, y, q < 0.07 + u * 0.06 ? dark : q > 0.95 ? '#d3f09a' : row);
      }
   }
   // a bamboo fence along the back
   for (let x = -3; x < w; x += 13) {
      g.rect(x, gy - 27, 3, 12, '#c9b06c');
      g.rect(x, gy - 27, 1, 12, '#e8d496');
      g.rect(x, gy - 27, 3, 1, '#f4e6b4');
   }
   for (const y of [gy - 24, gy - 19]) {
      g.rect(0, y, w, 2, '#d8c07c');
      g.rect(0, y, w, 1, '#efdfa8');
   }

   // a coconut palm leaning out over the stall, a little hazy
   for (let i = 0; i < 92; i++) {
      const x = fx + 138 + Math.round(9 * Math.sin(i * 0.021));
      g.rect(x, gy - 22 - i, 4, 1, i % 6 === 0 ? '#a98a68' : '#c0a27c');
      g.rect(x, gy - 22 - i, 1, 1, '#d8c09a');
   }
   for (let i = 0; i < 11; i++) {
      const a = -2.95 + i * 0.52;
      const px = fx + 148;
      const py = gy - 115;
      for (let s = 2; s < 25; s++) {
         const x = px + Math.cos(a) * s;
         const y = py + Math.sin(a) * s * 0.7 + s * s * 0.026;
         g.set(x, y, '#5f9f58');
         const drop = Math.round(Math.sin((s / 25) * Math.PI) * 6);
         for (let d = 1; d <= drop; d++) if ((s + d) % 2) g.set(x - Math.sign(Math.cos(a)) * d * 0.4, y + d, i % 2 ? '#7fb866' : '#92c873');
      }
   }
   g.ellipse(fx + 146, gy - 111, 2.6, 2.8, '#b98a5a');
   g.ellipse(fx + 151, gy - 110, 2.6, 2.8, '#a97a4c');

   // the fruit stall on the right
   const sx = fx + 111;
   const st = gy - 8;
   g.rect(sx + 2, st - 40, 3, 40, '#a5743f');
   g.rect(sx + 47, st - 40, 3, 40, '#a5743f');
   g.rect(sx + 2, st - 40, 1, 40, '#c9965a');
   g.rect(sx + 47, st - 40, 1, 40, '#c9965a');
   g.rect(sx + 5, st - 38, 42, 24, '#8c6a55');
   g.rect(sx + 5, st - 38, 42, 5, '#735445');
   for (let i = 0; i < 5; i++) {
      // hanging bananas and garlic
      const bx = sx + 9 + i * 8;
      g.rect(bx + 1, st - 33, 1, 3, '#5a3d2c');
      if (i % 2) g.ellipse(bx + 1.5, st - 27.5, 2, 2.4, '#efe6d6');
      else for (let k = 0; k < 3; k++) g.line(bx + k - 0.4, st - 30, bx + k * 2 - 1, st - 25, k === 1 ? '#ffe07a' : '#eebf3f', 2);
   }
   g.rect(sx, st - 16, 52, 3, '#dcae70');
   g.rect(sx, st - 16, 52, 1, '#f1cd92');
   g.rect(sx + 1, st - 13, 50, 13, '#b98450');
   for (let i = 0; i < 6; i++) g.rect(sx + 1 + i * 9, st - 13, 1, 13, '#98683b');
   g.rect(sx + 1, st - 1, 50, 1, '#7d5430');
   // crates of mangoes, bread and greens on the counter
   const heap = (x: number, a: string, b: string, l: string) => {
      for (let r = 0; r < 3; r++)
         for (let i = 0; i < 4 - r; i++) {
            g.ellipse(x + 2 + r * 1.6 + i * 3.4, st - 19 - r * 2.3, 2.1, 1.9, a);
            g.ellipse(x + 1.6 + r * 1.6 + i * 3.4, st - 19.4 - r * 2.3, 1.5, 1.3, b, true);
            g.set(x + 1 + r * 1.6 + i * 3.4, st - 20.4 - r * 2.3, l);
         }
      g.rect(x - 1, st - 18, 15, 3, '#94653a');
      g.rect(x - 1, st - 18, 15, 1, '#c08d57');
   };
   heap(sx + 4, C.mangoDark, C.mango, '#fff3b0');
   heap(sx + 20, C.breadDark, C.bread, C.breadLight);
   heap(sx + 36, '#4f9a32', '#7cc24a', '#c9ef8f');
   for (let i = 0; i < 56; i++) {
      // the striped awning, scalloped along its edge
      const red = Math.floor(i / 7) % 2 === 0;
      const x = sx - 2 + i;
      const top = st - 47 - (i > 5 && i < 50 ? 2 : 0);
      const edge = st - 36 + [0, 1, 2, 2, 2, 1, 0][i % 7];
      g.rect(x, top, 1, edge - top, red ? '#e0644c' : '#fff3dc');
      g.rect(x, top, 1, 2, red ? '#f08a6c' : '#ffffff');
      g.rect(x, st - 38, 1, edge - st + 38, red ? '#c04a38' : '#e8d6b4');
   }

   // the great mango tree on the left: trunk and roots here, leaves over the top
   for (let y = -2; y < gy - 1; y++) {
      const u = y / gy;
      const x0 = fx - 6 + Math.round(3 * Math.sin(y * 0.03 + 1.2)) - Math.round(Math.max(0, u - 0.86) * 36);
      const wide = 13 + Math.round(Math.max(0, u - 0.84) * 52);
      g.rect(x0, y, wide, 1, '#80563a');
      g.rect(x0, y, 3, 1, '#5e3d2a');
      g.rect(x0 + wide - 5, y, 3, 1, '#a57650');
      g.rect(x0 + wide - 2, y, 1, 1, '#c29064');
      if (hash(3, y >> 2) < 0.5) g.rect(x0 + 4 + Math.floor(hash(4, y >> 2) * 4), y, 1, 1, '#5e3d2a');
   }
   // the bough across the top and its leaves, thinner toward the middle so the sky shows
   for (let x = 0; x < w; x++) g.rect(x, 7 + Math.round(3 * Math.sin(x * 0.04)), 1, 4, '#6b4630');
   for (let i = 0; i < Math.ceil(w / 17) + 1; i++) {
      const x = i * 17 + Math.round((hash(i, 60) - 0.5) * 6);
      const side = Math.abs((x - fx - 80) / 80);
      foliage(g, x, 3 + side * 5, 15, 9 + side * 8, 700 + i * 17, CANOPY);
   }

   // where she runs: a lit edge of grass, then a sandy path
   g.rect(0, gy - 1, w, 4, '#79bf49');
   g.rect(0, gy - 1, w, 1, '#a8e069');
   g.rect(0, gy + 3, w, 1, '#58963a');
   g.rect(0, gy + 4, w, h - gy - 4, '#ecd59c');
   g.rect(0, gy + 4, w, 1, '#cfb173');
   for (let x = 0; x < w; x++) {
      const r = hash(x, 5);
      if (r < 0.4) g.set(x, gy - 2, '#93d059');
      if (r < 0.12) g.set(x, gy - 3, '#b4e573');
      for (let y = gy + 5; y < h; y++) {
         const q = hash(x, y + 100);
         if (q < 0.035) g.set(x, y, '#d4b97b');
         else if (q > 0.975) g.set(x, y, '#faecc2');
      }
      if (hash(x, 13) < 0.03) g.rect(x, gy + 7 + Math.floor(hash(x, 14) * Math.max(1, h - gy - 9)), 2, 1, '#c9bda6');
   }
   // flowers in clumps
   for (let i = 0; i < Math.ceil(w / 9); i++) {
      const x = Math.floor(hash(i, 31) * w);
      const y = gy - 3 - Math.floor(hash(i, 32) * 13);
      const c = [C.white, '#ff9fb6', '#ffd95a', '#f2765a'][i % 4];
      g.rect(x, y, 1, 3, C.leafDark);
      g.rect(x - 1, y - 2, 3, 1, c);
      g.rect(x, y - 3, 1, 3, c);
      g.set(x, y - 2, i % 4 === 2 ? C.white : C.gold);
   }
   paintString(g, fx + 4, fx + 116, gy - 150, gy - 58, 14, '#8a7a6a');
}

export type BiteRenderer = Renderer & { offsetY: (H: number) => number; live: () => number };

/**
 * Big Bite draws its fixed 320 × SIM_H field scaled to fit the width, standing on the bottom; any extra height
 * above is sky and leaves.
 */
export function createBiteScene(sim: BiteSim, rm: boolean): BiteRenderer {
   const offsetY = (H: number) => H - SIM_H;
   const S = sim.S;
   const R = sim.core.R;
   const boxes: DebugBox[] = [];
   const stage = createStage();
   const lighting = createLighting();
   const sky: Sky = { edge: 0.24, edgeColor: '#12324a', shafts: 0.075, rm };
   const fit = newFit();
   const bits = createBits(36);
   const puffs = createPuffs(6);
   const pops = createPops(5, 0.75);
   const shake = createShake(rm, 4);
   const squash = createSpring(0, 520, 17);
   const lean = createSpring(0, 260, 15);

   const sunL: Light = { x: 0, y: 0, r: 190, color: '#ffe9a8', power: 1 };
   const her: Light = { x: 0, y: 0, r: 80, color: '#fff0c4', power: 0.7 };
   const lights = [sunL, her];

   let last = R.t;
   let seenHits = 0;
   let seenChili = 0;
   let seenSw = 0;
   let seenScore = 0;
   let seenLanded = 0;
   let seenSpawn = 0;
   let lastCount = 9;
   let gulpAt = -9;
   let chiliAt = -9;
   let outAt = -9;
   let dusted = -9;
   let thudAt = -9;
   let overAt = -9;
   let scareAt = -9;
   let full = 0;
   let walkFor = 0;
   let walkT = 0;
   let faceLeft = false;
   let lastX = S.hx;
   // the piece that is about to reach her (what she just ate, once it is gone from the sim)
   let nearX = 0;
   let nearY = 0;
   let near = 9999;
   let nearType: FoodType = 'pandesal';
   let nearBonus = false;
   const gulp = { type: 'pandesal' as FoodType, bonus: false, x: 0, y: 0, at: -9 };
   const rivalNow = R.rivals.map(() => -1);
   const rivalStr = R.rivals.map(() => '0');

   // how she is drawn this frame (worked out in draw, used by the painters)
   let clip: HippoClip = 'idle';
   let clock = 0;
   let side: 'down' | 'side' = 'down';
   let sx = 1;
   let sy = 1;
   let lift = 0;
   let rot = 0;
   let tint = 0;
   let stars = 0;
   let starX = 0;
   let starY = 0;
   let tipped = false;
   let behind = true;
   let front = true;

   const back = (c: Ctx, bw: number, bh: number) => {
      const g = new Grid(bw, bh);
      paintOrchard(g, fit.fx, fit.fy + FLOOR);
      const cv = g.toCanvas();
      if (cv) c.drawImage(cv, 0, 0);
   };

   const paintBehind = (c: Ctx, w: number, h: number) => {
      const t = rm ? 0 : R.t + 2.4;
      const fx = fit.fx;
      const gy = fit.fy + FLOOR;
      const bg = stage.layer('bite', w, h, back);
      if (bg) {
         c.drawImage(bg, 0, 0);
         if (shake.x() || shake.y()) c.drawImage(bg, shake.x(), shake.y());
      } else {
         c.fillStyle = '#bfe8f0';
         c.fillRect(0, 0, w, h);
      }
      c.translate(shake.x(), shake.y());
      // clouds drift, a maya crosses
      for (let i = 0; i < 3; i++) {
         const span = w + 80;
         const y = gy - 190 + i * 26;
         // behind the trunk, not over it
         const edge = fx + 6 + Math.round(3 * Math.sin((y - 6) * 0.03 + 1.2));
         c.save();
         c.beginPath();
         c.rect(edge, 0, w - edge + 8, gy);
         c.clip();
         put(c, puff(i), ((hash(i, 91) * span + t * (2.2 + i * 0.9)) % span) - 40, y);
         c.restore();
      }
      if (!rm) {
         const bx = w + 10 - ((t * 30) % (w + 260));
         if (bx > -10) put(c, bird([0, 1, 2, 1][Math.floor(t * 9) % 4]), bx, gy - 128 + Math.sin(t * 1.6) * 5, true);
      }
      drawFlags(c, fx + 4, fx + 116, gy - 150, gy - 58, 14, t, rm, 10);
      // the five columns: the faintest stripes, only a help for the eye
      c.fillStyle = '#ffffff';
      c.globalAlpha = 0.1;
      for (let i = 0; i < BITE.cols; i += 2) c.fillRect(fx + (BITE.x0 + i * BITE.colW) / U, 0, BITE.colW / U, gy - 1);
      c.globalAlpha = 1;
      for (let i = 0; i < 4; i++) {
         const x = fx + [4, 46, 112, 158][i];
         put(c, bunch(i % 3), x + (rm ? 0 : Math.round(Math.sin(t * 0.9 + i * 2) * 1.2)), [-2, -13, -13, -3][i]);
      }

      // the hen and her two chicks go about their day; a thud makes them jump
      drawHens(c, fx + 26, fx + 132, gy - 7, t, rm, R.t - scareAt);

      // butterflies over the flowers, always behind her
      if (!rm)
         for (let i = 0; i < 2; i++) {
            const x = fx + 30 + i * 74 + Math.sin(t * 0.6 + i * 3) * 22 + Math.sin(t * 2.3 + i) * 4;
            const y = gy - 26 - i * 12 + Math.sin(t * 1.4 + i * 2) * 9;
            put(c, butterfly(i, Math.floor(t * 8 + i)), x, y);
         }

      // what has landed stays where it fell, squashed for a moment
      for (let i = 0; i < S.blocks.length; i++) {
         const p = S.blocks[i];
         const k = rm || i < S.blocks.length - 1 ? 1 : clamp((R.t - thudAt) / 0.28, 0, 1);
         const s = Math.sin(k * Math.PI) * 0.18 + 0.1;
         groundShadow(c, fx + p.x / U, gy + 1, p.w * 11, 1, 0.24);
         const f = foodIcon(p.type, p.bonus);
         putSoft(c, f, fx + p.x / U, gy + 2, 1 + s * 0.5, 1 - s);
      }
      // a shadow under everything still falling: wide and faint high up, small and dark near the ground
      for (let i = 0; i < S.pieces.length && !R.over; i++) {
         const p = S.pieces[i];
         const u = clamp(p.y / GROUND_Y, 0, 1);
         groundShadow(c, fx + p.x / U, gy + 1, p.w * (15 - 5 * u), 2 - Math.round(u), 0.1 + 0.24 * u * u);
      }
      const wide = tipped ? 24 : 14 + 4 * full;
      groundShadow(c, fx + S.hx / U, gy + 1, wide * (lift > 3 ? 0.85 : 1), 2, 0.26);
   };

   const paintHer = (c: Ctx) => {
      const f = hippo(clip, clock, side);
      const x = fit.fx + S.hx / U;
      const y = fit.fy + FLOOR + 1 - Math.round(lift);
      putRound(c, tint > 0.01 ? tinted(f, '#f0432a', tint) : f, x, y, sx, sy, 0.32 * full, rm ? 0 : lean.v, side === 'side' && faceLeft);
   };

   /** 0 = a piece at its own size, 1 = as narrow as it gets, just as it reaches her mouth. Only pieces she stands under. */
   const pinch = (p: Piece): number => {
      const lined = clamp((BITE.colW / 2 + 10 - Math.abs(p.x - S.hx)) / 6, 0, 1);
      if (!S.touched || lined <= 0) return 0;
      const d = MOUTH_Y - p.y;
      // one she missed grows back to its own size on its way down
      return lined * (d >= 0 ? ease.inOut(clamp(1 - d / FUNNEL, 0, 1)) : clamp(1 + d / 20, 0, 1));
   };

   const paintFront = (c: Ctx) => {
      const t = rm ? 0 : R.t + 2.4;
      const fx = fit.fx;
      const gy = fit.fy + FLOOR;
      // the last bite going in
      const ga = R.t - gulp.at;
      if (!rm && ga >= 0 && ga < GULP) {
         const u = ga / GULP;
         const f = foodIcon(gulp.type, gulp.bonus);
         const small = BITE_W / f.w;
         const kx = small * (1 - 0.35 * u);
         const ky = Math.min(0.6, small * 1.7) * (1 - 0.6 * u);
         const hx = fx + S.hx / U;
         putSoft(
            c,
            f,
            lerp(hx + (gulp.x / U - S.hx / U) * small, hx, u),
            lerp(fit.fy + (gulp.y - 14) / U, gy - LIPS, u) + (f.h * ky) / 2,
            kx,
            ky
         );
      }
      if (stars > 0.01) {
         c.globalAlpha = stars;
         for (let k = 0; k < 3; k++) {
            const a = R.t * 7 + k * 2.094;
            put(c, star(), starX + Math.cos(a) * 12, starY + Math.sin(a) * 3);
         }
         c.globalAlpha = 1;
      }
      if (clip === 'sit' && !rm && !tipped) put(c, sweat(), fx + S.hx / U + 17, gy - 44 + (Math.floor(R.t * 5) % 4));
      const gone = R.over ? clamp((R.t - overAt) / 0.22, 0, 1) : 0;
      if (gone < 1)
         for (let i = 0; i < S.pieces.length; i++) {
            const p = S.pieces[i];
            const f = foodIcon(p.type, p.bonus);
            // the piece she is about to swallow is drawn narrower and narrower, drawn in towards her mouth
            const q = pinch(p);
            const kx = q > 0 ? lerp(1, BITE_W / f.w, q) : 1;
            const ky = q > 0 ? lerp(1, Math.min(0.6, (BITE_W / f.w) * 1.7), q) : 1;
            const hx = S.hx / U;
            const x = fx + hx + (p.x / U - hx) * kx;
            const y = fit.fy + (p.y - 14) / U + (f.h * ky) / 2;
            if (gone > 0) {
               // the round is over: whatever was still in the air pops out of sight
               const k = 1 - gone;
               if (rm) c.globalAlpha = k;
               putSoft(c, f, x, y - (f.h * (1 - (rm ? 1 : k))) / 2, rm ? 1 : k, rm ? 1 : k);
               c.globalAlpha = 1;
               continue;
            }
            if (p.bonus && q < 0.3) {
               // the double loaf shines
               c.fillStyle = C.goldLight;
               c.globalAlpha = 0.45;
               blob(c, x, y - f.h / 2, 19, 16);
               c.globalAlpha = 1;
               c.fillStyle = '#fff6d0';
               for (let k = 0; k < 6; k++) {
                  const a = t * 2 + (k * Math.PI) / 3;
                  c.fillRect(Math.round(x + Math.cos(a) * 17), Math.round(y - f.h / 2 + Math.sin(a) * 14), k % 2 ? 1 : 2, k % 2 ? 1 : 2);
               }
            }
            // rocks from side to side as it comes down
            putSoft(c, f, x, y, kx, ky, rm ? 0 : Math.round(Math.sin(t * (p.chili ? 9 : 4.6) + p.x) * (p.chili ? 3 : 2) * (1 - q)));
            if (p.bonus && q < 0.3) put(c, star(), x + 9, y - f.h + 3 + (rm ? 0 : Math.round(Math.sin(t * 6))));
         }
      bits.draw(c);
      puffs.draw(c);
      // the plank the lanterns hang on keeps them clear of whatever falls past behind them
      c.fillStyle = C.ink;
      c.fillRect(fx + 121, 3, 34, 13);
      c.fillRect(fx + 122, 2, 32, 15);
      c.fillStyle = C.woodDark;
      c.fillRect(fx + 122, 3, 32, 13);
      c.fillStyle = C.wood;
      c.fillRect(fx + 122, 3, 32, 2);
      // paper lanterns: one lights up for every piece on the ground, the third ends the round
      for (let k = 0; k < BITE.maxLanded; k++) {
         const lit = k < S.landed;
         const swing = !rm && lit && k === S.landed - 1 ? clamp(1 - (R.t - thudAt) / 0.8, 0, 1) : 0;
         const x = fx + 149 - k * 11 + Math.round(Math.sin(R.t * 18) * 2.5 * swing);
         c.fillStyle = C.inkSoft;
         c.fillRect(fx + 149 - k * 11, 0, 1, 4);
         put(c, lamp(lit), x, 3 + Math.round(swing * 2));
      }
      for (let i = 0; i < R.rivals.length; i++) {
         // a little wooden tag per friend: face here, number on top of it in sharp type
         const x = fx + 2 + i * 32;
         c.fillStyle = C.ink;
         c.fillRect(x, 3, 30, 13);
         c.fillRect(x + 1, 2, 28, 15);
         c.fillStyle = C.cream;
         c.fillRect(x + 1, 3, 28, 12);
         c.fillStyle = C.creamDark;
         c.fillRect(x + 1, 14, 28, 2);
         put(c, friendFace(R.rivals[i].id), x + 7, 17);
      }
   };

   const paint = (c: Ctx, w: number, h: number) => {
      c.save();
      if (behind) paintBehind(c, w, h);
      else c.translate(shake.x(), shake.y());
      if (behind && front) paintHer(c);
      if (front) paintFront(c);
      c.restore();
   };

   const ax = (v: number) => fit.fx + v / U;
   let litSmall = true;
   const scene = (x: Ctx, W: number, H: number) => {
      x.save();
      x.translate(fit.sx, fit.sy);
      stage.scene(x, W - fit.sx, H - fit.sy, U, (c, cw, ch) => {
         paint(c, cw, ch);
         if (!litSmall) return;
         c.save();
         c.scale(1 / U, 1 / U);
         c.translate(-fit.sx, -fit.sy);
         lighting.draw(c, W, H, MOODS.noon, lights, sky);
         c.restore();
      });
      x.restore();
   };

   return {
      offsetY,
      boxes,
      /** Particles in flight (tests: the pool never grows). */
      live: () => bits.live(),
      draw(x, W, H, ox) {
         boxes.length = 0;
         const oy = offsetY(H);
         const dt = clamp(R.t - last, 0, 0.1);
         last = R.t;
         fitScene(fit, ox, oy);
         const gy = fit.fy + FLOOR;

         // what happened since the last frame, read off the sim (the cues stay GameLayer's, for sound)
         let sw = 0;
         for (let i = 0; i < S.swallowed.length; i++) sw += S.swallowed[i];
         const popX = clamp(S.hx, 30, SIM_W - 30);
         const popY = GROUND_Y - 122;
         const ateGood = R.hits.length > seenHits;
         const ateChili = S.chili > seenChili;
         if (ateGood || ateChili) {
            gulp.type = nearType;
            gulp.bonus = nearBonus;
            gulp.x = nearX;
            gulp.y = nearY;
            gulp.at = S.gulp;
         }
         if (ateGood) {
            const bonus = sw - seenSw > R.hits.length - seenHits;
            gulpAt = R.lastHit;
            pops.add(popX, popY, bonus ? '+2 ★' : '+1', bonus ? '#f2b632' : '#4a35c9', bonus ? '#7a5200' : '#fff', bonus ? 24 : 20);
            if (!rm) {
               squash.kick(-3.4);
               const cols = CRUMB[nearType];
               for (let i = 0; i < 8; i++)
                  bits.spawn(
                     0,
                     ax(S.hx) + Math.random() * 12 - 6,
                     gy - 30,
                     Math.random() * 130 - 65,
                     -70 - Math.random() * 65,
                     0.45 + Math.random() * 0.2,
                     2 + (i % 2),
                     cols[i % 3],
                     320
                  );
               if (bonus)
                  for (let i = 0; i < 6; i++)
                     bits.spawn(2, ax(S.hx), gy - 34, Math.cos(i * 1.05) * 60, Math.sin(i * 1.05) * 60, 0.4, 4, C.goldLight, 0);
            }
         }
         if (ateChili) {
            chiliAt = S.gulp;
            shake.kick(3.5);
            scareAt = R.t;
            // what the chili really took (the score never goes below 0)
            const lost = seenScore + (sw - seenSw) - R.score;
            if (lost >= 2) pops.add(popX, popY, '−2', '#d8452b', '#fff', 22);
            else if (lost === 1) pops.add(popX, popY, '−1', '#d8452b', '#fff', 22);
            if (!rm)
               for (let i = 0; i < 9; i++)
                  bits.spawn(
                     0,
                     ax(S.hx),
                     gy - 32,
                     Math.random() * 70 - 35,
                     -60 - Math.random() * 60,
                     0.5,
                     i % 3 ? 2 : 3,
                     CRUMB.chili[i % 3],
                     -30
                  );
         }
         if (S.landed > seenLanded) {
            thudAt = R.t;
            scareAt = R.t;
            const p = S.blocks[S.blocks.length - 1];
            if (!rm && p) {
               shake.kick(1.6);
               const cols = CRUMB[p.type];
               for (let s = -1; s < 2; s += 2) puffs.add(ax(p.x) + s * p.w * 11, gy + 2, s * 34);
               for (let i = 0; i < 4; i++)
                  bits.spawn(0, ax(p.x), gy - 8, Math.random() * 80 - 40, -60 - Math.random() * 40, 0.45, 2, cols[i % 3], 320);
            }
         }
         if (S.spawned > seenSpawn && !rm) {
            // leaves shaken loose where the next piece breaks through
            const p = S.pieces[S.pieces.length - 1];
            if (p)
               for (let i = 0; i < 3; i++)
                  bits.spawn(
                     0,
                     ax(p.x) + Math.random() * 20 - 10,
                     14 + Math.random() * 8,
                     Math.random() * 24 - 12,
                     8 + Math.random() * 14,
                     1 + Math.random() * 0.5,
                     2,
                     LEAVES[i],
                     26
                  );
         }
         seenHits = R.hits.length;
         seenChili = S.chili;
         seenSw = sw;
         seenScore = R.score;
         seenLanded = S.landed;
         seenSpawn = S.spawned;
         if (R.over && overAt < -1) overAt = R.endAt - END_HOLD;
         if (R.out && R.over && outAt < -1) outAt = R.endAt - END_HOLD;

         near = 9999;
         let above = false;
         for (let i = 0; i < S.pieces.length; i++) {
            const p = S.pieces[i];
            if (p.missed || Math.abs(p.x - S.hx) >= BITE.colW) continue;
            const d = MOUTH_Y - p.y;
            if (d < near) {
               near = d;
               nearX = p.x;
               nearY = p.y;
               nearType = p.type;
               nearBonus = p.bonus;
               above = Math.abs(p.x - S.hx) <= BITE.colW / 2 + 4;
            }
         }

         // she runs when she slides; the lean follows her speed and swings back when she stops
         const moved = S.hx - lastX;
         lastX = S.hx;
         const speed = dt > 0 ? moved / dt : 0;
         if (R.running && Math.abs(S.tx - S.hx) > 5) {
            walkFor = 0.13;
            faceLeft = S.tx < S.hx;
         } else walkFor = Math.max(0, walkFor - dt);
         walkT += dt * (0.9 + Math.min(1.4, Math.abs(speed) / 500));
         lean.to = clamp(speed / 110, -5, 5);
         lean.step(dt);
         // fuller with every point swallowed (a chili never shrinks her), eased in
         full += (ease.out(clamp(sw / FULL_AT, 0, 1)) - full) * Math.min(1, dt * 5);
         const count = R.t < 0 ? Math.min(3, Math.ceil(-R.t / 0.8)) : 0;
         if (count !== lastCount) {
            if (!rm && lastCount !== 9) squash.kick(count === 0 ? 2.6 : -1.8);
            lastCount = count;
         }
         squash.step(dt);
         shake.step(dt);
         bits.step(dt);
         puffs.step(dt);
         pops.step(dt);

         const ga = R.t - gulpAt;
         const ca = R.t - chiliAt;
         const la = outAt > -1 ? R.t - outAt : -1;
         // she tips over toward the middle so she never lies off the field
         const dir = S.hx < SIM_W / 2 ? 1 : -1;
         const sq = rm ? 0 : clamp(squash.v, -0.16, 0.12);
         sx = (1 - sq * 0.6) * (1 + 0.1 * full);
         sy = (1 + sq) * (1 + 0.04 * full);
         side = 'down';
         clock = rm ? 0 : R.t + 2.4;
         rot = 0;
         lift = 0;
         tint = 0;
         stars = 0;
         let impact = -9;
         if (la >= 0) {
            // three on the ground: over she goes, dust and stars, then she sits up looking sheepish (inside END_HOLD)
            if (rm) {
               clip = 'sit';
               tint = clamp(1 - la / 0.45, 0, 1) * 0.5;
            } else if (la < 0.3) {
               const u = la / 0.3;
               clip = 'hurt';
               clock = la;
               rot = dir * QUARTER * u * u;
            } else if (la < 0.75) {
               clip = 'dizzy';
               rot = dir * QUARTER;
               impact = outAt;
               stars = 1;
            } else {
               const u = clamp((la - 0.75) / 0.3, 0, 1);
               clip = 'sit';
               rot = u >= 1 ? 0 : dir * QUARTER * (1 - ease.out(u));
               if (la > 1.05 && la < 1.2) lift = Math.sin(((la - 1.05) / 0.15) * Math.PI) * 2;
               stars = clamp((1.0 - la) / 0.2, 0, 1);
            }
         } else if (ca >= 0 && ca < BITE_TUMBLE) {
            // a chili: a red flash, and (with motion) a tumble with stars, back up after BITE_TUMBLE
            tint = clamp(1 - ca / 0.35, 0, 1) * 0.7;
            clip = ca < 0.3 ? 'hurt' : 'dizzy';
            clock = rm ? 0.3 : ca < 0.3 ? ca : R.t;
            if (!rm) {
               if (ca < 0.14) rot = dir * QUARTER * ease.back(ca / 0.14);
               else if (ca < 0.36) {
                  rot = dir * QUARTER;
                  impact = chiliAt;
               } else {
                  const u = (ca - 0.36) / (BITE_TUMBLE - 0.36);
                  rot = dir * QUARTER * (1 - ease.out(u));
                  lift = Math.sin(u * Math.PI) * 4;
               }
               stars = ca > 0.1 ? clamp((BITE_TUMBLE - ca) / 0.15, 0, 1) : 0;
            }
         } else if (R.over) {
            let first = R.score > 0;
            for (let i = 0; i < rivalNow.length; i++) if (rivalNow[i] > R.score) first = false;
            clip = first ? 'cheer' : ga < CHEW ? 'munch' : 'idle';
         } else if (!S.touched && R.t > 0)
            // nothing can be eaten before the first touch: she waits
            clip = 'idle';
         else if (ga >= 0 && ga < GULP) clip = 'catch';
         else if (ga >= 0 && ga < (walkFor > 0 ? 0.18 : CHOMP)) {
            // the bite: snap shut (frame 3 of the chomp on), cheeks full, a little hop
            clip = 'chomp';
            clock = 0.25 + (rm ? 0.1 : ga - GULP);
            if (!rm && ga < 0.24) lift = Math.sin(((ga - GULP) / 0.15) * Math.PI) * 4;
         } else if (near < LOOK && above) clip = 'catch';
         else if (walkFor > 0) {
            clip = 'walk';
            side = 'side';
            clock = rm ? 0 : walkT;
         } else if (near < LOOK) clip = 'catch';
         else if (ga >= 0 && ga < CHEW) clip = 'munch';
         else clip = 'idle';
         // the belly wobbles for a moment after each gulp
         if (!rm && la < 0 && ga >= 0 && ga < 0.7) sx *= 1 + Math.sin(ga * 30) * Math.exp(-ga * 6) * (0.03 + 0.05 * full);
         if (impact > -9 && dusted !== impact) {
            dusted = impact;
            shake.kick(3);
            if (!rm) for (let s = -1; s < 2; s += 2) puffs.add(ax(S.hx) + s * 20, gy + 2, s * 30);
         }
         tipped = Math.abs(rot) > 0.001;

         for (let i = 0; i < R.rivals.length; i++) {
            const n = sim.core.rivalNow(R.rivals[i]);
            if (n !== rivalNow[i]) {
               rivalNow[i] = n;
               rivalStr[i] = String(n);
            }
         }

         // where her head is while she lies or stands: the stars circle there
         const tip = Math.abs(Math.sin(rot));
         const c = Math.cos(rot);
         const s = Math.sin(rot);
         const grown = 1 + 0.18 * full;
         const half = MID * Math.abs(c) + HALF_W * grown * tip;
         const cx = S.hx / U + (clamp(S.hx / U, MID * tip + 3, SIM_W / U - MID * tip - 3) - S.hx / U) * tip;
         const cy = FLOOR - lift - half;
         starX = fit.fx + cx + (MID + 3) * s * 0.85;
         starY = fit.fy + cy - (MID + 3) * c - 5 * tip - 4;

         // noon: shafts of sun from the upper left and a little warmth on her. Laid on while the picture is still small,
         // so a phone without a graphics chip fills the screen only once; on the screen itself while she tumbles.
         sunL.x = W * 0.12;
         sunL.y = H * 0.12;
         her.x = ox + S.hx;
         her.y = oy + GROUND_Y - 50;
         sky.t = R.t + 2.4;
         litSmall = !tipped;
         if (!tipped) {
            behind = front = true;
            scene(x, W, H);
         } else {
            // turned a quarter over: she is drawn between the two halves of the scene, on the screen itself
            behind = true;
            front = false;
            scene(x, W, H);
            const f = hippo(clip, clock);
            const pic = tint > 0.01 ? tinted(f, '#f0432a', tint) : f;
            x.save();
            x.translate(ox + (cx + shake.x()) * U, oy + (cy + shake.y()) * U);
            x.rotate(rot);
            x.scale(U * grown, U);
            const smooth = x.imageSmoothingEnabled;
            x.imageSmoothingEnabled = false;
            if (pic.cv) x.drawImage(pic.cv, -pic.ax, MID - pic.ay);
            x.imageSmoothingEnabled = smooth;
            x.restore();
            behind = false;
            front = true;
            scene(x, W, H);
         }

         if (tipped) lighting.draw(x, W, H, MOODS.noon, lights, sky);
         // red for a blink after a chili
         if (!rm && ca >= 0 && ca < 0.3) {
            x.globalAlpha = 0.26 * (1 - ca / 0.3);
            x.fillStyle = '#e8432a';
            x.fillRect(0, 0, W, H);
            x.globalAlpha = 1;
         }

         const hw = tipped ? half * 2 : 44 * (1 + 0.15 * full);
         const hh = tipped ? half * 2 : 56;
         boxes.push({ n: 'you', x: cx * U - hw, y: oy + GROUND_Y - hh * U, w: hw * 2, h: hh * U });
         x.save();
         x.translate(ox, oy);
         pops.draw(x, FONT, rm);
         x.restore();
         x.save();
         x.translate(ox, 0);
         for (let i = 0; i < R.rivals.length; i++) {
            const px = 4 + i * 64;
            label(x, rivalStr[i], px + 45, 18, 14, C.ink);
            boxes.push({ n: `rival-${R.rivals[i].id}`, x: px, y: 4, w: 60, h: 30 });
         }
         x.restore();
      }
   };
}
