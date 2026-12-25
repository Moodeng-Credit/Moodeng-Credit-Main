// Moo-Guard, the robot guardian of Moodeng's House, drawn by code: purple and cream armour, a helmet with hippo ears,
// glowing eyes behind a round window, a soft pink snout, a round shield with a gold middle. No teeth, like Moodeng.
// All its pictures sit side by side in one strip, so the page shows one <img> and only moves along it.
import { type Frame, frame, Grid, mix, shadeOf } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';

const P = {
   suit: '#a58fe0',
   dark: '#7d66bd',
   light: '#c7b6f3',
   cream: '#f8efd8',
   creamDark: '#dccda6',
   gold: '#eab13c',
   goldDark: '#b57c1c',
   goldLight: '#ffe08a',
   glass: '#454a94',
   glassLow: '#5c68b8',
   glassLight: '#8f9fe4',
   eye: '#fff3c4',
   eyeHot: '#ffffff',
   pupil: '#4a3040',
   snout: '#f4a9b8',
   snoutDark: '#d97c94',
   snoutLight: '#ffc9d3'
} as const;

export const GUARD_W = 70;
export const GUARD_H = 75;

type Eyes = 'open' | 'shut' | 'happy';
type Pose = {
   /** The head, down. */
   nod: number;
   /** The chest, down. */
   sink: number;
   eyes: Eyes;
   /** Talking: the snout's mouth is open. */
   talk: boolean;
   /** The free hand: waving at an angle (0..2), or a thumb up. */
   hand: 0 | 1 | 2 | 'thumb';
   /** A shine running over the visor and the shield, 0..3, or none. */
   shine: number;
};

function eye(g: Grid, x: number, y: number, k: Eyes): void {
   if (k === 'open') {
      g.ellipse(x, y, 4.2, 4.2, mix(P.eye, P.glassLight, 0.45));
      g.ellipse(x, y, 3.4, 3.4, P.eye);
      g.ellipse(x, y + 0.4, 2.1, 2.3, P.pupil);
      g.set(x - 1, y - 1, P.eyeHot)
         .set(x, y - 1, P.eyeHot)
         .set(x - 1, y - 2, P.eyeHot);
      return;
   }
   if (k === 'shut') {
      g.rect(x - 3, y, 6, 1, P.eye);
      return;
   }
   g.line(x - 3, y + 1, x - 1, y - 1, P.eye).line(x, y - 1, x + 2, y + 1, P.eye);
   g.line(x - 3, y, x - 1, y - 2, P.eye).line(x, y - 2, x + 2, y, P.eye);
}

function head(p: Pose): Grid {
   const g = new Grid(GUARD_W, GUARD_H);
   const cx = 35;
   const cy = 25;
   // ears
   for (const s of [-1, 1]) {
      const ex = cx + s * 17;
      g.ellipse(ex, 8, 6, 6, P.dark).ellipse(ex - 0.5, 7.5, 5.2, 5.2, P.suit);
      g.ellipse(ex, 8.4, 3.2, 3.2, P.snoutDark).ellipse(ex, 8.8, 2.6, 2.6, P.snout);
   }
   // the helmet
   g.ellipse(cx, cy, 22, 19, P.dark);
   g.ellipse(cx - 0.6, cy - 1, 21.2, 17.8, P.suit, true);
   g.ellipse(cx - 9, cy - 11, 7, 3.4, P.light, true);
   // the cream stripe over the crown
   for (let y = 5; y < 16; y++) {
      const half = 5 + (y - 5) * 0.12;
      for (let x = Math.ceil(cx - half); x < cx + half; x++) if (g.has(x, y)) g.set(x, y, x > cx + 2 ? P.creamDark : P.cream);
      g.set(cx - half - 0.5, y, P.gold).set(cx + half, y, P.goldDark);
   }
   // round ear pieces at the sides
   for (const s of [-1, 1]) {
      const ex = cx + s * 22;
      g.ellipse(ex, cy + 3, 3.4, 6, P.creamDark).ellipse(ex - 0.5, cy + 2.6, 2.6, 5, P.cream);
      g.rect(ex - 1, cy, 2, 5, P.suit);
   }
   // cream cheeks under the window
   g.ellipse(cx, cy + 13, 18, 6.6, P.creamDark, true).ellipse(cx, cy + 12, 18, 6.4, P.cream, true);
   // the window, gold all round
   g.ellipse(cx, cy + 1, 18, 11.6, P.goldDark).ellipse(cx, cy + 0.5, 17.6, 11.2, P.gold);
   g.ellipse(cx - 6, cy - 7, 7, 3, P.goldLight, true);
   g.ellipse(cx, cy + 1, 16, 9.8, P.glass).ellipse(cx, cy + 5, 13, 5.6, P.glassLow, true);
   // light on the glass
   g.line(cx - 11, cy - 3, cx - 7, cy - 6, P.glassLight, 1).line(cx - 12, cy, cx - 10, cy - 2, P.glassLight, 1);
   g.rect(cx + 8, cy - 6, 3, 1, P.glassLight);
   if (p.shine >= 0) {
      const sx = cx - 12 + p.shine * 7;
      for (let k = 0; k < 9; k++) {
         const x = sx + k * 0.5;
         const y = cy + 5 - k;
         if (Math.hypot((x - cx) / 15.5, (y - cy - 1) / 9.4) < 1) g.rect(x, y, 2, 1, P.glassLight);
      }
   }
   eye(g, cx - 7, cy + 1, p.eyes);
   eye(g, cx + 8, cy + 1, p.eyes);
   // the snout, over the lower rim
   g.ellipse(cx, cy + 14, 11, 6.6, P.snoutDark).ellipse(cx, cy + 13.3, 10.8, 6.2, P.snout);
   g.ellipse(cx - 3, cy + 10, 5, 1.8, P.snoutLight, true);
   g.rect(cx - 6, cy + 11, 2, 2, P.snoutDark).rect(cx + 4, cy + 11, 2, 2, P.snoutDark);
   if (p.talk)
      g.rect(cx - 2, cy + 15, 4, 1, C.mouth)
         .rect(cx - 2, cy + 16, 4, 2, C.mouth)
         .rect(cx - 1, cy + 17, 2, 1, C.tongue);
   else
      g.set(cx - 3, cy + 15, C.mouth)
         .rect(cx - 2, cy + 16, 4, 1, C.mouth)
         .set(cx + 2, cy + 15, C.mouth);
   return g;
}

function body(p: Pose): Grid {
   const g = new Grid(GUARD_W, GUARD_H);
   const cx = 35;
   const y = p.sink;
   // legs and boots stay put
   for (const s of [-1, 1]) {
      const lx = cx + s * 7;
      g.rect(lx - 3, 60, 7, 6, P.dark).rect(lx - 3, 60, 5, 6, P.suit);
      g.ellipse(lx + 0.5, 64.5, 3.6, 2.4, P.creamDark).ellipse(lx, 64, 3.2, 2, P.cream);
      g.ellipse(lx + s * 1.5, 71, 6, 3.8, P.dark).ellipse(lx + s * 1.5 - 0.4, 70.4, 5.4, 3.2, P.suit);
      g.rect(lx + s * 1.5 - 5, 73, 10, 1, P.creamDark);
      g.rect(lx - 3, 67, 7, 1, P.gold);
   }
   // chest and cream belly
   g.ellipse(cx, 54 + y, 13, 9.6, P.dark).ellipse(cx - 0.6, 53.4 + y, 12.4, 9, P.suit);
   g.ellipse(cx, 59 + y, 9.6, 5, P.creamDark, true).ellipse(cx - 0.4, 58.6 + y, 9, 4.4, P.cream, true);
   g.line(cx - 11, 55 + y, cx - 4, 54 + y, P.gold).line(cx - 4, 54 + y, cx - 2, 56 + y, P.gold);
   g.line(cx - 2, 56 + y, cx + 2, 56 + y, P.gold)
      .line(cx + 2, 56 + y, cx + 4, 54 + y, P.goldDark)
      .line(cx + 4, 54 + y, cx + 11, 55 + y, P.goldDark);
   g.rect(cx - 8, 47 + y, 16, 1, P.gold);
   return g;
}

function shieldArm(p: Pose): Grid {
   const g = new Grid(GUARD_W, GUARD_H);
   const y = p.sink;
   g.line(47, 51 + y, 53, 56 + y, P.dark, 6).line(47, 50 + y, 52, 55 + y, P.suit, 4);
   g.ellipse(58, 57 + y, 9.4, 10.4, P.dark).ellipse(58, 57 + y, 8.6, 9.6, P.light);
   g.ellipse(58, 57 + y, 7, 8, P.creamDark).ellipse(57.6, 56.6 + y, 6.4, 7.4, P.cream);
   g.ellipse(58, 57 + y, 4.2, 4.8, P.goldDark).ellipse(57.7, 56.7 + y, 3.7, 4.2, P.gold);
   g.rect(56, 54 + y, 2, 2, P.goldLight).rect(57, 57 + y, 2, 2, P.goldDark);
   if (p.shine >= 0) g.rect(52 + p.shine * 3, 51 + y + p.shine, 2, 3, C.white);
   return g;
}

function freeArm(p: Pose): Grid {
   const g = new Grid(GUARD_W, GUARD_H);
   const y = p.sink;
   const arm = (hx: number, hy: number) => {
      g.line(24, 52 + y, hx, hy, P.dark, 6).line(24, 51 + y, hx, hy - 0.6, P.suit, 4);
      // the cream cuff with its gold ring
      const mx = 24 + (hx - 24) * 0.62;
      const my = 52 + y + (hy - 52 - y) * 0.62;
      g.line(mx, my, hx, hy, P.creamDark, 7).line(mx, my - 0.6, hx, hy - 0.6, P.cream, 5.4);
   };
   if (p.hand === 'thumb') {
      arm(12, 53 + y);
      g.ellipse(9, 52 + y, 5.4, 4.6, P.dark).ellipse(8.6, 51.5 + y, 4.8, 4, P.suit);
      g.rect(7, 42 + y, 4, 7, P.suit)
         .rect(10, 43 + y, 1, 6, P.dark)
         .rect(8, 41 + y, 2, 1, P.light);
      for (let k = 0; k < 3; k++) g.rect(4, 50 + y + k * 2, 4, 1, P.dark);
      return g;
   }
   const [hx, hy] = (
      [
         [11, 46],
         [9, 44],
         [7, 47]
      ] as const
   )[p.hand];
   const tilt = p.hand - 1;
   arm(hx + 1, hy + 2 + y);
   g.ellipse(hx - 1, hy - 3 + y, 4.6, 4.2, P.dark).ellipse(hx - 1.4, hy - 3.4 + y, 4, 3.6, P.suit);
   for (let k = 0; k < 3; k++) g.rect(hx - 5 + k * 3 - tilt, hy - 9 + y + (k === 1 ? -1 : 0), 2, 4, k === 0 ? P.light : P.suit);
   g.rect(hx + 3, hy - 5 + y, 2, 2, P.suit);
   return g;
}

function draw(p: Pose): Grid {
   const g = new Grid(GUARD_W, GUARD_H);
   const add = (part: Grid, dy = 0) => g.blit(part.outline(shadeOf), 0, dy);
   add(freeArm(p));
   add(body(p));
   add(shieldArm(p));
   add(head(p), p.nod);
   return g;
}

const REST: Pose = { nod: 0, sink: 0, eyes: 'open', talk: false, hand: 0, shine: -1 };
/** Talking and waving, then the thumb up: pictures 0..5 and 6..13 of the strip. */
const POSES: readonly Pose[] = [
   { ...REST, hand: 0, talk: false },
   { ...REST, hand: 1, talk: true, nod: 1 },
   { ...REST, hand: 2, talk: false, nod: 1, sink: 1 },
   { ...REST, hand: 1, talk: true },
   { ...REST, hand: 0, talk: true, nod: 1, eyes: 'shut' },
   { ...REST, hand: 1, talk: false, sink: 1, nod: 1 },
   { ...REST, hand: 'thumb', eyes: 'happy', nod: 2, sink: 1 },
   { ...REST, hand: 'thumb', eyes: 'happy' },
   { ...REST, hand: 'thumb', eyes: 'open' },
   { ...REST, hand: 'thumb', eyes: 'open', nod: 1, sink: 1 },
   { ...REST, hand: 'thumb', eyes: 'shut', nod: 1, sink: 1 },
   { ...REST, hand: 'thumb', shine: 0 },
   { ...REST, hand: 'thumb', shine: 1 },
   { ...REST, hand: 'thumb', shine: 2 }
];
export const GUARD_FRAMES = POSES.length;

export const guard = (n: number): Frame => {
   const i = ((n % GUARD_FRAMES) + GUARD_FRAMES) % GUARD_FRAMES;
   return frame(`chomp/guard/${i}`, () => draw(POSES[i]));
};

const TALK = [0, 1, 2, 3, 2, 1, 0, 3, 4, 1, 2, 5];
const THUMB = [8, 8, 8, 8, 9, 9, 9, 9, 8, 8, 10, 8, 8, 9, 9, 9, 8, 11, 12, 13, 8, 8, 9, 9, 7, 7, 7, 7];
/** Which picture of the strip to show `beat` tenths of a second into a clip. */
export const guardFrame = (done: boolean, beat: number): number =>
   done ? (beat < 2 ? 6 : beat < 9 ? 7 : THUMB[(beat - 9) % THUMB.length]) : TALK[Math.floor(beat / 1.5) % TALK.length];

let strip: string | null | undefined;
/** Every picture side by side as an <img> source, or null where pictures cannot be drawn. */
export function guardStrip(): string | null {
   if (strip !== undefined) return strip;
   strip = null;
   const g = new Grid(GUARD_W * GUARD_FRAMES, GUARD_H);
   POSES.forEach((p, i) => g.blit(draw(p), i * GUARD_W, 0));
   try {
      strip = g.toCanvas()?.toDataURL() ?? null;
   } catch {
      strip = null;
   }
   return strip;
}

/** Can the house be drawn here? */
export const housePixels = (): boolean => guardStrip() !== null;
