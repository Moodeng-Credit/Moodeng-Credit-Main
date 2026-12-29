import type { FilmName } from '@/components/waiting/films';

/**
 * Which film the cash-out screen shows. One rule matters most: the happy "it worked" film (landed)
 * shows ONLY when the app already knows the send succeeded. While it is still sending, the hippo
 * packs the coin, hops on the paper plane and flies; it never looks like the money is there.
 */
export type SendFilmInput = {
   /** 'progress' while the send runs, 'success' only once the app knows it went through. */
   phase: 'progress' | 'success';
   /** The step the progress bar is on: 0 preparing, 1 sending, 2 confirming. */
   activeStep: number;
   /** True when the send takes longer than usual. */
   slow: boolean;
   /** True once the "board" film (the hippo hops on the plane) has played to its end. */
   boarded: boolean;
};

export function sendFilmName({ phase, activeStep, slow, boarded }: SendFilmInput): FilmName {
   if (phase === 'success') return 'landed';
   if (activeStep <= 0) return 'pack';
   // The hippo hops on once; after that (or from the last step on, should that film not have loaded) it flies.
   if (!boarded && activeStep < 2) return 'board';
   return slow ? 'snack' : 'fly';
}

/** True while the plane is in the air: the clouds pass and the plane rocks. */
export const isFlying = (name: FilmName) => name === 'fly' || name === 'snack';

/** The films to fetch a little before Send is tapped, so the first ones start at once. */
export const SEND_FILM_NAMES: readonly FilmName[] = ['pack', 'board', 'fly'];
/** The films to fetch once the plane is in the air: the slow wait and the happy end. */
export const SEND_LATER_FILM_NAMES: readonly FilmName[] = ['landed', 'snack'];
