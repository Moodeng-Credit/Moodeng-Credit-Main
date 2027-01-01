// Served in a row, for the flame beside the count. Worked out from the cues the sim gives anyway; it decides nothing.
import type { Cue } from '@/views/tansan/rush/sim';

export const FLAME = 'rush/flame.webp';
/** From here there is a flame; at the next two it is a step bigger. */
export const STREAK_STEPS = [3, 6, 10] as const;
/** 0 = no flame, then 1, 2, 3. */
export const flameSize = (n: number) => STREAK_STEPS.filter((s) => n >= s).length;

/** One more customer served, or a run that ended (a wrong bread, someone who left without). null = nothing changed. */
export function streakAfter(n: number, c: Pick<Cue, 'k'>): number | null {
   if (c.k === 'served') return n + 1;
   if ((c.k === 'oops' || c.k === 'missed') && n > 0) return 0;
   return null;
}
