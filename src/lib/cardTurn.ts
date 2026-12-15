/**
 * Which question card is over the loan request form. Each card's "should it show?" answer arrives on its own, so a later
 * one may say yes while another is half filled in: the card on screen always gets to finish first. Pure.
 */
export const cardTurn = <T extends string>(now: T | null, wanted: readonly T[]): T | null =>
   now && wanted.includes(now) ? now : (wanted[0] ?? null);
