// Which drawing of a customer is shown, worked out from what the sim says about them and nothing else. Pure: no clock of
// its own, no picture. Times are ticks (60 a second). It only shows; the rules are in sim.ts.
import { type Guest, TICKS, type Who } from '@/views/tansan/rush/sim';

const ticks = (s: number) => Math.round(s * TICKS);

/** rush/g-<who>.webp: 4 x 4 cells of w x h px, feet on the last row, (ax) the middle of what they stand on. pack-rush2.mjs prints these. */
export const GUEST: Record<Who, { w: number; h: number; ax: number }> = {
   pio: { w: 134, h: 163, ax: 69 },
   kiko: { w: 156, h: 169, ax: 79 },
   tala: { w: 168, h: 161, ax: 90 },
   hen: { w: 152, h: 167, ax: 79 },
   pup: { w: 130, h: 117, ax: 69 },
   cat: { w: 140, h: 160, ax: 68 },
   maya: { w: 161, h: 165, ax: 80 },
   gecko: { w: 148, h: 158, ax: 73 },
   shark: { w: 166, h: 176, ax: 75 }
};
export const guestSheet = (who: Who) => `rush/g-${who}.webp`;

/** They say hello when they have reached the counter. */
export const HELLO = ticks(0.33);
/** "Oh!" each time a bread is in their hands. */
export const OH = ticks(0.25);
/** All served: oh (until), hugs the bag, smells it, cheers; then they go. */
export const THANKS_AT = [ticks(0.1), ticks(0.27), ticks(0.45), ticks(0.72)] as const;
export const HAPPY = THANKS_AT[3];

/** Under these shares of their patience they are worried, and then about to leave (the ring changes colour there too). */
export const WORRIED = 0.55;
export const LATE = 0.3;
const SHIFT = ticks(0.45);
/** Lola stays gentle, also at the end. */
const SHOUT = (who: Who) => ticks(who === 'hen' ? 0.55 : 0.22);

/** The calm loop: looks up, breathes in, blinks, looks aside. One round, as [frame, until]. */
const CALM = [
   [0, 66],
   [1, 120],
   [0, 138],
   [2, 146],
   [0, 176],
   [3, 222],
   [1, 252]
] as const;
const ROUND = CALM[CALM.length - 1][1];
/** Places at the counter are this far apart in the loop, so that no two of them blink together. */
const APART = ROUND / 3;

export type Shown = Pick<Guest, 'who' | 'slot' | 'state' | 'since' | 'left' | 'patience'>;

/** The tick at which the last bread is in their hands (Infinity while one is missing). */
export const fedAt = (landed: readonly number[]) => Math.max(...landed);

export function guestFrame(g: Shown, landed: readonly number[], tick: number, rm: boolean): number {
   if (g.state === 'missed') return rm || tick - g.since < 10 ? 13 : 14;
   const all = fedAt(landed);
   if (g.state === 'served' && tick >= all) {
      if (rm) return 11;
      const u = tick - all;
      return u < THANKS_AT[0] ? 8 : u < THANKS_AT[1] ? 9 : u < THANKS_AT[2] ? 10 : u < HAPPY ? 11 : 12;
   }
   if (g.state === 'walk') return rm ? 0 : Math.floor((tick - g.since) / 7) % 2;
   const left = g.left / g.patience;
   if (rm) return left > WORRIED ? 0 : left > LATE ? 4 : 7;
   if (landed.some((l) => tick >= l && tick - l < OH)) return 8;
   if (g.state === 'wait' && tick - g.since < HELLO) return 15;
   if (left <= LATE) return 6 + (Math.floor(Math.max(0, LATE * g.patience - g.left) / SHOUT(g.who)) % 2);
   if (left <= WORRIED) return 4 + (Math.floor(Math.max(0, WORRIED * g.patience - g.left) / SHIFT) % 2);
   const at = (tick + g.slot * APART) % ROUND;
   return CALM.find(([, until]) => at < until)![0];
}

/** Everyone who comes, once each, in the order they come. */
export const arrivalOrder = (plan: readonly { who: Who }[]): Who[] => [...new Set(plan.map((p) => p.who))];

/** How it ended for one customer. */
export type Fate = { who: Who; happy: boolean };
/**
 * Up to five who came to this level, for the card after it: as many of the five smile as went home with their bread.
 * Who got nothing stands at the end, so the row reads from glad to sad.
 */
export function crowdOf(fates: readonly Fate[], size = 5): Fate[] {
   const served = fates.filter((f) => f.happy).length;
   const all = [...new Set(fates.map((f) => f.who))];
   const n = Math.min(size, all.length);
   const glad = fates.length ? Math.round((n * served) / fates.length) : 0;
   const missed = new Set(fates.filter((f) => !f.happy).map((f) => f.who));
   // the sad ones are first looked for among those who did leave without, the glad ones among those who never did
   const sad = [...all.filter((w) => missed.has(w)), ...all.filter((w) => !missed.has(w))].slice(0, n - glad);
   return [
      ...all
         .filter((w) => !sad.includes(w))
         .slice(0, glad)
         .map((who) => ({ who, happy: true })),
      ...sad.map((who) => ({ who, happy: false }))
   ];
}
