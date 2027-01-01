// The pictures that make the game livelier and are never waited for: they are asked for behind everything a level needs,
// two at a time, in the order they will be wanted. Until one is there its drawing is done the simple way.
import { picture, type Picture, sheetUrl } from '@/views/tansan/render/felt';
import { guestSheet } from '@/views/tansan/rush/poses';
import { ADULTS, type Who } from '@/views/tansan/rush/sim';

/** bits.webp: 4 x 4 cells of 96 px. */
export const BITS = 'rush/bits.webp';
export const BIT = {
   px: 96,
   heart: 4,
   sweat: 7,
   storm: 8,
   crumbs: 9,
   flour: 10,
   sun: 12,
   cloud: 13,
   bird: 14
} as const;
export const MOO2 = sheetUrl('moo2');
/** Nearly every level has all six of them; who else comes is known when the level starts. */
export const LIKELY: readonly Who[] = ADULTS;
export const MORE: readonly string[] = [BITS, MOO2, ...[...ADULTS, 'pup', 'hen', 'shark'].map((w) => guestSheet(w as Who))];

const asked = new Map<string, number>();
/** One of these pictures, if it has come. Never asks for it. */
export const there = (name: string): Picture | null => (asked.has(name) ? picture(name) : null);

const AT_ONCE = 2;
const EVERY_MS = 120;
/** A picture that takes longer than this no longer holds up the next one. */
const SLOW_MS = 10_000;
/** With no end in sight (no connection) it stops looking; the next level starts it again. */
const GIVE_UP_MS = 120_000;
let line: string[] = [];
let timer = 0;
let since = 0;

/** What is asked for next: names still to come, at most two on their way at a time. */
export function nextUp(names: readonly string[], on: (n: string) => 'no' | 'way' | 'slow' | 'here'): string[] {
   const way = names.filter((n) => on(n) === 'way').length;
   return names.filter((n) => on(n) === 'no').slice(0, Math.max(0, AT_ONCE - way));
}

/** `ready` says when the level has what it needs; these come after it. */
export function lookAhead(who: readonly Who[], ready: () => boolean): void {
   line = [BITS, MOO2, ...who.map(guestSheet)];
   // who comes first is worth more than her kneading
   if (who.length) line.splice(1, 2, guestSheet(who[0]), MOO2);
   since = performance.now();
   window.clearTimeout(timer);
   const look = () => {
      const now = performance.now();
      if (ready()) {
         const on = (n: string) => {
            const t = asked.get(n);
            return t === undefined ? 'no' : picture(n) ? 'here' : now - t > SLOW_MS ? 'slow' : 'way';
         };
         for (const n of nextUp(line, on)) {
            asked.set(n, now);
            picture(n);
         }
         if (line.every((n) => on(n) === 'here')) return;
      }
      if (now - since < GIVE_UP_MS) timer = window.setTimeout(look, EVERY_MS);
   };
   look();
}
