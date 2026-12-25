// Still things for the pixel games' scenes: lanterns, bunting, bamboo, palms, a nipa hut, a sari-sari stall,
// a bangka, food icons, clouds. A few sway or flicker (2 to 4 frames). Picture only. Drawn in code, made once on
// first use and then only copied.
//
//    put(ctx, palm(at(PROP_CLIPS.palm, seconds)), x, groundY)
//
// - a picture is (frame) => Frame, or (kind, frame) where there are variants; stills take no frame
// - frame numbers wrap on looping clips, so any number is safe
// - all frames of one clip have the same size and anchor, so nothing jumps between frames
// - anchors: things that stand on the ground = feet (bottom centre); things that hang (hanging lantern, bunting
//   flag) = top centre; sky things and food icons = their centre; tiles (bamboo stalk, fence) = top left
// - soft scenery (clouds, grass, palms) has no outline; things that must stand out (food, crate, pot) have a
//   soft dark one, and sizes in comments include it
import { type Frame, frame, fromRows, Grid, mix, type Point, shadeOf } from '@/games/pixel/grid';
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

/**
 * A sway: 3 pictures played there and back (0 1 2 1, then again), so the clip has 4 frames and never jumps from
 * one end to the other. `make` gets the lean: -1, 0 or 1.
 */
function sway(key: string, clip: Clip, anchor: Anchor, make: (lean: -1 | 0 | 1) => Grid): (f: number) => Frame {
   const get = strip(key, { frames: 3, fps: clip.fps, loop: true }, anchor, (i) => make((i - 1) as -1 | 0 | 1));
   return (f) => {
      const whole = Math.floor(f) || 0;
      const i = ((whole % 4) + 4) % 4;
      return get(i === 3 ? 1 : i);
   };
}

export const PROP_CLIPS = {
   lanternPost: STILL,
   lanternPostLit: { frames: 2, fps: 4, loop: true },
   hangLantern: STILL,
   hangLanternLit: { frames: 2, fps: 4, loop: true },
   flag: { frames: 3, fps: 6, loop: true },
   bambooStalk: STILL,
   bambooTop: STILL,
   bambooFence: STILL,
   palm: { frames: 4, fps: 3, loop: true },
   bananaPlant: { frames: 4, fps: 3, loop: true },
   grass: { frames: 4, fps: 4, loop: true },
   reeds: { frames: 4, fps: 3, loop: true },
   flower: STILL,
   nipaHut: STILL,
   sariStall: STILL,
   fishingNet: STILL,
   bangka: { frames: 2, fps: 1.5, loop: true },
   signPost: STILL,
   crate: STILL,
   clayPot: STILL,
   food: STILL,
   cloud: STILL,
   sun: STILL,
   moon: STILL
} as const satisfies Record<string, Clip>;

// a few shades the shared palette does not have
const RED = '#e2533a';
const RED_DARK = '#b03a2a';
const RED_LIGHT = '#f58a62';
const TAN = '#d9b96a'; // dried bamboo
const TAN_DARK = '#a8863f';
const TAN_LIGHT = '#f0d890';
const GREEN_LINE = mix(C.leafDark, C.ink, 0.45); // the dark edge of live bamboo

// ───────────────────────── lanterns ─────────────────────────

const LANTERN_PAL: Pal = {
   k: C.woodDark,
   r: RED,
   h: RED_LIGHT,
   d: RED_DARK,
   x: mix(RED_DARK, C.ink, 0.25),
   p: TAN_LIGHT,
   q: TAN,
   j: TAN_DARK,
   o: C.lantern,
   O: mix(C.lantern, RED, 0.45),
   y: C.glow,
   w: '#fff3c4',
   t: C.gold
};
// prettier-ignore
const LANTERN_POST_BODY = [
   '...pq...',
   '...pq...',
   '...pq...',
   '...jj...',
   '...pq...',
   '...pq...',
   '...pq...',
   '...pq...',
   '...pq...'
];
// prettier-ignore
const LANTERN_UNLIT = [
   '...kk...',
   '..kkkk..',
   '.hhrrrr.',
   'hhrrrrrd',
   'xxxxxxxx',
   'hhrrrrdd',
   'hrrrrrdd',
   'xxxxxxxx',
   'hrrrrrdd',
   '.rrrrdd.',
   '..kkkk..'
];
// prettier-ignore
const LANTERN_LIT = [
   [
      '...kk...',
      '..kkkk..',
      '.oyyyyo.',
      'oyywwyyo',
      'OyywwyyO',
      'oywwwwyo',
      'oywwwwyo',
      'OyywwyyO',
      'oyyyyyyo',
      '.oooooo.',
      '..kkkk..'
   ],
   [
      '...kk...',
      '..kkkk..',
      '.ooyyoo.',
      'oyyyyyyo',
      'OyywwyyO',
      'oyywwyyo',
      'oywwwyyo',
      'OyywwyyO',
      'oyyyyyoo',
      '.oooooo.',
      '..kkkk..'
   ]
];
/** A paper lantern on a short bamboo post, unlit. 10 × 22, feet. */
export const lanternPost = still('prop:lanternPost', 'feet', () => lined(art([...LANTERN_UNLIT, ...LANTERN_POST_BODY], LANTERN_PAL)));
/** The same lantern burning: 2-frame flicker. 10 × 22, feet. The game adds the glow. */
export const lanternPostLit = strip('prop:lanternPostLit', PROP_CLIPS.lanternPostLit, 'feet', (i) =>
   lined(art([...LANTERN_LIT[i], ...LANTERN_POST_BODY], LANTERN_PAL))
);

// prettier-ignore
const HANG_UNLIT = [
   '...k...',
   '..kkk..',
   '.hrrrr.',
   'hhrrrrd',
   'xxxxxxx',
   'hrrrrdd',
   '.rrrdd.',
   '..kkk..',
   '...t...',
   '...t...'
];
// prettier-ignore
const HANG_LIT = [
   [
      '...k...',
      '..kkk..',
      '.oyyyo.',
      'oywwwyo',
      'OywwwyO',
      'oyywyyo',
      '.ooooo.',
      '..kkk..',
      '...t...',
      '...t...'
   ],
   [
      '...k...',
      '..kkk..',
      '.ooyoo.',
      'oyywyyo',
      'OywwwyO',
      'oyywyyo',
      '.ooooo.',
      '..kkk..',
      '...t...',
      '...t...'
   ]
];
/** A small lantern to hang from a string, unlit. 9 × 12, anchored at the top centre (where the string holds it). */
export const hangLantern = still('prop:hangLantern', 'top', () => lined(art(HANG_UNLIT, LANTERN_PAL)));
/** The hanging lantern burning: 2-frame flicker. 9 × 12, top centre. */
export const hangLanternLit = strip('prop:hangLanternLit', PROP_CLIPS.hangLanternLit, 'top', (i) => lined(art(HANG_LIT[i], LANTERN_PAL)));

// ───────────────────────── fiesta bunting (banderitas) ─────────────────────────

export const FLAG_COLOURS = ['red', 'yellow', 'green', 'blue', 'pink'] as const;
export type FlagColour = (typeof FLAG_COLOURS)[number];

const FLAG_PALS: Record<FlagColour, Pal> = {
   red: { c: RED, h: RED_LIGHT, d: RED_DARK },
   yellow: { c: C.gold, h: C.goldLight, d: '#d1901a' },
   green: { c: C.leaf, h: C.leafLight, d: C.leafDark },
   blue: { c: '#4a8fe0', h: '#8cc0f5', d: '#2f64b0' },
   pink: { c: '#f07aa8', h: '#ffb0cc', d: '#c94f80' }
};
// prettier-ignore
const FLAG_ROWS = [
   [
      '.hhccccd.',
      '.hcccccd.',
      '..hcccd..',
      '..hcccd..',
      '...hcd...',
      '...hcd...',
      '....c....',
      '....d....'
   ],
   [
      '.hhccccd.',
      '.hcccccd.',
      '..hccccd.',
      '...hcccd.',
      '....hcd..',
      '....hcd..',
      '.....cd..',
      '......d..'
   ],
   [
      '.hhccccd.',
      '.hcccccd.',
      '...hcccd.',
      '...hccd..',
      '...hcd...',
      '...hcd...',
      '....c....',
      '...d.....'
   ]
];
const flagBy = Object.fromEntries(
   FLAG_COLOURS.map((k) => [k, strip(`prop:flag:${k}`, PROP_CLIPS.flag, 'top', (i) => art(FLAG_ROWS[i], FLAG_PALS[k]))])
) as Record<FlagColour, (f: number) => Frame>;
/**
 * One triangle of fiesta bunting, 3-frame flutter. 9 × 8, anchored at the top centre: put them 8 px apart along
 * a string (start each at a different time so they do not flap together).
 */
export const flag = (colour: FlagColour, f: number): Frame => flagBy[colour](f);

// ───────────────────────── bamboo ─────────────────────────

const BAMBOO_PAL: Pal = {
   o: GREEN_LINE,
   h: C.bambooLight,
   H: mix(C.bambooLight, C.white, 0.4),
   b: C.bamboo,
   d: C.bambooDark,
   l: C.leaf,
   L: C.leafLight,
   k: C.leafDark
};
// prettier-ignore
const BAMBOO_STALK = [
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   'ohHHhbbbbddo',
   'oddddddddddo',
   'ohhHbbbbbddo',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.',
   '.ohHbbbbddo.'
];
/**
 * One length of live bamboo with a joint: 12 × 24, anchored at its top left. Stack them (every 24 px) for a tall
 * stalk; the top and bottom rows match, so no seam shows. Shift every other stalk 12 px so the joints do not line up.
 */
export const bambooStalk = still('prop:bambooStalk', [0, 0], () => art(BAMBOO_STALK, BAMBOO_PAL));

const FENCE_PAL: Pal = { o: mix(TAN_DARK, C.ink, 0.5), h: TAN_LIGHT, b: TAN, d: TAN_DARK, r: C.woodLight, R: C.wood, k: C.woodDark };
// prettier-ignore
const BAMBOO_FENCE = [
   'ooo.....ooo.....ooo.....',
   'hbd.ooo.hbd.....hbd.ooo.',
   'hbd.hbd.hbd.ooo.hbd.hbd.',
   'hbd.hbd.hbd.hbd.hbd.hbd.',
   'rrrrrrrrrrrrrrrrrrrrrrrr',
   'RkRRRkRRRkRRRkRRRkRRRkRR',
   'hbd.hbd.hbd.hbd.hbd.hbd.',
   'hbd.hbd.hbd.hbd.hbd.hbd.',
   'hbd.hbd.hbd.hbd.hbd.hbd.',
   'hbd.hbd.hbd.hbd.hbd.hbd.',
   'rrrrrrrrrrrrrrrrrrrrrrrr',
   'RkRRRkRRRkRRRkRRRkRRRkRR',
   'hbd.hbd.hbd.hbd.hbd.hbd.',
   'bdd.bdd.bdd.bdd.bdd.bdd.'
];
/** A piece of split-bamboo fence: 24 × 14, anchored at its top left. Put them side by side (every 24 px); no seam. */
export const bambooFence = still('prop:bambooFence', [0, 0], () => art(BAMBOO_FENCE, FENCE_PAL));

// ───────────────────────── small wooden and clay things ─────────────────────────

const WOOD_PAL: Pal = {
   h: C.woodLight,
   b: mix(C.woodLight, C.wood, 0.5),
   d: C.wood,
   k: C.woodDark,
   g: mix(C.woodLight, C.wood, 0.8),
   n: C.inkSoft
};
// prettier-ignore
const SIGN_POST = [
   '.hhhhhhhhhh...',
   '.hbbbbbbbbbh..',
   '.hbnbbbbgbbbh.',
   '.bbbbgggbbbbbb',
   '.bbggbbbbbbbd.',
   '.bbbbbbbbnbd..',
   '.dddddddddd...',
   '.....hd.......',
   '.....hd.......',
   '.....hd.......',
   '.....hd.......',
   '.....hd.......',
   '.....hd.......',
   '.....hd.......'
];
/** A wooden arrow sign on a post, pointing right (flip it for left). 16 × 16, feet. */
export const signPost = still('prop:signPost', 'feet', () => lined(art(SIGN_POST, WOOD_PAL)));

// prettier-ignore
const CRATE = [
   'hhhhhhhhhhhh',
   'hbbbbbbbbbbd',
   'hbkkkkkkkkbd',
   'hbkbbddddkbd',
   'hbkdbbdddkbd',
   'hbkddbbddkbd',
   'hbkdddbbdkbd',
   'hbkddddbbkbd',
   'hbkkkkkkkkbd',
   'hbbbbbbbbbbd',
   'dddddddddddd'
];
/** A wooden crate. 14 × 13, feet. */
export const crate = still('prop:crate', 'feet', () => lined(art(CRATE, WOOD_PAL)));

const CLAY_PAL: Pal = { b: '#c9683c', h: '#e89a66', w: '#f7c69a', d: '#8f4424', k: '#4a2a22' };
// prettier-ignore
const CLAY_POT = [
   '..hhhhhhh..',
   '.hkkkkkkkd.',
   '..bbbbbbd..',
   '.hbbbbbbbd.',
   'hhbbbbbbbdd',
   'hwhbbbbbbdd',
   'hhbbbbbbbdd',
   'hbbbbbbbddd',
   '.bbbbbbddd.',
   '..bbddddd..'
];
/** A clay cooking pot (palayok). 13 × 12, feet. */
export const clayPot = still('prop:clayPot', 'feet', () => lined(art(CLAY_POT, CLAY_PAL)));

// ───────────────────────── food icons ─────────────────────────

export const FOOD_KINDS = ['pandesal', 'mango', 'haloHalo', 'turon', 'bambooShoot', 'kangkong', 'chili'] as const;
export type FoodKind = (typeof FOOD_KINDS)[number];

// prettier-ignore
const FOOD_ROWS: Record<FoodKind, { rows: readonly string[]; pal: Pal }> = {
   pandesal: {
      rows: [
         '...hhhhhh...',
         '.hhchhhbbbb.',
         'hhhhhcbbbbbb',
         'hchbbbbbcbbd',
         'hbbbbbbbbbdd',
         'bbbbbbbbbbdd',
         'bbbbbbbbbddd',
         '.bbbbbbdddd.',
         '...dddddd...'
      ],
      pal: { b: C.bread, d: C.breadDark, h: C.breadLight, c: '#fbe9c4' }
   },
   mango: {
      rows: [
         '.......s.ll.',
         '......ss.lLl',
         '....hhyyylll',
         '..hhhyyyyyl.',
         '.hhwhyyyyyy.',
         '.hwhyyyyyyyo',
         'yhhyyyyyyyyo',
         'yhyyyyyyyyoo',
         'yyyyyyyyyyoo',
         'yyyyyyyyyoo.',
         'yyyyyyyyoo..',
         '.yyyyyooo...',
         '..oooo......'
      ],
      pal: { y: C.mango, h: '#ffe07a', w: '#fff3c0', o: C.mangoDark, s: C.wood, l: C.leaf, L: C.leafLight }
   },
   haloHalo: {
      rows: [
         '...uuu...',
         '..uUuuu..',
         '.yuUuuuv.',
         '.yyuuuvr.',
         'GwwwwwwwG',
         'GwWwwwwmG',
         'GwwwwmwmG',
         '.GuuwwyG.',
         '.GuryyyG.',
         '.GrrnnuG.',
         '.GynnrrG.',
         '..GyurG..',
         '..GnryG..',
         '..GGGGG..',
         '..gggg...'
      ],
      pal: { u: C.ube, U: '#b79cf0', v: '#6a4fb0', y: C.mango, r: '#e2533a', n: '#5fbf6a', w: '#fbfbff', W: C.white, m: '#dfe6f5', G: '#bfe6f5', g: '#8fbfd6' }
   },
   turon: {
      rows: [
         '..hhhhhhhhhhh..',
         '.hhbbbbbfbbbbh.',
         'hbbcbbbfbbcbbbe',
         'hbbbbbfbbbbbbee',
         'bbbbbfbbbcbbbee',
         'bbcbfbbbbbbbbde',
         '.ddddddddddddd.',
         '..ddddddddddd..'
      ],
      pal: { b: '#d98a32', h: '#f3b45a', c: '#ffd98a', d: '#a85a1c', f: '#a85a1c', e: '#f7e3a0' }
   },
   bambooShoot: {
      rows: [
         '....g....',
         '....g....',
         '...ggd...',
         '...hbd...',
         '..shbsd..',
         '..hsbbs..',
         '..hbsbbd.',
         '.shbbsbs.',
         '.hsbbbsd.',
         '.hbsbbbd.',
         'shbbsbbbs',
         'hsbbbsbbd',
         'hbsbbbsbd',
         '.dddddddd'
      ],
      pal: { b: '#ecd9a0', h: '#fbf0c8', d: '#c4a868', s: '#8a6a3a', g: '#7c9a3a' }
   },
   kangkong: {
      rows: [
         '..l....l....',
         '.lLl..lLl.l.',
         'lLlll.lll.Ll',
         '.llLlllLllll',
         '..lllLlllll.',
         '...lslsls...',
         '...sSsss....',
         '....sSss....',
         '....rrrr....',
         '....sSss....',
         '....sSss....',
         '...sSsss....',
         '...ss.sss...',
         '...s..s.s...'
      ],
      pal: { l: C.leafDark, L: C.leaf, s: '#9fcf6a', S: '#cfeaa0', r: '#d9a441' }
   },
   chili: {
      rows: [
         '........gg.',
         '.......gg..',
         '......ggg..',
         '.....rrrg..',
         '....rhrrr..',
         '...rhrrrd..',
         '..rhrrrd...',
         '.rhrrrd....',
         '.rrrrd.....',
         'rrrdd......',
         'rdd........'
      ],
      pal: { r: C.chili, h: '#ff8a6a', d: '#a52a1e', g: C.leaf }
   }
};
/** A 1 px white rim outside the dark outline, so the icon reads on any background. */
const rimmed = (g: Grid): Grid => g.pad(1).outline(C.white, true);

const foodBy = (rim: boolean) =>
   Object.fromEntries(
      FOOD_KINDS.map((k) => [
         k,
         still(`prop:food:${k}:${rim ? 'rim' : 'plain'}`, 'mid', () => {
            const g = lined(art(FOOD_ROWS[k].rows, FOOD_ROWS[k].pal));
            return rim ? rimmed(g) : g;
         })
      ])
   ) as Record<FoodKind, () => Frame>;
const FOOD_PLAIN = foodBy(false);
const FOOD_RIM = foodBy(true);
/** A food icon, anchored at its centre; `rim` adds a 1 px white edge (2 px bigger each way). */
export const food = (kind: FoodKind, rim = false): Frame => (rim ? FOOD_RIM : FOOD_PLAIN)[kind]();

// ───────────────────────── plants ─────────────────────────

/**
 * One long leaf from (x0, y0) bent through (cx, cy) to (x1, y1), `wide` pixels at its fattest: `hi` on the side
 * that faces up, `lo` on the other, a rib down the middle.
 */
function blade(
   g: Grid,
   p: readonly [number, number, number, number, number, number],
   wide: number,
   hi: string,
   lo: string,
   rib: string | null
): void {
   const [x0, y0, cx, cy, x1, y1] = p;
   const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 3);
   const spine: [number, number][] = [];
   for (let s = 0; s <= n; s++) {
      const t = s / n;
      const u = 1 - t;
      const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
      const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
      let nx = -(2 * u * (cy - y0) + 2 * t * (y1 - cy));
      let ny = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
      const l = Math.hypot(nx, ny) || 1;
      nx /= l;
      ny /= l;
      if (ny > 0) {
         nx = -nx;
         ny = -ny;
      } // (nx, ny) now points up
      const r = (wide / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.92)), 0.7);
      for (let d = 0; d <= r; d += 0.4) {
         g.set(Math.floor(x + nx * d), Math.floor(y + ny * d), hi);
         g.set(Math.floor(x - nx * d), Math.floor(y - ny * d), lo);
      }
      spine.push([Math.floor(x), Math.floor(y)]);
   }
   if (rib) for (const [x, y] of spine) g.set(x, y, rib);
}

const LEAF_DEEP = mix(C.leafDark, C.ink, 0.3);
/** The bamboo's twigs: where they leave the stalk, where they end, and which way they reach (-1 left, 1 right). */
// prettier-ignore
const TWIGS: readonly { from: Point; to: Point; side: -1 | 1; back: boolean }[] = [
   { from: [17, 16], to: [26, 11], side: 1, back: true }, { from: [16, 9], to: [8, 6], side: -1, back: true }, { from: [17, 5], to: [22, 3], side: 1, back: true },
   { from: [16, 21], to: [7, 16], side: -1, back: false }, { from: [17, 25], to: [27, 21], side: 1, back: false }, { from: [17, 11], to: [23, 9], side: 1, back: false },
   { from: [16, 4], to: [14, 2], side: -1, back: false }
];
/** Leaves at a twig's end, slim and hanging: how far out and down each one points. */
const TWIG_LEAVES: readonly Point[] = [
   [7, 1],
   [6, 5],
   [2, 7],
   [-3, 5]
];
/** The leafy top of a bamboo: 35 × 32, feet. Its foot is as wide as bambooStalk(), so stand it on a stack (x + 6). */
export const bambooTop = still('prop:bambooTop', 'feet', () => {
   const g = new Grid(35, 32);
   const twig = (t: (typeof TWIGS)[number]) => {
      g.line(t.from[0], t.from[1], t.to[0], t.to[1], t.back ? LEAF_DEEP : C.bambooDark);
      TWIG_LEAVES.forEach(([dx, dy], n) => {
         const x1 = t.to[0] + dx * t.side;
         const y1 = t.to[1] + dy;
         const tones = t.back ? [C.leafDark, LEAF_DEEP] : n % 2 ? [C.leaf, C.leafDark] : [C.leafLight, C.leaf];
         blade(g, [t.to[0], t.to[1], (t.to[0] + x1) / 2 + t.side, Math.min(t.to[1], y1) - 0.5, x1, y1], 3, tones[0], tones[1], null);
      });
   };
   for (const t of TWIGS) if (t.back) twig(t);
   for (let y = 3; y < 32; y++) {
      const half = y > 27 ? 5 : y > 21 ? 4 : y > 14 ? 3 : y > 7 ? 2 : 1;
      g.rect(17 - half, y, half * 2, 1, C.bamboo);
      if (half > 1)
         g.rect(17 - half, y, 1, 1, GREEN_LINE)
            .rect(16 + half, y, 1, 1, GREEN_LINE)
            .rect(18 - half, y, half > 2 ? 2 : 1, 1, C.bambooLight);
      if (half > 2) g.rect(15 + half, y, 1, 1, C.bambooDark);
   }
   g.rect(13, 27, 8, 1, GREEN_LINE).rect(13, 21, 8, 1, GREEN_LINE).rect(14, 14, 6, 1, GREEN_LINE).rect(15, 7, 4, 1, GREEN_LINE);
   for (const t of TWIGS) if (!t.back) twig(t);
   return g;
});

const TRUNK = '#a87c50';
const TRUNK_LIGHT = '#d0a472';
const TRUNK_DARK = '#76523a';
/** Palm fronds: the tip, how high the bend sits, and whether it is behind the trunk. */
// prettier-ignore
const FRONDS: readonly { x: number; y: number; up: number; back: boolean }[] = [
   { x: 6, y: 8, up: 9, back: true }, { x: 41, y: 9, up: 9, back: true }, { x: 17, y: 1, up: 3, back: true }, { x: 34, y: 2, up: 4, back: true },
   { x: 2, y: 21, up: 13, back: false }, { x: 45, y: 22, up: 13, back: false }, { x: 11, y: 28, up: 13, back: false }, { x: 36, y: 29, up: 12, back: false }
];
/** One feathered frond: a bent rib with leaflets hanging from it, longest in the middle; where it hangs steeply they point outward. */
function frond(g: Grid, x0: number, y0: number, x1: number, y1: number, up: number, tones: readonly [string, string, string]): void {
   const cx = (x0 + x1) / 2;
   const cy = Math.min(y0, y1) - up;
   const out = Math.sign(x1 - x0);
   const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2.5);
   const rib: [number, number][] = [];
   for (let s = 0; s <= n; s++) {
      const t = s / n;
      const u = 1 - t;
      const x = Math.floor(u * u * x0 + 2 * u * t * cx + t * t * x1);
      const y = Math.floor(u * u * y0 + 2 * u * t * cy + t * t * y1);
      const steep = Math.abs(2 * u * (cy - y0) + 2 * t * (y1 - cy)) > Math.abs(x1 - x0) * 1.15;
      const len = Math.round(6 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.84)));
      if (steep) {
         const side = Math.round(len * 0.5);
         for (let d = 1; d <= side; d++)
            g.set(x + d, y + d, out > 0 ? tones[1] : tones[2]).set(x - d, y + d, out > 0 ? tones[2] : tones[1]);
      } else {
         const l = len - (x % 3 === 0 ? 2 : 0);
         for (let d = 1; d <= l; d++) g.set(x + out * Math.floor(d / 3), y + d, d > l - 2 || x % 3 === 0 ? tones[2] : tones[1]);
      }
      rib.push([x, y]);
   }
   for (const [x, y] of rib) g.set(x, y, tones[0]);
}
/** A coconut palm: 48 × 60, feet. 3 pictures of frond sway played there and back (4 frames). */
export const palm = sway('prop:palm', PROP_CLIPS.palm, 'feet', (lean) => {
   const g = new Grid(48, 60);
   const top = { x: 25, y: 15 };
   for (const f of FRONDS)
      if (f.back) frond(g, top.x, top.y, f.x + lean, f.y + (f.x < 24 ? -lean : lean) * 0.6, f.up, [C.leaf, C.leafDark, LEAF_DEEP]);
   for (let y = 14; y < 60; y++) {
      const t = (60 - y) / 46;
      const x = 21 + 5 * t * t - 2 * Math.sin(t * Math.PI);
      const half = y > 55 ? 3 : 2;
      const ring = y % 5 === 0;
      g.rect(x - half, y, half * 2, 1, ring ? TRUNK_DARK : TRUNK);
      g.rect(x - half, y, 1, 1, ring ? TRUNK : TRUNK_LIGHT).rect(x + half - 1, y, 1, 1, TRUNK_DARK);
   }
   for (const [x, y] of [
      [21, 17],
      [26, 17],
      [23.5, 19]
   ])
      g.ellipse(x + 0.5, y, 2.5, 2.5, '#5a3a26').ellipse(x, y - 0.5, 1.5, 1.5, '#8a5c38');
   for (const f of FRONDS)
      if (!f.back) frond(g, top.x, top.y, f.x + lean, f.y + (f.x < 24 ? -lean : lean), f.up, [C.leafLight, C.leaf, C.leafDark]);
   return g;
});

// prettier-ignore
const BANANA_LEAVES: readonly { p: readonly [number, number, number, number, number, number]; wide: number; back: boolean }[] = [
   { p: [17, 19, 18, 8, 25, 3], wide: 7, back: true }, { p: [17, 19, 13, 8, 6, 6], wide: 7, back: true },
   { p: [17, 20, 15, 8, 14, 1], wide: 6, back: false },
   { p: [17, 20, 10, 11, 2, 21], wide: 7, back: false }, { p: [18, 20, 25, 10, 33, 18], wide: 7, back: false }
];
/** Little tears across a leaf, where the wind has split it: how far along it they sit. */
const TEARS = [0.42, 0.62, 0.8];
/** A banana plant with a small ripe bunch: 36 × 38, feet. Sway of 4 frames (3 pictures). */
export const bananaPlant = sway('prop:bananaPlant', PROP_CLIPS.bananaPlant, 'feet', (lean) => {
   const g = new Grid(36, 38);
   const leaf = (l: (typeof BANANA_LEAVES)[number]) => {
      const [x0, y0, cx, cy, tx, ty] = l.p;
      const x1 = tx + lean;
      const y1 = ty + (tx < 17 ? -lean : lean) * 0.6;
      const own = new Grid(36, 38);
      blade(
         own,
         [x0, y0, cx, cy, x1, y1],
         l.wide,
         l.back ? C.leaf : C.leafLight,
         l.back ? C.leafDark : C.leaf,
         l.back ? C.leafLight : '#d6efa0'
      );
      for (const t of TEARS) {
         const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
         const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1;
         for (let d = 2; d <= 4; d++)
            if (own.has(Math.floor(x), Math.floor(y) + d)) own.set(Math.floor(x), Math.floor(y) + d, l.back ? LEAF_DEEP : C.leafDark);
      }
      // a dark lower edge keeps the leaves apart
      const src = own.px.slice();
      for (let y = 0; y < 37; y++)
         for (let x = 0; x < 36; x++) if (src[y * 36 + x] && !src[(y + 1) * 36 + x]) own.set(x, y, l.back ? LEAF_DEEP : C.leafDark);
      g.blit(own, 0, 0);
   };
   for (const l of BANANA_LEAVES) if (l.back) leaf(l);
   for (let y = 18; y < 38; y++) {
      const half = y > 34 ? 4 : y > 25 ? 3 : 2;
      g.rect(17 - half, y, half * 2, 1, '#a9c46a')
         .rect(17 - half, y, 1, 1, '#d2e39a')
         .rect(16 + half, y, 1, 1, '#71904a');
      if (half > 2) g.rect(18, y, 1, 1, '#8fae56');
   }
   g.rect(14, 28, 3, 1, '#71904a').rect(17, 33, 3, 1, '#71904a');
   // the bunch, hung from a bent stem, with its purple bud
   g.line(19, 19, 23, 19, C.leafDark).line(23, 19, 24, 30, C.leafDark);
   for (const [x, y] of [
      [21, 21],
      [23, 22],
      [25, 21],
      [22, 24],
      [24, 25]
   ])
      g.rect(x, y, 2, 3, C.mango)
         .set(x, y, '#ffe07a')
         .set(x + 1, y + 1, C.mangoDark)
         .rect(x, y + 2, 2, 1, C.mangoDark);
   g.rect(23, 28, 3, 2, '#8a3f6a').rect(24, 30, 1, 1, '#8a3f6a').set(23, 28, '#b8648f');
   for (const l of BANANA_LEAVES) if (!l.back) leaf(l);
   return g;
});

export const GRASS_KINDS = ['short', 'tall', 'wide'] as const;
export type GrassKind = (typeof GRASS_KINDS)[number];
/** Blades = [foot x, height, how far the tip bends, tone 0 dark / 1 mid / 2 light]. */
type Blades = readonly (readonly [number, number, number, 0 | 1 | 2])[];
// prettier-ignore
const GRASS: Record<GrassKind, { w: number; h: number; blades: Blades }> = {
   short: { w: 11, h: 7, blades: [[3, 5, -2, 0], [7, 5, 2, 0], [5, 6, 0, 1], [4, 4, -2, 1], [6, 5, 2, 2]] },
   tall: { w: 13, h: 13, blades: [[4, 9, -3, 0], [8, 10, 3, 0], [6, 12, 1, 0], [5, 11, -2, 1], [7, 8, 3, 1], [6, 9, 0, 2], [4, 5, -3, 1], [9, 5, 2, 2]] },
   wide: { w: 21, h: 8, blades: [[3, 5, -2, 0], [7, 7, -1, 0], [12, 6, 1, 0], [17, 5, 2, 0], [5, 6, -2, 1], [9, 5, 0, 1], [11, 7, 1, 1], [15, 5, 2, 1], [6, 4, 0, 2], [10, 6, -1, 2], [14, 6, 2, 2], [18, 3, 1, 2]] }
};
const GRASS_TONES = [C.leafDark, C.leaf, C.leafLight];
function tuft(g: Grid, blades: Blades, lean: number): Grid {
   for (const [x0, h, bend, tone] of blades) {
      let was = x0;
      for (let n = 0; n < h; n++) {
         const t = n / h;
         const x = Math.round(x0 + (bend + lean * (h / 7)) * t * t);
         const y = g.h - 1 - n;
         // fill the step where the blade bends, so it stays one unbroken line
         g.rect(Math.min(x, was + Math.sign(x - was)), y, Math.max(1, Math.abs(x - was)), 1, GRASS_TONES[tone]);
         if (n < h * 0.45) g.set(x + 1, y, GRASS_TONES[Math.max(0, tone - 1)]);
         was = x;
      }
   }
   return g;
}
const grassBy = Object.fromEntries(
   GRASS_KINDS.map((k) => [
      k,
      sway(`prop:grass:${k}`, PROP_CLIPS.grass, 'feet', (lean) => tuft(new Grid(GRASS[k].w, GRASS[k].h), GRASS[k].blades, lean))
   ])
) as Record<GrassKind, (f: number) => Frame>;
/** A tuft of grass: short 11 × 7, tall 13 × 13, wide 21 × 8, feet, no outline. Sway of 4 frames (3 pictures). */
export const grass = (kind: GrassKind, f: number): Frame => grassBy[kind](f);

/** Reeds with cattail heads at the water's edge: 21 × 30, feet. Sway of 4 frames (3 pictures). */
export const reeds = sway('prop:reeds', PROP_CLIPS.reeds, 'feet', (lean) => {
   const g = new Grid(21, 30);
   // prettier-ignore
   tuft(g, [[4, 15, -3, 0], [16, 17, 3, 0], [8, 21, -3, 0], [13, 22, 3, 1], [6, 11, -4, 1], [15, 11, 4, 2]], lean);
   for (const [x0, h, bend] of [
      [6, 22, -1],
      [10, 27, 0],
      [14, 19, 2]
   ]) {
      const stem = (n: number) => Math.round(x0 + (bend + lean * 1.6) * (n / h) * (n / h));
      for (let n = 0; n < h; n++) g.set(stem(n), 29 - n, n > h - 9 ? C.leaf : C.moss);
      for (let n = h - 8; n < h - 2; n++)
         g.set(stem(n), 29 - n, '#8a5230')
            .set(stem(n) + 1, 29 - n, '#5e3522')
            .set(stem(n) - 1, 29 - n, n === h - 8 || n === h - 3 ? null : '#b57848');
   }
   return g;
});

export const FLOWER_KINDS = ['gumamela', 'gumamelaBush', 'sampaguita', 'sampaguitaBush'] as const;
export type FlowerKind = (typeof FLOWER_KINDS)[number];
const FLOWER_PAL: Pal = {
   r: '#e8413f',
   h: '#ff8a7a',
   d: '#b02a3a',
   y: C.mango,
   w: C.white,
   s: '#dfe6f2',
   g: C.leaf,
   G: C.leafLight,
   k: C.leafDark,
   c: '#f6e7a0'
};
// prettier-ignore
const GUMAMELA = [
   '..hh..rr..',
   '.hhrr.rrr.',
   '.hrrrrrrd.',
   '..rrddrd.y',
   'hhrrdyyyy.',
   'hrrddrrdd.',
   '.rrrrrrrd.',
   '..rr.rrrd.',
   '.....rdd..'
];
// prettier-ignore
const SAMPAGUITA = [
   '..ww..',
   'wwswww',
   'wsccsw',
   '.wccs.',
   'wwssww',
   '.w..s.'
];
/** A bush: leaves as short blades fanned over a dark mound, then flowers on top. */
function bush(w: number, h: number, bloom: Grid, spots: readonly Point[]): Grid {
   const g = new Grid(w, h);
   g.ellipse(w / 2, h - 3, w / 2 - 2, h - 6, C.leafDark).rect(3, h - 4, w - 6, 4, C.leafDark);
   for (let n = 0; n < 14; n++) {
      const a = (n / 13) * Math.PI;
      const rx = (w / 2 - 1) * (n % 2 ? 1 : 0.72);
      const ry = (h - 5) * (n % 2 ? 1 : 0.72);
      const x1 = w / 2 - Math.cos(a) * rx;
      const y1 = h - 2 - Math.sin(a) * ry;
      blade(
         g,
         [w / 2 - Math.cos(a) * rx * 0.45, h - 3 - Math.sin(a) * ry * 0.45, x1, y1 - 1, x1, y1],
         4,
         n % 3 ? C.leaf : C.leafLight,
         C.leafDark,
         null
      );
   }
   const b = bloom.pad(1).outline(shadeOf);
   for (const [x, y] of spots) g.blit(b, x, y);
   return g;
}
const FLOWER_MAKE: Record<FlowerKind, () => Grid> = {
   gumamela: () => {
      const g = new Grid(12, 18);
      g.line(6, 10, 6, 17, C.leafDark);
      blade(g, [6, 16, 3, 12, 1, 13], 3.4, C.leafLight, C.leaf, null);
      blade(g, [6, 15, 9, 11, 11, 13], 3.4, C.leaf, C.leafDark, null);
      return g.blit(lined(art(GUMAMELA, FLOWER_PAL)), 0, 0);
   },
   gumamelaBush: () =>
      bush(30, 22, art(GUMAMELA, FLOWER_PAL), [
         [2, 7],
         [17, 8],
         [9, 0]
      ]),
   sampaguita: () => {
      const g = new Grid(12, 13);
      g.line(5, 6, 6, 12, C.leafDark);
      blade(g, [6, 12, 2, 9, 0, 11], 3.6, C.leafLight, C.leaf, null);
      blade(g, [6, 11, 9, 8, 11, 10], 3.6, C.leaf, C.leafDark, null);
      return g.blit(lined(art(SAMPAGUITA, FLOWER_PAL)), 1, 0);
   },
   sampaguitaBush: () =>
      bush(26, 17, art(SAMPAGUITA, FLOWER_PAL), [
         [1, 7],
         [6, 1],
         [11, 6],
         [16, 2],
         [18, 8]
      ])
};
const flowerBy = Object.fromEntries(FLOWER_KINDS.map((k) => [k, still(`prop:flower:${k}`, 'feet', FLOWER_MAKE[k])])) as Record<
   FlowerKind,
   () => Frame
>;
/** Flowers, feet: gumamela 12 × 18, gumamelaBush 30 × 22 (red hibiscus); sampaguita 12 × 13, sampaguitaBush 26 × 17 (white). */
export const flower = (kind: FlowerKind): Frame => flowerBy[kind]();

// ───────────────────────── nipa hut, sari-sari stall ─────────────────────────

const THATCH = '#c79a52';
const THATCH_LIGHT = '#e6c07a';
const THATCH_DARK = '#94692f';
const THATCH_DEEP = '#6d4a26';
/** The hut, front on. `glow` = the door and window lit from inside. */
function hut(glow: boolean): Grid {
   const g = new Grid(58, 50);
   const post = (x: number, y: number, h: number) =>
      g
         .rect(x, y, 3, h, C.wood)
         .rect(x, y, 1, h, C.woodLight)
         .rect(x + 2, y, 1, h, C.woodDark);
   // the dark under the floor, then stilts
   g.rect(10, 41, 38, 6, '#4a3a44');
   for (const x of [8, 19, 36, 47]) post(x, 40, 10);
   // walls of woven split bamboo (sawali): small squares, light and dark by turns
   for (let y = 20; y < 39; y++)
      for (let x = 9; x < 49; x++) g.set(x, y, (Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? TAN : mix(TAN, TAN_DARK, 0.45));
   for (let x = 9; x < 49; x += 3) for (let y = 20; y < 39; y += 3) if ((x / 3 + Math.floor(y / 3)) % 2) g.set(x, y, TAN_LIGHT);
   g.rect(9, 20, 40, 4, mix(TAN_DARK, C.ink, 0.35)); // shade of the eaves
   post(8, 20, 19);
   post(47, 20, 19);
   // floor beam
   g.rect(6, 38, 46, 3, C.wood).rect(6, 38, 46, 1, C.woodLight).rect(6, 40, 46, 1, C.woodDark);
   // door
   g.rect(22, 22, 14, 16, C.woodDark);
   if (glow) {
      g.rect(24, 24, 10, 14, C.lantern).rect(25, 26, 8, 12, C.glow).ellipse(29, 32, 3, 4.5, '#fff3c4');
   } else {
      g.rect(24, 24, 10, 14, C.wood);
      for (const x of [24, 27, 30, 33]) g.rect(x, 24, 1, 14, mix(C.wood, C.woodLight, 0.6));
      g.rect(24, 30, 10, 1, C.woodDark).set(32, 32, C.gold);
   }
   // window with its flap propped open
   g.rect(38, 26, 8, 8, C.woodDark).rect(39, 27, 6, 6, glow ? C.glow : '#4a3a44');
   if (glow) g.rect(40, 28, 3, 3, '#fff3c4');
   g.rect(37, 24, 10, 3, THATCH).rect(37, 24, 10, 1, THATCH_LIGHT).rect(37, 26, 10, 1, THATCH_DARK);
   g.rect(12, 27, 8, 6, C.woodDark)
      .rect(13, 28, 6, 4, glow ? C.lantern : '#4a3a44')
      .rect(15.5, 28, 1, 4, C.woodDark);
   // ladder
   g.rect(23, 39, 2, 11, C.woodLight).rect(33, 39, 2, 11, C.wood);
   for (const y of [41, 44, 47]) g.rect(25, y, 8, 2, glow ? mix(C.woodLight, C.glow, 0.5) : C.woodLight).rect(25, y + 1, 8, 1, C.wood);
   // the thatched roof: four layers, each with a ragged lower edge
   g.poly(
      [
         [18, 2],
         [40, 2],
         [57, 23],
         [1, 23]
      ],
      THATCH_DARK
   );
   for (let l = 3; l >= 0; l--) {
      const y1 = 8 + l * 5;
      const half = 13 + (l + 1) * 4;
      for (let x = Math.ceil(29 - half); x < 29 + half; x++) {
         const cut = [0, 2, 1, 0, 1, 2, 0][Math.abs(x * 3) % 7];
         const y0 = y1 - 7;
         for (let y = y0; y < y1 + 2 - cut; y++) {
            const inside = Math.abs(x + 0.5 - 29) < 11 + (y - 2) * 0.83;
            if (inside && y > 1)
               g.set(
                  x,
                  y,
                  y > y1 - cut
                     ? THATCH_DEEP
                     : y < y0 + 3 && l > 0
                       ? THATCH_DARK
                       : (x * 5 + l) % 4 === 0
                         ? THATCH_LIGHT
                         : (x * 3 + l) % 5 === 0
                           ? THATCH_DARK
                           : THATCH
               );
         }
      }
   }
   // ridge
   g.rect(17, 1, 24, 3, THATCH_DARK).rect(17, 1, 24, 1, THATCH_LIGHT);
   for (const x of [19, 25, 31, 37]) g.rect(x, 0, 2, 5, TAN_LIGHT).rect(x + 1, 0, 1, 5, TAN_DARK);
   return g;
}
const HUT_DAY = still('prop:nipaHut:day', 'feet', () => hut(false).pad(1).outline(shadeOf));
const HUT_GLOW = still('prop:nipaHut:glow', 'feet', () => hut(true).pad(1).outline(shadeOf));
/** A small nipa hut on stilts, front on: 60 × 52, feet. `glow` = the door and windows lit warm from inside. */
export const nipaHut = (glow = false): Frame => (glow ? HUT_GLOW : HUT_DAY)();

/** Goods on the stall's shelves: [x, width, height, colour, cap]. */
type Goods = readonly (readonly [number, number, number, string, string])[];
// prettier-ignore
const SHELF_1: Goods = [[9, 3, 5, '#e2533a', C.white], [13, 3, 5, '#e2533a', C.white], [17, 4, 4, '#4a8fe0', '#8cc0f5'], [23, 3, 6, '#5fa53c', C.goldLight], [27, 3, 6, '#5fa53c', C.goldLight], [32, 5, 4, C.gold, C.goldLight], [39, 3, 5, '#8f6fd6', C.white], [43, 3, 5, '#8f6fd6', C.white], [48, 4, 4, '#f07aa8', '#ffb0cc'], [53, 3, 6, '#4a8fe0', C.white]];
// prettier-ignore
const SHELF_2: Goods = [[8, 5, 4, C.creamDark, C.cream], [14, 5, 4, C.creamDark, C.cream], [21, 3, 5, C.lantern, C.white], [25, 3, 5, C.lantern, C.white], [30, 4, 5, '#4a8fe0', C.white], [36, 3, 4, '#e2533a', C.goldLight], [40, 3, 4, '#5fa53c', C.goldLight], [45, 6, 4, C.bread, C.breadLight], [52, 4, 5, '#8f6fd6', C.white]];
/** A sari-sari stall with a striped awning, shelves of goods and jars on the counter: 66 × 52, feet. No words on it. */
export const sariStall = still('prop:sariStall', 'feet', () => {
   const g = new Grid(64, 50);
   const inside = '#5a4152';
   g.rect(5, 10, 54, 25, inside);
   for (const [y, goods] of [
      [23, SHELF_1],
      [31, SHELF_2]
   ] as const) {
      for (const [x, w, h, c, cap] of goods)
         g.rect(x, y - h, w, h, c)
            .rect(x + w - 1, y - h, 1, h, mix(c, C.ink, 0.25))
            .rect(x, y - h, w, 1, cap)
            .rect(x, y - 2, w - 1, 1, cap);
      g.rect(5, y, 54, 1, C.woodLight).rect(5, y + 1, 54, 1, C.woodDark);
   }
   // corner posts
   for (const x of [3, 58])
      g.rect(x, 8, 3, 42, C.wood)
         .rect(x, 8, 1, 42, C.woodLight)
         .rect(x + 2, 8, 1, 42, C.woodDark);
   // sachet strips hanging from the front beam
   for (const [x, n, c] of [
      [11, 3, '#e2533a'],
      [16, 4, '#4a8fe0'],
      [44, 4, C.gold],
      [49, 3, '#5fa53c']
   ] as const)
      for (let k = 0; k < n; k++) g.rect(x, 14 + k * 3, 3, 2, c).set(x, 14 + k * 3, C.white);
   // counter
   g.rect(1, 34, 62, 3, C.woodLight).rect(1, 34, 62, 1, '#e0ac6a').rect(1, 37, 62, 1, C.woodDark);
   g.rect(4, 38, 56, 12, mix(C.wood, C.woodLight, 0.35));
   for (let x = 4; x < 60; x += 7) g.rect(x, 38, 1, 12, C.woodDark).rect(x + 1, 38, 1, 12, C.woodLight);
   g.rect(4, 38, 56, 1, mix(C.woodDark, C.ink, 0.3)).rect(4, 48, 56, 2, C.wood);
   // jars of sweets and a tray of pandesal on the counter
   for (const [x, c, hi] of [
      [9, '#f58fa0', '#ffd3da'],
      [17, C.gold, C.goldLight],
      [25, '#7fcf7a', '#c8f0b8']
   ] as const)
      g.rect(x, 28, 6, 6, '#cfeaf7')
         .rect(x + 1, 30, 4, 4, c)
         .set(x + 1, 30, hi)
         .set(x + 3, 31, hi)
         .set(x + 2, 32, hi)
         .rect(x, 27, 6, 1, C.tie)
         .rect(x + 1, 26, 4, 1, '#f58a62');
   g.rect(40, 33, 15, 1, C.creamDark);
   for (const x of [41, 46, 50]) g.ellipse(x + 2, 31.5, 2.5, 2, C.bread).rect(x + 1, 30, 2, 1, C.breadLight);
   g.ellipse(48, 29.6, 2.5, 1.6, C.bread).rect(47, 28, 2, 1, C.breadLight);
   // awning: stripes that fan out a little, a scalloped edge, shade under it
   g.rect(4, 14, 56, 1, mix(inside, C.ink, 0.35));
   for (let y = 0; y < 14; y++) {
      const half = 26 + (y / 11) * 6;
      for (let x = Math.ceil(32 - half); x < 32 + half; x++) {
         const s = Math.floor(((x + 0.5 - 32) / half) * 5.5 + 5.5);
         const mid = (((x + 0.5 - 32) / half) * 5.5 + 5.5) % 1;
         if (y > 10 && Math.abs(mid - 0.5) > [0.5, 0.42, 0.25][y - 11]) continue;
         const red = s % 2 === 0;
         g.set(x, y, y < 1 ? (red ? RED_LIGHT : C.white) : y > 9 ? (red ? RED_DARK : C.creamDark) : red ? RED : C.cream);
      }
   }
   return g.pad(1).outline(shadeOf);
});

/** A fishing net hung up to dry between two poles, with floats along its top: 42 × 28, feet. No outline; see-through. */
export const fishingNet = still('prop:fishingNet', 'feet', () => {
   const g = new Grid(42, 28);
   const sag = (x: number) => 4 + 4 * Math.sin(((x - 3) / 36) * Math.PI);
   const hem = (x: number) => 20 + 3 * Math.sin(((x - 3) / 36) * Math.PI * 2 + 0.6);
   for (let x = 4; x < 38; x++)
      for (let y = 0; y < 28; y++) {
         const top = sag(x);
         if (y < top || y > hem(x)) continue;
         if ((x + y) % 6 === 0 || (x - y + 60) % 6 === 0) g.set(x, y, y - top > 9 ? '#7fa39a' : '#a9c9bd');
      }
   for (let x = 3; x < 39; x++) g.set(x, sag(x), TAN_LIGHT);
   for (let x = 4; x < 38; x += 2) g.set(x, hem(x), C.inkSoft);
   for (let x = 7; x < 38; x += 6)
      g.rect(x, sag(x) - 1, 3, 3, x % 12 === 7 ? C.lantern : C.cream).rect(x, sag(x) + 1, 3, 1, x % 12 === 7 ? '#c96a2c' : C.creamDark);
   for (const x of [1, 38])
      g.rect(x, 0, 3, 28, C.wood)
         .rect(x, 0, 1, 28, C.woodLight)
         .rect(x + 2, 0, 1, 28, C.woodDark)
         .rect(x, 3, 3, 1, TAN_LIGHT)
         .rect(x, 5, 3, 1, TAN);
   return g;
});

/**
 * A bangka (outrigger boat) from the side, bow to the right: 64 × 22, feet = the lowest point of its float. 2-frame
 * bob: the boat sits 1 px lower in the second one. The hull's floor is 9 px above the feet, for whoever rides in it.
 */
export const bangka = strip('prop:bangka', PROP_CLIPS.bangka, 'feet', (i) => {
   const g = new Grid(62, 20);
   const dy = i;
   const HULL = '#3f8fc4';
   const HULL_DARK = '#2a6390';
   // hull: long and low, both ends turned up
   for (let x = 1; x < 61; x++) {
      const t = (x - 31) / 30;
      const top = 7 - 6 * Math.pow(Math.abs(t), t > 0 ? 3.2 : 4.5);
      const low = 14 - 9.5 * Math.pow(Math.abs(t), t > 0 ? 3.4 : 5);
      for (let y = Math.round(top); y <= Math.round(low); y++) {
         const d = y - Math.round(top);
         const up = Math.round(low) - y;
         g.set(x, y + dy, d === 0 ? C.cream : d === 1 ? C.tie : up < 1 ? mix(HULL_DARK, C.ink, 0.3) : up < 3 ? HULL_DARK : HULL);
      }
   }
   // seats and the dark inside just over the rail
   for (const x of [16, 29, 42]) g.rect(x, 6 + dy, 5, 1, C.woodLight).rect(x, 7 + dy, 5, 1, C.wood);
   // the near outrigger: two bent booms down to a bamboo float
   for (const x of [18, 41]) {
      g.line(x, 5 + dy, x + 2, 5 + dy, TAN_LIGHT);
      for (let n = 0; n <= 10; n++)
         g.set(x + 2 + Math.round(2 * Math.sin((n / 10) * Math.PI)), 6 + n + dy, n % 4 === 3 ? TAN_DARK : TAN_LIGHT).set(
            x + 3 + Math.round(2 * Math.sin((n / 10) * Math.PI)),
            6 + n + dy,
            TAN_DARK
         );
   }
   g.rect(8, 16 + dy, 46, 1, TAN_LIGHT)
      .rect(7, 17 + dy, 48, 1, TAN)
      .rect(9, 18 + dy, 44, 1, TAN_DARK)
      .rect(54, 15 + dy, 2, 1, TAN_LIGHT);
   for (let x = 14; x < 54; x += 8) g.rect(x, 16 + dy, 1, 3, TAN_DARK);
   return g.pad(1).outline(shadeOf);
});

// ───────────────────────── sky ─────────────────────────

export const CLOUD_KINDS = ['small', 'medium', 'long'] as const;
export type CloudKind = (typeof CLOUD_KINDS)[number];

const CLOUD_SHADE = '#bccbe8';
/** Puffs = [cx, cy, rx, ry] over a flat base at row `base`; white on top, one cool tone underneath. */
function puffs(w: number, h: number, base: number, list: readonly (readonly [number, number, number, number])[]): Grid {
   const g = new Grid(w, h);
   for (const [cx, cy, rx, ry] of list) g.ellipse(cx, cy, rx, ry, CLOUD_SHADE);
   g.rect(0, base, w, h - base, null);
   for (const [cx, cy, rx, ry] of list) g.ellipse(cx, cy - 2.5, rx, ry, C.white, true);
   return g;
}
const CLOUD_MAKE: Record<CloudKind, () => Grid> = {
   small: () =>
      puffs(30, 13, 13, [
         [8, 10, 7, 5],
         [16, 7, 8, 7],
         [23, 10, 6, 4.5]
      ]),
   medium: () =>
      puffs(40, 17, 17, [
         [8, 13, 7, 5],
         [17, 9, 9, 8.5],
         [27, 10, 8, 7],
         [34, 14, 6, 4]
      ]),
   long: () =>
      puffs(50, 15, 15, [
         [7, 12, 6, 4],
         [16, 10, 8, 6],
         [27, 7, 9, 7],
         [37, 10, 8, 6],
         [45, 12, 5, 3.5]
      ])
};
const cloudBy = Object.fromEntries(CLOUD_KINDS.map((k) => [k, still(`prop:cloud:${k}`, 'mid', CLOUD_MAKE[k])])) as Record<
   CloudKind,
   () => Frame
>;
/** A flat two-tone cloud, no outline, anchored at its centre: small 30 × 13, medium 40 × 17, long 50 × 15. */
export const cloud = (kind: CloudKind): Frame => cloudBy[kind]();

/** The sun: a warm disc, 17 × 17, anchored at its centre. The game adds the glow. */
export const sun = still('prop:sun', 'mid', () =>
   new Grid(17, 17)
      .ellipse(8.5, 8.5, 8.5, 8.5, C.gold)
      .ellipse(8.5, 8.5, 7.5, 7.5, '#ffd24a')
      .ellipse(7.5, 7.5, 5, 5, '#ffe58a')
      .ellipse(6.5, 6.5, 2.5, 2.5, '#fff6c8')
);
/** The full moon: a pale disc with three craters, 15 × 15, anchored at its centre. */
export const moon = still('prop:moon', 'mid', () =>
   new Grid(15, 15)
      .ellipse(7.5, 7.5, 7.5, 7.5, '#cfcbe0')
      .ellipse(7, 7, 6.6, 6.6, '#f4f0dc')
      .ellipse(10, 5, 1.6, 1.6, '#d9d5e6', true)
      .ellipse(5, 9.5, 2.1, 1.8, '#d9d5e6', true)
      .ellipse(9.5, 10.5, 1.1, 1.1, '#d9d5e6', true)
);

// ───────────────────────── the sheet ─────────────────────────

const one = (name: string, clip: Clip, get: (f: number) => Frame): Item => ({ name, clip, get });

export const PROPS: readonly Item[] = [
   one('lanternPost', PROP_CLIPS.lanternPost, lanternPost),
   one('lanternPostLit', PROP_CLIPS.lanternPostLit, lanternPostLit),
   one('hangLantern', PROP_CLIPS.hangLantern, hangLantern),
   one('hangLanternLit', PROP_CLIPS.hangLanternLit, hangLanternLit),
   ...FLAG_COLOURS.map((k) => one(`flag/${k}`, PROP_CLIPS.flag, (f) => flag(k, f))),
   one('bambooStalk', PROP_CLIPS.bambooStalk, bambooStalk),
   one('bambooTop', PROP_CLIPS.bambooTop, bambooTop),
   one('bambooFence', PROP_CLIPS.bambooFence, bambooFence),
   one('palm', PROP_CLIPS.palm, palm),
   one('bananaPlant', PROP_CLIPS.bananaPlant, bananaPlant),
   ...GRASS_KINDS.map((k) => one(`grass/${k}`, PROP_CLIPS.grass, (f) => grass(k, f))),
   one('reeds', PROP_CLIPS.reeds, reeds),
   ...FLOWER_KINDS.map((k) => one(`flower/${k}`, PROP_CLIPS.flower, () => flower(k))),
   one('nipaHut/day', PROP_CLIPS.nipaHut, () => nipaHut()),
   one('nipaHut/glow', PROP_CLIPS.nipaHut, () => nipaHut(true)),
   one('sariStall', PROP_CLIPS.sariStall, sariStall),
   one('fishingNet', PROP_CLIPS.fishingNet, fishingNet),
   one('bangka', PROP_CLIPS.bangka, bangka),
   one('signPost', PROP_CLIPS.signPost, signPost),
   one('crate', PROP_CLIPS.crate, crate),
   one('clayPot', PROP_CLIPS.clayPot, clayPot),
   ...FOOD_KINDS.map((k) => one(`food/${k}`, PROP_CLIPS.food, () => food(k))),
   ...FOOD_KINDS.map((k) => one(`food/${k}/rim`, PROP_CLIPS.food, () => food(k, true))),
   ...CLOUD_KINDS.map((k) => one(`cloud/${k}`, PROP_CLIPS.cloud, () => cloud(k))),
   one('sun', PROP_CLIPS.sun, sun),
   one('moon', PROP_CLIPS.moon, moon)
];
