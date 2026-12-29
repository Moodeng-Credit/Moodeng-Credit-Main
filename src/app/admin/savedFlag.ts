/** What the team reads about lying down (George 2026-12-27). The same words as LYING_WORDS in prescreenV2.ts. */
export const LYING_WORDS = 'Lying down in the video: can be a sign of how serious they are. Only a note, no points off';

/** A warning saved with a grade, as the team should read it today: old "counts as a reject" lines about lying down. */
export const savedFlag = (flag: string): string => (flag.trim().startsWith('🛌') ? `🛌 ${LYING_WORDS}` : flag);
