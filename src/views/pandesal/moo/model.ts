// What Moodeng does in her room, as lists of steps (which frame, how long, where she goes). Pure: no React, no DOM, no clock
// of its own. The player (player.ts) plays them, Moo.tsx draws them. Places are in % of the room's picture, like pandesal.css.
import { MOO_SHEETS, type MooSheet } from '@/views/pandesal/moo/sheets';
import { manilaTime } from '@/views/pandesal/roomModel';
import type { RoomId } from '@/views/pandesal/types';

/** The frames, in the order of the sheet. `look` looks to the right, `pour` pours to the left. */
export const F = {
   calm: 0,
   breathe: 1,
   blink: 2,
   look: 3,
   plead: 4,
   plate: 5,
   bite: 6,
   chew: 7,
   full: 8,
   giggle: 9,
   laugh: 10,
   clap: 11,
   sit: 12,
   pour: 13,
   yawn: 14,
   asleep: 15
} as const;
export type Frame = (typeof F)[keyof typeof F];

/** x = the middle of her feet, y = how high they stand from the bottom of the picture. `front`: nearer than what stands in front. */
export type Spot = { x: number; y: number; front?: boolean };
export type Step = {
   f: Frame;
   ms: number;
   /** Turned round (the drawing is mirrored). */
   flip?: boolean;
   /** One hop to there, for as long as the step takes. */
   go?: Spot;
   /** A small jump on the spot. */
   jump?: boolean;
   /** Three drops fall from the can. */
   drops?: boolean;
   /** She has her own watering can in her paws: the one on the floor is gone for as long. */
   can?: boolean;
   /** Called when the step begins. */
   then?: () => void;
};

export const HOME: Spot = { x: 50.5, y: 16.8 };
/** How tall she stands, in % of the picture's height: as her stills in the same outfit. */
export const STAND = 44.4;
/** The picture is 1080 x 1050: a length in % of its height, in % of its width. */
export const H_TO_W = 1050 / 1080;
/** px of a sheet in % of the picture's width. */
export const pxToW = (s: MooSheet) => (STAND * H_TO_W) / s.stand;

/** Night in Manila: 21:00 to 05:30. */
export const isNight = (now: number) => {
   const { h, m } = manilaTime(now);
   return h >= 21 || h * 60 + m < 330;
};
/** How long she stays up at night while she is watched. */
export const NIGHT_UP_MS = 14_000;

export type Rng = () => number;
const between = (rng: Rng, a: number, b: number) => Math.round(a + rng() * (b - a));

// ── what she does by herself ──
export const hungryScript = (rng: Rng): Step[] => [
   { f: F.calm, ms: between(rng, 1000, 1500) },
   { f: F.breathe, ms: 620 },
   { f: F.calm, ms: between(rng, 800, 1300) },
   { f: F.plead, ms: 1500 },
   { f: F.plate, ms: 1900 }
];
/** The calm loop in three parts (a breath, a blink, a look aside), so that something else can come between them. */
export const calmPart = (i: number, rng: Rng): Step[] => {
   const rest = { f: F.calm, ms: between(rng, 1500, 3100) };
   if (i % 3 === 0) return [rest, { f: F.breathe, ms: 760 }];
   if (i % 3 === 1) return [rest, { f: F.blink, ms: 150 }];
   return [rest, { f: F.look, ms: between(rng, 900, 1500), flip: rng() < 0.4 }];
};
export const YAWN: Step[] = [{ f: F.yawn, ms: 1500 }];
/** Short steps, so that the morning is noticed. */
export const SLEEP: Step[] = [{ f: F.asleep, ms: 30_000 }];

/** Motion off: one frame for each state. */
export const stillFrame = (s: { hungry: boolean; night: boolean }): Frame => (s.night ? F.asleep : s.hungry ? F.plead : F.calm);

// ── what she does with what is hers ──
export type Act = 'mat' | 'plant' | 'kitten' | 'rattan' | 'cushion' | 'radio' | 'guitar' | 'look';
/** In turn, in this order. */
export const ACTS: readonly Exclude<Act, 'look'>[] = ['mat', 'plant', 'kitten', 'rattan', 'cushion', 'radio', 'guitar'];
/** The next one after `last` that she has; a look aside when she has none of them. */
export const nextAct = (owned: readonly RoomId[], last: Act | null): Act => {
   const from = last && last !== 'look' ? ACTS.indexOf(last) + 1 : 0;
   for (let i = 0; i < ACTS.length; i++) {
      const a = ACTS[(from + i) % ACTS.length];
      if (owned.includes(a)) return a;
   }
   return 'look';
};
/** The pause between two of them. */
export const actPause = (rng: Rng) => between(rng, 12_000, 20_000);

/** Where the things she turns to stand (pandesal.css `.rm-…`). */
const THING_X = { kitten: 86.5, rattan: 88, radio: 39, guitar: 73.5 } as const;
/** Over the pot: where the water has to come down. Where the spout is short she stays clear of the plant, and it falls in an arc. */
const POT_X = 15;
export const spotFor = (act: 'mat' | 'cushion' | 'plant', sheet: MooSheet): Spot =>
   act === 'mat'
      ? { x: 59, y: 18 }
      : act === 'cushion'
        ? { x: 51, y: 10.6, front: true }
        : { x: Math.max(27.5, POT_X - sheet.spout[0] * pxToW(sheet)), y: 19.5 };

const HOP_MS = 300;
/** Two small hops, her eyes on where she goes. Nothing when she is there already. */
export const hops = (from: Spot, to: Spot): Step[] => {
   if (from.x === to.x && from.y === to.y) return [];
   const flip = to.x < from.x;
   const half: Spot = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, front: from.front || to.front };
   return [
      { f: F.look, ms: HOP_MS, flip, go: half },
      { f: F.look, ms: HOP_MS, flip, go: to }
   ];
};
export const actScript = (act: Act, owned: readonly RoomId[], sheet: MooSheet = MOO_SHEETS.default): Step[] => {
   switch (act) {
      case 'mat':
      case 'cushion': {
         const at = spotFor(act, sheet);
         return [...hops(HOME, at), { f: F.sit, ms: 2400 }, { f: F.sit, ms: 2200 }, ...hops(at, HOME), { f: F.calm, ms: 500 }];
      }
      case 'plant': {
         const at = spotFor('plant', sheet);
         const can = owned.includes('wateringcan');
         return [
            ...hops(HOME, at),
            { f: F.pour, ms: 1500, drops: true, can },
            { f: F.pour, ms: 1500, drops: true, can },
            { f: F.breathe, ms: 700 },
            ...hops(at, HOME),
            { f: F.calm, ms: 500 }
         ];
      }
      case 'kitten':
         return [
            { f: F.look, ms: 1200 },
            { f: F.giggle, ms: 1100 },
            { f: F.look, ms: 700 }
         ];
      case 'look':
         return [{ f: F.look, ms: 1300 }];
      default: {
         const flip = THING_X[act] < HOME.x;
         return [
            { f: F.look, ms: 900, flip },
            { f: F.clap, ms: 620, flip, jump: true },
            { f: F.calm, ms: 400 }
         ];
      }
   }
};

// ── what happens to her ──
export const GIGGLE: Step[] = [
   { f: F.giggle, ms: 260 },
   { f: F.laugh, ms: 440 },
   { f: F.giggle, ms: 340 }
];
export const SLEEPY: Step[] = [{ f: F.blink, ms: 520 }];
export const CHEER: Step[] = [
   { f: F.clap, ms: 560, jump: true },
   { f: F.calm, ms: 120 },
   { f: F.clap, ms: 760, jump: true }
];
/** How long the roll is in the air. */
export const ROLL_MS = 700;
/** The meal. `full`: she is full, the result may show. */
export const feedScript = (full: () => void): Step[] => [
   { f: F.plate, ms: ROLL_MS },
   { f: F.bite, ms: 420 },
   { f: F.chew, ms: 360 },
   { f: F.bite, ms: 260 },
   { f: F.chew, ms: 460 },
   { f: F.full, ms: 480 },
   { f: F.full, ms: 1000, then: full }
];
/** Everything up to the moment the result shows. */
export const MEAL_MS = feedScript(() => undefined)
   .slice(0, -1)
   .reduce((n, s) => n + s.ms, 0);
