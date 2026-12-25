// The loan shark, drawn by code: a cute-but-evil cartoon shark walking upright in a navy suit and red tie,
// clutching a rolled paper contract. Smug and silly, never frightening.
// Two rigs: a small walker for the top-down tile game (about 30 px tall, three facings) and a larger
// chest-up one for the tug of war (about 44 px, in the water, hands on the rope).
// A rig is a function pose → Grid; every clip is a function frame → pose, so frames stay consistent.
import { frame, type Frame, Grid, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';

export type SharkFacing = 'down' | 'up' | 'side'; // 'side' looks right; callers mirror for left
export type SharkClip = 'idle' | 'walk' | 'snap' | 'poof'; // poof = beaten: spins, shrinks, eyes X (the game adds sparkles)

export const SHARK_CLIPS: Record<SharkClip, { frames: number; fps: number; loop: boolean }> = {
   idle: { frames: 16, fps: 8, loop: true },
   walk: { frames: 6, fps: 10, loop: true },
   snap: { frames: 5, fps: 12, loop: false },
   poof: { frames: 6, fps: 12, loop: false }
};

// extra shades next to the shared palette
const SKIN = C.shark;
const SKIN_D = C.sharkDark;
const SKIN_L = '#b3c2d2';
const BELLY = C.sharkBelly;
const BELLY_D = '#c2ccd8';
const BROW = '#3d4c66';
const SUIT = C.suit;
const SUIT_D = C.suitDark;
const SUIT_L = '#3a4780';
const SHIRT = '#f7f8fb';
const TIE = C.tie;
const TIE_D = '#a3301d';
const SHOE = '#3b3350';
const SHOE_L = '#5d5676';
const SHOE_D = C.ink;
const PAPER = C.cream;
const PAPER_D = C.creamDark;
const PAPER_L = '#fffaf0';
const SEAL = '#c23a2a';
const SEAL_L = '#ef7a5f';
const MOUTH = C.mouth;
const TOOTH = C.white;
const EYE = C.eye;

// ── shared tools ────────────────────────────────────────────────────────────────────────────────────

/** Lay one part over the picture; where its edge falls on what is already there, leave a soft dark line. */
function over(dst: Grid, src: Grid, edge: number | false = 0.6): Grid {
   if (edge !== false) {
      for (let j = 0; j < src.h; j++)
         for (let i = 0; i < src.w; i++) {
            if (src.at(i, j)) continue;
            if (!(src.has(i - 1, j) || src.has(i + 1, j) || src.has(i, j - 1) || src.has(i, j + 1))) continue;
            const under = dst.at(i, j);
            if (under) dst.px[j * dst.w + i] = shadeOf(under, edge);
         }
   }
   return dst.blit(src, 0, 0);
}

/** A rounded lump in up to three tones, lit from the upper left. Draw it on its own grid. */
function lump(g: Grid, cx: number, cy: number, rx: number, ry: number, base: string, dark: string, light?: string): Grid {
   g.ellipse(cx, cy, rx, ry, dark);
   g.ellipse(cx - 0.8, cy - 0.8, rx - 0.4, ry - 0.4, base, true);
   if (light) g.ellipse(cx - rx * 0.38, cy - ry * 0.5, rx * 0.34, ry * 0.2, light, true);
   return g;
}

/** A fin as rows from the tip down: each row is [first x, width]. Light edge to the left, dark to the right. */
function fin(g: Grid, x: number, y: number, rows: readonly (readonly [number, number])[]): void {
   rows.forEach(([dx, w], j) => {
      g.rect(x + dx, y + j, w, 1, SKIN);
      if (w > 1) g.set(x + dx + w - 1, y + j, SKIN_D);
      if (w > 2) g.set(x + dx, y + j, SKIN_L);
   });
}

/**
 * The rolled contract: a cream roll three pixels thick from (x0, y0) (the held end) to (x1, y1), a darker
 * ring with a pale middle at each end (the roll seen end-on), a red wax seal half-way along.
 */
function contract(g: Grid, x0: number, y0: number, x1: number, y1: number): void {
   const dx = x1 - x0;
   const dy = y1 - y0;
   const n = Math.max(Math.abs(dx), Math.abs(dy), 1);
   const steep = Math.abs(dy) >= Math.abs(dx);
   const band = Math.round(n * 0.5);
   for (let s = 0; s <= n; s++) {
      const x = Math.round(x0 + (dx * s) / n);
      const y = Math.round(y0 + (dy * s) / n);
      const ring = s === 0 || s === n;
      const seal = s === band || s === band + 1;
      const a = seal ? (s === band ? SEAL : SEAL_L) : ring ? PAPER_D : PAPER_L;
      const b = seal ? SEAL : ring ? PAPER_L : PAPER;
      const c = PAPER_D;
      if (steep)
         g.set(x - 1, y, a)
            .set(x, y, b)
            .set(x + 1, y, c);
      else
         g.set(x, y - 1, a)
            .set(x, y, b)
            .set(x, y + 1, c);
   }
}

/** The tail fin, a forked crescent that opens away from the body. (x, y) = where it joins; dir = +1 opens right. */
function tailFin(g: Grid, x: number, y: number, dir: 1 | -1, swish: number): void {
   const rows: readonly (readonly [number, number, number])[] = [
      [-4, 4, 1],
      [-3, 3, 2],
      [-2, 2, 3],
      [-1, 0, 4],
      [0, -1, 4],
      [1, 0, 4],
      [2, 2, 3],
      [3, 3, 2]
   ];
   for (const [j, i, w] of rows) {
      // a swish bends the two tips, the stalk stays put
      const bend = Math.abs(j) >= 2 ? swish : 0;
      for (let k = 0; k < w; k++) g.set(x + (i + k) * dir, y + j - bend, j >= 1 ? SKIN_D : k === 0 && j < 0 ? SKIN_L : SKIN);
   }
}

// ── the small walker ────────────────────────────────────────────────────────────────────────────────
const W = 48;
const H = 48;
const CX = 24; // the picture mirrors about this line, so the anchor sits exactly here
const FLOOR = 43; // first row under his shoes (the outline lands on it)
const AY = 44;
const HEAD_Y = 21; // middle of the head

type Eye = 'open' | 'left' | 'right' | 'shut' | 'wide' | 'x';
type Mouth = 'grin' | 'open' | 'clench' | 'oh';

type Pose = {
   bob: number; // body and head down (+) or up (−)
   head: number; // head alone, down (+)
   lean: number; // head sideways (side view: forward)
   liftL: number; // viewer's-left foot off the ground (side view: the near foot)
   liftR: number; // viewer's-right foot (side view: the far foot)
   stride: number; // side view: near foot forward (+) / back (−); the far foot takes the opposite
   swing: number; // arms: −1, 0, 1
   eye: Eye;
   mouth: Mouth;
   tie: number; // tie tip sideways
   tails: number; // jacket hem flare 0 or 1
   roll: number; // the contract: 0 held, −1 / 1 waved
   toe: boolean; // tapping foot: toe up
   tail: number; // tail fin swish −1, 0, 1
};

const REST: Pose = {
   bob: 0,
   head: 0,
   lean: 0,
   liftL: 0,
   liftR: 0,
   stride: 0,
   swing: 0,
   eye: 'open',
   mouth: 'grin',
   tie: 0,
   tails: 0,
   roll: 0,
   toe: false,
   tail: 0
};

function part(): Grid {
   return new Grid(W, H);
}

/** One eye, 4 wide and 3 tall, under a heavy slanted brow; x is its outer-top pixel, dir = +1 when the nose is to the right. */
function eyeAt(g: Grid, x: number, y: number, e: Eye, dir: 1 | -1): void {
   const at = (i: number, j: number, c: string) => g.set(x + i * dir, y + j, c);
   if (e === 'x') {
      for (const [i, j] of [
         [0, 0],
         [2, 0],
         [1, 1],
         [0, 2],
         [2, 2]
      ] as const)
         at(i + (dir > 0 ? 0 : 1), j, EYE);
      return;
   }
   if (e === 'shut') {
      for (const [i, j] of [
         [0, 1],
         [1, 2],
         [2, 2],
         [3, 1]
      ] as const)
         at(i, j, BROW);
      return;
   }
   if (e === 'wide') {
      // startled: round white eyes, small pupils, brows flown up
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) at(i, j, C.white);
      at(1, 1, EYE);
      at(2, 1, EYE);
      for (let i = 0; i < 3; i++) at(i, -2, BROW);
      return;
   }
   // white, then the pupil, then the brow cutting the inner top corner
   at(0, 0, C.white);
   at(1, 0, C.white);
   for (let i = 0; i < 4; i++) for (let j = 1; j < 3; j++) at(i, j, C.white);
   const look = e === 'left' ? -1 : e === 'right' ? 1 : 0;
   const p0 = 1 + look * dir;
   for (const [i, j] of [
      [0, 1],
      [1, 1],
      [0, 2],
      [1, 2]
   ] as const)
      at(p0 + i, j, EYE);
   for (const [i, j] of [
      [0, -1],
      [1, -1],
      [2, 0],
      [3, 0],
      [4, 1]
   ] as const)
      at(i, j, BROW);
}

function headDown(p: Pose): Grid {
   const g = part();
   const oy = p.bob + p.head;
   const cx = CX + p.lean;
   fin(g, cx, 8 + oy, [
      [2, 1],
      [1, 2],
      [1, 3],
      [0, 4],
      [-1, 6],
      [-2, 7]
   ]);
   const dome = part();
   lump(dome, cx, HEAD_Y + oy, 10, 8, SKIN, SKIN_D, SKIN_L);
   // white jaw and chin
   dome.ellipse(cx, HEAD_Y + 6 + oy, 8.6, 4.4, BELLY, true);
   dome.ellipse(cx + 1.5, HEAD_Y + 8.4 + oy, 6, 1.4, BELLY_D, true);
   over(g, dome, false);
   const ey = HEAD_Y - 3 + oy;
   eyeAt(g, cx - 7, ey, p.eye, 1);
   eyeAt(g, cx + 6, ey, p.eye, -1);
   // nostrils
   g.set(cx - 2, HEAD_Y + 1 + oy, SKIN_D).set(cx + 1, HEAD_Y + 1 + oy, SKIN_D);
   mouthDown(g, cx, HEAD_Y + 3 + oy, p.mouth);
   return g;
}

function mouthDown(g: Grid, cx: number, y: number, m: Mouth): void {
   if (m === 'grin') {
      // a wide grin, corners turned up, pointed teeth hanging from the top lip
      g.set(cx - 8, y - 1, MOUTH).set(cx + 7, y - 1, MOUTH);
      g.rect(cx - 7, y, 14, 1, MOUTH);
      g.rect(cx - 6, y + 1, 12, 1, MOUTH);
      g.rect(cx - 4, y + 2, 8, 1, MOUTH);
      for (let i = -6; i < 6; i += 2) g.set(cx + i, y + 1, TOOTH);
      return;
   }
   if (m === 'clench') {
      // teeth gritted: a white band with gaps
      g.rect(cx - 7, y, 14, 1, MOUTH);
      g.rect(cx - 6, y + 1, 12, 2, TOOTH);
      for (let i = -5; i < 6; i += 2) g.rect(cx + i, y + 1, 1, 2, BELLY_D);
      g.rect(cx - 6, y + 3, 12, 1, MOUTH);
      return;
   }
   if (m === 'open') {
      // jaws wide: teeth top and bottom, tongue
      g.rect(cx - 7, y - 1, 14, 5, MOUTH);
      g.rect(cx - 6, y + 4, 12, 1, MOUTH);
      for (let i = -7; i < 7; i += 2) g.set(cx + i, y, TOOTH);
      for (let i = -5; i < 6; i += 2) g.set(cx + i, y + 4, TOOTH);
      g.rect(cx - 3, y + 2, 6, 2, C.tongue);
      return;
   }
   // a small round "oh"
   g.rect(cx - 2, y, 4, 3, MOUTH);
   g.rect(cx - 1, y + 2, 2, 1, C.tongue);
}

/** The jacket, front or back. */
function jacket(p: Pose, back: boolean): Grid {
   const g = part();
   const cx = CX;
   const oy = p.bob;
   for (let j = 0; j < 9; j++) {
      const y = 29 + j + oy;
      const half = j < 1 ? 6 : j < 7 ? 7 : 7 + p.tails;
      g.rect(cx - half, y, half * 2, 1, SUIT);
      g.rect(cx + half - 2, y, 2, 1, SUIT_D);
   }
   g.rect(cx - 6, 29 + oy, 3, 1, SUIT_L)
      .set(cx - 7, 30 + oy, SUIT_L)
      .set(cx - 7, 31 + oy, SUIT_L);
   if (back) {
      // shirt collar, a seam down the back, the vent
      g.rect(cx - 3, 29 + oy, 6, 1, SHIRT);
      g.rect(cx, 31 + oy, 1, 7, SUIT_D);
      g.set(cx - 1, 37 + oy, SUIT_D);
      return g;
   }
   // shirt, lapels, tie
   for (let j = 0; j < 5; j++) {
      const y = 29 + j + oy;
      const half = 3 - Math.ceil(j / 2);
      if (half > 0) g.rect(cx - half, y, half * 2, 1, SHIRT);
      g.set(cx - half - 1, y, SUIT_D).set(cx + half, y, SUIT_D);
   }
   g.rect(cx - 1, 29 + oy, 2, 4, TIE);
   g.set(cx, 30 + oy, TIE_D).set(cx, 32 + oy, TIE_D);
   g.set(cx - 1 + p.tie, 33 + oy, TIE).set(cx + p.tie, 33 + oy, TIE_D);
   g.set(cx - 1 + p.tie, 34 + oy, TIE);
   // pocket square, button, the split of the hem
   g.rect(cx + 3, 32 + oy, 2, 1, SHIRT);
   g.set(cx - 1, 36 + oy, SUIT_D);
   g.set(cx, 37 + oy, SUIT_D);
   return g;
}

function legsDown(p: Pose): Grid {
   const g = part();
   const leg = (x: number, lift: number, toe: boolean, outer: number) => {
      const top = 36 + p.bob;
      const foot = FLOOR - 2 - lift;
      g.rect(x, top, 4, foot - top, SUIT);
      g.rect(x + 3, top, 1, foot - top, SUIT_D);
      const sx = x + Math.min(0, outer);
      if (toe) {
         g.rect(sx, foot - 1, 5, 2, SHOE).rect(sx + 1, foot - 1, 2, 1, SHOE_L);
         g.rect(sx + 1, foot + 1, 3, 1, SHOE_D);
      } else {
         g.rect(sx, foot, 5, 2, SHOE).rect(sx + 1, foot, 2, 1, SHOE_L);
      }
   };
   leg(CX - 5, p.liftL, false, -1);
   leg(CX + 1, p.liftR, p.toe, 1);
   return g;
}

/** A hanging sleeve with a grey hand. */
function sleeve(g: Grid, x: number, y: number, len: number, dark: boolean): void {
   g.rect(x, y, 3, len, SUIT);
   g.rect(x + (dark ? 2 : 0), y, 1, len, dark ? SUIT_D : SUIT_L);
   g.rect(x, y + len, 3, 2, SKIN);
   g.set(x + 2, y + len + 1, SKIN_D);
}

/** The arms as seen from the front (the back view mirrors them). */
function armsDown(p: Pose): Grid {
   const g = part();
   const oy = p.bob;
   // his left arm (viewer's right) hangs and swings
   sleeve(g, CX + 7, 30 + oy, 4 + p.swing, true);
   // his right arm (viewer's left) holds the contract upright beside his cheek
   const hy = 33 + oy - p.swing;
   g.rect(CX - 10, 30 + oy, 3, hy - 30 - oy, SUIT);
   g.rect(CX - 10, 30 + oy, 1, hy - 30 - oy, SUIT_L);
   contract(g, CX - 12, hy + 2, CX - 12 - p.roll, hy - 8);
   g.rect(CX - 13, hy - 1, 4, 3, SKIN);
   g.rect(CX - 13, hy + 1, 4, 1, SKIN_D);
   g.set(CX - 13, hy - 1, SKIN_L);
   return g;
}

function tailDown(p: Pose): Grid {
   const g = part();
   const y = 38 + p.bob;
   g.rect(CX + 5, y - 1, 6, 1, SKIN).rect(CX + 5, y, 6, 1, SKIN_D);
   tailFin(g, CX + 11, y, 1, p.tail);
   return g;
}

function drawDown(p: Pose): Grid {
   const g = part();
   over(g, tailDown(p), false);
   over(g, legsDown(p));
   over(g, jacket(p, false));
   over(g, armsDown(p));
   over(g, headDown(p));
   return g;
}

// ── back view ──
function headUp(p: Pose): Grid {
   const g = part();
   const oy = p.bob + p.head;
   const cx = CX + p.lean;
   lump(g, cx, HEAD_Y + oy, 10, 8, SKIN, SKIN_D, SKIN_L);
   g.ellipse(cx + 1, HEAD_Y + 7 + oy, 7, 1.6, SKIN_D, true);
   // gills low on both sides
   g.rect(cx - 8, HEAD_Y + 1 + oy, 1, 3, SKIN_D).rect(cx - 6, HEAD_Y + 2 + oy, 1, 3, SKIN_D);
   g.rect(cx + 7, HEAD_Y + 1 + oy, 1, 3, SKIN_D).rect(cx + 5, HEAD_Y + 2 + oy, 1, 3, SKIN_D);
   // the fin seen from behind: a blade down the middle of the head
   const f = part();
   fin(f, cx, 8 + oy, [
      [0, 1],
      [-1, 2],
      [-1, 2],
      [-1, 3],
      [-2, 4],
      [-2, 4],
      [-2, 4],
      [-2, 5],
      [-3, 6],
      [-3, 6],
      [-2, 5],
      [-1, 3]
   ]);
   over(g, f, 0.72);
   return g;
}

function drawUp(p: Pose): Grid {
   const g = part();
   over(g, legsDown(p), false);
   over(g, jacket(p, true));
   // arms as in the front view, mirrored: from behind, the contract is on the viewer's right
   const arms = part();
   arms.blit(armsDown(p), 0, 0, true);
   over(g, arms);
   // the tail comes out of the middle of his back and sweeps to the viewer's left
   const t = part();
   const ty = 36 + p.bob;
   t.rect(CX - 11, ty - 1, 10, 1, SKIN).rect(CX - 11, ty, 10, 1, SKIN_D);
   t.set(CX - 1, ty - 1, SKIN_D);
   tailFin(t, CX - 12, ty, -1, p.tail);
   over(g, t);
   over(g, headUp(p));
   return g;
}

// ── side view (looks right) ──
function headSide(p: Pose): Grid {
   const g = part();
   const oy = p.bob + p.head;
   const cx = CX + p.lean;
   // fin on the back of the head, swept back
   fin(g, cx - 9, 8 + oy, [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 3],
      [1, 4],
      [2, 5],
      [2, 6],
      [3, 7]
   ]);
   const h = part();
   const y = HEAD_Y + oy;
   // skull, a long snout that overhangs the mouth, a shorter lower jaw
   h.ellipse(cx - 1, y, 8.6, 7.8, SKIN_D);
   h.poly(
      [
         [cx + 1, y - 7.6],
         [cx + 8, y - 4],
         [cx + 12, y - 0.4],
         [cx + 12, y + 1.4],
         [cx + 9, y + 3],
         [cx + 2, y + 4]
      ],
      SKIN_D
   );
   h.ellipse(cx + 2.5, y + 4.6, 7.2, 3.6, SKIN_D);
   // base tone, pulled up and left so the dark stays under the chin and at the back
   h.ellipse(cx - 1.8, y - 0.8, 8.4, 7.6, SKIN, true);
   h.poly(
      [
         [cx + 1, y - 8],
         [cx + 8, y - 4.4],
         [cx + 11.4, y - 1],
         [cx + 11.4, y + 1],
         [cx + 9, y + 2.4],
         [cx + 2, y + 4]
      ],
      SKIN
   );
   h.ellipse(cx - 3, y - 5, 4.4, 1.3, SKIN_L, true);
   h.rect(cx + 6, y - 3, 3, 1, SKIN_L);
   // white throat and jaw
   h.ellipse(cx + 2, y + 6.2, 8.4, 3.4, BELLY, true);
   h.ellipse(cx + 2.5, y + 8, 6, 1.2, BELLY_D, true);
   over(g, h, false);
   // gills
   g.rect(cx - 7, y, 1, 3, SKIN_D).rect(cx - 5, y + 1, 1, 3, SKIN_D);
   eyeSide(g, cx + 3, y - 3, p.eye);
   g.set(cx + 10, y - 1, SKIN_D); // nostril
   mouthSide(g, cx, y + 3, p.mouth);
   return g;
}

function eyeSide(g: Grid, x: number, y: number, e: Eye): void {
   if (e === 'x') {
      g.set(x, y, EYE)
         .set(x + 2, y, EYE)
         .set(x + 1, y + 1, EYE)
         .set(x, y + 2, EYE)
         .set(x + 2, y + 2, EYE);
      return;
   }
   if (e === 'shut') {
      g.set(x, y + 1, BROW)
         .set(x + 1, y + 2, BROW)
         .set(x + 2, y + 2, BROW)
         .set(x + 3, y + 1, BROW);
      return;
   }
   if (e === 'wide') {
      g.rect(x, y, 4, 3, C.white);
      g.set(x + 2, y + 1, EYE);
      g.rect(x, y - 2, 3, 1, BROW);
      return;
   }
   g.rect(x, y + 1, 4, 2, C.white);
   g.rect(x, y, 2, 1, C.white);
   const px = e === 'left' ? x : e === 'right' ? x + 2 : x + 1;
   g.rect(px, y + 1, 2, 2, EYE);
   g.set(x - 1, y - 1, BROW)
      .set(x, y - 1, BROW)
      .set(x + 1, y - 1, BROW)
      .set(x + 2, y, BROW)
      .set(x + 3, y, BROW)
      .set(x + 4, y + 1, BROW);
}

function mouthSide(g: Grid, cx: number, y: number, m: Mouth): void {
   if (m === 'grin') {
      // set back under the snout, the corner turned up towards the gills
      g.set(cx, y - 2, MOUTH).set(cx + 1, y - 1, MOUTH);
      g.rect(cx + 2, y, 8, 1, MOUTH);
      g.rect(cx + 3, y + 1, 6, 1, MOUTH);
      for (let i = 3; i < 9; i += 2) g.set(cx + i, y + 1, TOOTH);
      return;
   }
   if (m === 'clench') {
      g.rect(cx + 1, y, 9, 1, MOUTH);
      g.rect(cx + 2, y + 1, 7, 2, TOOTH);
      for (let i = 3; i < 9; i += 2) g.rect(cx + i, y + 1, 1, 2, BELLY_D);
      g.rect(cx + 2, y + 3, 7, 1, MOUTH);
      return;
   }
   if (m === 'open') {
      g.rect(cx + 1, y - 1, 9, 5, MOUTH);
      g.rect(cx + 2, y + 4, 7, 1, MOUTH);
      for (let i = 2; i < 10; i += 2) g.set(cx + i, y, TOOTH);
      for (let i = 3; i < 9; i += 2) g.set(cx + i, y + 4, TOOTH);
      g.rect(cx + 2, y + 2, 5, 2, C.tongue);
      return;
   }
   g.rect(cx + 6, y, 3, 3, MOUTH);
}

/** One leg in profile from the hip to a shoe; fx = how far forward the foot is. */
function legSide(g: Grid, hipX: number, hipY: number, fx: number, lift: number, far: boolean, toe: boolean): void {
   const foot = FLOOR - 2 - lift;
   g.line(hipX, hipY, hipX + fx, foot - 1, far ? SUIT_D : SUIT, 4);
   const sx = hipX + fx - 2;
   const sy = toe ? foot - 1 : foot;
   g.rect(sx, sy, 6, 2, far ? SHOE_D : SHOE);
   if (!far) g.rect(sx + 2, sy, 3, 1, SHOE_L);
   if (toe) g.rect(sx, sy + 2, 3, 1, SHOE);
}

function drawSide(p: Pose): Grid {
   const g = part();
   const oy = p.bob;
   const cx = CX + Math.sign(p.lean);
   // tail behind
   const t = part();
   const ty = 37 + oy;
   t.rect(CX - 9, ty - 1, 5, 1, SKIN).rect(CX - 9, ty, 5, 1, SKIN_D);
   tailFin(t, CX - 10, ty, -1, p.tail);
   over(g, t, false);
   // far arm, swinging against the near leg
   const far = part();
   const fhx = CX + 1 - p.swing * 3;
   far.line(CX, 31 + oy, fhx, 35 + oy, SUIT_D, 3);
   far.rect(fhx - 1, 35 + oy, 3, 2, SKIN_D);
   over(g, far, false);
   // legs: the far one first
   const fl = part();
   legSide(fl, CX - 1, 37 + oy, -p.stride, p.liftR, true, false);
   over(g, fl, false);
   const nl = part();
   legSide(nl, CX - 2, 37 + oy, p.stride, p.liftL, false, p.toe);
   over(g, nl);
   // torso
   const b = part();
   for (let j = 0; j < 9; j++) {
      const y = 29 + j + oy;
      const back = j < 7 ? -7 : -7 - p.tails;
      const front = j < 1 ? 3 : 4;
      b.rect(CX + back, y, front - back, 1, SUIT);
      b.rect(CX + back, y, 2, 1, SUIT_D);
   }
   b.set(CX - 6, 29 + oy, null);
   // shirt front, lapel, and the tie flapping ahead of his chest
   b.rect(cx + 1, 29 + oy, 3, 2, SHIRT).rect(cx + 3, 31 + oy, 1, 2, SHIRT);
   b.set(cx, 29 + oy, SUIT_D)
      .set(cx + 1, 31 + oy, SUIT_D)
      .set(cx + 2, 32 + oy, SUIT_D)
      .set(cx + 2, 33 + oy, SUIT_D);
   b.set(cx + 3, 30 + oy, TIE)
      .set(cx + 4, 31 + oy, TIE)
      .set(cx + 4, 32 + oy, TIE);
   b.set(cx + 4 + p.tie, 33 + oy, TIE).set(cx + 4 + p.tie, 34 + oy, TIE_D);
   if (p.tie > 0) b.set(cx + 5, 32 + oy, TIE);
   over(g, b);
   // near arm, holding the contract out in front
   const a = part();
   const hx = CX + 4 + p.swing;
   const hy = 34 + oy;
   contract(a, hx - 2, hy + 1, hx + 7, hy - 2 - p.roll * 2);
   a.line(CX - 2, 31 + oy, hx - 1, hy, SUIT, 3);
   a.set(CX - 4, 30 + oy, SUIT_L).set(CX - 3, 30 + oy, SUIT_L);
   a.rect(hx - 1, hy - 1, 3, 3, SKIN);
   a.rect(hx - 1, hy + 1, 3, 1, SKIN_D);
   a.set(hx - 1, hy - 1, SKIN_L);
   over(g, a);
   over(g, headSide(p));
   return g;
}

function finish(g: Grid): Grid {
   return g.outline(shadeOf);
}

// ── clips: frame → pose ─────────────────────────────────────────────────────────────────────────────

function idlePose(facing: SharkFacing, i: number): Pose {
   // two seconds: he taps his foot, his eyes dart left and right, he blinks, his tail swishes
   const eyes: Eye[] = [
      'open',
      'open',
      'left',
      'left',
      'left',
      'left',
      'open',
      'shut',
      'open',
      'right',
      'right',
      'right',
      'right',
      'open',
      'open',
      'open'
   ];
   return {
      ...REST,
      stride: facing === 'side' ? 1 : 0,
      head: i >= 8 ? 1 : 0,
      toe: i % 4 < 2,
      eye: eyes[i],
      tail: i < 4 ? 0 : i < 8 ? 1 : i < 12 ? 0 : -1,
      roll: i === 12 || i === 13 ? 1 : 0
   };
}

function walkPose(facing: SharkFacing, i: number): Pose {
   const bob = [0, -1, 0, 0, -1, 0][i];
   const base = {
      ...REST,
      bob,
      head: [0, 0, 1, 0, 0, 1][i], // his heavy head sinks a pixel as each foot lands
      tie: [0, 1, 1, 0, -1, -1][i],
      tails: [0, 1, 0, 0, 1, 0][i],
      roll: [0, 1, 0, 0, -1, 0][i],
      tail: [1, 1, 0, -1, -1, 0][i]
   };
   if (facing === 'side') {
      return {
         ...base,
         stride: [3, 1, -2, -3, -1, 2][i],
         liftL: [0, 0, 0, 0, 2, 1][i],
         liftR: [0, 2, 1, 0, 0, 0][i],
         swing: [-1, 0, 1, 1, 0, -1][i],
         tie: [0, 1, 1, 0, 1, 1][i],
         roll: [0, 1, 0, 0, 1, 0][i]
      };
   }
   return { ...base, liftL: [1, 2, 1, 0, 0, 0][i], liftR: [0, 0, 0, 1, 2, 1][i], swing: [1, 1, 0, -1, -1, 0][i] };
}

function snapPose(facing: SharkFacing, i: number): Pose {
   // wind up, lunge with the jaws wide, CHOMP, settle
   const fwd = facing === 'up' ? -1 : 1;
   const steps: Partial<Pose>[] = [
      { head: -1 * fwd, lean: -1, eye: 'wide', mouth: 'clench', swing: -1 },
      { head: fwd, bob: fwd > 0 ? 1 : -1, lean: 2, eye: 'open', mouth: 'open', swing: 1, tails: 1, tie: 1, roll: 1 },
      { head: 2 * fwd, bob: fwd > 0 ? 1 : -1, lean: 3, eye: 'open', mouth: 'open', swing: 1, tails: 1, tie: 1, roll: 1, tail: 1 },
      { head: fwd, lean: 2, eye: 'shut', mouth: 'clench', tie: -1, tail: -1 },
      { eye: 'open', mouth: 'grin' }
   ];
   const p = { ...REST, stride: facing === 'side' ? 1 : 0, ...steps[i] };
   if (facing !== 'side') p.lean = 0;
   return p;
}

const TURN: readonly SharkFacing[] = ['down', 'side', 'up', 'side'];
const POOF_SIZE = [1, 0.92, 0.8, 0.64, 0.46, 0.28];
const POOF_HOP = [2, 4, 5, 5, 4, 2];

/** A smaller copy, nearest pixel, shrunk towards the middle of his body. */
function shrink(src: Grid, k: number, cx: number, cy: number): Grid {
   if (k >= 1) return src;
   const g = new Grid(src.w, src.h);
   for (let j = 0; j < g.h; j++)
      for (let i = 0; i < g.w; i++) {
         const sx = Math.floor(cx + (i + 0.5 - cx) / k);
         const sy = Math.floor(cy + (j + 0.5 - cy) / k);
         const v = src.at(sx, sy);
         if (v) g.px[j * g.w + i] = v;
      }
   return g;
}

function poofGrid(facing: SharkFacing, i: number): Grid {
   // beaten: he spins a quarter turn each frame and shrinks, eyes crossed out
   const start = facing === 'down' ? 0 : facing === 'side' ? 1 : 2;
   const turn = (start + i) % 4;
   const f = TURN[turn];
   const p: Pose = {
      ...REST,
      eye: 'x',
      mouth: 'oh',
      swing: i % 2 ? 1 : -1,
      tails: 1,
      tie: i % 2 ? 1 : -1,
      roll: 1,
      tail: i % 2 ? 1 : -1,
      liftL: i % 2 ? 2 : 0,
      liftR: i % 2 ? 0 : 2
   };
   let g = f === 'down' ? drawDown(p) : f === 'up' ? drawUp(p) : drawSide(p);
   if (turn === 3) g = part().blit(g, 0, 0, true);
   const small = shrink(g, POOF_SIZE[i], CX, 30);
   return part().blit(small, 0, -POOF_HOP[i]);
}

function gridFor(facing: SharkFacing, clip: SharkClip, i: number): Grid {
   if (clip === 'poof') return finish(poofGrid(facing, i));
   const p = clip === 'idle' ? idlePose(facing, i) : clip === 'walk' ? walkPose(facing, i) : snapPose(facing, i);
   return finish(facing === 'down' ? drawDown(p) : facing === 'up' ? drawUp(p) : drawSide(p));
}

/** Frames handed out before, by view, clip and number: looking one up makes nothing new. */
const KEPT: Record<SharkFacing, Partial<Record<SharkClip, (Frame | undefined)[]>>> = { down: {}, up: {}, side: {} };

/** One frame of a clip; the anchor is on the ground between his feet. Frame numbers wrap. */
export function shark(facing: SharkFacing, clip: SharkClip, n: number): Frame {
   const spec = SHARK_CLIPS[clip];
   const k = Number.isFinite(n) ? Math.floor(n) : 0;
   const i = ((k % spec.frames) + spec.frames) % spec.frames;
   const kept = (KEPT[facing][clip] ??= []);
   return (kept[i] ??= frame(`shark/${facing}/${clip}/${i}`, () => gridFor(facing, clip, i), CX, AY));
}

/** The frame to show `seconds` into a clip: looping clips wrap, the others hold their last frame. */
export function sharkAt(facing: SharkFacing, clip: SharkClip, seconds: number): Frame {
   const spec = SHARK_CLIPS[clip];
   const n = Math.floor(Math.max(0, seconds) * spec.fps);
   return shark(facing, clip, spec.loop ? n % spec.frames : Math.min(n, spec.frames - 1));
}

// ── the tug of war: chest-up in the water, looking right, both hands on the rope ────────────────────
export type TugPose = 'pull' | 'strain' | 'yanked' | 'smug' | 'leave';

const TW = 72;
const TH = 58;
const TX = 34; // the middle of him at the waterline
const TY = 57; // the waterline: the first row that is water (the picture ends there, no outline underneath)
/** Where the rope leaves his hands, from the anchor (the waterline centre). The same in every pose. Mirrored: use -x. */
export const SHARK_TUG_HAND: [number, number] = [19, -13];
const TUG_FRAMES: Record<TugPose, number> = { pull: 4, strain: 4, yanked: 3, smug: 4, leave: 4 };

const TUG_KEPT: Record<TugPose, (Frame | undefined)[]> = { pull: [], strain: [], yanked: [], smug: [], leave: [] };

type TugEye = 'mean' | 'tight' | 'wide' | 'lazy';
type TugMouth = 'grin' | 'clench' | 'oh' | 'shut';
type Tug = {
   lean: number; // shoulders ahead (+) of or behind (−) the middle
   low: number; // sunk into the water
   nod: number; // the head alone: down
   jut: number; // the head alone: forward
   eye: TugEye;
   mouth: TugMouth;
   tie: number; // tie tip: swings forward (+)
   flap: number; // how far the tie flies up, 0 to 2
   tail: number; // −1, 0, 1
   sweat: number; // −1 none, else how far the drop has run down
   wave: number | null; // smug: the free hand waves the contract; null = both hands on the rope
};

const tugPart = (): Grid => new Grid(TW, TH);

function tugEye(g: Grid, x: number, y: number, e: TugEye): void {
   const pal = { k: EYE, w: C.white, b: BROW, s: SKIN, d: SKIN_D };
   const art: Record<TugEye, readonly string[]> = {
      mean: ['bbb.....', '.bbbb...', 'wwwbbbb.', 'wwkkkbbb', 'wwkwkw..', '.wkkkw..', '..www...'],
      lazy: ['...bbbb.', '.bbb....', '........', 'dddddd..', 'bbbbbb..', 'wwkkkw..', '.wkkk...'],
      tight: ['........', 'bb......', '.bbb....', '...bbb..', '.bbb....', 'bb......', '........'],
      wide: ['.bbbb...', '........', '.wwww...', 'wwwwww..', 'wwkkww..', 'wwkkww..', '.wwww...']
   };
   art[e].forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] !== '.') g.set(x + i, y + j, pal[row[i] as keyof typeof pal]);
   });
}

function tugMouth(g: Grid, cx: number, y: number, m: TugMouth): void {
   if (m === 'shut') {
      g.rect(cx + 1, y, 13, 1, MOUTH).set(cx, y + 1, MOUTH);
      return;
   }
   if (m === 'oh') {
      g.ellipse(cx + 9, y + 2, 4, 4, MOUTH).ellipse(cx + 9, y + 4, 2.6, 1.6, C.tongue);
      for (let i = 6; i < 12; i += 2) g.set(cx + i, y - 1, TOOTH);
      return;
   }
   if (m === 'clench') {
      // gritted: a white band with gaps, lips drawn back
      g.rect(cx + 1, y - 1, 15, 6, MOUTH)
         .set(cx + 1, y - 1, SKIN)
         .set(cx + 1, y + 4, BELLY)
         .set(cx + 15, y + 4, BELLY);
      g.rect(cx + 2, y, 13, 4, TOOTH);
      for (let i = 4; i < 15; i += 3) g.rect(cx + i, y, 1, 4, BELLY_D);
      g.rect(cx + 2, y + 2, 13, 1, BELLY_D);
      return;
   }
   // a long grin, its corner curling up towards the gills; pointed teeth hang from the top lip
   g.set(cx - 2, y - 3, MOUTH)
      .set(cx - 2, y - 2, MOUTH)
      .set(cx - 1, y - 1, MOUTH);
   for (let j = 0; j < 4; j++) g.rect(cx + j, y + j, 16 - j * 3, 1, MOUTH);
   for (let i = 2; i < 13; i += 3) g.rect(cx + i, y + 1, 2, 1, TOOTH).set(cx + i, y + 2, i < 11 ? TOOTH : MOUTH);
}

function tugHead(p: Tug, cx: number, cy: number): Grid {
   const g = tugPart();
   // the fin, swept back
   const f = tugPart();
   f.poly(
      [
         [cx - 15, cy - 20],
         [cx - 11, cy - 20],
         [cx - 5, cy - 17],
         [cx + 2, cy - 8],
         [cx - 11, cy - 5],
         [cx - 11, cy - 13]
      ],
      SKIN
   );
   f.poly(
      [
         [cx - 15, cy - 20],
         [cx - 12, cy - 18],
         [cx - 9, cy - 13],
         [cx - 9, cy - 5],
         [cx - 12, cy - 5],
         [cx - 11, cy - 13]
      ],
      SKIN_D
   );
   f.line(cx - 12, cy - 20, cx - 6, cy - 18, SKIN_L).line(cx - 5, cy - 17, cx - 2, cy - 13, SKIN_L);
   g.blit(f, 0, 0);
   // skull, the long snout over a shorter jaw
   const h = tugPart();
   const snout = (dx: number, dy: number, c: string): void => {
      h.poly(
         [
            [cx + 1 + dx, cy - 11.6 + dy],
            [cx + 11 + dx, cy - 7 + dy],
            [cx + 18 + dx, cy - 2 + dy],
            [cx + 19 + dx, cy + 1 + dy],
            [cx + 17 + dx, cy + 3.4 + dy],
            [cx + 2 + dx, cy + 6 + dy]
         ],
         c
      );
   };
   h.ellipse(cx - 2, cy, 13, 11.95, SKIN_D);
   snout(0, 0, SKIN_D);
   h.ellipse(cx + 4, cy + 7, 11, 5.4, SKIN_D);
   h.ellipse(cx - 3.2, cy - 1.2, 12.6, 11.4, SKIN, true);
   snout(-1, -0.8, SKIN);
   h.ellipse(cx - 5, cy - 8, 6, 1.8, SKIN_L, true);
   h.rect(cx + 8, cy - 6, 4, 1, SKIN_L);
   // white throat and jaw
   h.ellipse(cx + 3, cy + 9, 12.6, 5.4, BELLY, true);
   h.ellipse(cx + 3.5, cy + 11.6, 9, 1.8, BELLY_D, true);
   g.blit(h, 0, 0);
   for (const [i, j] of [
      [-11, 0],
      [-8, 1],
      [-5, 2]
   ] as const)
      g.rect(cx + i, cy + j, 1, 5, SKIN_D);
   tugEye(g, cx + 1, cy - 7, p.eye);
   g.rect(cx + 14, cy - 2, 2, 1, SKIN_D);
   tugMouth(g, cx, cy + 5, p.mouth);
   if (p.sweat >= 0) {
      const y = cy - 9 + p.sweat;
      g.set(cx - 6, y, C.foam)
         .rect(cx - 7, y + 1, 2, 2, C.waterLight)
         .set(cx - 7, y + 1, C.foam);
   }
   return g;
}

/** A thick sleeve, a white cuff, and a grey fist on the rope. `sag` = how far the elbow hangs below the straight line. */
function tugArm(sx: number, sy: number, x1: number, y1: number, far: boolean, sag = 0): Grid {
   const g = tugPart();
   const x0 = sag ? Math.round((sx + x1) / 2) - 1 : sx;
   const y0 = sag ? Math.round((sy + y1) / 2) + sag : sy;
   if (sag) g.line(sx, sy, x0, y0, SUIT, 7).line(sx - 1, sy - 2, x0, y0 - 2, SUIT_L, 1);
   const n = Math.max(1, Math.hypot(x1 - x0, y1 - y0));
   const ux = (x1 - x0) / n;
   const uy = (y1 - y0) / n;
   g.line(x0, y0, x1 - ux * 4, y1 - uy * 4, far ? SUIT_D : SUIT, 7);
   if (!far) g.line(x0, y0 - 2, x1 - ux * 5, y1 - uy * 5 - 2, SUIT_L, 1);
   const cuff = tugPart();
   cuff.ellipse(x1 - ux * 3.4, y1 - uy * 3.4, 2.6, 3, SHIRT);
   g.blit(cuff, 0, 0);
   g.ellipse(x1, y1, 3.6, 3.4, far ? SKIN_D : SKIN);
   if (!far) {
      g.ellipse(x1 - 1, y1 - 1.6, 1.6, 1, SKIN_L, true);
      // knuckles
      g.rect(x1 + 1, y1 - 1, 2, 1, SKIN_D).rect(x1 + 1, y1 + 1, 2, 1, SKIN_D);
   }
   return g;
}

function tugTorso(nx: number, ny: number): Grid {
   const g = tugPart();
   // a barrel in a jacket: rows from the shoulders down to the water, slanting with the lean
   const rows = TY - ny;
   for (let j = 0; j < rows + 4; j++) {
      const t = j / Math.max(1, rows);
      const mid = nx + (TX - nx) * t;
      const half = j < 1 ? 7 : j < 3 ? 9 : 10.5;
      const x0 = Math.round(mid - half);
      const x1 = Math.round(mid + half);
      const y = ny + j;
      g.rect(x0, y, x1 - x0, 1, SUIT);
      g.rect(x0, y, 1, 1, SUIT_L);
      g.rect(x1 - 3, y, 3, 1, SUIT_D);
      // shirt front in a wedge, turned towards the rope, with lapels
      const w = 7 - Math.floor(j * 0.7);
      if (w > 0) {
         const sx = Math.round(mid + 1);
         g.rect(sx, y, w, 1, SHIRT);
         g.rect(sx - 2, y, 2, 1, SUIT_D);
         g.set(sx + w, y, SUIT_D);
      }
   }
   return g;
}

function tugTie(p: Tug, nx: number, ny: number): Grid {
   const g = tugPart();
   const x = nx + 5;
   g.rect(x - 1, ny, 3, 2, TIE).set(x + 1, ny + 1, TIE_D);
   if (p.flap > 0) {
      // flung out ahead of him
      g.line(x, ny + 3, x + 6, ny + 4 - p.flap * 2, TIE, 3);
      g.line(x + 1, ny + 4, x + 7, ny + 5 - p.flap * 2, TIE_D, 1);
      return g;
   }
   for (let j = 0; j < 8; j++) {
      const dx = Math.round((p.tie * j) / 5);
      const w = j < 5 ? 3 : j < 7 ? 3 - (j - 5) : 1;
      g.rect(x - 1 + dx, ny + 2 + j, w, 1, TIE).set(x - 2 + dx + w, ny + 2 + j, TIE_D);
   }
   return g;
}

function drawTug(p: Tug): Grid {
   const g = tugPart();
   const nx = TX + p.lean;
   const ny = TY - 19 + p.low;
   const [hx, hy] = [TX + SHARK_TUG_HAND[0], TY + SHARK_TUG_HAND[1]];
   // the tip of his tail, out of the water behind him
   const t = tugPart();
   const tx = TX - 23;
   t.poly(
      [
         [tx - 5 - p.tail, TY - 12 + p.low],
         [tx - 2 - p.tail, TY - 12 + p.low],
         [tx + 4, TY - 3],
         [tx + 6, TY + 1],
         [tx - 1, TY + 1],
         [tx - 1, TY - 4]
      ],
      SKIN
   );
   t.line(tx + 3, TY - 3, tx + 5, TY, SKIN_D, 2);
   g.blit(t, 0, 0);
   // far arm behind the chest
   if (p.wave === null) g.blit(tugArm(nx + 5, ny + 5, hx + 3, hy - 1, true), 0, 0);
   else {
      // the free hand, up beside his face, waving the contract
      const a = tugPart();
      const wx = nx - 17;
      const wy = ny - 4 - Math.abs(p.wave);
      contract(a, wx, wy + 3, wx - 2 + p.wave * 2, wy - 13);
      over(a, tugArm(nx - 7, ny + 5, wx, wy, false));
      over(g, a);
   }
   over(g, tugTorso(nx, ny));
   over(g, tugTie(p, nx, ny));
   over(g, tugHead(p, nx + 1 + p.jut, ny - 11 + p.nod));
   over(g, tugArm(p.wave === null ? nx - 5 : nx + 2, ny + 11 - Math.min(2, p.low), hx - 1, hy + 1, false, 3));
   g.rect(0, TY, TW, TH, null);
   g.outline(shadeOf);
   return g.rect(0, TY, TW, TH, null);
}

function tugPose(pose: TugPose, i: number): Tug {
   const base: Tug = { lean: -5, low: 0, nod: 0, jut: 0, eye: 'mean', mouth: 'grin', tie: 0, flap: 0, tail: 0, sweat: -1, wave: null };
   if (pose === 'pull')
      return {
         ...base,
         lean: [-5, -6, -7, -6][i],
         low: [0, 0, 1, 1][i],
         nod: [0, 0, 1, 0][i],
         tie: [1, 2, 3, 2][i],
         tail: [0, 1, 1, 0][i]
      };
   if (pose === 'strain')
      return {
         ...base,
         lean: [-8, -9, -8, -9][i],
         low: [2, 2, 3, 2][i],
         nod: [0, 1, 0, 1][i],
         eye: 'tight',
         mouth: 'clench',
         tie: [3, 4, 3, 4][i],
         tail: [1, -1, 1, -1][i],
         sweat: [0, 2, 4, 6][i]
      };
   if (pose === 'yanked')
      return {
         ...base,
         lean: [1, 4, 3][i],
         low: [1, 4, 5][i],
         nod: [-3, -3, -3][i],
         jut: [2, 4, 3][i],
         eye: 'wide',
         mouth: 'oh',
         flap: [1, 2, 1][i],
         tail: [1, 1, 0][i]
      };
   // it is over: no grin, no contract, he just swims home (mirror him)
   if (pose === 'leave')
      return { ...base, lean: 1, low: [2, 3, 3, 2][i], nod: [0, 0, 1, 1][i], eye: 'lazy', mouth: 'shut', tail: [0, 1, 0, -1][i] };
   return {
      ...base,
      lean: -2,
      low: [0, 0, 1, 1][i],
      nod: [0, -1, 0, 0][i],
      eye: 'lazy',
      mouth: 'grin',
      tie: [0, 1, 0, -1][i],
      tail: [0, 1, 0, -1][i],
      wave: [-1, 0, 1, 0][i]
   };
}

/**
 * One frame of him in the tug of war, looking right (mirror for left). The anchor is the waterline centre: draw the
 * water over everything below it. pull, strain, smug and leave loop; yanked is best held on its last frame. Numbers wrap.
 */
export function sharkTug(pose: TugPose, n: number): Frame {
   const len = TUG_FRAMES[pose];
   const k = Number.isFinite(n) ? Math.floor(n) : 0;
   const i = ((k % len) + len) % len;
   const kept = TUG_KEPT[pose];
   return (kept[i] ??= frame(`shark/tug/${pose}/${i}`, () => drawTug(tugPose(pose, i)), TX, TY));
}
