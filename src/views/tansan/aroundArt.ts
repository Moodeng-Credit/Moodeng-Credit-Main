// The code-drawn pictures in the HTML around the races: the fiesta square behind the picker and the podium, the
// four stalls, the Pandesal basket, the small heads, and the poses of Moodeng only these screens need.
// Every function takes seconds and hands back a kept picture, so nothing is made twice. The picture at 0 seconds
// is always a good one to stand still on: that is the only one shown when motion is turned off.
import { cloud, food, nipaHut, palm } from '@/games/pixel/art/props';
import { friendAt, friendHead } from '@/games/pixel/chars/friends';
import { MOO_CLIPS, moodeng, moodengAt } from '@/games/pixel/chars/moodeng';
import { drawMoodeng, MOO_BOX, MOO_REST, type MooPose } from '@/games/pixel/chars/moodengParts';
import { SHARK_TUG_HAND, sharkTug } from '@/games/pixel/chars/shark';
import { type Frame, frame, Grid, mix, put, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';
import type { Ctx } from '@/games/pixel/stage';
import type { RivalId } from '@/views/tansan/config';
import { drawFlags, groundShadow, hash, paintRidge, paintSky, paintString } from '@/views/tansan/render/eatArt';

const MADE = new Map<string, Frame>();
/** Several pictures put together into one, made once per key. The anchor is the bottom middle. */
function compose(key: string, w: number, h: number, draw: (c: Ctx) => void): Frame {
   const have = MADE.get(key);
   if (have) return have;
   let cv: HTMLCanvasElement | null = null;
   try {
      const made = document.createElement('canvas');
      made.width = w;
      made.height = h;
      const c = made.getContext('2d');
      if (c) {
         draw(c);
         cv = made;
      }
   } catch {
      // no canvas here (tests, very old browsers): an empty picture of the right size
   }
   const f: Frame = { cv, w, h, ax: Math.floor(w / 2), ay: h };
   MADE.set(key, f);
   return f;
}
/** Which of `n` pictures shows after `seconds`, going round for ever. */
const turn = (seconds: number, fps: number, n: number) => Math.floor(Math.max(0, seconds) * fps + 1e-6) % n;

// ───────────────────────── the fiesta square ─────────────────────────

const SQ_W = 220;
const SQ_H = 100;
const SQ_N = 8;
const GROUND = 76;

/** Sky, hills, the chapel and the square itself, painted once. The outer 25 columns only show on wide phones. */
function paintSquare(): Grid {
   const g = new Grid(SQ_W, SQ_H);
   paintSky(g, 0, 66, ['#5db9e8', '#93d5ef', '#c8ecf0', '#fff3d2'], 3);
   g.rect(0, 66, SQ_W, SQ_H, '#fff3d2');
   paintRidge(g, (x) => 52 + 7 * Math.sin(x * 0.035 + 2.2) + 3 * Math.sin(x * 0.09), '#a9d3dc', '#c9e6e6', GROUND);
   paintRidge(g, (x) => 61 + 5 * Math.sin(x * 0.05 + 0.4) + 2 * Math.sin(x * 0.13), '#9ccf9f', '#c0e5ae', GROUND);
   paintRidge(g, (x) => 69 + 2.5 * Math.sin(x * 0.07 + 4), '#86c26a', '#b5e07e', GROUND);

   // the chapel: a nave with a tiled roof and a bell tower on its left
   const x0 = 131;
   const wall = '#fbf3df';
   const side = '#e4d3b1';
   const tile = '#d9704f';
   const tileD = '#b24f38';
   g.rect(x0 + 11, 54, 28, 23, wall).rect(x0 + 35, 54, 4, 23, side);
   g.poly(
      [
         [x0 + 8, 55],
         [x0 + 15, 44],
         [x0 + 35, 44],
         [x0 + 42, 55]
      ],
      tile
   );
   g.rect(x0 + 8, 54, 34, 1, tileD).rect(x0 + 15, 44, 20, 1, '#f09a78');
   for (let i = 0; i < 5; i++) g.line(x0 + 17 + i * 4, 46, x0 + 14 + i * 5.4, 53, tileD);
   g.rect(x0 + 19, 60, 4, 7, '#6aa0b8')
      .rect(x0 + 28, 60, 4, 7, '#6aa0b8')
      .rect(x0 + 19, 60, 4, 1, side)
      .rect(x0 + 28, 60, 4, 1, side);
   g.rect(x0, 33, 14, 44, wall).rect(x0 + 11, 33, 3, 44, side);
   g.rect(x0 - 1, 46, 16, 2, side)
      .rect(x0 - 1, 60, 16, 2, side)
      .rect(x0 - 1, 32, 16, 2, side);
   g.poly(
      [
         [x0 - 2, 32],
         [x0 + 7, 21],
         [x0 + 16, 32]
      ],
      tile
   );
   g.rect(x0 - 2, 31, 18, 1, tileD).line(x0 + 1, 28, x0 + 6, 22, '#f09a78');
   g.rect(x0 + 6, 16, 2, 6, C.gold).rect(x0 + 5, 18, 4, 1, C.gold);
   g.ellipse(x0 + 7, 39, 3, 4, '#5f7f96').rect(x0 + 4, 39, 6, 5, '#5f7f96');
   g.ellipse(x0 + 7, 40, 1.8, 1.8, C.gold).rect(x0 + 5, 41, 4, 1, C.goldDark);
   g.rect(x0 + 5, 52, 4, 5, '#6aa0b8');
   g.ellipse(x0 + 7, 69, 3, 3.4, '#7b5236')
      .rect(x0 + 4, 69, 6, 8, '#7b5236')
      .rect(x0 + 7, 67, 1, 10, '#5b3a26');

   // the square: a strip of grass, then sunny ground
   for (let x = 0; x < SQ_W; x++) {
      const top = GROUND - (hash(x, 5) < 0.3 ? 1 : 0);
      g.rect(x, top, 1, 5, '#8fce57');
      g.set(x, top, '#c3ec84');
      if (hash(x, 9) < 0.35) g.set(x, GROUND + 3, '#6fb244');
   }
   g.rect(0, GROUND + 4, SQ_W, SQ_H, '#f0dba4').rect(0, GROUND + 4, SQ_W, 1, '#cdb173');
   for (let x = 0; x < SQ_W; x++)
      for (let y = GROUND + 6; y < SQ_H; y++) {
         const q = hash(x, y);
         if (q < 0.03) g.set(x, y, '#dcc385');
         else if (q > 0.975) g.set(x, y, '#fbf0cb');
      }
   for (const s of STRINGS) paintString(g, s[0], s[1], s[2], s[3], s[4], '#7d6a5c');
   return g;
}
/** The two strings of bunting: from x, to x, height at each end, how far it sags. */
const STRINGS = [
   [-2, 122, 4, 22, 9],
   [118, 222, 21, 6, 9]
] as const;

/** The fiesta square, flags and palms stirring: 220 × 100. */
export function squareAt(seconds: number): Frame {
   const n = turn(seconds, 4, SQ_N);
   return compose(`around/square/${n}`, SQ_W, SQ_H, (c) => {
      const back = frame('around/square', paintSquare, 0, 0);
      put(c, back, 0, 0);
      put(c, cloud('medium'), 160, 15);
      put(c, cloud('small'), 84, 26);
      put(c, nipaHut(), 62, 80);
      put(c, palm(n >> 1), 196, 82);
      put(c, palm((n >> 1) + 2), 24, 81, true);
      const t = (n / SQ_N) * ((Math.PI * 2) / 3.2);
      for (const s of STRINGS) drawFlags(c, s[0], s[1], s[2], s[3], s[4], t, false, 10);
   });
}

// ───────────────────────── Moodeng, in the poses only these screens need ─────────────────────────

type Size = 'S' | 'L';
const posed = (key: string, size: Size, pose: Partial<MooPose>): Frame =>
   frame(`around/moo/${size}/${key}`, () => drawMoodeng('down', size, { ...MOO_REST, ...pose }), MOO_BOX[size].ax, MOO_BOX[size].ay);

const WAVE: readonly Partial<MooPose>[] = [
   { armA: 142, armB: 20, eyes: 'happy', mouth: 0.5, tilt: -1 },
   { armA: 126, armB: 20, eyes: 'happy', mouth: 0.5, tilt: -1, bell: 1 },
   { armA: 142, armB: 24, eyes: 'open', mouth: 0.5, sink: 1 },
   { armA: 126, armB: 20, eyes: 'open', mouth: 0.5, bell: -1 }
];
/** Waving hello for a moment, then standing about, and again. */
export function mooWaveAt(seconds: number, size: Size = 'L'): Frame {
   const s = Math.max(0, seconds) % 4.2;
   if (s >= 2.2) return moodengAt('down', 'idle', s - 2.2, size);
   const n = turn(s, 6, 4);
   return posed(`wave${n}`, size, WAVE[n]);
}
/** Thinking it over, a hand by her cheek. */
export function mooThinkAt(seconds: number, size: Size = 'L'): Frame {
   const n = turn(seconds, 1.2, 4);
   return posed(`think${n}`, size, {
      armB: 144,
      look: 1,
      mouth: 0,
      tilt: n === 2 ? 1 : 0,
      eyes: n === 3 ? 'closed' : 'open',
      ear: n === 2 ? 1 : 0
   });
}
/** Jumping for joy; starts with her hands up. */
export const mooCheerAt = (seconds: number, size: Size = 'S'): Frame => moodengAt('down', 'cheer', seconds + 2 / MOO_CLIPS.cheer.fps, size);
export const mooIdleAt = (seconds: number, size: Size = 'S'): Frame => moodengAt('down', 'idle', seconds, size);
/** Fourth: a small sigh, then chin up with a brave smile and a fist in the air now and then. */
export function mooBraveAt(seconds: number, size: Size = 'L'): Frame {
   const s = Math.max(0, seconds);
   if (s < 1.1) return moodengAt('down', 'sad', s, size);
   const n = turn(s - 1.1, 5, 8);
   if (n > 3) return moodengAt('down', 'idle', n / 8, size);
   return posed(`brave${n % 2}`, size, {
      armB: n % 2 ? 134 : 122,
      armA: 22,
      eyes: 'happy',
      mouth: 0.3,
      ear: 1,
      sink: n % 2 ? -1 : 0,
      beret: n % 2
   });
}
/** The brave smile alone, for standing still. */
export const mooBraveStill = (size: Size = 'L'): Frame =>
   posed('brave1', size, { armB: 134, armA: 22, eyes: 'happy', mouth: 0.3, ear: 1, sink: -1, beret: 1 });

/** Someone on the podium: the winner jumps, the others are pleased to be there. */
export function podiumAt(id: 'you' | RivalId, won: boolean, seconds: number): Frame {
   if (id === 'you') return won ? mooCheerAt(seconds) : mooIdleAt(seconds);
   return friendAt(id, won ? 'cheer' : 'idle', seconds + (won ? 0.2 : 0));
}

// ───────────────────────── heads ─────────────────────────

/** Her head alone, from the small rig: the same face as in the games. */
const mooFace = (): Frame =>
   frame('around/head/moo', () => {
      const whole = drawMoodeng('down', 'S', { ...MOO_REST, mouth: 0.3 });
      const chin = 27;
      const cut = new Grid(whole.w, whole.h);
      for (let y = 0; y <= chin; y++) for (let x = 0; x < whole.w; x++) cut.px[y * whole.w + x] = whole.at(x, y);
      const box = cut.bounds() ?? { x: 0, y: 0, w: 1, h: 1 };
      const g = new Grid(box.w, box.h + 1).blit(cut, -box.x, -box.y);
      // close the chin with a soft line, one pixel in at each end
      const last = box.h - 1;
      for (let x = 1; x < box.w - 1; x++)
         if (g.has(x, last) && g.has(x - 1, last) && g.has(x + 1, last)) g.px[(last + 1) * box.w + x] = shadeOf(g.at(x, last));
      return g;
   });

/** A flat shape of the picture grown by `r` pixels, in one colour. */
function grown(f: Frame, r: number, color: string): HTMLCanvasElement {
   const cv = document.createElement('canvas');
   cv.width = f.w + r * 2;
   cv.height = f.h + r * 2;
   const c = cv.getContext('2d');
   if (!c) return cv;
   for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) if (Math.abs(dx) + Math.abs(dy) <= r + (r > 1 ? 1 : 0)) put(c, f, f.ax + r + dx, f.ay + r + dy);
   c.globalCompositeOperation = 'source-in';
   c.fillStyle = color;
   c.fillRect(0, 0, cv.width, cv.height);
   return cv;
}
const FACE_W = 26;
/** A face as a sticker: rims all round (the first one nearest), so it reads on the bar and on her purple row. */
function sticker(key: string, f: Frame, rims: readonly string[]): Frame {
   const m = rims.length;
   // one width for all of them, so the names next to them line up
   const w = Math.max(FACE_W, f.w + m * 2);
   const x = Math.floor(w / 2) - f.ax;
   return compose(key, w, f.h + m * 2, (c) => {
      for (let r = m; r > 0; r--) c.drawImage(grown(f, r, rims[r - 1]), x - r, m - r);
      put(c, f, x + f.ax, f.ay + m);
   });
}

/** A small face for the course and the result rows: a white rim, or a purple one for the token that is you. */
export function headOf(id: 'you' | RivalId, me = false): Frame {
   const f = id === 'you' ? mooFace() : friendHead(id);
   return sticker(`around/head/${id}/${me ? 'me' : 'rim'}`, f, [me ? C.purple : C.white]);
}

// ───────────────────────── the stalls ─────────────────────────

export type StallId = 'munch' | 'bite' | 'tug' | 'chomp';
const ST_W = 64;
const ST_H = 54;
const COUNTER = 42;
const MID = ST_W / 2;
const AWNING: Record<StallId, string> = { munch: '#f5b32e', bite: '#86c440', tug: '#a08cf0', chomp: '#45b9e6' };

/** Behind whoever is in the stall: the back wall and two posts. */
function stallBack(id: StallId): Grid {
   const g = new Grid(ST_W, ST_H);
   const c = AWNING[id];
   const wall = mix(c, '#fff8e6', 0.72);
   g.rect(6, 10, ST_W - 12, COUNTER - 8, wall);
   for (let x = 14; x < ST_W - 8; x += 9) g.rect(x, 10, 1, COUNTER - 8, mix(wall, c, 0.22));
   g.rect(6, 14, ST_W - 12, 5, mix(wall, C.ink, 0.22)).rect(6, 19, ST_W - 12, 1, mix(wall, C.ink, 0.1));
   if (id === 'munch')
      for (const x of [9, 49]) {
         g.rect(x, 12, 5, COUNTER - 11, C.bamboo)
            .rect(x, 12, 1, COUNTER - 11, C.bambooLight)
            .rect(x + 4, 12, 1, COUNTER - 11, C.bambooDark);
         for (let y = 21; y < COUNTER; y += 9) g.rect(x, y, 5, 1, '#4c8a34').rect(x, y + 1, 5, 1, C.bambooLight);
         const s = x < MID ? 1 : -1;
         g.line(x + (s > 0 ? 5 : -1), 26, x + (s > 0 ? 8 : -4), 28, C.leaf, 1).set(x + (s > 0 ? 6 : -2), 25, C.leafLight);
      }
   for (const x of [3, ST_W - 7])
      g.rect(x, 10, 4, ST_H - 12, C.woodLight)
         .rect(x, 10, 1, ST_H - 12, '#e0ad70')
         .rect(x + 3, 10, 1, ST_H - 12, C.wood);
   return g.outline(shadeOf);
}
/** In front: the counter with its cloth, and the striped awning over the top. */
function stallFront(id: StallId): Grid {
   const c = AWNING[id];
   const pale = '#fff6e2';
   const g = new Grid(ST_W, ST_H);
   for (let x = 2; x < ST_W - 2; x++) {
      const on = Math.floor((x - 2) / 6) % 2 === 0;
      const k = (x - 2) % 6;
      g.rect(x, COUNTER + 3, 1, 8, on ? mix(c, C.ink, 0.06) : pale);
      if (k === 5) g.rect(x, COUNTER + 3, 1, 8, on ? mix(c, C.ink, 0.22) : '#e8dabb');
   }
   g.rect(2, COUNTER + 3, ST_W - 4, 1, mix(c, C.ink, 0.35)).rect(2, COUNTER + 10, ST_W - 4, 1, mix(c, C.ink, 0.3));
   g.rect(1, COUNTER, ST_W - 2, 3, C.woodLight)
      .rect(1, COUNTER, ST_W - 2, 1, '#ecc088')
      .rect(1, COUNTER + 2, ST_W - 2, 1, C.wood);
   const roof = new Grid(ST_W, ST_H);
   for (let x = 1; x < ST_W - 1; x++) {
      const i = x - 1;
      const on = Math.floor(i / 7) % 2 === 0;
      const top = i < 2 || i > ST_W - 5 ? 4 : i < 4 || i > ST_W - 7 ? 3 : 2;
      const hem = 13 + [0, 1, 2, 2, 2, 1, 0][i % 7];
      const base = on ? c : pale;
      roof.rect(x, top, 1, hem - top, base);
      roof.rect(x, top, 1, 2, on ? mix(c, C.white, 0.42) : C.white);
      roof.rect(x, 11, 1, hem - 11, on ? mix(c, C.ink, 0.17) : '#ecdcb8');
      if (i % 7 === 0 && i > 0) roof.rect(x, top + 2, 1, 11 - top - 2, on ? mix(c, C.white, 0.2) : '#f7ead0');
   }
   return g.outline(shadeOf).blit(roof.outline(shadeOf), 0, 0);
}
/** A bamboo stick to nibble, `n` pixels of it left. */
const stick = (n: number): Frame =>
   frame(
      `around/stick/${n}`,
      () => {
         const g = new Grid(20, 9);
         g.rect(1, 3, n, 4, C.bamboo).rect(1, 3, n, 1, C.bambooLight).rect(1, 6, n, 1, C.bambooDark);
         for (let x = 5; x < n; x += 6) g.rect(x, 3, 1, 4, '#4c8a34');
         g.line(n - 1, 2, n + 2, 1, C.leaf).set(n + 1, 2, C.leafLight);
         return g.outline(shadeOf);
      },
      0,
      5
   );
/** The loan shark's fin gliding along behind the counter. */
const fin = (): Frame =>
   frame('around/fin', () => {
      const g = new Grid(13, 11);
      g.poly(
         [
            [1, 10],
            [3, 4],
            [7, 1],
            [8, 5],
            [11, 10]
         ],
         C.shark
      );
      g.line(3, 8, 6, 2, '#b4c3d2').line(8, 5, 10, 9, C.sharkDark);
      return g.outline(shadeOf);
   });

type StallClip = { n: number; fps: number; draw: (c: Ctx, i: number) => void };
/** Where the bread is on its way into her mouth in Big Bite, picture by picture, and what she does about it. */
const FALL: readonly (readonly [number, number])[] = [
   [49, 20],
   [46, 22],
   [40, 27],
   [32, 34]
];
const CHOMP_AT = [0, 1, 1, 2, 3, 4, 5, 5] as const;
const crumbs = (c: Ctx, i: number, colors: readonly string[]) => {
   for (let k = 0; k < 3; k++) {
      c.fillStyle = colors[k];
      c.fillRect(MID - 10 + k * 8 + (i % 2) * (k - 1) * 2, 35 + ((i + k) % 3), 1, 1);
   }
};
const REST: Record<StallId, StallClip> = {
   munch: {
      n: 16,
      fps: 8,
      draw: (c, i) => {
         put(c, moodeng('down', 'idle', i, 'S'), MID, 50);
         put(c, stick(13), MID + 1, 38 + (i > 3 && i < 12 ? 1 : 0));
      }
   },
   bite: {
      n: 8,
      fps: 5,
      draw: (c, i) => {
         put(c, moodeng('down', 'catch', [0, 0, 1, 1, 0, 0, 3, 3][i], 'S'), MID - 5, 53);
         put(c, food('pandesal'), 47, 24 + [0, 0, 1, 1, 1, 0, -1, -1][i]);
      }
   },
   tug: { n: 4, fps: 4, draw: (c, i) => tugger(c, 'pull', i, 0) },
   chomp: {
      n: 16,
      fps: 8,
      draw: (c, i) => {
         put(c, fin(), 47 + (i > 7 ? 1 : 0), COUNTER + 2);
         put(c, moodeng('down', 'idle', i, 'S'), MID - 5, 50);
      }
   }
};
const LIVELY: Record<StallId, StallClip> = {
   munch: {
      n: 8,
      fps: 8,
      draw: (c, i) => {
         put(c, moodeng('down', 'munch', i, 'S'), MID, 50);
         put(c, stick(15 - (i >> 1) * 2), MID + 1 - (i % 2), 35 + (i % 2));
         crumbs(c, i, [C.bambooLight, C.leaf, C.bamboo]);
      }
   },
   bite: {
      n: 8,
      fps: 9,
      draw: (c, i) => {
         put(c, moodeng('down', 'chomp', CHOMP_AT[i], 'S'), MID - 5, 53);
         if (i < FALL.length) put(c, food('pandesal'), FALL[i][0], FALL[i][1]);
         if (i > 3 && i < 7) crumbs(c, i, [C.breadLight, C.bread, C.breadLight]);
      }
   },
   tug: { n: 4, fps: 8, draw: (c, i) => tugger(c, 'strain', i, [0, 1, 2, 1][i]) },
   chomp: {
      n: 12,
      fps: 10,
      draw: (c, i) => {
         // the fin comes closer, she snaps, it dives
         const near = [0, 2, 4, 6, 6, 6, 5, 4, 3, 2, 1, 0][i];
         const down = [0, 0, 0, 1, 5, 9, 11, 11, 9, 6, 3, 1][i];
         put(c, fin(), 50 - near, COUNTER + 2 + down);
         put(c, moodeng('down', 'chomp', [0, 0, 0, 1, 2, 3, 4, 4, 5, 5, 5, 5][i], 'S'), MID - 5, 50);
      }
   }
};
/** The loan shark hauling on a rope that runs out of the stall. */
function tugger(c: Ctx, pose: 'pull' | 'strain', i: number, dx: number): void {
   const x = 27 + dx;
   const y = 51;
   const hx = x + SHARK_TUG_HAND[0];
   const hy = y + SHARK_TUG_HAND[1];
   put(c, sharkTug(pose, i), x, y);
   for (let k = 0; hx + k < ST_W; k++) {
      c.fillStyle = (k + i) % 4 < 2 ? '#e3c48a' : '#b98d4f';
      c.fillRect(hx + k, hy - 1, 1, 3);
      c.fillStyle = '#6b4a2a';
      c.fillRect(hx + k, hy + 2, 1, 1);
   }
}

/** A stall with its player inside: quiet at rest, busy when picked. 64 × 54. */
export function stallAt(id: StallId, busy: boolean, seconds: number): Frame {
   if (id === 'chomp' && !busy) {
      // never the picked one (it is a link), so it shows its chomp by itself now and then
      const s = Math.max(0, seconds) % 3.6;
      if (s >= 2.4) return stallAt(id, true, s - 2.4);
   }
   const clip = (busy ? LIVELY : REST)[id];
   const i = turn(seconds, clip.fps, clip.n);
   return compose(`around/stall/${id}/${busy ? 'on' : 'off'}/${i}`, ST_W, ST_H, (c) => {
      groundShadow(c, MID, ST_H - 1, 30, 1, 0.18);
      put(
         c,
         frame(`around/stall/${id}/back`, () => stallBack(id), 0, 0),
         0,
         0
      );
      c.save();
      c.beginPath();
      // the player stays inside; only the rope may leave on the right
      c.rect(6, 6, id === 'tug' ? ST_W - 6 : ST_W - 12, COUNTER - 5);
      c.clip();
      clip.draw(c, i);
      c.restore();
      put(
         c,
         frame(`around/stall/${id}/front`, () => stallFront(id), 0, 0),
         0,
         0
      );
   });
}

// ───────────────────────── the Pandesal basket ─────────────────────────

const BK_W = 62;
const BK_H = 46;
/** Where each roll lies, front row first; the back ones are drawn first. */
const ROLLS: readonly (readonly [number, number])[] = [
   [31, 16],
   [18, 17],
   [44, 17],
   [25, 9],
   [38, 9],
   [12, 11],
   [50, 11],
   [31, 4]
];
function basketFront(): Grid {
   const g = new Grid(BK_W, BK_H);
   const tan = '#d8a659';
   const tanD = '#a9742a';
   const tanL = '#f0cc86';
   for (let y = 20; y < BK_H - 2; y++) {
      const u = (y - 20) / (BK_H - 22);
      const half = Math.round(27 - 6 * u * u);
      for (let x = MIDB - half; x < MIDB + half; x++) {
         const row = Math.floor((y - 20) / 3);
         const on = (Math.floor(x / 4) + row) % 2 === 0;
         const k = (y - 20) % 3;
         g.set(x, y, k === 2 ? tanD : on ? (k === 0 ? tanL : tan) : mix(tan, tanD, 0.45));
      }
      g.rect(MIDB + half - 3, y, 3, 1, mix(tanD, C.woodDark, 0.25));
   }
   // the cloth laid over the rim, its edge in soft points
   for (let x = 2; x < BK_W - 2; x++) {
      const u = (x - MIDB) / 29;
      const top = 19 + Math.round(3 * (1 - u * u));
      const hem = top + 7 + [0, 1, 2, 3, 3, 2, 1][x % 7];
      g.rect(x, top, 1, hem - top, '#fff8ea');
      g.rect(x, hem - 2, 1, 1, '#e9695a');
      g.rect(x, hem - 1, 1, 1, '#e6d6b6');
      if (x % 7 === 0) g.rect(x, top + 2, 1, hem - top - 4, '#eadcc0');
      g.set(x, top, C.white);
   }
   return g.outline(shadeOf);
}
const MIDB = BK_W / 2;
/** The basket with up to eight rolls in it. 62 × 46. */
export function basket(rolls: number): Frame {
   const n = Math.max(0, Math.min(ROLLS.length, Math.round(rolls)));
   return compose(`around/basket/${n}`, BK_W, BK_H, (c) => {
      groundShadow(c, MIDB, BK_H - 2, 24, 1, 0.22);
      c.fillStyle = '#8a5d2c';
      c.fillRect(5, 17, BK_W - 10, 6);
      c.fillStyle = '#efe2c6';
      c.fillRect(4, 15, BK_W - 8, 4);
      for (let i = n - 1; i >= 0; i--) put(c, food('pandesal'), ROLLS[i][0], ROLLS[i][1] + 1);
      put(c, frame('around/basket/front', basketFront, 0, 0), 0, 0);
   });
}
/** One roll, for prices and prizes. */
export const roll = (): Frame => food('pandesal');

// ───────────────────────── how to play ─────────────────────────

const HOW_W = 140;
const HOW_H = 66;
/** Bamboo Munch: she stands at a stalk and munches. */
export function howMunchAt(seconds: number): Frame {
   const i = turn(seconds, 8, 4);
   return compose(`around/how/munch/${i}`, HOW_W, HOW_H, (c) => {
      put(c, moodeng('side', 'munch', i, 'S'), 58, 61);
      const x = 73;
      for (let y = 0; y < HOW_H; y++) {
         const j = y % 16;
         c.fillStyle = j === 0 ? '#4c8a34' : C.bamboo;
         c.fillRect(x, y, 9, 1);
         c.fillStyle = C.bambooLight;
         c.fillRect(x + 1, y, 2, 1);
         c.fillStyle = C.bambooDark;
         c.fillRect(x + 7, y, 2, 1);
         c.fillStyle = '#35662a';
         c.fillRect(x - 1, y, 1, 1);
         c.fillRect(x + 9, y, 1, 1);
      }
      c.fillStyle = C.leaf;
      for (let k = 0; k < 3; k++) c.fillRect(70 - k * 3 - i, 44 + k * 3, 2, 1);
   });
}
/** Tug of War: the loan shark in the water, Moodeng on the sand, one rope. */
export function howTugAt(seconds: number): Frame {
   const i = turn(seconds, 8, 4);
   return compose(`around/how/tug/${i}`, HOW_W, HOW_H, (c) => {
      const d = [0, 1, 2, 1][i];
      const sx = 34 + d;
      put(c, sharkTug('strain', i), sx, 62);
      const mx = 112 + d;
      const from = sx + SHARK_TUG_HAND[0];
      const to = mx - 9;
      const y0 = 62 + SHARK_TUG_HAND[1];
      const y1 = 62 - 12;
      for (let x = from; x <= to; x++) {
         const y = Math.round(y0 + ((y1 - y0) * (x - from)) / (to - from));
         c.fillStyle = (x - d) % 4 < 2 ? '#e3c48a' : '#b98d4f';
         c.fillRect(x, y - 1, 1, 2);
         c.fillStyle = '#6b4a2a';
         c.fillRect(x, y + 1, 1, 1);
      }
      put(c, moodeng('side', 'pull', i, 'S'), mx, 62, true);
      c.fillStyle = '#efd9a0';
      c.fillRect(84, 62, HOW_W - 84, HOW_H - 62);
      c.fillStyle = C.water;
      c.fillRect(0, 60, 86, HOW_H - 60);
      c.fillStyle = C.foam;
      for (let x = 0; x < 86; x++) if ((x + d) % 9 < 5) c.fillRect(x, 60, 1, 1);
   });
}
/** Big Bite: her mouth wide open under the bread. */
export const howBiteAt = (seconds: number): Frame => moodeng('down', 'catch', turn(seconds, 8, 4), 'S');
