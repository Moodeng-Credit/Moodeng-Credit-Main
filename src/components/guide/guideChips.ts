/** Seconds into the paw's round when it presses (guideShot.css): the last chip lights then. */
const PRESS_AT = 1.8;
const CHIP_FOR = 0.6;

/** When each chip lights, in seconds: one after the other, the last one with the press. */
export const chipStarts = (count: number): number[] => {
   const step = count > 1 ? Math.min(CHIP_FOR, PRESS_AT / (count - 1)) : 0;
   return Array.from({ length: count }, (_, i) => Number((PRESS_AT - (count - 1 - i) * step).toFixed(2)));
};
