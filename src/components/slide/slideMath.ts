/** The numbers of the money slide (SlideToSend), apart so they can be tested without a screen. Pixels. */
export const SLIDE = {
   /** How far the coin can go down, from its place at the top to the mouth of the envelope or the money box. */
   travel: 80,
   /** From here on "let go now" sends. The same point lights the edge gold, so what they see is what happens. */
   dropAt: 0.75,
   /** Less than this is a tap, not a drag. */
   tapSlop: 6,
   /** A thumb this far to the side has left the slide. */
   sideways: 110,
   /** After this many tries that did not send, the plain button shows up as well. */
   triesBeforeButton: 3,
   /** When it opens half hidden: room under it, and how far the page may move for it. */
   clearBottom: 16,
   pushAtMost: 240
} as const;

export const slideOffset = (startY: number, y: number, travel: number = SLIDE.travel): number => Math.min(travel, Math.max(0, y - startY));

export const willDrop = (offset: number, travel: number = SLIDE.travel): boolean => offset >= travel * SLIDE.dropAt;

export type SlideEnd = 'go' | 'tap' | 'early';

export const slideEnd = (offset: number, travel: number = SLIDE.travel): SlideEnd =>
   willDrop(offset, travel) ? 'go' : offset < SLIDE.tapSlop ? 'tap' : 'early';
