// Moodeng's rig: every picture of her is put together from a few small parts (head, body, arms, legs, beret,
// bell) that are drawn and shaded on their own little grids and then copied onto one fixed-size picture at
// whole-pixel offsets. A pose is just numbers, so an animation is a list of poses (see moodeng.ts).
// Light comes from the upper left: each material has a base tone, a darker rim low on the right and, on the big
// shapes, a lighter rim high on the left. Lines are a darker shade of what they touch, never black.
import { fromRows, Grid, mix, pack, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';

export type MooView = 'down' | 'up' | 'side';
export type MooBig = 'S' | 'L';
export type MooEyes = 'open' | 'closed' | 'happy' | 'wide' | 'dizzy' | 'sad' | 'tight' | 'strain';

/** One pose. Distances are whole art pixels (the clips in moodeng.ts pick smaller numbers for size S). */
export type MooPose = {
   /** the whole of her up off the ground */
   hop: number;
   /** body and head down while the feet stay put (a step's low point, a crouch); -1 = up on her toes */
   sink: number;
   /** 1 = squashed (wider, shorter body), -1 = stretched */
   squash: number;
   /** body and head sideways; in the side view + is forward */
   bodyX: number;
   /** head against the body: + is right (side view: forward) and up */
   headX: number;
   headY: number;
   /** crown tips this many pixels to the right, side view: forward (-2..2) */
   tilt: number;
   /** -1 looks down, 1 looks up at the sky */
   look: number;
   /** 0 closed smile .. 1 as wide as it goes */
   mouth: number;
   eyes: MooEyes;
   /** which way the dizzy eyes are turned, 0..3 */
   spin: number;
   /**
    * Arms, degrees from hanging. Front and back views swing them out to the side (180 = straight up); the side
    * view swings them forward (+) and back (-). A is the left one as we look (side view: the near one).
    */
   armA: number;
   armB: number;
   /** front and back views: the arm reaches toward us (+) or away (-), drawn as a longer or shorter arm */
   reachA: number;
   reachB: number;
   /** feet: x = forward (side view) or sideways, up = lifted. A is the left one as we look (side view: the near one). */
   legAx: number;
   legAup: number;
   legBx: number;
   legBup: number;
   /** -1 droopy ears, 0, 1 perked (a flick) */
   ear: number;
   /** the bell swings -1..1 */
   bell: number;
   /** the beret lifts off her head this many pixels */
   beret: number;
   /** 1 = cheeks puffed */
   cheek: number;
   /** tail wag -1..1 */
   tail: number;
   /** side view: where her two hands meet, measured from the point between her feet; both arms reach there */
   hands: readonly [number, number] | null;
   /** side view: 1 = lips pressed into a wobbly line (hard work, no teeth); wins over `mouth` */
   grit: number;
   /** 1 = sitting down, feet out in front of her (front and side views) */
   seat: number;
   /** side view: an oar in both hands, from the point between her feet */
   oar: MooOar | null;
};

/** Where her two fists are on an oar: `top` = the upper one, `low` = the one nearer the blade; far = it dips on her far side. */
export type MooOar = { readonly top: readonly [number, number]; readonly low: readonly [number, number]; readonly far: boolean };

export const MOO_REST: MooPose = {
   hop: 0,
   sink: 0,
   squash: 0,
   bodyX: 0,
   headX: 0,
   headY: 0,
   tilt: 0,
   look: 0,
   mouth: 0.25,
   eyes: 'open',
   spin: 0,
   armA: 16,
   armB: 16,
   reachA: 0,
   reachB: 0,
   legAx: 0,
   legAup: 0,
   legBx: 0,
   legBup: 0,
   ear: 0,
   bell: 0,
   beret: 0,
   cheek: 0,
   tail: 0,
   hands: null,
   grit: 0,
   seat: 0,
   oar: null
};

/** The fixed picture size for each size of her, and where the point between her feet is in it. */
export const MOO_BOX: Record<MooBig, { w: number; h: number; ax: number; ay: number }> = {
   S: { w: 48, h: 42, ax: 24, ay: 42 },
   L: { w: 80, h: 70, ax: 40, ay: 70 }
};

// shades that the shared palette does not have
const M = {
   muzzleLight: mix(C.muzzle, C.white, 0.28),
   far: mix(C.hippoDark, C.hippo, 0.2),
   farDark: mix(C.hippoDark, C.ink, 0.28),
   brow: mix(C.hippoDark, C.ink, 0.35),
   thread: C.strawDark,
   blushSoft: mix(C.blush, C.hippo, 0.5)
};

type Part = { g: Grid; ox: number; oy: number };
const part = (w: number, h: number, ox: number, oy: number): Part => ({ g: new Grid(w, h), ox, oy });

/** Recolour the pixels of one colour that sit on the rim facing (dx, dy), `depth` pixels deep. */
function rim(g: Grid, from: string, to: string, dx: number, dy: number, depth = 1): void {
   const a = pack(from);
   const b = pack(to);
   const hit: number[] = [];
   for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) {
         if (g.px[y * g.w + x] !== a) continue;
         for (let k = 1; k <= depth; k++)
            if (!g.has(x + dx * k, y + dy * k)) {
               hit.push(y * g.w + x);
               break;
            }
      }
   for (const k of hit) g.px[k] = b;
}

/** Base tone with a dark rim low on the right and (if given) a light rim high on the left. */
function shade(g: Grid, base: string, dark: string, light: string | null, deep = 1): void {
   rim(g, base, dark, 1, 1, deep);
   if (light) rim(g, base, light, -1, -1, 1);
}

/** Copy a part onto the picture; where its edge lands on something already drawn, leave a soft dark line. */
function stamp(dst: Grid, src: Grid, dx: number, dy: number, edge = true, keep = 0.5): void {
   if (edge)
      for (let j = -1; j <= src.h; j++)
         for (let i = -1; i <= src.w; i++) {
            if (src.has(i, j)) continue;
            const near = src.at(i - 1, j) || src.at(i + 1, j) || src.at(i, j - 1) || src.at(i, j + 1);
            if (!near) continue;
            const x = dx + i;
            const y = dy + j;
            if (dst.has(x, y)) dst.px[y * dst.w + x] = shadeOf(near, keep);
         }
   dst.blit(src, dx, dy);
}
const place = (dst: Grid, p: Part, x: number, y: number, edge = true, keep = 0.5): void =>
   stamp(dst, p.g, Math.round(x) - p.ox, Math.round(y) - p.oy, edge, keep);

/** Copy src onto dst only where dst already has something (a patch that must stay inside a shape). */
function inside(dst: Grid, src: Grid): void {
   for (let i = 0; i < src.px.length; i++) if (src.px[i] && dst.px[i]) dst.px[i] = src.px[i];
}

const rad = (deg: number): number => (deg * Math.PI) / 180;
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const whole = (v: number, a: number, b: number): number => clamp(Math.round(v), a, b);

/** A filled ellipse turned by `deg` (clockwise on screen). */
function tilted(g: Grid, cx: number, cy: number, rx: number, ry: number, deg: number, c: string): void {
   const co = Math.cos(rad(deg));
   const si = Math.sin(rad(deg));
   const R = Math.ceil(Math.max(rx, ry)) + 1;
   for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++)
      for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
         const dx = x + 0.5 - cx;
         const dy = y + 0.5 - cy;
         const u = dx * co + dy * si;
         const v = -dx * si + dy * co;
         if ((u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1) g.set(x, y, c);
      }
}

// ───────────────────────── eyes ─────────────────────────

const FACE = { k: C.eye, w: C.white, b: M.brow };
const mirrorRows = (rows: string[]): string[] => rows.map((r) => r.split('').reverse().join(''));
const turnRows = (rows: string[]): string[] =>
   rows[0].split('').map((_, x) =>
      rows
         .map((r) => r[x])
         .reverse()
         .join('')
   );
const SPIRAL = ['.kkk.', 'kwwwk', 'kwkwk', 'kwkk.', '.k...'];

/** One eye, written for the left one as we look; the right one is its mirror. Rows end on the eye's bottom line. */
function eyeRows(big: boolean, eyes: MooEyes, spin: number): string[] {
   if (big)
      switch (eyes) {
         case 'open':
            return ['.kk.', 'kwkk', 'kkkk', '.kk.'];
         case 'wide':
            return ['.kk.', 'kwwk', 'kwkk', 'kkkk', '.kk.'];
         case 'closed':
            return ['kkkk', '....'];
         case 'happy':
            return ['.kk.', 'k..k', '....'];
         case 'tight':
            return ['kk..', '..kk', 'kk..'];
         case 'sad':
            return ['..bb', 'bb..', '.kk.', 'kkwk', '.kk.'];
         case 'strain':
            return ['..bb', 'bb..', '....', 'kk..', '..kk', 'kk..'];
         case 'dizzy': {
            let r = SPIRAL;
            for (let i = 0; i < ((spin % 4) + 4) % 4; i++) r = turnRows(r);
            return r;
         }
      }
   switch (eyes) {
      case 'open':
      case 'wide':
         return ['wk', 'kk', 'kk'];
      case 'closed':
         return ['kk', '..'];
      case 'happy':
         return ['.k.', 'k.k', '...'];
      case 'tight':
         return ['k.', '.k', 'k.'];
      case 'sad':
         return ['.b', 'wk', 'kk'];
      case 'strain':
         return ['.b', 'k.', '.k', 'k.'];
      case 'dizzy':
         return ((spin % 2) + 2) % 2 === 0 ? ['k.k', '.k.', 'k.k'] : ['.k.', 'kkk', '.k.'];
   }
}

/** Put an eye with its bottom centre at (x, y). `right` mirrors it; `trim` drops columns on the far side (the far eye in the side view). */
function eye(g: Grid, big: boolean, p: MooPose, x: number, y: number, right: boolean, trim = 0): void {
   let rows = eyeRows(big, p.eyes, p.spin);
   // the eyes stay as they are for a mirrored pair, except the ones with a direction
   if (right && (p.eyes === 'tight' || p.eyes === 'sad' || p.eyes === 'strain')) rows = mirrorRows(rows);
   if (trim) rows = rows.map((r) => r.slice(0, Math.max(1, r.length - trim)));
   const e = fromRows(rows, FACE);
   g.blit(e, Math.round(x - e.w / 2), y - e.h + 1);
}

/** A round pink cheek with softened corners; (x, y) is its top left. */
function cheek(g: Grid, big: boolean, x: number, y: number, right: boolean): void {
   const pal = { b: C.blush, s: M.blushSoft };
   const rows = big ? ['sbbbs', 'bbbbb', 'sbbbs'] : ['sbs', 'sbs'];
   const e = fromRows(right ? mirrorRows(rows) : rows, pal);
   for (let j = 0; j < e.h; j++)
      for (let i = 0; i < e.w; i++) if (e.has(i, j) && g.has(x + i, y + j)) g.px[(y + j) * g.w + x + i] = e.at(i, j);
}

// ───────────────────────── beret and bell ─────────────────────────

/**
 * The flat straw beret, tilted so its right side (as we look) sits higher. `top` = we see more of its top
 * (from behind, or when she looks down). `flip` mirrors the tilt. The pivot is the middle of its bottom edge.
 */
function beretPart(big: boolean, top: boolean, flip: boolean): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const p = part(k(32, 20), k(18, 11), k(16, 10), k(14, 8));
   const g = p.g;
   const rx = k(11.5, 6.6);
   const ry = k(3.6, 2.1) + (top ? k(1.4, 0.7) : 0);
   const cy = p.oy - ry - 0.5;
   tilted(g, p.ox, cy, rx, ry, (flip ? 1 : -1) * k(7, 8), C.straw);
   const b = g.bounds();
   // the little stalk on top
   if (b) g.rect(p.ox + (flip ? -2 : 1), b.y - 1, 2, 1, C.straw);
   rim(g, C.straw, C.strawDark, 0, 1, 1);
   rim(g, C.straw, C.strawDark, 1, 1, 1);
   rim(g, C.straw, C.strawLight, -1, -1, big ? 2 : 1);
   rim(g, C.straw, C.strawLight, 0, -1, 1);
   if (big) {
      // two or three short woven dashes, only on the middle tone
      const dash = (x: number, y: number, n: number): void => {
         for (let i = 0; i < n; i++)
            if (g.at(p.ox + x + i, Math.round(cy) + y) === pack(C.straw)) g.set(p.ox + x + i, Math.round(cy) + y, C.strawDark);
      };
      dash(-5, 0, 2);
      dash(3, -1, 2);
      if (top) dash(-1, 2, 2);
   }
   return p;
}

/** The gold bell; the pivot is the top middle, where its thread ends. */
function bellPart(big: boolean): Part {
   if (big) return { g: fromRows(['.gg.', 'lggd', 'ggkd', '.dd.'], { g: C.gold, l: C.goldLight, d: C.goldDark, k: C.ink }), ox: 2, oy: 0 };
   return { g: fromRows(['lg', 'gd'], { g: C.gold, l: C.goldLight, d: C.goldDark }), ox: 1, oy: 0 };
}

/** An ear; `right` mirrors it. The pivot is its middle. */
function earPart(big: boolean, pinkIn: boolean, right: boolean, tone = C.hippo as string, toneDark = C.hippoDark as string): Part {
   const pal = { g: tone, d: toneDark, p: pinkIn ? C.pink : tone, q: pinkIn ? C.pinkDark : toneDark };
   const rows = big ? ['..ggg..', '.ggggg.', 'ggppggd', 'ggpqggd', 'gggqgdd', '.ggggd.', '..ddd..'] : ['.gg.', 'gpgd', 'ggqd', '.dd.'];
   const g = fromRows(right ? mirrorRows(rows) : rows, pal);
   return { g, ox: big ? 3 : 2, oy: big ? 3 : 2 };
}

// ───────────────────────── head, front and back ─────────────────────────

function headFront(big: boolean, p: MooPose, back: boolean): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const H = part(k(56, 34), k(48, 30), k(28, 17), k(42, 26));
   const g = H.g;
   const cx = H.ox;
   const by = H.oy;
   const tilt = whole(p.tilt, -2, 2);
   const tx = big ? tilt : Math.sign(tilt) * Math.ceil(Math.abs(tilt) / 2);
   const look = whole(p.look, -1, 1);
   const open = clamp(p.mouth, -1, 1);
   const jaw = back ? 0 : Math.round(Math.max(0, open) * k(3, 2));
   const puff = p.cheek > 0 ? 1 : 0;
   const ear = whole(p.ear, -1, 1);
   const drop = (side: number): number => (Math.abs(tilt) >= 2 && Math.sign(tilt) === side ? 1 : 0);

   // ears first, so the skull overlaps them
   const earDx = k(13, 8) + (ear < 0 ? 1 : 0);
   const earY = by - k(21, 12) - (ear > 0 ? 1 : 0) + (ear < 0 ? k(4, 2) : 0) + (look > 0 ? k(2, 1) : 0);
   place(g, earPart(big, !back, false), cx - earDx + tx, earY + drop(-1), false);
   place(g, earPart(big, !back, true), cx + earDx - 1 + tx, earY + drop(1), false);

   // skull: a wide cheek ball under a slightly narrower crown
   const S = new Grid(g.w, g.h);
   S.ellipse(cx, by - k(8.5, 5) + jaw / 2, k(15, 9) + puff, k(8.5, 5) + jaw / 2, C.hippo);
   S.ellipse(cx + tx, by - k(13, 7.5), k(13, 8), k(10, 5.5), C.hippo);
   shade(S, C.hippo, C.hippoDark, C.hippoLight, big ? 2 : 1);
   stamp(g, S, 0, 0, true, 0.6);

   if (!back) {
      const fy = by - (look > 0 ? k(2, 1) : 0) + (look < 0 ? 1 : 0);
      // muzzle
      const Mz = new Grid(g.w, g.h);
      Mz.ellipse(cx, fy - k(7.5, 4.5) + jaw / 2, k(11, 6.5) + puff, k(6, 3.5) + jaw / 2, C.muzzle);
      rim(Mz, C.muzzle, M.muzzleLight, -1, -1, 1);
      rim(Mz, C.muzzle, M.muzzleLight, 0, -1, 1);
      inside(g, Mz);
      // blush
      const bx = k(14, 8) + puff;
      const blY = Math.round(fy - k(9, 5));
      cheek(g, big, cx - bx, blY, false);
      cheek(g, big, cx + bx - k(5, 3), blY, true);
      // nostrils
      const nY = Math.round(fy - k(12, 7));
      if (big) {
         g.rect(cx - 4, nY, 1, 2, C.hippoDark);
         g.rect(cx + 3, nY, 1, 2, C.hippoDark);
      } else {
         g.set(cx - 3, nY, C.hippoDark);
         g.set(cx + 2, nY, C.hippoDark);
      }
      mouthFront(g, big, cx, Math.round(fy - k(5, 3)), open);
      // eyes
      const ex = k(9, 5);
      const eY = Math.round(fy - k(13, 7)) + (look < 0 ? 1 : 0);
      const edx = Math.sign(tilt) * Math.ceil(Math.abs(tilt) / 2);
      eye(g, big, p, cx - ex + edx, eY + drop(-1), false);
      eye(g, big, p, cx + ex + edx, eY + drop(1), true);
   }

   // beret, then the bell hanging from the ear on her right (our left from the front, our right from behind)
   const top = back || look < 0;
   const beretY = by - k(19, 11) + (back ? k(3, 1) : 0) - Math.round(p.beret) - (look > 0 ? k(2, 1) : 0) + (look < 0 ? 1 : 0);
   place(g, beretPart(big, top, back), cx + tx + (back ? -1 : 1), beretY, true, 0.55);

   const side = back ? 1 : -1;
   const swing = whole(p.bell, -1, 1);
   const hookX = cx + side * (earDx + k(2, 1)) + tx + (side < 0 ? 0 : -1);
   const hookY = earY + k(4, 2) + drop(side);
   if (big) g.set(hookX, hookY, M.thread);
   place(g, bellPart(big), hookX + swing + (side < 0 ? 0 : 1), hookY + (big ? 1 : 0), true, 0.5);
   return H;
}

function mouthFront(g: Grid, big: boolean, cx: number, y: number, open: number): void {
   if (open < 0) {
      // a little frown: corners down
      if (big) {
         g.rect(cx - 2, y - 1, 4, 1, C.mouth);
         g.set(cx - 3, y, C.mouth);
         g.set(cx + 2, y, C.mouth);
      } else {
         g.rect(cx - 1, y - 1, 2, 1, C.mouth);
         g.set(cx - 2, y, C.mouth);
         g.set(cx + 1, y, C.mouth);
      }
      return;
   }
   if (open < 0.12) {
      // closed smile: corners up
      if (big) {
         g.rect(cx - 3, y, 6, 1, C.mouth);
         g.set(cx - 4, y - 1, C.mouth);
         g.set(cx + 3, y - 1, C.mouth);
      } else {
         g.rect(cx - 1, y, 2, 1, C.mouth);
         g.set(cx - 2, y - 1, C.mouth);
         g.set(cx + 1, y - 1, C.mouth);
      }
      return;
   }
   if (open < 0.4) {
      // small open smile with a bit of tongue
      if (big) {
         g.rect(cx - 4, y - 1, 8, 1, C.mouth);
         g.rect(cx - 3, y, 6, 1, C.mouth);
         g.rect(cx - 2, y + 1, 4, 1, C.mouth);
         g.rect(cx - 2, y, 4, 1, C.tongue);
      } else {
         g.rect(cx - 2, y - 1, 4, 1, C.mouth);
         g.rect(cx - 1, y, 2, 1, C.tongue);
      }
      return;
   }
   const rx = big ? 4 + Math.round(open * 4) : 2 + Math.round(open * 2);
   const ry = big ? 2 + open * 4.5 : 1 + open * 2.5;
   const my = y + (big ? 1 : 0.5);
   g.ellipse(cx, my, rx, ry, C.mouth);
   g.ellipse(cx, my + ry * 0.55, rx * 0.72, ry * 0.5, C.tongue);
   if (big && open > 0.7) g.ellipse(cx - 1, my + ry * 0.45, rx * 0.3, ry * 0.2, C.pink);
}

// ───────────────────────── body, arms and legs, front and back ─────────────────────────

function bodyFront(big: boolean, p: MooPose, back: boolean): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const B = part(k(40, 24), k(32, 20), k(20, 12), k(28, 17));
   const g = B.g;
   const cx = B.ox;
   const by = B.oy;
   const sq = whole(p.squash, -1, 1);
   const rx = k(12, 7) + sq * (big ? 1 : 0.5);
   const ry = k(11, 6) - sq;
   const cy = by - ry;
   g.ellipse(cx, cy, rx, ry, C.hippo);
   shade(g, C.hippo, C.hippoDark, C.hippoLight, big ? 2 : 1);

   if (!back) {
      const Bl = new Grid(g.w, g.h);
      Bl.ellipse(cx, by - k(7, 4), k(8.5, 5), k(7, 4), C.pink);
      rim(Bl, C.pink, C.pinkDark, 1, 1, 1);
      inside(g, Bl);
   }

   // the vest: the top of the body, open in an arch at the front
   const V = new Grid(g.w, g.h);
   V.ellipse(cx, cy, rx, ry, C.cream);
   const hem = by - k(5, 3);
   V.rect(0, hem, V.w, V.h, null);
   if (!back) V.ellipse(cx, hem + 1, k(6, 3.2), k(8.4, 4.6), null);
   rim(V, C.cream, C.creamDark, 1, 1, 1);
   rim(V, C.cream, C.creamDark, 0, 1, 1);
   if (back) for (let y = 0; y < V.h; y++) if (V.at(cx, y) === pack(C.cream) && y % 2 === 0) V.set(cx, y, C.creamDark);
   inside(g, V);
   if (!back) {
      // gold buttons where the two halves meet
      const bY = by - 2 * ry + k(4, 2);
      if (big) {
         g.rect(cx - 1, bY, 2, 2, C.gold);
         g.set(cx - 1, bY, C.goldLight);
         g.rect(cx - 1, bY + 3, 2, 2, C.gold);
         g.set(cx - 1, bY + 3, C.goldLight);
      } else {
         g.set(cx - 1, bY, C.gold);
         g.set(cx - 1, bY + 2, C.gold);
      }
   } else {
      // tail
      const tx = cx + whole(p.tail, -1, 1);
      if (big) {
         const T = new Grid(g.w, g.h);
         T.ellipse(tx, hem + 3, 2, 2, C.hippo);
         rim(T, C.hippo, C.hippoDark, 1, 1, 1);
         stamp(g, T, 0, 0, true, 0.6);
      } else g.rect(tx - 1, hem + 1, 2, 2, C.hippoDark);
   }
   return B;
}

/** An arm as a fat line from the shoulder (the part's pivot). `side` -1 = our left, 1 = our right. */
function armFront(big: boolean, deg: number, reach: number, side: number, pads: boolean): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const swing = clamp(reach, -1, 1);
   const len = k(8, 4) + swing + (deg > 95 ? k(2, 1) : 0);
   const R = k(16, 10);
   const A = part(R * 2, R * 2, R, R);
   const g = A.g;
   const out = Math.sin(rad(deg)) * len;
   const down = Math.cos(rad(deg)) * len;
   // hanging arms are soft: the elbow pokes out and the paw comes to rest on her tummy (from behind: at her side)
   const rest = clamp((44 - deg) / 18, 0, 1);
   const blend = (from: number, to: number): number => from + (to - from) * rest;
   const hx = Math.round(blend(out, pads ? -k(3, 1) : -k(1, 0))) * side;
   const hy = Math.round(blend(down, pads ? k(6, 3) : k(8, 4)) + swing * rest);
   const ex = blend(out / 2, k(1.8, 0.8)) * side;
   const ey = blend(down / 2, k(3.6, 2));
   g.line(A.ox, A.oy, A.ox + ex, A.oy + ey, C.hippo, k(5, 3.2));
   g.line(A.ox + ex, A.oy + ey, A.ox + hx, A.oy + hy, C.hippo, k(5, 3.2));
   g.ellipse(A.ox + hx, A.oy + hy, k(2.9, 1.7), k(2.9, 1.7), C.hippo);
   shade(g, C.hippo, C.hippoDark, null);
   if (pads && deg > 95) {
      // pink paw pads show when her hands are up
      if (big) g.ellipse(A.ox + hx, A.oy + hy - 0.5, 1.5, 1.5, C.pink, true);
      else g.set(A.ox + hx - (side < 0 ? 1 : 0), A.oy + hy - 1, C.pink);
   }
   return A;
}

/** A leg seen from the front or back; the pivot is the bottom left of the foot. */
function legFront(big: boolean, back: boolean, sole: boolean, right: boolean): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const w = k(7, 4);
   const h = k(8, 5);
   const Lg = part(w, h, 0, h);
   const g = Lg.g;
   g.rect(0, 0, w, h, C.hippo);
   g.set(0, h - 1, null);
   g.set(w - 1, h - 1, null);
   g.rect(right ? w - 1 : 0, 0, 1, h - 1, right ? C.hippoDark : C.hippoLight);
   if (!right) g.rect(w - 1, 0, 1, h - 1, C.hippoDark);
   if (back) {
      // from behind, a lifted foot shows its pink sole
      if (sole && big) {
         g.rect(1, h - 5, w - 2, 4, C.pink);
         g.set(1, h - 5, C.hippo);
         g.set(w - 2, h - 5, C.hippo);
         g.rect(2, h - 2, w - 4, 1, C.pinkDark);
      } else if (sole) g.rect(1, h - 3, w - 2, 2, C.pink);
   } else if (big) {
      g.set(1, h - 2, C.pink);
      g.set(3, h - 2, C.pink);
      g.set(5, h - 2, C.pink);
   } else g.rect(1, h - 1, 2, 1, C.pink);
   return Lg;
}

/** A foot held out toward us as she sits: the round pink sole. The pivot is its bottom middle. */
function soleFront(big: boolean): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const P = part(k(12, 8), k(12, 8), k(6, 4), k(11, 7));
   const { g } = P;
   g.ellipse(P.ox, P.oy - k(4.5, 2.5), k(4.6, 2.6), k(4.6, 2.6), C.hippo);
   shade(g, C.hippo, C.hippoDark, C.hippoLight);
   g.ellipse(P.ox, P.oy - k(3.8, 2), k(2.8, 1.5), k(2.6, 1.5), C.pink, true);
   if (big) g.rect(P.ox - 1, P.oy - 2, 3, 1, C.pinkDark);
   return P;
}

function drawFront(big: boolean, p: MooPose, back: boolean): Grid {
   const k = (l: number, s: number): number => (big ? l : s);
   const box = MOO_BOX[big ? 'L' : 'S'];
   const g = new Grid(box.w, box.h);
   const ox = box.ax;
   const gy = box.h - 1; // the outline's bottom row; feet stand on the row above
   const hop = Math.round(p.hop);
   const sink = Math.round(p.sink);
   const sq = whole(p.squash, -1, 1);
   const bx = ox + Math.round(p.bodyX);
   const seat = p.seat > 0 && !back;
   const bodyBottom = seat ? gy - hop : gy - k(4, 2) - hop + sink;
   const bodyTop = bodyBottom - 2 * (k(11, 6) - sq) + (seat ? sink : 0);

   // legs (the feet stay on the ground while the body sinks); from behind a lifted foot comes in front
   const legX = k(9, 5);
   const upA = Math.max(0, Math.round(p.legAup));
   const upB = Math.max(0, Math.round(p.legBup));
   const legA = (): void =>
      place(g, legFront(big, back, back && upA > 0, false), ox - legX + Math.round(p.legAx), gy - hop - upA, back && upA > 0, 0.55);
   const legB = (): void =>
      place(
         g,
         legFront(big, back, back && upB > 0, true),
         ox + legX - k(7, 4) + Math.round(p.legBx),
         gy - hop - upB,
         back && upB > 0,
         0.55
      );
   if (!seat && !(back && upA > 0)) legA();
   if (!seat && !(back && upB > 0)) legB();

   // body over the legs
   place(g, bodyFront(big, p, back), bx, bodyBottom, true, 0.55);
   if (back && upA > 0) legA();
   if (back && upB > 0) legB();
   if (seat) for (const side of [-1, 1]) place(g, soleFront(big), bx + side * k(8, 5) + (side > 0 ? -1 : 0), gy, true, 0.55);

   // arms
   const shY = bodyTop + k(6, 3);
   const shX = k(12, 7) + (sq > 0 ? 1 : 0);
   place(g, armFront(big, p.armA, p.reachA, -1, !back), bx - shX, shY, true, 0.55);
   place(g, armFront(big, p.armB, p.reachB, 1, !back), bx + shX - 1, shY, true, 0.55);

   // head
   place(g, headFront(big, p, back), bx + Math.round(p.headX), bodyTop + k(2, 1) - Math.round(p.headY), true, 0.5);
   return g.outline(shadeOf);
}

// ───────────────────────── the side view (she looks right, turned a little toward us) ─────────────────────────

function headSide(big: boolean, p: MooPose): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const H = part(k(60, 36), k(48, 30), k(28, 16), k(42, 26));
   const g = H.g;
   const cx = H.ox;
   const by = H.oy;
   const tilt = whole(p.tilt, -2, 2);
   const tx = big ? tilt : Math.sign(tilt) * Math.ceil(Math.abs(tilt) / 2);
   const look = whole(p.look, -1, 1);
   const open = clamp(p.mouth, -1, 1);
   const jaw = Math.round(Math.max(0, open) * k(4, 2));
   const puff = p.cheek > 0 ? 1 : 0;
   const ear = whole(p.ear, -1, 1);
   const fy = by - (look > 0 ? k(2, 1) : 0) + (look < 0 ? 1 : 0);

   // far ear, then near ear
   const earY = by - k(21, 12) - (ear > 0 ? 1 : 0) + (ear < 0 ? k(4, 2) : 0);
   place(g, earPart(big, false, true, M.far, M.farDark), cx + k(8, 5) + tx, earY - k(1, 0), false);
   place(g, earPart(big, true, false), cx - k(13, 8) + tx - (ear < 0 ? 1 : 0), earY + k(2, 1), false);

   // skull: the crown, and a cheek-and-snout ball pushed out to the right
   const S = new Grid(g.w, g.h);
   S.ellipse(cx + k(5, 3), by - k(7.5, 4.5) + jaw / 2, k(13, 8) + puff, k(7.5, 4.5) + jaw / 2, C.hippo);
   S.ellipse(cx - 1 + tx, by - k(12.5, 7), k(13, 8), k(11, 6.5), C.hippo);
   shade(S, C.hippo, C.hippoDark, C.hippoLight, big ? 2 : 1);
   stamp(g, S, 0, 0, true, 0.6);

   // muzzle
   const Mz = new Grid(g.w, g.h);
   const mzX = cx + k(8, 4.5);
   Mz.ellipse(mzX, fy - k(7, 4) + jaw / 2, k(9.5, 6) + puff * 0.5, k(5.5, 3.3) + jaw / 2, C.muzzle);
   rim(Mz, C.muzzle, M.muzzleLight, -1, -1, 1);
   rim(Mz, C.muzzle, M.muzzleLight, 0, -1, 1);
   inside(g, Mz);
   // blush on the near cheek
   cheek(g, big, cx - k(8, 5) - puff, fy - k(9, 5), false);
   // nostrils on top of the snout
   const nY = Math.round(fy - k(11, 6));
   if (big) {
      g.rect(cx + 8, nY, 1, 2, C.hippoDark);
      g.rect(cx + 13, nY, 1, 2, C.hippoDark);
   } else {
      g.set(cx + 4, nY, C.hippoDark);
      g.set(cx + 7, nY, C.hippoDark);
   }
   if (p.grit > 0) gritSide(g, big, mzX + k(2, 1), Math.round(fy - k(4, 2)));
   else mouthSide(g, big, mzX + k(2, 1), Math.round(fy - k(4, 2)), open);
   // eyes: the near one whole, the far one a little narrower at the edge of the face
   const eY = Math.round(fy - k(13, 7)) + (look < 0 ? 1 : 0);
   const edx = Math.sign(tilt) * Math.ceil(Math.abs(tilt) / 2);
   eye(g, big, p, cx - k(1, 1) + edx, eY, false);
   eye(g, big, p, cx + k(9.5, 5.5) + edx, eY, true, p.eyes === 'dizzy' ? 0 : 1);

   // beret and bell
   const beretY = by - k(19, 11) - Math.round(p.beret) + (look < 0 ? 1 : 0);
   place(g, beretPart(big, look < 0, false), cx - 1 + tx, beretY, true, 0.55);
   const swing = whole(p.bell, -1, 1);
   const hookX = cx - k(15, 9) + tx;
   const hookY = earY + k(6, 3);
   if (big) g.set(hookX, hookY, M.thread);
   place(g, bellPart(big), hookX + swing, hookY + (big ? 1 : 0), true, 0.5);
   return H;
}

function mouthSide(g: Grid, big: boolean, cx: number, y: number, open: number): void {
   if (open < 0) {
      if (big) {
         g.rect(cx - 2, y - 1, 4, 1, C.mouth);
         g.set(cx - 3, y, C.mouth);
         g.set(cx + 2, y, C.mouth);
      } else {
         g.rect(cx - 1, y - 1, 2, 1, C.mouth);
         g.set(cx - 2, y, C.mouth);
      }
      return;
   }
   if (open < 0.12) {
      if (big) {
         g.rect(cx - 3, y, 6, 1, C.mouth);
         g.set(cx - 4, y - 1, C.mouth);
         g.set(cx + 3, y - 1, C.mouth);
      } else {
         g.rect(cx - 1, y, 3, 1, C.mouth);
         g.set(cx - 2, y - 1, C.mouth);
      }
      return;
   }
   if (open < 0.4) {
      if (big) {
         g.rect(cx - 4, y - 1, 8, 1, C.mouth);
         g.rect(cx - 3, y, 6, 1, C.mouth);
         g.rect(cx - 2, y + 1, 4, 1, C.mouth);
         g.rect(cx - 2, y, 4, 1, C.tongue);
      } else {
         g.rect(cx - 2, y - 1, 4, 1, C.mouth);
         g.rect(cx - 1, y, 2, 1, C.tongue);
      }
      return;
   }
   // wide open: kept inside the jaw, so nothing hangs out under her chin
   const rx = big ? 4 + Math.round(open * 3) : 2 + Math.round(open * 1.5);
   const ry = big ? 2 + open * 3.8 : 1 + open * 2.3;
   const my = y + (big ? 0.5 : 0) - open * 0.5;
   g.ellipse(cx, my, rx, ry, C.mouth, true);
   g.ellipse(cx, my + ry * 0.55, rx * 0.72, ry * 0.5, C.tongue, true);
   if (big && open > 0.7) g.ellipse(cx - 1, my + ry * 0.45, rx * 0.3, ry * 0.2, C.pink, true);
}

/** Lips pressed tight into a wobbly line: hard work, and never a tooth. */
function gritSide(g: Grid, big: boolean, cx: number, y: number): void {
   if (big) for (let i = -5; i < 5; i++) g.set(cx + i, y - (((i + 6) >> 1) % 2), C.mouth);
   else for (let i = -2; i < 3; i++) g.set(cx + i, y - (i & 1), C.mouth);
}

function bodySide(big: boolean, p: MooPose): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const B = part(k(44, 26), k(32, 20), k(22, 13), k(28, 17));
   const g = B.g;
   const cx = B.ox;
   const by = B.oy;
   const sq = whole(p.squash, -1, 1);
   const rx = k(11.5, 6.5) + sq * (big ? 1 : 0.5);
   const ry = k(11, 6) - sq;
   const cy = by - ry;
   // tail first, behind: a little round nub low on her back
   const tw = whole(p.tail, -1, 1);
   const Tl = new Grid(g.w, g.h);
   Tl.ellipse(cx - rx - k(0.5, 0), by - k(8.5, 4.5) - tw, k(2.5, 1.5), k(2.5, 1.5), C.hippo);
   rim(Tl, C.hippo, C.hippoDark, 0, 1, 1);
   g.blit(Tl, 0, 0);
   // the body: an egg with a pot belly pushed out in front
   const T = new Grid(g.w, g.h);
   T.ellipse(cx, cy, rx, ry, C.hippo);
   T.ellipse(cx + k(2.5, 1.5), by - k(8.5, 4.75), k(10.5, 6), k(8.5, 4.75), C.hippo);
   shade(T, C.hippo, C.hippoDark, C.hippoLight, big ? 2 : 1);
   stamp(g, T, 0, 0, true, 0.55);

   const Bl = new Grid(g.w, g.h);
   Bl.ellipse(cx + k(6, 3.5), by - k(8, 4.5), k(7, 4), k(7.5, 4), C.pink);
   rim(Bl, C.pink, C.pinkDark, 1, 1, 1);
   inside(g, Bl);

   // the vest: everything above the hem, back to a slanting front edge where the belly shows
   const V = new Grid(g.w, g.h);
   V.ellipse(cx, cy, rx, ry, C.cream);
   V.ellipse(cx + k(2.5, 1.5), by - k(8.5, 4.75), k(10.5, 6), k(8.5, 4.75), C.cream);
   const hem = by - k(6, 3);
   V.rect(0, hem, V.w, V.h, null);
   const top = cy - ry - 1;
   V.poly(
      [
         [cx + k(9, 5.5), top],
         [cx + rx + 6, top],
         [cx + rx + 6, hem + 1],
         [cx + k(5.5, 3.5), hem + 1]
      ],
      null
   );
   rim(V, C.cream, C.creamDark, 1, 1, 1);
   rim(V, C.cream, C.creamDark, 0, 1, 1);
   inside(g, V);
   // gold buttons down the front edge
   if (big) {
      g.rect(cx + 6, hem - 9, 2, 2, C.gold);
      g.set(cx + 6, hem - 9, C.goldLight);
      g.rect(cx + 5, hem - 5, 2, 2, C.gold);
      g.set(cx + 5, hem - 5, C.goldLight);
   } else {
      g.set(cx + 3, hem - 5, C.gold);
      g.set(cx + 3, hem - 3, C.gold);
   }
   return B;
}

/** A leg in the side view: a fat line from the hip (the pivot) down to a foot `dx` forward and `drop` below. */
function legSide(big: boolean, dx: number, drop: number, far: boolean): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const tone = far ? M.far : C.hippo;
   const dark = far ? M.farDark : C.hippoDark;
   const R = k(18, 11);
   const Lg = part(R * 2, R * 2, R, R);
   const g = Lg.g;
   const fw = k(8, 5);
   const fh = k(3, 2);
   const fx = Lg.ox + dx;
   const fy = Lg.oy + Math.max(fh, drop);
   g.line(Lg.ox, Lg.oy, fx, fy - fh, tone, k(6.4, 3.6));
   // the foot: flat on the ground, toes a little forward
   g.rect(fx - Math.floor(fw / 2) + 1, fy - fh, fw, fh, tone);
   g.set(fx - Math.floor(fw / 2) + fw, fy - fh, null);
   shade(g, tone, dark, null);
   if (!far) {
      const toe = fx - Math.floor(fw / 2) + fw;
      g.set(toe, fy - 1, C.pink);
      if (big) g.set(toe - 2, fy - 1, C.pink);
   }
   return Lg;
}

/** A braced leg (she leans back on a rope): the knee is up, the heel dug in `dx` ahead of the hip, the sole tipped up. */
function legBraced(big: boolean, dx: number, drop: number, far: boolean): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const tone = far ? M.far : C.hippo;
   const dark = far ? M.farDark : C.hippoDark;
   const R = k(32, 19);
   const Lg = part(R * 2, R * 2, R, R);
   const g = Lg.g;
   const fx = Lg.ox + dx;
   const fy = Lg.oy + drop;
   const kx = Lg.ox + dx * 0.55;
   const ky = fy - k(9, 5.2);
   g.line(Lg.ox, Lg.oy, kx, ky, tone, k(5.6, 3.4));
   g.line(kx, ky, fx - k(1, 0.5), fy - k(2.6, 1.6), tone, k(5, 3));
   // the foot stands on its heel, toes up
   g.ellipse(fx + k(1, 0.5), fy - k(4, 2.5), k(2.6, 1.6), k(4, 2.5), tone);
   shade(g, tone, dark, null);
   const pad = far ? C.pinkDark : C.pink;
   if (big) g.rect(fx + 2, fy - 6, 1, 4, pad).set(fx + 1, fy - 7, pad);
   else g.rect(fx + 1, fy - 3, 1, 2, pad);
   return Lg;
}

/** An arm in the side view, from the shoulder (the pivot) to a hand at (hx, hy) away; `bend` = how far the elbow hangs under the straight line. */
function armSide(big: boolean, hx: number, hy: number, far: boolean, bend = 0): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const tone = far ? M.far : C.hippo;
   const dark = far ? M.farDark : C.hippoDark;
   const R = k(40, 24);
   const A = part(R * 2, R * 2, R, R);
   if (bend) {
      const ex = A.ox + hx * 0.46;
      const ey = A.oy + hy * 0.46 + bend;
      A.g.line(A.ox, A.oy, ex, ey, tone, k(5.2, 3.2));
      A.g.line(ex, ey, A.ox + hx, A.oy + hy, tone, k(4.4, 2.8));
   } else A.g.line(A.ox, A.oy, A.ox + hx, A.oy + hy, tone, k(4.6, 3));
   A.g.ellipse(A.ox + hx, A.oy + hy, k(3, 1.8), k(3, 1.8), tone);
   shade(A.g, tone, dark, null);
   return A;
}

/** The oar's grip and shaft, a little past each fist (the scene draws the rest of it down into the water). */
function oarSide(big: boolean, x0: number, y0: number, x1: number, y1: number): Part {
   const k = (l: number, s: number): number => (big ? l : s);
   const n = Math.max(1, Math.hypot(x1 - x0, y1 - y0));
   const ux = (x1 - x0) / n;
   const uy = (y1 - y0) / n;
   const P = part(k(44, 26), k(44, 26), k(22, 13), k(22, 13));
   const at = (v: number): number => P.ox + v;
   const top = k(4, 2);
   const w = k(3, 2);
   P.g.line(at(-ux * top), at(-uy * top), at(x1 - x0 + ux * k(4, 2)), at(y1 - y0 + uy * k(4, 2)), C.woodLight, w);
   rim(P.g, C.woodLight, C.wood, 1, 0, 1);
   // the little crossbar at the top
   P.g.line(
      at(-ux * top + uy * k(2, 1)),
      at(-uy * top - ux * k(2, 1)),
      at(-ux * top - uy * k(2, 1)),
      at(-uy * top + ux * k(2, 1)),
      C.wood,
      k(2.4, 1.6)
   );
   return P;
}

function drawSide(big: boolean, p: MooPose): Grid {
   const k = (l: number, s: number): number => (big ? l : s);
   const box = MOO_BOX[big ? 'L' : 'S'];
   const g = new Grid(box.w, box.h);
   const ox = box.ax;
   const gy = box.h - 1;
   const hop = Math.round(p.hop);
   const seat = p.seat > 0;
   const sink = Math.round(p.sink) + (seat ? k(3, 1) : 0);
   const sq = whole(p.squash, -1, 1);
   const bx = ox + Math.round(p.bodyX);
   const bodyBottom = gy - k(4, 2) - hop + sink;
   const bodyTop = bodyBottom - 2 * (k(11, 6) - sq);
   const hipY = bodyBottom - k(3, 2);
   const ground = gy - hop;

   const shY = bodyTop + k(7, 4);
   const len = k(8, 4.5);
   const hand = (deg: number): [number, number] => [Math.round(Math.sin(rad(deg)) * len), Math.round(Math.cos(rad(deg)) * len)];
   const nearSh: [number, number] = [bx - k(1, 0), shY];
   const farSh: [number, number] = [bx + k(5, 3), shY];
   let nearHand = hand(p.armA);
   let farHand = hand(p.armB);
   let bend = 0;
   if (p.hands) {
      const hx = ox + p.hands[0];
      const hy = box.ay + p.hands[1];
      nearHand = [hx - k(3, 1) - nearSh[0], hy + 1 - nearSh[1]];
      farHand = [hx + k(2, 1) - farSh[0], hy - k(1, 0) - farSh[1]];
      bend = k(4, 2);
   }
   const { oar } = p;
   if (oar) {
      // the arm on the oar's own side takes the low grip, the other one the top
      const near = oar.far ? oar.top : oar.low;
      const far = oar.far ? oar.low : oar.top;
      nearHand = [ox + near[0] - nearSh[0], box.ay + near[1] - nearSh[1]];
      farHand = [ox + far[0] - farSh[0], box.ay + far[1] - farSh[1]];
      bend = k(3, 1);
   }
   const drawOar = (): void => {
      if (oar) place(g, oarSide(big, oar.top[0], oar.top[1], oar.low[0], oar.low[1]), ox + oar.top[0], box.ay + oar.top[1], true, 0.5);
   };

   // far arm and far leg, behind the body
   if (oar?.far) drawOar();
   place(g, armSide(big, farHand[0], farHand[1], true, bend && k(2, 1)), farSh[0], farSh[1], oar !== null, 0.6);
   const farHip = bx + k(3, 2);
   const leg = p.hands || seat ? legBraced : legSide;
   place(g, leg(big, k(1, 0) + Math.round(p.legBx) + ox - bx, ground - Math.round(p.legBup) - hipY, true), farHip, hipY, true, 0.55);

   place(g, bodySide(big, p), bx, bodyBottom, true, 0.55);

   // near leg over the body
   const nearHip = bx - k(2, 1);
   place(g, leg(big, k(-1, 0) + Math.round(p.legAx) + ox - bx, ground - Math.round(p.legAup) - hipY, false), nearHip, hipY, true, 0.55);

   const head = headSide(big, p);
   const headAt: [number, number] = [bx + k(2, 1) + Math.round(p.headX), bodyTop + k(2, 1) - Math.round(p.headY)];
   const armOver = p.hands !== null || oar !== null || p.armA > 100;
   const nearArm = (): void => place(g, armSide(big, nearHand[0], nearHand[1], false, bend), nearSh[0], nearSh[1], true, 0.55);
   if (!armOver) nearArm();
   place(g, head, headAt[0], headAt[1], true, 0.5);
   if (oar && !oar.far) {
      drawOar();
      // the far fist closes over the top of it
      const fist = part(k(8, 5), k(8, 5), k(4, 2), k(4, 2));
      fist.g.ellipse(fist.ox, fist.oy, k(3, 1.8), k(3, 1.8), M.far);
      rim(fist.g, M.far, M.farDark, 1, 1, 1);
      place(g, fist, ox + oar.top[0], box.ay + oar.top[1], true, 0.55);
   }
   if (armOver) nearArm();
   return g.outline(shadeOf);
}

/** Draw her in one pose. The picture is always MOO_BOX[size] big, anchored between her feet. */
export function drawMoodeng(view: MooView, size: MooBig, pose: MooPose): Grid {
   const big = size === 'L';
   if (view === 'side') return drawSide(big, pose);
   return drawFront(big, pose, view === 'up');
}
