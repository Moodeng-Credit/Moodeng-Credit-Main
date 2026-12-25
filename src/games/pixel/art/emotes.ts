// Emote bubbles for the pixel games: a little speech bubble that pops over a character's head with one sign in
// it (! ? a heart, zzz ...). Picture only. Typed by hand as pixel rows, made once on first use and then only copied.
//
//    put(ctx, emote('heart', at(EMOTE_CLIP, secondsSinceItPopped)), headX, headTopY - 1)
//
// - emote(kind, frame): frames 0-2 are the pop-in (played once), frames 3-4 the hold (repeats, slower);
//   at(EMOTE_CLIP, seconds) does that for you
// - every frame of every emote has the same size and anchor: the tip of the bubble's tail (bottom centre)
// - the bubble faces either way; no need to flip it
import { type Frame, frame, fromRows, Grid } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';

/** How a picture plays: `frames` pictures at `fps`; `loop` = starts again, otherwise it stays on the last one. */
export type Clip = {
   readonly frames: number;
   readonly fps: number;
   readonly loop: boolean;
   /** For a looping clip with a lead-in: frames before this play once, the rest repeat. */
   readonly loopFrom?: number;
   /** Speed of the repeating part, when it differs from `fps`. */
   readonly loopFps?: number;
};
/** One line of the sheet: every picture in this file by name (colourways as "name/kind"). */
export type Item = { readonly name: string; readonly clip: Clip; readonly get: (frame: number) => Frame };

/** Which frame of a clip to show `seconds` after it started. */
export function at(clip: Clip, seconds: number): number {
   const s = Math.max(0, seconds) || 0;
   if (clip.frames <= 1 || clip.fps <= 0) return 0;
   const n = Math.floor(s * clip.fps);
   if (!clip.loop) return Math.min(clip.frames - 1, n);
   const from = clip.loopFrom ?? 0;
   if (n < from) return n;
   const later = Math.max(0, s - from / clip.fps);
   return from + (Math.floor(later * (clip.loopFps ?? clip.fps)) % (clip.frames - from));
}

/** True once a one-shot clip has finished (looping clips never do). */
export function ended(clip: Clip, seconds: number): boolean {
   return !clip.loop && (clip.fps <= 0 || seconds >= clip.frames / clip.fps);
}

type Pal = Readonly<Record<string, string>>;
type Anchor = 'feet' | 'mid' | 'top' | readonly [number, number];

/** fromRows, but a typo (a short row, a letter with no colour) stops loudly instead of leaving a hole. */
function art(rows: readonly string[], pal: Pal): Grid {
   const w = rows[0].length;
   for (const r of rows) {
      if (r.length !== w) throw new Error(`pixel row "${r}" is ${r.length} wide, not ${w}`);
      for (const ch of r) if (ch !== '.' && !pal[ch]) throw new Error(`pixel row "${r}" uses "${ch}", which has no colour`);
   }
   return fromRows(rows, pal);
}

/** One clip's pictures: made on first use, kept, and handed out by frame number without making anything new. */
function strip(key: string, clip: Clip, anchor: Anchor, make: (i: number) => Grid): (f: number) => Frame {
   const kept: (Frame | undefined)[] = [];
   const n = clip.frames;
   return (f) => {
      const whole = Math.floor(f) || 0;
      const i = clip.loop ? ((whole % n) + n) % n : Math.max(0, Math.min(n - 1, whole));
      let got = kept[i];
      if (!got) {
         const g = make(i);
         const ax = typeof anchor === 'string' ? Math.floor(g.w / 2) : anchor[0];
         const ay = typeof anchor !== 'string' ? anchor[1] : anchor === 'feet' ? g.h : anchor === 'mid' ? Math.floor(g.h / 2) : 0;
         got = frame(`${key}:${i}`, () => g, ax, ay);
         kept[i] = got;
      }
      return got;
   };
}

/** Every emote plays the same way: 3 frames of pop-in at 12 a second, then frames 3-4 repeat at 3 a second. */
export const EMOTE_CLIP: Clip = { frames: 5, fps: 12, loop: true, loopFrom: 3, loopFps: 3 };

export const EMOTE_KINDS = ['exclaim', 'question', 'heart', 'zzz', 'angry', 'music', 'sweat', 'sparkle', 'dots', 'bread'] as const;
export type EmoteKind = (typeof EMOTE_KINDS)[number];

// ───────────────────────── the bubble ─────────────────────────

const BOX_W = 15;
const BOX_H = 14;
const BUBBLE_PAL: Pal = { o: C.inkSoft, w: C.white, s: '#dcd8ea' };
// prettier-ignore
const BUBBLE_TINY = [
   '.ooo.',
   'owwwo',
   'owwso',
   '.owo.',
   '..o..'
];
// prettier-ignore
const BUBBLE_HALF = [
   '..ooooo..',
   '.owwwwwo.',
   'owwwwwwwo',
   'owwwwwwwo',
   'owwwwwwso',
   '.ossssso.',
   '..oowoo..',
   '...owo...',
   '....o....'
];
/** A touch wider and lower than the resting bubble: the squash as it lands. */
// prettier-ignore
const BUBBLE_WIDE = [
   '..ooooooooooo..',
   '.owwwwwwwwwwwo.',
   'owwwwwwwwwwwwwo',
   'owwwwwwwwwwwwwo',
   'owwwwwwwwwwwwwo',
   'owwwwwwwwwwwwwo',
   'owwwwwwwwwwwwso',
   '.ossssssssssso.',
   '..ooooowooooo..',
   '......owo......',
   '.......o.......'
];
// prettier-ignore
const BUBBLE = [
   '..ooooooooo..',
   '.owwwwwwwwwo.',
   'owwwwwwwwwwwo',
   'owwwwwwwwwwwo',
   'owwwwwwwwwwwo',
   'owwwwwwwwwwwo',
   'owwwwwwwwwwwo',
   'owwwwwwwwwwso',
   '.ossssssssso.',
   '..oooowoooo..',
   '.....owo.....',
   '......o......'
];
const BUBBLES = [BUBBLE_TINY, BUBBLE_HALF, BUBBLE_WIDE, BUBBLE, BUBBLE];

// ───────────────────────── the signs ─────────────────────────

const RED = C.tie;
const BLUE = '#3f7fd0';
/** a, b = the two hold pictures; or one picture that bobs 1 px (`lift`). */
type Sign = { readonly pal: Pal; readonly a: readonly string[]; readonly b?: readonly string[]; readonly lift?: boolean };
// prettier-ignore
const SIGNS: Record<EmoteKind, Sign> = {
   exclaim: {
      pal: { r: RED, h: '#f58a62' },
      a: ['hr', 'hr', 'rr', 'rr', '..', 'rr'],
      b: ['hr', 'hr', 'rr', 'rr', 'rr', '..', 'rr']
   },
   question: {
      pal: { b: BLUE, h: '#7fb2f0' },
      a: ['.hhb.', 'hb.bb', '...bb', '..bb.', '.....', '..bb.'],
      lift: true
   },
   heart: {
      pal: { b: C.tongue, h: '#ffc4ce', d: '#c44a66' },
      a: ['.bb.bb.', 'bhbbbbb', 'bbbbbbd', '.bbbbd.', '..bbd..', '...d...'],
      b: ['.b.b.', 'bhbbd', 'bbbbd', '.bbd.', '..d..']
   },
   zzz: {
      pal: { z: C.purple, y: '#a598fb' },
      a: ['.....yyyy', '.......y.', '......y..', 'zzzzzyyyy', '...z.....', '..z......', '.z.......', 'zzzzz....'],
      b: ['.....yyyy', '.......y.', '......y..', '.zzzzyyyy', '....z....', '...z.....', '..z......', '.zzzzz...']
   },
   angry: {
      pal: { r: RED },
      a: ['..r.r..', '..r.r..', 'rrr.rrr', '.......', 'rrr.rrr', '..r.r..', '..r.r..'],
      b: ['.r.r.', '.r.r.', 'rr.rr', '.....', 'rr.rr', '.r.r.']
   },
   music: {
      pal: { n: C.purple, l: '#a598fb' },
      a: ['..nnnnn', '..nnnnn', '..n...n', '..n...n', 'lnn.lnn', 'nnn.nnn'],
      lift: true
   },
   sweat: {
      pal: { b: C.waterLight, h: C.foam, d: C.water },
      a: ['..b..', '..b..', '.hbb.', 'hhbbd', 'hbbbd', '.bdd.'],
      b: ['..b..', '..b..', '.hbb.', '.hbb.', 'hhbbd', 'hbbbd', '.bdd.']
   },
   sparkle: {
      pal: { y: C.gold, h: C.goldLight, d: C.goldDark },
      a: ['...y.....', '...y...d.', '..yhy.ddd', 'yyhhhyyd.', '..yhy....', '...y.....', '...y.....'],
      b: ['.......y.', '...d...y.', '..dyd.yyy', '...d...y.', '.......y.', '.........', '.........']
   },
   dots: {
      pal: { k: C.inkSoft },
      a: ['kk......', 'kk.kk.kk', '...kk.kk'],
      b: ['...kk...', 'kk.kk.kk', 'kk....kk']
   },
   bread: {
      pal: { b: C.bread, h: C.breadLight, d: C.breadDark, k: '#7d4f22' },
      a: ['..kkkkk..', '.khhhbbk.', 'khhbbbbbk', 'khbbbbbdk', 'kbbbbbddk', '.kkkkkkk.'],
      lift: true
   }
};

/** One frame of an emote: the bubble stands on its tail at the bottom of the box, the sign sits in its middle. */
function emoteGrid(kind: EmoteKind, i: number): Grid {
   const g = new Grid(BOX_W, BOX_H);
   const shell = art(BUBBLES[i], BUBBLE_PAL);
   g.blit(shell, (BOX_W - shell.w) / 2, BOX_H - shell.h);
   if (i < 2) return g;
   const s = SIGNS[kind];
   const sign = art(i === 4 && s.b ? s.b : s.a, s.pal);
   // the bubble's clear inside is 8 rows high, starting one row under its top edge
   const top = BOX_H - shell.h + 1;
   const y = top + Math.ceil((shell.h - 4 - sign.h) / 2) + (s.lift && i === 3 ? 1 : 0);
   return g.blit(sign, Math.round((BOX_W - sign.w) / 2), y);
}
const emoteBy = Object.fromEntries(EMOTE_KINDS.map((k) => [k, strip(`emo:${k}`, EMOTE_CLIP, 'feet', (i) => emoteGrid(k, i))])) as Record<
   EmoteKind,
   (f: number) => Frame
>;
/** A reaction bubble, 13 × 12 in a 15 × 14 box; anchor = the tip of its tail. Frames 0-2 pop in, 3-4 hold. */
export const emote = (kind: EmoteKind, f: number): Frame => emoteBy[kind](f);

export const EMOTES: readonly Item[] = EMOTE_KINDS.map((k): Item => ({ name: k, clip: EMOTE_CLIP, get: (f) => emote(k, f) }));
