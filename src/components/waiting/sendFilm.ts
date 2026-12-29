import type { FilmName } from '@/components/waiting/films';

/**
 * Which film the cash-out screen shows. One rule matters most: the happy "it worked" film (cheer)
 * shows ONLY when the app already knows the send succeeded. While it is still sending, the hippo
 * packs the coin, throws the paper plane and looks after it; it never looks like the money is there.
 */
export type SendFilmInput = {
   /** 'progress' while the send runs, 'success' only once the app knows it went through. */
   phase: 'progress' | 'success';
   /** The step the progress bar is on: 0 preparing, 1 sending, 2 confirming. */
   activeStep: number;
   /** True when the send takes longer than usual. */
   slow: boolean;
   /** True once the "throw" film has played to its end. */
   thrown: boolean;
};

export function sendFilmName({ phase, activeStep, slow, thrown }: SendFilmInput): FilmName {
   if (phase === 'success') return 'cheer';
   if (slow) return 'wait';
   if (activeStep <= 0) return 'pack';
   // The plane is thrown once; after that (or from the last step on, should the film not have loaded) the hippo watches it go.
   return thrown || activeStep >= 2 ? 'watch' : 'throw';
}

/** The films to fetch a little before Send is tapped, so the first one starts at once. */
export const SEND_FILM_NAMES: readonly FilmName[] = ['pack', 'watch', 'wait', 'cheer'];
