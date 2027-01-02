// Out of tries: the AI tried MAX_TRIES times (preScreenCatchUp.ts) and no score came. The sign-up is saved as "no score" and the team gets
// its card, so a person looks. Nothing is loaded and no AI is asked for that: the grade is what crashed. Pure.

export type GaveUp = { tries: number };

/** The one line for the team card and grade_error. Pure. */
export const gaveUpLine = (g: GaveUp): string =>
   `The AI could not score this sign-up after ${g.tries} tries. No score. Watch the answers and open the files yourself.`;
