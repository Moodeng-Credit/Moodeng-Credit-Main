// One-shot effect animations for the pixel games, drawn over the scene: a splash, a ripple, a dust puff, a
// sparkle, a heart. Picture only. Shapes are typed by hand as pixel rows (rings and bursts are worked out),
// made once on first use and then only copied.
//
//    const f = at(EFFECT_CLIPS.splash, secondsSinceItStarted);
//    if (!ended(EFFECT_CLIPS.splash, secondsSinceItStarted)) put(ctx, splash(f), x, waterLineY);
//
// - a picture is (frame) => Frame, or (kind, frame) where there are sizes or colours
// - one-shots stop on their last frame, which is nearly empty: drop them once ended() says so. Looping ones
//   (speed lines, dizzy star, confetti, bubble) wrap, so any frame number is safe
// - all frames of one clip have the same size and anchor (a growing ring sits in a box of its largest size)
// - anchors: point effects = their centre; splash, dust and the rising heart = bottom centre (where they start);
//   sweat = bottom right corner (where the drop leaves the head); speed lines = middle of the right edge
// - sweat and speed lines are drawn for something moving RIGHT; pass flip to put() for left
// - no outlines: effects are light shapes laid over the scene, shaded so they read on water and on sand
import { type Frame, frame, fromRows, Grid, mix } from '@/games/pixel/grid';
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

/** Rows typed from the ground up: blank rows are added on top until the box is `h` tall. */
function onFloor(rows: readonly string[], h: number): string[] {
   const blank = '.'.repeat(rows[0].length);
   return [...Array.from({ length: h - rows.length }, () => blank), ...rows];
}

/**
 * Colour a one-colour shape by its edges, lit from the upper left: pixels open to the top / left get `hi`,
 * pixels open to the bottom / right get `lo`, the rest `base`. `floor` = the box's bottom edge counts as covered
 * (the shape stands in water or on the ground).
 */
function lit(g: Grid, hi: string, base: string, lo: string, floor = false): Grid {
   const out = new Grid(g.w, g.h);
   for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) {
         if (!g.has(x, y)) continue;
         const light = (g.has(x, y - 1) ? 0 : 1) + (g.has(x - 1, y) ? 0 : 1);
         const dark = (g.has(x, y + 1) || (floor && y === g.h - 1) ? 0 : 1) + (g.has(x + 1, y) ? 0 : 1);
         out.set(x, y, light > dark || light + dark === 4 ? hi : dark > light ? lo : base);
      }
   return out;
}

/** Colour a one-colour shape as a soft puff: a rim all the way round (darker on the lower right), light inside. */
function puffed(g: Grid, body: string, rim: string, rimDark: string): Grid {
   const out = new Grid(g.w, g.h);
   for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) {
         if (!g.has(x, y)) continue;
         const dark = !g.has(x, y + 1) || !g.has(x + 1, y);
         const light = !g.has(x, y - 1) || !g.has(x - 1, y);
         out.set(x, y, dark ? rimDark : light ? rim : body);
      }
   return out;
}

/**
 * A ring round the middle of a square box: lit (`hi`) on its upper-left half, `lo` on the rest.
 * `arcs` > 0 breaks it into that many dashes, each `fill` (0..1) of its share long, turned by `turn` (0..1).
 */
function ringOn(g: Grid, r: number, thick: number, hi: string, lo: string, arcs = 0, fill = 0.6, turn = 0): Grid {
   const c = g.w / 2;
   for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) {
         const dx = x + 0.5 - c;
         const dy = y + 0.5 - c;
         if (Math.abs(Math.hypot(dx, dy) - r) > thick / 2) continue;
         if (arcs) {
            const round = (Math.atan2(dy, dx) / (Math.PI * 2) + 1 + turn) % 1;
            if ((round * arcs) % 1 > fill) continue;
         }
         g.set(x, y, dx + dy < 0 ? hi : lo);
      }
   return g;
}

const MASK: Pal = { x: C.white };

export const EFFECT_CLIPS = {
   splash: { frames: 6, fps: 12, loop: false },
   ripple: { frames: 5, fps: 10, loop: false },
   dust: { frames: 5, fps: 12, loop: false },
   impact: { frames: 4, fps: 15, loop: false },
   sparkle: { frames: 4, fps: 10, loop: false },
   popRing: { frames: 4, fps: 14, loop: false },
   heart: { frames: 5, fps: 8, loop: false },
   sweat: { frames: 3, fps: 8, loop: false },
   speedLines: { frames: 3, fps: 12, loop: true },
   dizzyStar: { frames: 4, fps: 8, loop: true },
   confetti: { frames: 2, fps: 6, loop: true },
   bubble: { frames: 2, fps: 3, loop: true },
   bubblePop: { frames: 2, fps: 12, loop: false }
} as const satisfies Record<string, Clip>;

// water tones: white foam needs a blue shade under it or it vanishes on sand
const FOAM = '#bfe6fb';
const FOAM_LO = '#6bb8e6';
// dust: cream inside, a tan rim so it still shows on sand
const DUST = '#f8f1dc';
const DUST_RIM = '#d8c493';
const DUST_DARK = '#b0965e';

// ───────────────────────── splash (side-on) ─────────────────────────

const SPLASH_H = 16;
// prettier-ignore
const SPLASH_ROWS: readonly (readonly string[])[] = [
   [
      '........x......x........',
      '........xx....xx........',
      '.........xx..xx.........',
      '.........xxxxxx.........',
      '........xxxxxxxx........',
      '.......xxxxxxxxxx.......'
   ],
   [
      '....x..............x....',
      '........................',
      '.....x............x.....',
      '.....xx..........xx.....',
      '......xx........xx......',
      '......xx........xx......',
      '......xxx......xxx......',
      '.......xx......xx.......',
      '.......xxx....xxx.......',
      '.......xxx....xxx.......',
      '........xxx..xxx........',
      '........xxxxxxxx........',
      '.......xxxxxxxxxx.......',
      '......xxxxxxxxxxxx......'
   ],
   [
      '...x................x...',
      '........................',
      '......x..........x......',
      '........................',
      '....x..............x....',
      '....xx............xx....',
      '.....xx..........xx.....',
      '.....xx..........xx.....',
      '......x....xx....x......',
      '......xx...xx...xx......',
      '.......x..xxxx..x.......',
      '.......xx.xxxx.xx.......',
      '........xxxxxxxx........',
      '.......xxxxxxxxxx.......',
      '......xxxxxxxxxxxx......',
      '....xxxxxxxxxxxxxxxx....'
   ],
   [
      '...........xx...........',
      '...........xx...........',
      '........................',
      '.x.........xx.........x.',
      '...........xx...........',
      '....x......xx......x....',
      '...........xx...........',
      '..........xxxx..........',
      '..........xxxx..........',
      '..........xxxx..........',
      '.........xxxxxx.........',
      '.........xxxxxx.........',
      '........xxxxxxxx........',
      '....xxxxxxxxxxxxxxxx....',
      '..xxxxxxxxxxxxxxxxxxxx..'
   ],
   [
      '...........x............',
      '........................',
      '........................',
      '...........xx...........',
      '...........xx...........',
      'x.....................x.',
      '..........xxxx..........',
      '...x......xxxx.....x....',
      '.........xxxxxx.........',
      '...xxx.xxxxxxxxxx.xxx...',
      '.xxxxxxxxxxxxxxxxxxxxxx.'
   ],
   [
      '...........x............',
      '........................',
      '..........xx............',
      '..xx...xxx..xxxx...xx...'
   ]
];
/** Water thrown up where something drops in, seen from the side. 24 × 16, anchor = bottom centre (the water line). */
export const splash = strip('fx:splash', EFFECT_CLIPS.splash, 'feet', (i) =>
   lit(art(onFloor(SPLASH_ROWS[i], SPLASH_H), MASK), C.white, FOAM, FOAM_LO, true)
);

// ───────────────────────── ripple (from above) ─────────────────────────

const RIPPLE_BOX = 23;
/** A ring spreading on the water, seen from above. 23 × 23, grows to 22 across, anchor = centre. */
export const ripple = strip('fx:ripple', EFFECT_CLIPS.ripple, 'mid', (i) => {
   const g = new Grid(RIPPLE_BOX, RIPPLE_BOX);
   if (i === 0) return ringOn(g, 1.8, 2.4, C.white, C.foam);
   if (i === 1) return ringOn(g, 4.5, 1.8, C.white, C.waterLight);
   if (i === 2) return ringOn(ringOn(g, 3, 1, C.waterLight, C.waterLight, 4, 0.55, 0.06), 7.5, 1.3, C.white, C.waterLight);
   if (i === 3) return ringOn(ringOn(g, 5.5, 1, C.waterLight, C.waterLight, 6, 0.4, 0.1), 9.5, 1, C.foam, C.waterLight, 8, 0.72, 0.03);
   return ringOn(g, 10.9, 1, C.waterLight, C.waterLight, 8, 0.34, 0.03);
});

// ───────────────────────── dust puff ─────────────────────────

const DUST_H = 10;
// prettier-ignore
const DUST_ROWS: readonly (readonly string[])[] = [
   [
      '.......xx.......',
      '......xxxx......',
      '......xxxx......'
   ],
   [
      '......xxx.......',
      '....xxxxxxx.....',
      '...xxxxxxxxx....',
      '...xxxxxxxxxx...',
      '....xxxxxxxx....'
   ],
   [
      '.......xx.......',
      '...xx.xxxx..xx..',
      '..xxxxxxxxxxxxx.',
      '.xxxxxxxxxxxxxxx',
      '.xxxxxxxxxxxxxx.',
      '..xxxxxxxxxxxx..',
      '...xxx.xxxx.xx..',
      '................'
   ],
   [
      '.......xx.......',
      '..xx..xxxx...xx.',
      '.xxxx.xxxx..xxxx',
      '.xxxx..xx...xxxx',
      '..xx.........xx.',
      '................',
      '.....x....x.....',
      '................',
      '................'
   ],
   [
      '.......x........',
      '................',
      '..x..........xx.',
      '.xx.............',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................'
   ]
];
/** A puff of dust kicked up from the ground. 16 × 10, anchor = bottom centre. */
export const dust = strip('fx:dust', EFFECT_CLIPS.dust, 'feet', (i) =>
   puffed(art(onFloor(DUST_ROWS[i], DUST_H), MASK), DUST, DUST_RIM, DUST_DARK)
);

// ───────────────────────── landing-impact burst ─────────────────────────

const IMPACT_BOX = 17;
/** Spokes of one frame: straight ones from `a0` to `a1` pixels out, slanted ones from `d0` to `d1`; `fade` = no white. */
const IMPACT_SPOKES: readonly { a0: number; a1: number; d0: number; d1: number; fade: boolean }[] = [
   { a0: 0, a1: 2, d0: 1, d1: 1, fade: false },
   { a0: 1, a1: 5, d0: 2, d1: 3, fade: false },
   { a0: 4, a1: 7, d0: 3, d1: 5, fade: true },
   { a0: 7, a1: 8, d0: 6, d1: 6, fade: true }
];
/** A star burst where something lands or hits. 17 × 17, anchor = centre. */
export const impact = strip('fx:impact', EFFECT_CLIPS.impact, 'mid', (i) => {
   const g = new Grid(IMPACT_BOX, IMPACT_BOX);
   const c = (IMPACT_BOX - 1) / 2;
   const s = IMPACT_SPOKES[i];
   const tone = (n: number, n0: number, n1: number) =>
      !s.fade && n - n0 < (n1 - n0 + 1) / 2 ? C.white : n === n1 && n1 > n0 ? C.gold : C.goldLight;
   for (let n = s.d0; n <= s.d1; n++)
      for (const [sx, sy] of [
         [1, 1],
         [1, -1],
         [-1, 1],
         [-1, -1]
      ])
         g.set(c + sx * n, c + sy * n, s.fade || n === s.d1 ? C.gold : C.goldLight);
   for (let n = s.a0; n <= s.a1; n++)
      for (const [sx, sy] of [
         [1, 0],
         [-1, 0],
         [0, 1],
         [0, -1]
      ])
         g.set(c + sx * n, c + sy * n, tone(n, s.a0, s.a1));
   return g;
});

// ───────────────────────── sparkle ─────────────────────────

export const SPARKLE_SIZES = ['small', 'medium', 'large'] as const;
export type SparkleSize = (typeof SPARKLE_SIZES)[number];

const SPARKLE_PAL: Pal = { w: C.white, y: C.goldLight, g: C.gold };
// prettier-ignore
const SPARKLE_ROWS: Record<SparkleSize, readonly (readonly string[])[]> = {
   small: [
      ['.....', '.....', '..w..', '.....', '.....'],
      ['.....', '..y..', '.ywy.', '..y..', '.....'],
      ['..y..', '..w..', 'ywwwy', '..w..', '..y..'],
      ['..g..', '.....', 'g...g', '.....', '..g..']
   ],
   medium: [
      ['.......', '.......', '...y...', '..ywy..', '...y...', '.......', '.......'],
      ['.......', '...y...', '...w...', '.ywwwy.', '...w...', '...y...', '.......'],
      ['...y...', '.g.w.g.', '...w...', 'ywwwwwy', '...w...', '.g.w.g.', '...y...'],
      ['...g...', '.......', '.......', 'g.....g', '.......', '.......', '...g...']
   ],
   large: [
      ['.........', '.........', '.........', '....y....', '...ywy...', '....y....', '.........', '.........', '.........'],
      ['.........', '....y....', '....w....', '...www...', '.ywwwwwy.', '...www...', '....w....', '....y....', '.........'],
      ['....y....', '....y....', '..g.w.g..', '...gwg...', 'yywwwwwyy', '...gwg...', '..g.w.g..', '....y....', '....y....'],
      ['....g....', '.........', '..g...g..', '.........', 'g.......g', '.........', '..g...g..', '.........', '....g....']
   ]
};
const sparkleOf = (s: SparkleSize) => strip(`fx:sparkle:${s}`, EFFECT_CLIPS.sparkle, 'mid', (i) => art(SPARKLE_ROWS[s][i], SPARKLE_PAL));
const sparkleBy: Record<SparkleSize, (f: number) => Frame> = {
   small: sparkleOf('small'),
   medium: sparkleOf('medium'),
   large: sparkleOf('large')
};
/** A twinkle: small 5 × 5, medium 7 × 7, large 9 × 9, anchor = centre. Frame 2 is the brightest. */
export const sparkle = (size: SparkleSize, f: number): Frame => sparkleBy[size](f);

// ───────────────────────── pickup pop ring ─────────────────────────

const POP_BOX = 15;
/** The ring that bursts out when something is picked up. 15 × 15, anchor = centre. */
export const popRing = strip('fx:popRing', EFFECT_CLIPS.popRing, 'mid', (i) => {
   const g = new Grid(POP_BOX, POP_BOX);
   const c = (POP_BOX - 1) / 2;
   const dots = (n: number, tone: string) => {
      for (const [sx, sy] of [
         [1, 0],
         [-1, 0],
         [0, 1],
         [0, -1]
      ])
         g.set(c + sx * n, c + sy * n, tone);
   };
   if (i === 0) return ringOn(ringOn(g, 1, 2, C.white, C.white), 2.5, 1, C.goldLight, C.gold);
   if (i === 1) {
      ringOn(g, 4, 2, C.white, C.goldLight);
      return ringOn(g, 5, 1, C.goldLight, C.gold);
   }
   if (i === 2) {
      ringOn(g, 6, 1, C.goldLight, C.gold, 8, 0.7, 0.04);
      dots(7, C.white);
      return g;
   }
   ringOn(g, 7, 1, C.gold, C.gold, 8, 0.22, 0.165);
   return g;
});

// ───────────────────────── heart rising ─────────────────────────

const HEART_PAL: Pal = { b: C.tongue, h: '#ffd3da', d: '#c44a66', p: C.pink };
// prettier-ignore
const HEART_BIG = [
   '.bb.bb.',
   'bhbbbbb',
   'bbbbbbd',
   '.bbbbd.',
   '..bbd..',
   '...d...'
];
// prettier-ignore
const HEART_SMALL = [
   '.b.b.',
   'bhbbd',
   '.bbd.',
   '..d..'
];
// prettier-ignore
const HEART_TINY = [
   'p.p',
   '.p.'
];
const HEART_W = 9;
const HEART_H = 18;
/** Where each frame's heart sits in the box: which picture, and its top-left corner. */
const HEART_STEPS: readonly { rows: readonly string[]; x: number; y: number }[] = [
   { rows: HEART_SMALL, x: 2, y: 14 },
   { rows: HEART_BIG, x: 1, y: 9 },
   { rows: HEART_BIG, x: 2, y: 5 },
   { rows: HEART_SMALL, x: 1, y: 2 },
   { rows: HEART_TINY, x: 3, y: 0 }
];
/** A heart that floats up and fades. 9 × 18 (the rise is in the picture), anchor = bottom centre, where it starts. */
export const heart = strip('fx:heart', EFFECT_CLIPS.heart, 'feet', (i) => {
   const s = HEART_STEPS[i];
   return new Grid(HEART_W, HEART_H).blit(art(s.rows, HEART_PAL), s.x, s.y);
});

// ───────────────────────── sweat drop ─────────────────────────

const SWEAT_PAL: Pal = { h: C.foam, b: C.waterLight, d: '#3a86bd' };
// prettier-ignore
const SWEAT_ROWS: readonly (readonly string[])[] = [
   [
      '.........',
      '.........',
      '.........',
      '.........',
      '.......b.',
      '......hb.',
      '......bd.',
      '.........',
      '.........'
   ],
   [
      '.........',
      '...b...b.',
      '...b.....',
      '..hbb....',
      '..bbd....',
      '..bbd....',
      '...d.....',
      '.........',
      '.........'
   ],
   [
      '......b..',
      '.........',
      '.........',
      '.b.......',
      'hb.......',
      'bd.......',
      '.........',
      '.........',
      '.........'
   ]
];
/** A drop of sweat flung up and back off a head (drawn for someone facing right). 9 × 9, anchor = bottom right corner. */
export const sweat = strip('fx:sweat', EFFECT_CLIPS.sweat, [9, 9], (i) => art(SWEAT_ROWS[i], SWEAT_PAL));

// ───────────────────────── speed lines ─────────────────────────

const SPEED_W = 18;
const SPEED_H = 9;
const SPEED_TAIL = '#a9bcdc';
/** One streak per entry: its row, its length, and where it starts in the cycle. */
const SPEED_LINES: readonly { y: number; len: number; from: number }[] = [
   { y: 1, len: 7, from: 3 },
   { y: 3, len: 11, from: 9 },
   { y: 5, len: 5, from: 0 },
   { y: 7, len: 9, from: 13 }
];
/** Streaks trailing behind something moving right; the three frames repeat without a jump. 18 × 9, anchor = middle of the right edge. */
export const speedLines = strip('fx:speedLines', EFFECT_CLIPS.speedLines, [SPEED_W, 5], (i) => {
   const g = new Grid(SPEED_W, SPEED_H);
   for (const l of SPEED_LINES)
      for (let n = 0; n < l.len; n++) {
         const x = (((l.from + n - i * (SPEED_W / 3)) % SPEED_W) + SPEED_W) % SPEED_W;
         g.set(x, l.y, n < 2 ? SPEED_TAIL : C.white);
      }
   return g;
});

// ───────────────────────── dizzy star ─────────────────────────

const STAR_PAL: Pal = { y: C.gold, h: C.goldLight, d: C.goldDark };
// prettier-ignore
const DIZZY_ROWS: readonly (readonly string[])[] = [
   [
      '...h...',
      '...y...',
      'hyyyyyd',
      '.yyyyd.',
      '..yyy..',
      '.yy.yd.',
      '.y...d.'
   ],
   [
      '....h..',
      'h..hy..',
      '.yyyyyd',
      '..yyyd.',
      '.yyyy..',
      '.y..yd.',
      'd....d.'
   ],
   [
      '.h...y.',
      '.hy.yd.',
      '..yyy..',
      '.hyyyd.',
      'hyyyyyd',
      '...y...',
      '...d...'
   ],
   [
      '..h....',
      '..hy..d',
      'hyyyyd.',
      '.hyyy..',
      '..yyyd.',
      '.hy..d.',
      '.y....d'
   ]
];
/** A little star turning on the spot, for circling over a dazed head. 7 × 7, anchor = centre. Loops. */
export const dizzyStar = strip('fx:dizzyStar', EFFECT_CLIPS.dizzyStar, 'mid', (i) => art(DIZZY_ROWS[i], STAR_PAL));

// ───────────────────────── confetti ─────────────────────────

export const CONFETTI_COLOURS = ['red', 'gold', 'green', 'blue', 'purple', 'pink'] as const;
export type ConfettiColour = (typeof CONFETTI_COLOURS)[number];

const CONFETTI_TONE: Record<ConfettiColour, string> = {
   red: C.tie,
   gold: C.gold,
   green: C.leaf,
   blue: '#3f7fe0',
   purple: C.purple,
   pink: C.blush
};
// prettier-ignore
const CONFETTI_ROWS: readonly (readonly string[])[] = [
   ['...', 'hcc', 'ccd'],
   ['..h', '.c.', 'd..']
];
const confettiOf = (k: ConfettiColour) => {
   const c = CONFETTI_TONE[k];
   const pal: Pal = { c, h: mix(c, C.white, 0.45), d: mix(c, C.ink, 0.3) };
   return strip(`fx:confetti:${k}`, EFFECT_CLIPS.confetti, 'mid', (i) => art(CONFETTI_ROWS[i], pal));
};
const confettiBy: Record<ConfettiColour, (f: number) => Frame> = {
   red: confettiOf('red'),
   gold: confettiOf('gold'),
   green: confettiOf('green'),
   blue: confettiOf('blue'),
   purple: confettiOf('purple'),
   pink: confettiOf('pink')
};
/** One piece of paper confetti, tumbling (flat, then on edge). 3 × 3, anchor = centre. Loops; the game makes it fall. */
export const confetti = (colour: ConfettiColour, f: number): Frame => confettiBy[colour](f);

// ───────────────────────── bubbles under water ─────────────────────────

export const BUBBLE_SIZES = ['small', 'medium', 'large'] as const;
export type BubbleSize = (typeof BUBBLE_SIZES)[number];

const BUBBLE_PAL: Pal = { W: C.white, f: C.foam, l: C.waterLight };
// prettier-ignore
const BUBBLE_ROWS: Record<BubbleSize, readonly (readonly string[])[]> = {
   small: [
      ['.....', '..W..', '.W.l.', '..l..', '.....'],
      ['..W..', '.W.l.', '.f.l.', '..l..', '.....']
   ],
   medium: [
      ['.......', '..WWf..', '.W...l.', '.f.W.l.', '.l...l.', '..lll..', '.......'],
      ['..WWf..', '.W...l.', '.W.W.l.', '.f...l.', '.l...l.', '..lll..', '.......']
   ],
   large: [
      ['.........', '...WWf...', '..W...l..', '.W.W...l.', '.f.....l.', '.f.....l.', '..l...l..', '...lll...', '.........'],
      ['...WWf...', '..W...l..', '.W.W...l.', '.W.....l.', '.f.....l.', '.f.....l.', '..l...l..', '...lll...', '.........']
   ]
};
// prettier-ignore
const BUBBLE_POP_ROWS: Record<BubbleSize, readonly (readonly string[])[]> = {
   small: [
      ['.W.l.', 'W...l', '.....', 'l...l', '.l.l.'],
      ['W...l', '.....', '.....', '.....', 'l...l']
   ],
   medium: [
      ['.WW.ll.', 'W.....l', 'W.....l', '.......', 'l.....l', 'l.....l', '.ll.ll.'],
      ['W.....l', '.......', '.......', '.......', '.......', '.......', 'l.....l']
   ],
   large: [
      ['..WW.ll..', '.W.....l.', 'W.......l', 'W.......l', '.........', 'l.......l', 'l.......l', '.l.....l.', '..ll.ll..'],
      ['.W.....l.', 'W.......l', '.........', '.........', '.........', '.........', '.........', 'l.......l', '.l.....l.']
   ]
};
const bubbleOf = (s: BubbleSize) => strip(`fx:bubble:${s}`, EFFECT_CLIPS.bubble, 'mid', (i) => art(BUBBLE_ROWS[s][i], BUBBLE_PAL));
const bubblePopOf = (s: BubbleSize) =>
   strip(`fx:bubblePop:${s}`, EFFECT_CLIPS.bubblePop, 'mid', (i) => art(BUBBLE_POP_ROWS[s][i], BUBBLE_PAL));
const bubbleBy: Record<BubbleSize, (f: number) => Frame> = {
   small: bubbleOf('small'),
   medium: bubbleOf('medium'),
   large: bubbleOf('large')
};
const bubblePopBy: Record<BubbleSize, (f: number) => Frame> = {
   small: bubblePopOf('small'),
   medium: bubblePopOf('medium'),
   large: bubblePopOf('large')
};
/** An air bubble under water, wobbling as it rises (the game moves it). Boxes 5, 7 and 9 square, anchor = centre. Loops. */
export const bubble = (size: BubbleSize, f: number): Frame => bubbleBy[size](f);
/** The same bubble bursting: 2 frames, same box and anchor as bubble(), so one can replace the other in place. */
export const bubblePop = (size: BubbleSize, f: number): Frame => bubblePopBy[size](f);

// ───────────────────────── everything, by name ─────────────────────────

export const EFFECTS: readonly Item[] = [
   { name: 'splash', clip: EFFECT_CLIPS.splash, get: splash },
   { name: 'ripple', clip: EFFECT_CLIPS.ripple, get: ripple },
   { name: 'dust', clip: EFFECT_CLIPS.dust, get: dust },
   { name: 'impact', clip: EFFECT_CLIPS.impact, get: impact },
   ...SPARKLE_SIZES.map((s): Item => ({ name: `sparkle/${s}`, clip: EFFECT_CLIPS.sparkle, get: (f) => sparkle(s, f) })),
   { name: 'popRing', clip: EFFECT_CLIPS.popRing, get: popRing },
   { name: 'heart', clip: EFFECT_CLIPS.heart, get: heart },
   { name: 'sweat', clip: EFFECT_CLIPS.sweat, get: sweat },
   { name: 'speedLines', clip: EFFECT_CLIPS.speedLines, get: speedLines },
   { name: 'dizzyStar', clip: EFFECT_CLIPS.dizzyStar, get: dizzyStar },
   ...CONFETTI_COLOURS.map((k): Item => ({ name: `confetti/${k}`, clip: EFFECT_CLIPS.confetti, get: (f) => confetti(k, f) })),
   ...BUBBLE_SIZES.map((s): Item => ({ name: `bubble/${s}`, clip: EFFECT_CLIPS.bubble, get: (f) => bubble(s, f) })),
   ...BUBBLE_SIZES.map((s): Item => ({ name: `bubblePop/${s}`, clip: EFFECT_CLIPS.bubblePop, get: (f) => bubblePop(s, f) }))
];
