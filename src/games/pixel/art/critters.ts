// Ambient life for the pixel games: fish under the lagoon, a crab on the sand, a maya on the fence, a cat asleep
// in the sun. Picture only: nothing here is part of a game's rules. Every picture is typed by hand as pixel rows,
// made once on first use and then only copied.
//
//    put(ctx, crab(at(CRITTER_CLIPS.crab, seconds)), x, y)
//
// - a picture is (frame) => Frame, or (kind, frame) where there are colourways
// - frame numbers wrap on looping clips and stop on the last frame of one-shots, so any number is safe
// - all frames of one clip have the same size and anchor, so nothing jumps between frames
// - anchors: things that stand = feet (bottom centre; the outline's lowest row is y - 1);
//   things seen from above or flying = their centre
// - side-on creatures face RIGHT; pass flip to put() for left
// - sizes in comments include the 1 px outline
import { type Frame, frame, fromRows, Grid, mix, shadeOf } from '@/games/pixel/grid';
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

/** Room for an outline, then a soft dark line round the shape. */
const lined = (g: Grid): Grid => g.pad(1).outline(shadeOf);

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

const STILL: Clip = { frames: 1, fps: 0, loop: false };

/** A picture with one frame. */
function still(key: string, anchor: Anchor, make: () => Grid): () => Frame {
   const get = strip(key, STILL, anchor, make);
   return () => get(0);
}

/** A clip that shows its few pictures in a set order (mostly resting, now and then a blink): `order` = picture numbers. */
function acted(key: string, pictures: number, order: readonly number[], anchor: Anchor, make: (i: number) => Grid): (f: number) => Frame {
   const get = strip(key, { frames: pictures, fps: 1, loop: true }, anchor, make);
   const n = order.length;
   return (f) => get(order[(((Math.floor(f) || 0) % n) + n) % n]);
}

/** One getter per colourway. */
function each<K extends string>(kinds: readonly K[], make: (k: K) => (f: number) => Frame): Record<K, (f: number) => Frame> {
   return Object.fromEntries(kinds.map((k) => [k, make(k)])) as Record<K, (f: number) => Frame>;
}

const PERCH_ORDER = [0, 0, 0, 0, 1, 1, 0, 0, 0, 2, 0, 0] as const;
const FROG_ORDER = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as const;

export const CRITTER_CLIPS = {
   fish: { frames: 4, fps: 8, loop: true },
   school: { frames: 4, fps: 6, loop: true },
   crab: { frames: 4, fps: 10, loop: true },
   crabWave: { frames: 2, fps: 4, loop: true },
   starfish: STILL,
   urchin: STILL,
   shell: STILL,
   firefly: { frames: 4, fps: 5, loop: true },
   birdFly: { frames: 4, fps: 14, loop: true },
   birdPerch: { frames: PERCH_ORDER.length, fps: 4, loop: true },
   birdHop: { frames: 2, fps: 8, loop: true },
   butterfly: { frames: 4, fps: 10, loop: true },
   dragonfly: { frames: 2, fps: 16, loop: true },
   frog: { frames: FROG_ORDER.length, fps: 6, loop: true },
   frogCroak: { frames: 4, fps: 6, loop: true },
   lilyPad: STILL,
   lotus: STILL,
   hen: { frames: 4, fps: 8, loop: true },
   henPeck: { frames: 4, fps: 7, loop: true },
   cat: { frames: 2, fps: 1, loop: true }
} as const satisfies Record<string, Clip>;

// ───────────────────────── fish, seen from above ─────────────────────────

export const FISH_KINDS = ['orange', 'yellow', 'teal'] as const;
export type FishKind = (typeof FISH_KINDS)[number];

const FISH_PALS: Record<FishKind, Pal> = {
   orange: { b: '#f5813a', h: '#ffb066', d: '#d25a22', s: '#fff1dc', f: '#ffa34d', e: C.eye },
   yellow: { b: '#ffd23f', h: '#fff0a0', d: '#e0a020', s: '#4b4760', f: '#fff0a0', e: C.eye },
   teal: { b: '#2fb8a6', h: '#8cf0d8', d: '#1c8583', s: '#2fb8a6', f: '#8cf0d8', e: C.eye }
};
// prettier-ignore
const FISH_BODY = [
   '.........',
   '.....f...',
   '...hsheb.',
   '..bbsbbbb',
   '...dsded.',
   '.....f...',
   '.........'
];
const FISH_BACK = { x: 0, y: 3 };
/** The tail fin swings up, back, down, back. */
const FISH_TAIL: readonly (readonly (readonly [number, number])[])[] = [
   [
      [1, 2],
      [0, 1],
      [0, 2]
   ],
   [
      [1, 3],
      [0, 2],
      [0, 4],
      [0, 3]
   ],
   [
      [1, 4],
      [0, 5],
      [0, 4]
   ],
   [
      [1, 3],
      [0, 2],
      [0, 4],
      [0, 3]
   ]
];
const fishBy = each(FISH_KINDS, (k) =>
   strip(`crit:fish:${k}`, CRITTER_CLIPS.fish, 'mid', (i) => {
      const g = art(FISH_BODY, FISH_PALS[k]);
      for (const [x, y] of FISH_TAIL[i]) g.set(x + FISH_BACK.x, y, FISH_PALS[k].f);
      return lined(g);
   })
);
/** A small fish seen from above, swimming right: 4-frame tail swing. 11 × 9, centre. */
export const fish = (kind: FishKind, f: number): Frame => fishBy[kind](f);

const DEEP = mix(C.water, C.waterDeep, 0.6);
const DEEPER = mix(C.water, C.waterDeep, 0.85);
/** Each fish of the school: nose x, y, and where in the swing it starts. */
const SCHOOL: readonly (readonly [number, number, number])[] = [
   [23, 7, 0],
   [17, 3, 1],
   [16, 11, 3],
   [11, 7, 2],
   [6, 2, 0],
   [5, 12, 1]
];
/** Dark shapes of a little school deep under the surface, swimming right. 24 × 15, centre. Water colours, no outline. */
export const school = strip('crit:school', CRITTER_CLIPS.school, 'mid', (i) => {
   const g = new Grid(24, 15);
   for (const [x, y, t] of SCHOOL) {
      g.rect(x - 3, y, 4, 1, DEEPER)
         .rect(x - 2, y - 1, 2, 1, DEEP)
         .rect(x - 2, y + 1, 2, 1, DEEP);
      g.set(x - 4, y + [-1, 0, 1, 0][(i + t) % 4], DEEP);
   }
   return g;
});

// ───────────────────────── crab ─────────────────────────

const CRAB_PAL: Pal = { b: '#ee5a3c', h: '#ff9468', d: '#bd3a2c', w: C.white, e: C.eye, c: '#ff7a50', m: '#7a2f45' };
// prettier-ignore
const CRAB_BODY = [
   '...ww...ww...',
   '..hwehhhewb..',
   '.hhhbbbbbbbd.',
   '.hbbbbbbbbbd.',
   '.bbbbmmmbbdd.',
   '..bbbbbbbdd..',
   '...ddddddd...'
];
// prettier-ignore
const CRAB_LEGS = [
   ['..d.d...d.d..', '.d..d...d..d.'],
   ['.d.d....d.d..', '.d.d.....d..d'],
   ['..d.d...d.d..', '..d..d.d..d..'],
   ['..d.d....d.d.', 'd..d.....d.d.']
];
// prettier-ignore
const CRAB_CLAW = ['c.c', 'ccc', '.c.'];
// prettier-ignore
const CRAB_CLAW_SHUT = ['.cc', 'ccc', '.c.'];
function crabOf(
   legs: readonly string[],
   dy: number,
   left: readonly [number, number, boolean],
   right: readonly [number, number, boolean]
): Grid {
   const g = new Grid(17, 12);
   g.blit(art(legs, CRAB_PAL), 2, 10);
   g.blit(art(CRAB_BODY, CRAB_PAL), 2, 3 + dy);
   const claw = ([x, y, shut]: readonly [number, number, boolean], flip: boolean) => {
      g.blit(art(shut ? CRAB_CLAW_SHUT : CRAB_CLAW, CRAB_PAL), x, y + dy, flip);
      // the arm, down to the shoulder
      for (let ay = y + 3; ay < 7; ay++) g.set(flip ? 1 + (ay > 4 ? 1 : 0) : 15 - (ay > 4 ? 1 : 0), ay + dy, CRAB_PAL.d);
   };
   claw(left, true);
   claw(right, false);
   return lined(g);
}
/** A little red crab scuttling sideways (either way): 4 frames. 19 × 14, feet. */
export const crab = strip('crit:crab', CRITTER_CLIPS.crab, 'feet', (i) =>
   crabOf(CRAB_LEGS[i], i % 2 ? 0 : 1, [0, 3, false], [14, 3, false])
);
/** The same crab standing and waving its claws: 2 frames. 19 × 14, feet. */
export const crabWave = strip('crit:crabWave', CRITTER_CLIPS.crabWave, 'feet', (i) =>
   crabOf(CRAB_LEGS[0], 1, i ? [0, 0, true] : [0, 3, false], i ? [14, 3, false] : [14, 0, true])
);

// ───────────────────────── things on the sea bed and the beach ─────────────────────────

export const STARFISH_KINDS = ['orange', 'purple'] as const;
export type StarfishKind = (typeof STARFISH_KINDS)[number];
const STARFISH_PALS: Record<StarfishKind, Pal> = {
   orange: { b: '#f08a4b', h: '#ffc08a', d: '#c55f2c' },
   purple: { b: '#a878d8', h: '#dcb8ff', d: '#7a4fae' }
};
// prettier-ignore
const STARFISH = [
   '....hb....',
   '....hb....',
   '...hhbd...',
   'hhhhbhbbbd',
   '.hbhbbhbd.',
   '..hbhbbd..',
   '..hbbhbd..',
   '.hbbddbbd.',
   '.hbd..bbd.',
   '.d......d.'
];
const starfishBy = each(STARFISH_KINDS, (k) => strip(`crit:starfish:${k}`, STILL, 'mid', () => lined(art(STARFISH, STARFISH_PALS[k]))));
/** A starfish lying flat. 12 × 12, centre. */
export const starfish = (kind: StarfishKind): Frame => starfishBy[kind](0);

export const URCHIN_KINDS = ['purple', 'dark'] as const;
export type UrchinKind = (typeof URCHIN_KINDS)[number];
const URCHIN_PALS: Record<UrchinKind, Pal> = {
   purple: { b: '#7d4aa8', h: '#c08ae0', d: '#573080', s: '#9a62c4' },
   dark: { b: '#453c66', h: '#8d82b8', d: '#30294d', s: '#5e5386' }
};
// prettier-ignore
const URCHIN = [
   '.....s.....',
   '.s...s...s.',
   '..s.bbb.s..',
   '...bhbbb...',
   '..bhhbbbb..',
   'ssbhbbbbdss',
   '..bbbbbdd..',
   '...bbbdd...',
   '..s.ddd.s..',
   '.s...s...s.',
   '.....s.....'
];
const urchinBy = each(URCHIN_KINDS, (k) => strip(`crit:urchin:${k}`, STILL, 'mid', () => art(URCHIN, URCHIN_PALS[k])));
/** A round sea urchin with its spines out. 11 × 11, centre. */
export const urchin = (kind: UrchinKind): Frame => urchinBy[kind](0);

export const SHELL_KINDS = ['fan', 'spiral', 'cone'] as const;
export type ShellKind = (typeof SHELL_KINDS)[number];
// prettier-ignore
const SHELLS: Record<ShellKind, { rows: readonly string[]; pal: Pal }> = {
   fan: {
      rows: ['.hbhbh.', 'hbhbhbd', 'hbhbhbd', '.bhbhd.', '..bhd..', '..ddd..'],
      pal: { h: '#ffe3dc', b: '#f7a59a', d: '#d9786f' }
   },
   spiral: {
      rows: ['..hhhh..', '.hbbbbd.', 'hbdddbbd', 'hbdhbdbd', 'hbdddbbd', '.bbbbbdd', '..ddddhh'],
      pal: { h: '#fff3dc', b: '#eec48e', d: '#b9804a' }
   },
   cone: {
      rows: ['.......hh', '.....hhbb', '...hhdbd.', '.hhbdbbd.', 'hbbbdbd..', 'bddbdd...', '.bbdd....'],
      pal: { h: '#f4f0ff', b: '#c9b8ec', d: '#8f7cc0' }
   }
};
const shellBy = each(SHELL_KINDS, (k) => strip(`crit:shell:${k}`, STILL, 'mid', () => lined(art(SHELLS[k].rows, SHELLS[k].pal))));
/** A small sea shell: fan 9 × 8, spiral 10 × 9, cone 11 × 9, centre. */
export const shell = (kind: ShellKind): Frame => shellBy[kind](0);

// ───────────────────────── firefly ─────────────────────────

const FIREFLY_PAL: Pal = { g: mix(C.firefly, C.leaf, 0.45), y: C.firefly, w: '#fbffd8' };
const FIREFLY_ROWS = [
   ['...', '.g.', '...'],
   ['.g.', 'gyg', '.g.'],
   ['gyg', 'ywy', 'gyg'],
   ['.g.', 'gyg', '...']
];
/** The bright core of a firefly, 3 × 3, anchored at its centre; the game adds the glow. 4-frame pulse. */
export const firefly = strip('crit:firefly', CRITTER_CLIPS.firefly, 'mid', (i) => art(FIREFLY_ROWS[i], FIREFLY_PAL));

// ───────────────────────── maya (tree sparrow) ─────────────────────────

const MAYA_PAL: Pal = {
   c: '#9a4a2c',
   b: '#b87a48',
   h: '#dca870',
   d: '#6f4630',
   u: '#f3e6cc',
   w: '#fffaf0',
   k: C.ink,
   y: '#e0a23a',
   l: '#a8703a'
};
// prettier-ignore
const MAYA_FLY = [
   '.........ccc..',
   '........ccckc.',
   'd.......wwdwyy',
   'ddd.bbbbbwwu..',
   '.dbbbbbbuuuu..',
   '...bbbuuuuu...',
   '.....uuuu.....'
];
const MAYA_BOX = { w: 15, h: 15, y: 4 };
// prettier-ignore
const MAYA_WINGS: readonly { rows: readonly string[]; x: number; y: number }[] = [
   { rows: ['d.d....', 'dhdh...', '.dhhb..', '.dhhbb.', '..dhhb.', '...bbb.'], x: 2, y: 2 },
   { rows: ['ddd.....', '.dhhhbb.', '..dhhhbb'], x: 1, y: 6 },
   { rows: ['..bbbb.', '..dhhb.', '.dhhb..', '.dhh...', 'dhd....', 'dd.....'], x: 3, y: 8 },
   { rows: ['..bbbb', '.dhhhb', 'ddhhd.', '.dd...'], x: 2, y: 7 }
];
/** A maya flying right: 4-frame flap. 17 × 17, anchor = centre of the bird. */
export const birdFly = strip('crit:birdFly', CRITTER_CLIPS.birdFly, 'mid', (i) => {
   const g = new Grid(MAYA_BOX.w, MAYA_BOX.h);
   const w = MAYA_WINGS[i];
   g.blit(art(MAYA_FLY, MAYA_PAL), 0, MAYA_BOX.y + (i === 2 ? -1 : i === 0 ? 1 : 0));
   g.blit(art(w.rows, MAYA_PAL), w.x, w.y);
   return lined(g);
});

// prettier-ignore
const MAYA_SIT = [
   '....cccc..',
   '...cccccc.',
   '...ccckcyy',
   '...wwdwu..',
   '..bbwwuu..',
   '.bhbbuuuu.',
   '.bhhbuuuu.',
   '.dbhbuuu..',
   'dddbuuu...',
   'd...l.l...'
];
// prettier-ignore
const MAYA_SIT_LOOK = [
   '..........',
   '....cccc..',
   '...cccccc.',
   '...ccckc..',
   '..bwwdwwyy',
   '.bhbwuuu..',
   '.bhhbuuuu.',
   'ddbhbuuu..',
   'd.dbuuu...',
   '....l.l...'
];
const MAYA_SIT_FLICK = [...MAYA_SIT.slice(0, 7), 'ddbhbuuu..', '.ddbuuu...', '....l.l...'];
/** A maya sitting on a fence or the ground, facing right, now and then dipping its head and flicking its tail. 12 × 14, feet. */
export const birdPerch = acted('crit:birdPerch', 3, PERCH_ORDER, 'feet', (i) =>
   lined(new Grid(10, 12).blit(art([MAYA_SIT, MAYA_SIT_LOOK, MAYA_SIT_FLICK][i], MAYA_PAL), 0, 2))
);
/** The hop: crouched, then up off the ground. 12 × 14, feet, so it swaps with birdPerch() in place. */
export const birdHop = strip('crit:birdHop', CRITTER_CLIPS.birdHop, 'feet', (i) =>
   lined(new Grid(10, 12).blit(art(i ? MAYA_SIT_FLICK : MAYA_SIT_LOOK, MAYA_PAL), 0, i ? 0 : 2))
);

// ───────────────────────── butterfly and dragonfly ─────────────────────────

export const BUTTERFLY_KINDS = ['blue', 'gold'] as const;
export type ButterflyKind = (typeof BUTTERFLY_KINDS)[number];
const BUTTERFLY_PALS: Record<ButterflyKind, Pal> = {
   blue: { b: '#4a7fe0', h: '#9ccaff', w: C.white, k: C.ink, a: C.inkSoft },
   gold: { b: '#f08a2c', h: '#ffd05a', w: '#fff6d0', k: C.ink, a: C.inkSoft }
};
// prettier-ignore
const BUTTERFLY_ROWS: readonly (readonly string[])[] = [
   [
      '...a...a...',
      'bbb.a.a.bbb',
      'bhhb.k.bhhb',
      'bhwhbkbhwhb',
      '.bhhbkbhhb.',
      '..bbbkbbb..',
      '.bhwbkbwhb.',
      '.bhb.k.bhb.',
      '..b.....b..'
   ],
   [
      '...a...a...',
      '.bb.a.a.bb.',
      '.bhb.k.bhb.',
      '.bhhbkbhhb.',
      '..bhbkbhb..',
      '...bbkbb...',
      '..bhbkbhb..',
      '..bb.k.bb..',
      '...........'
   ],
   [
      '...a...a...',
      '...ba.ab...',
      '...bbkbb...',
      '...bhkhb...',
      '...bhkhb...',
      '....bkb....',
      '....bkb....',
      '....bkb....',
      '...........'
   ]
];
const butterflyBy = each(BUTTERFLY_KINDS, (k) =>
   strip(`crit:butterfly:${k}`, CRITTER_CLIPS.butterfly, 'mid', (i) => art(BUTTERFLY_ROWS[i === 3 ? 1 : i], BUTTERFLY_PALS[k]))
);
/** A butterfly from above, wings opening and closing: 4 frames. 11 × 9, centre. */
export const butterfly = (kind: ButterflyKind, f: number): Frame => butterflyBy[kind](f);

const DRAGONFLY_PAL: Pal = { b: '#e2553a', h: '#ff9a70', d: '#a8322a', e: C.ink, w: '#f2fbff', v: '#b8dcf0' };
// prettier-ignore
const DRAGONFLY_ROWS: readonly (readonly string[])[] = [
   [
      '......ww.ww...',
      '.....wvw.wvw..',
      '.....wvw.wvw..',
      '......wv.vw...',
      'dbdbdbdhbbhbe.',
      '......wv.vw...',
      '.....wvw.wvw..',
      '.....wvw.wvw..',
      '......ww.ww...'
   ],
   [
      '..............',
      '...ww....ww...',
      '...wvw..wvvw..',
      '....wvw.wvw...',
      'dbdbdbdhbbhbe.',
      '....wvw.wvw...',
      '...wvw..wvvw..',
      '...ww....ww...',
      '..............'
   ]
];
/** A red dragonfly from above, flying right: 2-frame wing blur. 14 × 9, centre. */
export const dragonfly = strip('crit:dragonfly', CRITTER_CLIPS.dragonfly, 'mid', (i) => art(DRAGONFLY_ROWS[i], DRAGONFLY_PAL));

// ───────────────────────── lily pads, lotus, frog ─────────────────────────

const PAD = '#4f9a4a';
const PAD_LIGHT = '#86c765';
const PAD_DARK = '#2f6f45';
export const LILY_SIZES = ['small', 'large'] as const;
export type LilySize = (typeof LILY_SIZES)[number];
/** The leaf itself: a flat ellipse with a notch cut to its middle and a thicker rim at the bottom. */
function padGrid(w: number, h: number): Grid {
   const g = new Grid(w, h);
   const cx = w / 2;
   const cy = (h - 1) / 2;
   g.ellipse(cx, cy + 1, cx, cy, PAD_DARK)
      .ellipse(cx, cy, cx, cy, PAD_LIGHT)
      .ellipse(cx + 0.6, cy + 0.6, cx - 1.2, cy - 0.9, PAD);
   for (const [dx, dy] of [
      [-0.75, -0.35],
      [-0.8, 0.35],
      [-0.1, -0.8],
      [0, 0.8],
      [0.72, 0.42]
   ])
      g.line(cx, cy, cx + dx * cx * 0.85, cy + dy * cy * 0.85, mix(PAD, PAD_LIGHT, 0.55));
   g.poly(
      [
         [cx, cy],
         [w, cy - h * 0.42],
         [w, cy - h * 0.05]
      ],
      null
   );
   return g;
}
const padBy = {
   small: still('crit:lilyPad:small', 'mid', () => padGrid(14, 9)),
   large: still('crit:lilyPad:large', 'mid', () => padGrid(22, 13))
} as const;
/** A lily pad floating on the water: small 14 × 9, large 22 × 13, centre. */
export const lilyPad = (size: LilySize): Frame => padBy[size]();

// prettier-ignore
const LOTUS = [
   '......p......',
   '..p..php..p..',
   '..ppphwhppp..',
   '.p.phhwhhp.p.',
   'phpphhwhhpphp',
   'phhphwywhphhd',
   '.phhpyyyphhd.',
   '..pppppppdd..',
   '....ddddd....'
];
/** A pink lotus flower on the water. 15 × 11, centre. */
export const lotus = still('crit:lotus', 'mid', () =>
   lined(art(LOTUS, { p: '#f28bb0', h: '#ffc4da', w: '#fff0f6', y: C.mango, d: '#c95f8c' }))
);

const FROG_PAL: Pal = {
   g: '#6fbf3f',
   h: '#a8e068',
   d: '#478a2c',
   y: '#f3f0b8',
   Y: '#fffbdc',
   w: C.white,
   e: C.eye,
   m: '#2f5a2a',
   p: '#f58fa0',
   s: '#e0dc96'
};
// prettier-ignore
const FROG = [
   '..hhg...hhg..',
   '.hweg...wegd.',
   '.hweghhhwegd.',
   '.hhggggggggd.',
   'hhgggggggggdd',
   'hpmgggggggmpd',
   '.ggmmmmmmmgd.',
   '.gyyyyyyyyyd.',
   'hggyyyyyyygdd',
   'hgdgyyyyygdgd',
   'gdd.dd.dd.ddd'
];
const FROG_SHUT = ['..hhg...hhg..', '.hggg...gggd.', '.hmmmhhhmmmd.', ...FROG.slice(3)];
const FROG_BOX = { w: 24, h: 19 };
/** The frog on its pad; `throat` = how far the croak has blown it up (0 to 2). */
function frogGrid(shut: boolean, throat: 0 | 1 | 2, dy = 0): Grid {
   const g = new Grid(FROG_BOX.w - 2, FROG_BOX.h - 2);
   g.blit(padGrid(22, 9), 0, 8);
   const body = new Grid(15, 13).blit(art(shut ? FROG_SHUT : FROG, FROG_PAL), 1, 1 + dy);
   if (throat === 1) body.ellipse(7.5, 9 + dy, 4, 2.6, FROG_PAL.y).ellipse(6.5, 8.4 + dy, 2, 1.2, FROG_PAL.Y);
   if (throat === 2)
      body
         .ellipse(7.5, 9.5 + dy, 5.4, 3.4, FROG_PAL.s)
         .ellipse(7.2, 9.1 + dy, 4.8, 2.9, FROG_PAL.y)
         .ellipse(6, 8.2 + dy, 2, 1.2, FROG_PAL.Y);
   return g.blit(body.outline(shadeOf), 3, 0).pad(1);
}
/** A frog sitting on a lily pad, blinking now and then. 24 × 19, feet (the pad's lower edge). */
export const frog = acted('crit:frog', 2, FROG_ORDER, 'feet', (i) => frogGrid(i === 1, 0));
/** The same frog croaking: 4 frames, its throat blowing up and going down. 24 × 19, feet; swaps with frog() in place. */
export const frogCroak = strip('crit:frogCroak', CRITTER_CLIPS.frogCroak, 'feet', (i) => frogGrid(i > 0, ([0, 1, 2, 1] as const)[i]));

// ───────────────────────── hen ─────────────────────────

const HEN_PAL: Pal = {
   b: '#c4713a',
   h: '#e8a060',
   d: '#8a4526',
   t: '#4d3a4a',
   T: '#75566a',
   r: '#e2453a',
   R: '#b0302e',
   e: C.eye,
   y: '#f2b632',
   o: '#e09a2c'
};
// prettier-ignore
const HEN_BODY = [
   '.tT..........',
   'tTtT.........',
   'ttTtb...hhb..',
   '.ttbbbbhhbbb.',
   '..bbhhhbbbbb.',
   '..bhbbbhbbbb.',
   '..bbhbhbbbbd.',
   '...bbhbbbbd..',
   '....dbbbdd...'
];
// prettier-ignore
const HEN_HEAD = [
   '..r..',
   '.rrr.',
   'hhhb.',
   'hhebyy',
   'hbbbR',
   'hbbbR'
].map((r) => r.padEnd(6, '.'));
// prettier-ignore
const HEN_HEAD_DOWN = [
   'hhhb...',
   'hhhhb..',
   'bbhhbr.',
   '..bebrr',
   '..bbbr.',
   '..Ryy..',
   '...y...'
];
const HEN_LEGS: readonly (readonly string[])[] = [
   ['...o..o...', '...o..o...', '...oo.oo..'],
   ['...o..o...', '..o....o..', '..oo...oo.'],
   ['....oo....', '....o.o...', '....oo....'],
   ['...o.o....', '..o..o....', '.....oo...']
];
const HEN_BOX = { w: 18, h: 16 };
function henGrid(legs: number, head: 'up' | 'mid' | 'down' | 'peck', dx = 0, dy = 0): Grid {
   const g = new Grid(HEN_BOX.w, HEN_BOX.h);
   g.blit(art(HEN_LEGS[legs], HEN_PAL), 1, 13);
   const tip = head === 'down' || head === 'peck' ? 1 : 0;
   g.blit(art(HEN_BODY, HEN_PAL), 0, 4 + dy + (tip ? 1 : 0));
   if (head === 'up') g.blit(art(HEN_HEAD, HEN_PAL), 9 + dx, 1 + dy);
   if (head === 'mid') g.blit(art(HEN_HEAD, HEN_PAL), 11, 4 + dy);
   if (tip) g.blit(art(HEN_HEAD_DOWN, HEN_PAL), 11, head === 'peck' ? 9 : 8);
   return lined(g);
}
/** A brown hen walking right, head bobbing: 4 frames. 20 × 18, feet. */
export const hen = strip('crit:hen', CRITTER_CLIPS.hen, 'feet', (i) => henGrid(i, 'up', [0, 1, 0, 1][i], [0, 0, -1, 0][i]));
/** The hen pecking at the ground: 4 frames. 20 × 18, feet; swaps with hen() in place. */
export const henPeck = strip('crit:henPeck', CRITTER_CLIPS.henPeck, 'feet', (i) =>
   henGrid(0, (['mid', 'down', 'peck', 'down'] as const)[i])
);

// ───────────────────────── sleeping cat ─────────────────────────

const CAT_PAL: Pal = { o: '#f0a04b', h: '#ffc880', s: '#c9712a', w: '#fff3e0', k: '#9a5426', p: '#f58fa0' };
// prettier-ignore
const CAT = [
   [
      '.....hhhhh..........',
      '...hhoshosh.h.....h.',
      '..hhooshoosshphhhpo.',
      '.hooshoosooshhhhhoo.',
      'hoosooooooosokkokko.',
      'hoooooooooosoowpwoo.',
      'osooosssooosowwwwwo.',
      '.ohhhshhhshhhsooooo.',
      '..ooooooooooooooo...'
   ],
   [
      '....................',
      '....hhhhhhh.h.....h.',
      '..hhoshooshshphhhpo.',
      '.hooshoosooshhhhhoo.',
      'hoosooooooosokkokko.',
      'hoooooooooosoowpwoo.',
      'osooosssooosowwwwwo.',
      '.ohhhshhhshhhsooooo.',
      '..ooooooooooooooo...'
   ]
];
/** A ginger cat curled up asleep: 2-frame breathing. 22 × 11, feet. */
export const cat = strip('crit:cat', CRITTER_CLIPS.cat, 'feet', (i) => lined(art(CAT[i], CAT_PAL)));

// ───────────────────────── everything, by name ─────────────────────────

const one = (name: string, clip: Clip, get: (f: number) => Frame): Item => ({ name, clip, get });

export const CRITTERS: readonly Item[] = [
   ...FISH_KINDS.map((k) => one(`fish/${k}`, CRITTER_CLIPS.fish, (f) => fish(k, f))),
   one('school', CRITTER_CLIPS.school, school),
   one('crab', CRITTER_CLIPS.crab, crab),
   one('crabWave', CRITTER_CLIPS.crabWave, crabWave),
   ...STARFISH_KINDS.map((k) => one(`starfish/${k}`, STILL, () => starfish(k))),
   ...URCHIN_KINDS.map((k) => one(`urchin/${k}`, STILL, () => urchin(k))),
   ...SHELL_KINDS.map((k) => one(`shell/${k}`, STILL, () => shell(k))),
   one('firefly', CRITTER_CLIPS.firefly, firefly),
   one('birdFly', CRITTER_CLIPS.birdFly, birdFly),
   one('birdPerch', CRITTER_CLIPS.birdPerch, birdPerch),
   one('birdHop', CRITTER_CLIPS.birdHop, birdHop),
   ...BUTTERFLY_KINDS.map((k) => one(`butterfly/${k}`, CRITTER_CLIPS.butterfly, (f) => butterfly(k, f))),
   one('dragonfly', CRITTER_CLIPS.dragonfly, dragonfly),
   one('frog', CRITTER_CLIPS.frog, frog),
   one('frogCroak', CRITTER_CLIPS.frogCroak, frogCroak),
   ...LILY_SIZES.map((k) => one(`lilyPad/${k}`, STILL, () => lilyPad(k))),
   one('lotus', STILL, lotus),
   one('hen', CRITTER_CLIPS.hen, hen),
   one('henPeck', CRITTER_CLIPS.henPeck, henPeck),
   one('cat', CRITTER_CLIPS.cat, cat)
];
