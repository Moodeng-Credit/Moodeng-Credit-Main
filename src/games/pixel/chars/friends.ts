// Moodeng's three friends, drawn by code, for the side-on race games: Pio the pawikan (a sleepy sea turtle
// with a yellow flower), Kiko the kalabaw (a carabao calf in a straw farmer's hat) and Tala the tarsier
// (huge amber eyes, big ears, a teal scarf). About 24 px tall, facing us, so they can be mirrored either way.
// Each friend is a small rig (pose → Grid) and every clip is a function frame → pose, so frames stay consistent.
import { frame, type Frame, fromRows, Grid, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';

export type FriendId = 'pio' | 'kiko' | 'tala';
export type FriendClip = 'idle' | 'munch' | 'cheer' | 'sad' | 'paddle';

export const FRIEND_CLIPS: Record<FriendClip, { frames: number; fps: number; loop: boolean }> = {
   idle: { frames: 24, fps: 8, loop: true },
   munch: { frames: 4, fps: 10, loop: true },
   cheer: { frames: 6, fps: 10, loop: true },
   sad: { frames: 4, fps: 4, loop: true },
   paddle: { frames: 8, fps: 10, loop: true }
};

// ── the picture every friend is drawn on ────────────────────────────────────────────────────────────
const W = 46;
const H = 44;
const CX = 23; // everything mirrors about this line, so the anchor sits exactly here
const FLOOR = 42; // first row under the feet (the outline lands on it)
const AY = 43;

type Eyes = 'open' | 'half' | 'shut' | 'happy' | 'wide' | 'sad' | 'left' | 'right';
type Mouth = 'smile' | 'open' | 'chewA' | 'chewB' | 'frown';
/** A hand, measured from its shoulder: x is outwards, y is down. */
type Hand = readonly [number, number];

type Pose = {
   hop: number; // all of them off the ground
   sink: number; // body and head down, the feet stay
   head: number; // the head alone, down (+)
   lean: number; // the head sideways
   eyes: Eyes;
   mouth: Mouth;
   puff: 0 | 1; // full cheeks
   ear: number; // −1 droopy, 0, 1 perked
   earR: number; // the ear on our right alone (a twitch)
   hat: number; // hat or flower lifted off the head
   handL: Hand;
   handR: Hand;
   feet: 0 | 1; // tucked up in the air
   tail: number; // −1, 0, 1
   front: boolean; // arms in front of the face (hands at the mouth)
};

const REST_HAND: Hand = [1, 5];
const REST: Pose = {
   hop: 0,
   sink: 0,
   head: 0,
   lean: 0,
   eyes: 'open',
   mouth: 'smile',
   puff: 0,
   ear: 0,
   earR: 0,
   hat: 0,
   handL: REST_HAND,
   handR: REST_HAND,
   feet: 0,
   tail: 0,
   front: false
};

// ── shared tools ────────────────────────────────────────────────────────────────────────────────────
const part = (): Grid => new Grid(W, H);

/** Lay one part over the picture; where its edge falls on what is already there, leave a soft dark line. */
function over(dst: Grid, src: Grid, edge: number | false = 0.62): Grid {
   if (edge !== false)
      for (let j = 0; j < src.h; j++)
         for (let i = 0; i < src.w; i++) {
            if (src.at(i, j)) continue;
            if (!(src.has(i - 1, j) || src.has(i + 1, j) || src.has(i, j - 1) || src.has(i, j + 1))) continue;
            const under = dst.at(i, j);
            if (under) dst.px[j * dst.w + i] = shadeOf(under, edge);
         }
   return dst.blit(src, 0, 0);
}

/** A rounded lump in up to three tones, lit from the upper left. Draw it on its own grid. */
function lump(g: Grid, cx: number, cy: number, rx: number, ry: number, base: string, dark: string, light?: string): Grid {
   g.ellipse(cx, cy, rx, ry, dark);
   g.ellipse(cx - 0.7, cy - 0.7, rx - 0.3, ry - 0.3, base, true);
   if (light) g.ellipse(cx - rx * 0.4, cy - ry * 0.55, rx * 0.36, ry * 0.2, light, true);
   return g;
}

/** Rows of pixels at (x, y), and the same mirrored about the middle line (shifted by `lean`) when `both`. */
function rows(
   g: Grid,
   x: number,
   y: number,
   art: readonly string[],
   pal: Readonly<Record<string, string>>,
   both: false | number = false
): void {
   const s = fromRows(art, pal);
   g.blit(s, x, y);
   if (both !== false) g.blit(s, 2 * both - x - s.w, y, true);
}

type Arm = { tone: string; dark: string; hand: string; handDark: string; thick: number };

/** An arm from the shoulder to the hand, a round hand at the end. side −1 = our left. */
function arm(sx: number, sy: number, h: Hand, side: 1 | -1, a: Arm): Grid {
   const g = part();
   const x0 = sx * side + CX;
   const hx = x0 + h[0] * side;
   const hy = sy + h[1];
   g.line(x0, sy, hx, hy, a.tone, a.thick);
   g.ellipse(hx, hy, a.thick / 2 + 0.1, a.thick / 2 + 0.1, a.hand);
   for (let j = 0; j < g.h; j++)
      for (let i = 0; i < g.w; i++)
         if (g.has(i, j) && !g.has(i + 1, j) && !g.has(i, j + 1))
            g.set(i, j, Math.abs(i - hx) < 2.5 && Math.abs(j - hy) < 2.5 ? a.handDark : a.dark);
   return g;
}

// ── Pio, the pawikan ────────────────────────────────────────────────────────────────────────────────
const PIO = {
   skin: '#a9bd7c',
   dark: '#7d9455',
   light: '#c7d79c',
   spot: '#6d8748',
   belly: '#efe3ae',
   bellyD: '#cdbb80',
   shell: '#8a7a42',
   shellD: '#665a30',
   shellL: '#a99a58',
   rim: '#d3c98a',
   petal: '#f7cf3d',
   petalD: '#dc9f1f',
   heart: '#c8641f'
};
const PIO_ARM: Arm = { tone: PIO.skin, dark: PIO.dark, hand: PIO.skin, handDark: PIO.dark, thick: 3.6 };

const SMILE = '#4d6334';

function pioHead(p: Pose, cx: number, cy: number): Grid {
   const g = part();
   lump(g, cx, cy, 8 + p.puff * 0.6, 7, PIO.skin, PIO.dark, PIO.light);
   // cream chin
   g.ellipse(cx, cy + 6.4, 5.6, 2.6, PIO.belly, true);
   // dark patches on the crown and the temples
   rows(g, cx + 1, cy - 6, ['.ss.', 'ssss', '.ss.'], { s: PIO.spot });
   rows(g, cx + 6, cy - 4, ['ss', 'ss'], { s: PIO.spot });
   rows(g, cx - 8, cy - 2, ['s', 's'], { s: PIO.spot });
   const k = { k: C.eye, w: C.white, l: PIO.light, d: PIO.spot };
   const eye: Record<Eyes, readonly string[]> = {
      open: ['.kk.', 'kwkk', 'kkkk', '.kk.'],
      half: ['llll', 'kkkk', 'kwkk', '.kk.'],
      shut: ['.ll.', 'llll', 'k..k', '.kk.'],
      happy: ['....', '.kk.', 'k..k', '....'],
      wide: ['.kk.', 'kwkk', 'kkkk', '.kk.'],
      sad: ['..dd', 'dd..', 'kwkk', '.kk.'],
      left: ['llll', 'kkkk', 'kwkk', '.kk.'],
      right: ['llll', 'kkkk', 'kwkk', '.kk.']
   };
   const e = fromRows(eye[p.eyes], k);
   g.blit(e, cx - 7, cy - 2);
   g.blit(e, cx + 3, cy - 2, p.eyes === 'sad');
   g.rect(cx - 7, cy + 2, 2, 2, C.blush).rect(cx + 5, cy + 2, 2, 2, C.blush);
   if (p.mouth === 'smile')
      g.set(cx - 3, cy + 2, SMILE)
         .rect(cx - 2, cy + 3, 4, 1, SMILE)
         .set(cx + 2, cy + 2, SMILE);
   else mouthAt(g, cx, cy + 3, p.mouth, SMILE);
   // the flower, on our left of the crown
   rows(g, cx - 9, cy - 9 - p.hat, ['.yy.yy.', '.yyyyyY', 'yyoooyY', 'yyoooYY', '.yyyYY.', '..yYY..'], {
      y: PIO.petal,
      Y: PIO.petalD,
      o: PIO.heart
   });
   return g;
}

function drawPio(p: Pose): Grid {
   const g = part();
   const oy = -p.hop + p.sink;
   // the shell behind him, a pale rim and dark plates
   const sh = part();
   sh.ellipse(CX, 34.5 + oy, 12.2, 7.4, PIO.rim);
   lump(sh, CX, 34 + oy, 11, 6.6, PIO.shell, PIO.shellD, PIO.shellL);
   // the seams between the plates
   sh.line(CX + 6, 31 + oy, CX + 10, 34 + oy, PIO.shellD).line(CX + 6, 38 + oy, CX + 9, 36 + oy, PIO.shellD);
   sh.line(CX - 7, 31 + oy, CX - 11, 34 + oy, PIO.shellD).line(CX - 7, 38 + oy, CX - 10, 36 + oy, PIO.shellD);
   over(g, sh, false);
   // back flippers
   const f = part();
   const fy = FLOOR - p.hop - 3;
   rows(f, CX - 9 - p.feet, fy, ['.sss.', 'sssss', 'dddd.'], { s: PIO.skin, d: PIO.dark }, CX);
   over(g, f);
   // tummy
   const b = part();
   lump(b, CX, 36 + oy, 6, 5.4, PIO.belly, PIO.bellyD);
   b.rect(CX - 5, 35 + oy, 10, 1, PIO.bellyD).rect(CX - 4, 38 + oy, 8, 1, PIO.bellyD);
   over(g, b);
   const arms = (): void => void over(over(g, arm(7, 33 + oy, p.handL, -1, PIO_ARM)), arm(7, 33 + oy, p.handR, 1, PIO_ARM));
   if (!p.front) arms();
   over(g, pioHead(p, CX + p.lean, 25 + oy + p.head));
   if (p.front) arms();
   return g;
}

/** The mouths they share: small, no teeth. (cx, y) = the middle of the line of the lips. */
function mouthAt(g: Grid, cx: number, y: number, m: Mouth, line: string): void {
   if (m === 'smile')
      g.set(cx - 2, y - 1, line)
         .rect(cx - 1, y, 2, 1, line)
         .set(cx + 1, y - 1, line);
   else if (m === 'frown')
      g.set(cx - 2, y + 1, line)
         .rect(cx - 1, y, 2, 1, line)
         .set(cx + 1, y + 1, line);
   else if (m === 'chewA') g.rect(cx - 2, y, 4, 1, C.mouth);
   else if (m === 'chewB') g.rect(cx - 1, y - 1, 2, 2, C.mouth);
   else {
      g.rect(cx - 2, y - 1, 4, 2, C.mouth)
         .rect(cx - 1, y + 1, 2, 1, C.tongue)
         .set(cx - 1, y, C.tongue)
         .set(cx, y, C.tongue);
   }
}

// ── Kiko, the kalabaw ───────────────────────────────────────────────────────────────────────────────
const KIKO = {
   fur: '#785f50',
   dark: '#544035',
   light: '#957a67',
   muzzle: '#a68a79',
   muzzleL: '#bfa494',
   horn: '#efe0be',
   hornD: '#c4a980',
   hoof: '#3a2c28',
   belly: '#927766'
};
const KIKO_ARM: Arm = { tone: KIKO.fur, dark: KIKO.dark, hand: KIKO.muzzle, handDark: KIKO.belly, thick: 3.8 };

const HAT_BAND = '#b4603a';

function kikoHead(p: Pose, cx: number, cy: number): Grid {
   const g = part();
   // horns first, then ears, then the skull over their roots
   const horn = part();
   rows(
      horn,
      cx - 14,
      cy - 10,
      ['..hh...', '.hh....', '.hh....', 'hhhh...', 'hhhhhhh', '.hhhhhd', '..ddddd'],
      { h: KIKO.horn, d: KIKO.hornD },
      cx
   );
   over(g, horn, false);
   const ears = part();
   const drop = p.ear < 0 ? 2 : 0;
   const ear = ['fff..', 'fppff', '.dfff'];
   const pal = { f: KIKO.fur, p: C.pinkDark, d: KIKO.dark };
   rows(ears, cx - 12, cy - 2 + drop, ear, pal);
   ears.blit(fromRows(ear, pal), cx + 7, cy - 2 + drop - p.earR, true);
   over(g, ears);
   const s = part();
   lump(s, cx, cy, 8 + p.puff * 0.5, 6.6, KIKO.fur, KIKO.dark, KIKO.light);
   over(g, s);
   // muzzle
   const m = part();
   m.ellipse(cx, cy + 3.8, 6 + p.puff, 3.4, KIKO.muzzle);
   m.ellipse(cx - 1, cy + 1.6, 3.4, 0.8, KIKO.muzzleL, true);
   over(g, m, 0.8);
   g.rect(cx - 4, cy + 2, 2, 1, KIKO.dark).rect(cx + 2, cy + 2, 2, 1, KIKO.dark);
   mouthAt(g, cx, cy + 5, p.mouth, KIKO.dark);
   g.rect(cx - 8, cy + 1, 2, 2, C.blush).rect(cx + 6, cy + 1, 2, 2, C.blush);
   const k = { k: C.eye, w: C.white, b: KIKO.dark, l: KIKO.light };
   const eye: Record<Eyes, readonly string[]> = {
      open: ['.k.', 'wkk', 'kkk', '.k.'],
      half: ['...', 'bbb', 'wkk', '.k.'],
      shut: ['...', '...', 'k.k', '.k.'],
      happy: ['...', '.k.', 'k.k', '...'],
      wide: ['.k.', 'wkk', 'kkk', '.k.'],
      sad: ['..b', 'bb.', 'wkk', '.k.'],
      left: ['.k.', 'wkk', 'kkk', '.k.'],
      right: ['.k.', 'wkk', 'kkk', '.k.']
   };
   const e = fromRows(eye[p.eyes], k);
   g.blit(e, cx - 6, cy - 2);
   g.blit(e, cx + 3, cy - 2, p.eyes === 'sad');
   // the straw hat
   const h = part();
   const hy = cy - 6 - p.hat;
   h.ellipse(cx, hy, 5.4, 5, C.strawDark);
   h.ellipse(cx - 0.8, hy - 0.2, 4.8, 4.6, C.straw, true);
   h.ellipse(cx - 2, hy - 3.4, 1.8, 1, C.strawLight, true);
   h.rect(cx - 6, hy, 12, 6, null);
   h.rect(cx - 5, hy - 2, 10, 1, HAT_BAND);
   h.ellipse(cx, hy + 1, 10.2, 2, C.strawDark);
   h.ellipse(cx - 0.6, hy + 0.5, 9.4, 1.5, C.straw, true);
   h.rect(cx - 8, hy, 6, 1, C.strawLight);
   over(g, h, 0.7);
   return g;
}

function drawKiko(p: Pose): Grid {
   const g = part();
   const oy = -p.hop + p.sink;
   const f = part();
   const fy = FLOOR - p.hop - 4;
   rows(f, CX - 7 - p.feet, fy, ['fffff', 'fffff', 'hhhhh', 'hhhhh'], { f: KIKO.fur, h: KIKO.hoof }, CX);
   over(g, f, false);
   const b = part();
   lump(b, CX, 35.5 + oy, 7.4, 5.2, KIKO.fur, KIKO.dark);
   b.ellipse(CX, 36.5 + oy, 4.6, 3.8, KIKO.belly, true);
   over(g, b);
   const arms = (): void => void over(over(g, arm(7, 33 + oy, p.handL, -1, KIKO_ARM)), arm(7, 33 + oy, p.handR, 1, KIKO_ARM));
   if (!p.front) arms();
   over(g, kikoHead(p, CX + p.lean, 26 + oy + p.head));
   if (p.front) arms();
   return g;
}

// ── Tala, the tarsier ───────────────────────────────────────────────────────────────────────────────
const TALA = {
   fur: '#c8923f',
   dark: '#96652a',
   light: '#e3b765',
   belly: '#ecc98a',
   skin: '#e3b08c',
   skinD: '#bd8161',
   earIn: '#e8a78c',
   ring: '#5b3517',
   amber: '#ef9d1f',
   amberL: '#ffc84f',
   scarf: '#2f8f86',
   scarfD: '#1f6a68',
   scarfL: '#55b8a8'
};
const TALA_ARM: Arm = { tone: TALA.fur, dark: TALA.dark, hand: TALA.skin, handDark: TALA.skinD, thick: 3 };

function talaHead(p: Pose, cx: number, cy: number): Grid {
   const g = part();
   // big round ears
   const ears = part();
   for (const s of [-1, 1] as const) {
      const up = s > 0 && p.earR ? p.earR : p.ear;
      const ex = cx + s * (up < 0 ? 10 : 9);
      const ey = cy - 4 - up + (up < 0 ? 1 : 0);
      ears.ellipse(ex, ey, 4.7, 4.7, TALA.dark);
      ears.ellipse(ex - 0.6, ey - 0.6, 4.4, 4.4, TALA.fur, true);
      ears.ellipse(ex, ey + 0.4, 2.8, 2.9, TALA.earIn);
   }
   over(g, ears, false);
   const s = part();
   lump(s, cx, cy, 9 + p.puff * 0.5, 6.8, TALA.fur, TALA.dark, TALA.light);
   over(g, s);
   // muzzle: a small pale patch with a pink nose
   g.ellipse(cx, cy + 4, 4 + p.puff, 2.6, TALA.belly, true);
   // eyes, the biggest thing about her
   const big = ['..rrr..', '.raaar.', 'rawkkar', 'rakkkar', 'rakkklr', '.ralar.', '..rrr..'];
   const eye: Record<Eyes, readonly string[]> = {
      open: big,
      wide: big,
      half: ['.fffff.', 'fffffff', 'rrrrrrr', 'rakkkar', 'rakkklr', '.ralar.', '..rrr..'],
      shut: ['.fffff.', 'fffffff', 'fffffff', 'fffffff', '.rfffr.', '..rrr..', '.......'],
      happy: ['.fffff.', 'fffffff', '..rrr..', '.r...r.', 'r.....r', '.......', '.......'],
      sad: ['.fffrr.', 'fffrrar', 'rrrkkar', 'rawkkar', 'rakkklr', '.ralar.', '..rrr..'],
      left: ['..rrr..', '.raaar.', 'rwkkaar', 'rkkkaar', 'rkkkalr', '.ralar.', '..rrr..'],
      right: ['..rrr..', '.raaar.', 'raawkkr', 'raakkkr', 'raakkkr', '.ralar.', '..rrr..']
   };
   const pal = { r: TALA.ring, a: TALA.amber, l: TALA.amberL, k: C.eye, w: C.white, f: TALA.fur };
   const e = fromRows(eye[p.eyes], pal);
   g.blit(e, cx - 8, cy - 4);
   g.blit(e, cx + 1, cy - 4, p.eyes === 'sad');
   g.rect(cx - 1, cy + 2, 2, 1, C.pinkDark);
   g.rect(cx - 8, cy + 3, 2, 1, C.blush).rect(cx + 6, cy + 3, 2, 1, C.blush);
   mouthAt(g, cx, cy + 5, p.mouth, TALA.ring);
   return g;
}

function drawTala(p: Pose): Grid {
   const g = part();
   const oy = -p.hop + p.sink;
   // the long thin tail curling up on our right
   const t = part();
   const ty = FLOOR - 3 - p.hop;
   const high = p.tail < 0 ? 4 : 8;
   const tip = CX + 12 + Math.max(0, p.tail);
   t.line(CX + 4, ty, CX + 9, ty, TALA.dark, 2)
      .line(CX + 9, ty, CX + 12, ty - 3, TALA.dark, 2)
      .line(CX + 12, ty - 3, tip, ty - high, TALA.dark, 2);
   t.line(tip, ty - high, tip, ty - high - 1, TALA.ring, 2.8);
   over(g, t, false);
   const b = part();
   lump(b, CX, 36.5 + oy, 6, 5, TALA.fur, TALA.dark);
   b.ellipse(CX, 38 + oy, 3.6, 3.6, TALA.belly, true);
   over(g, b);
   // long pink toes
   const f = part();
   rows(f, CX - 8 - p.feet, FLOOR - p.hop - 3, ['.fff..', 'ssssss', 's.s.s.'], { f: TALA.fur, s: TALA.skin }, CX);
   over(g, f);
   const arms = (): void => void over(over(g, arm(5, 34 + oy, p.handL, -1, TALA_ARM)), arm(5, 34 + oy, p.handR, 1, TALA_ARM));
   if (!p.front) arms();
   // the scarf, its knot and two tails in front
   const s = part();
   s.ellipse(CX, 32.5 + oy, 6.6, 2.4, TALA.scarfD);
   s.ellipse(CX - 0.6, 32 + oy, 6, 1.9, TALA.scarf, true);
   rows(s, CX - 3, 33 + oy, ['ssSss.', 'slSSss', 'ss.Sss', 's...SS'], { s: TALA.scarf, S: TALA.scarfD, l: TALA.scarfL });
   over(g, s);
   over(g, talaHead(p, CX + p.lean, 25 + oy + p.head));
   if (p.front) arms();
   return g;
}

// ── clips: frame → pose ─────────────────────────────────────────────────────────────────────────────
function idlePose(id: FriendId, i: number): Pose {
   // three seconds of breathing: down for six frames, up for six
   const sink = i % 12 >= 6 ? 1 : 0;
   const p: Pose = { ...REST, sink };
   if (id === 'pio') {
      // he nods off, the head sinks bit by bit, then he wakes with a start
      const head = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, -1, -1, 0, 0][i];
      const eyes: Eyes = i < 6 ? 'half' : i < 8 ? 'shut' : i < 10 ? 'half' : i < 20 ? 'shut' : i < 22 ? 'wide' : 'open';
      return { ...p, head, eyes, sink: i >= 20 ? 0 : sink, hat: i === 20 ? 1 : 0, mouth: i >= 12 && i < 20 ? 'chewB' : 'smile' };
   }
   if (id === 'kiko') {
      // chewing the cud: the jaw goes round, an ear flicks
      const m: Mouth = i % 4 === 0 ? 'smile' : i % 4 === 2 ? 'chewA' : 'smile';
      return { ...p, mouth: m, eyes: i === 9 ? 'shut' : 'open', earR: i === 15 || i === 17 ? 1 : 0 };
   }
   const eyes: Eyes = i === 4 ? 'shut' : i >= 10 && i < 14 ? 'left' : i >= 15 && i < 19 ? 'right' : 'open';
   return { ...p, eyes, earR: i === 7 || i === 9 ? 1 : 0, tail: i < 8 ? 0 : i < 16 ? 1 : 0 };
}

function munchPose(id: FriendId, i: number): Pose {
   // both hands feed the mouth, one after the other, cheeks full
   const k = id === 'tala' ? 1 : 0;
   const a: Hand = [k - 2, -2];
   const b: Hand = [k - 1, 1];
   return {
      ...REST,
      front: true,
      sink: i % 2,
      eyes: 'happy',
      mouth: i % 2 ? 'chewA' : 'open',
      puff: 1,
      handL: i < 2 ? a : b,
      handR: i < 2 ? b : a,
      hat: i === 3 ? 1 : 0,
      tail: i < 2 ? 0 : 1
   };
}

function cheerPose(id: FriendId, i: number): Pose {
   const wide = id === 'tala' ? 3 : 0; // her head is wider than her shoulders
   const up: Hand = [4 + wide, -6];
   const mid: Hand = [5 + (wide ? 1 : 0), -2];
   return [
      { ...REST, sink: 2, handL: mid, handR: mid, eyes: 'happy' as const, mouth: 'smile' as const, ear: -1 },
      { ...REST, hop: 3, handL: up, handR: up, eyes: 'happy' as const, mouth: 'open' as const, head: -1 },
      { ...REST, hop: 5, handL: up, handR: up, eyes: 'happy' as const, mouth: 'open' as const, feet: 1 as const, hat: 1, ear: 1, tail: 1 },
      { ...REST, hop: 4, handL: up, handR: up, eyes: 'happy' as const, mouth: 'open' as const, feet: 1 as const, hat: 2, ear: 1, tail: 1 },
      {
         ...REST,
         hop: 1,
         handL: [5 + wide, -5] as Hand,
         handR: [5 + wide, -5] as Hand,
         eyes: 'happy' as const,
         mouth: 'open' as const,
         hat: 1
      },
      { ...REST, sink: 1, handL: mid, handR: mid, eyes: 'happy' as const, mouth: 'open' as const }
   ][i];
}

function sadPose(i: number): Pose {
   const low = i === 1 || i === 2;
   return {
      ...REST,
      sink: low ? 2 : 1,
      head: 1,
      eyes: i === 2 ? 'shut' : 'sad',
      mouth: 'frown',
      ear: -1,
      handL: [0, 5],
      handR: [0, 5],
      tail: -1
   };
}

function paddlePose(i: number): Pose {
   // both hands go round together: reach up and out, dip, haul back to the ribs, recover
   const path: readonly Hand[] = [
      [4, -3],
      [5, -1],
      [5, 1],
      [4, 3],
      [2, 3],
      [1, 2],
      [1, 0],
      [2, -2]
   ];
   const dip = [0, 0, 1, 1, 1, 0, 0, 0][i];
   const eff = i >= 2 && i <= 4;
   return {
      ...REST,
      sink: dip,
      head: [0, 1, 1, 0, 0, 0, 0, 0][i],
      handL: path[i],
      handR: path[i],
      eyes: eff ? 'shut' : 'open',
      mouth: eff ? 'chewA' : 'smile',
      hat: i === 5 ? 1 : 0,
      ear: eff ? -1 : 0,
      tail: eff ? 1 : 0
   };
}

const DRAW: Record<FriendId, (p: Pose) => Grid> = { pio: drawPio, kiko: drawKiko, tala: drawTala };

function poseFor(id: FriendId, clip: FriendClip, i: number): Pose {
   if (clip === 'idle') return idlePose(id, i);
   if (clip === 'munch') return munchPose(id, i);
   if (clip === 'cheer') return cheerPose(id, i);
   if (clip === 'sad') return sadPose(i);
   return paddlePose(i);
}

/** Nothing may sink through the ground; then the soft outline. */
function finish(g: Grid): Grid {
   return g.rect(0, FLOOR, W, H, null).outline(shadeOf);
}

/** Frames handed out before, by friend, clip and number: looking one up makes nothing new. */
const KEPT: Record<FriendId, Partial<Record<FriendClip, (Frame | undefined)[]>>> = { pio: {}, kiko: {}, tala: {} };

/** One frame of a clip; the anchor is on the ground between the feet. Frame numbers wrap. */
export function friend(id: FriendId, clip: FriendClip, n: number): Frame {
   const spec = FRIEND_CLIPS[clip];
   const k = Number.isFinite(n) ? Math.floor(n) : 0;
   const i = ((k % spec.frames) + spec.frames) % spec.frames;
   const kept = (KEPT[id][clip] ??= []);
   return (kept[i] ??= frame(`friend/${id}/${clip}/${i}`, () => finish(DRAW[id](poseFor(id, clip, i))), CX, AY));
}

/** The frame to show `seconds` into a clip (every clip loops). */
export function friendAt(id: FriendId, clip: FriendClip, seconds: number): Frame {
   const spec = FRIEND_CLIPS[clip];
   return friend(id, clip, Math.floor(Math.max(0, seconds) * spec.fps));
}

// ── small faces for score bars ──────────────────────────────────────────────────────────────────────
function headPio(): Grid {
   const g = new Grid(16, 16);
   lump(g, 8, 9, 6, 4.95, PIO.skin, PIO.dark, PIO.light);
   g.ellipse(8, 13.8, 3.8, 1.8, PIO.belly, true);
   g.rect(9, 5, 2, 1, PIO.spot).rect(12, 7, 1, 2, PIO.spot);
   const e = fromRows(['kkk', 'wkk', '.k.'], { l: PIO.light, k: C.eye, w: C.white });
   g.blit(e, 3, 7).blit(e, 10, 7);
   g.rect(3, 10, 1, 2, C.blush).rect(12, 10, 1, 2, C.blush);
   g.set(6, 11, SMILE).rect(7, 12, 2, 1, SMILE).set(9, 11, SMILE);
   return over(
      g,
      new Grid(16, 16).blit(
         fromRows(['.yy.y.', 'yyoyyY', '.yooyY', 'yyyYY.', '..Y...'], { y: PIO.petal, Y: PIO.petalD, o: PIO.heart }),
         1,
         2
      )
   );
}

function headKiko(): Grid {
   const g = new Grid(18, 16);
   const horn = fromRows(['.h.', 'hh.', 'hhh', 'dhh'], { h: KIKO.horn, d: KIKO.hornD });
   g.blit(horn, 1, 3).blit(horn, 14, 3, true);
   g.rect(2, 8, 3, 2, KIKO.fur).rect(13, 8, 3, 2, KIKO.dark);
   const s = new Grid(18, 16);
   lump(s, 9, 10, 5.4, 4.95, KIKO.fur, KIKO.dark);
   s.ellipse(9, 13, 4, 2.4, KIKO.muzzle, true);
   over(g, s);
   const e = fromRows(['wk', 'kk'], { k: C.eye, w: C.white });
   g.blit(e, 5, 9).blit(e, 11, 9);
   g.set(7, 12, KIKO.dark).set(10, 12, KIKO.dark).rect(8, 13, 2, 1, KIKO.dark);
   g.rect(4, 11, 1, 2, C.blush).rect(13, 11, 1, 2, C.blush);
   const h = new Grid(18, 16);
   h.ellipse(9, 5, 3.6, 3.9, C.straw).rect(0, 6, 18, 5, null);
   h.rect(6, 5, 6, 1, HAT_BAND).set(7, 3, C.strawLight).set(8, 3, C.strawLight);
   h.rect(4, 6, 10, 1, C.straw).rect(4, 6, 4, 1, C.strawLight).rect(5, 7, 8, 1, C.strawDark);
   return over(g, h, 0.7);
}

function headTala(): Grid {
   const g = new Grid(20, 14);
   for (const s of [-1, 1] as const) {
      g.ellipse(10 + s * 6, 4.4, 3, 3.2, TALA.fur);
      g.ellipse(10 + s * 6, 4.8, 1.8, 2, TALA.earIn);
   }
   const s = new Grid(20, 14);
   lump(s, 10, 8, 6.4, 4.95, TALA.fur, TALA.dark, TALA.light);
   s.ellipse(10, 11, 2.6, 1.6, TALA.belly, true);
   over(g, s);
   const e = fromRows(['.rrr.', 'raaar', 'rwkar', 'rkkar', '.rrr.'], { r: TALA.ring, a: TALA.amber, k: C.eye, w: C.white });
   g.blit(e, 4, 4).blit(e, 11, 4);
   g.rect(9, 9, 2, 1, C.pinkDark).rect(9, 11, 2, 1, TALA.ring);
   g.set(5, 10, C.blush).set(14, 10, C.blush);
   return g;
}

const HEAD: Record<FriendId, () => Grid> = { pio: headPio, kiko: headKiko, tala: headTala };

const HEADS: Partial<Record<FriendId, Frame>> = {};
/** A small face for score bars, about 13 px tall, anchored at its bottom centre. */
export function friendHead(id: FriendId): Frame {
   return (HEADS[id] ??= frame(`friend/${id}/head`, () => HEAD[id]().outline(shadeOf)));
}
