// What a sideways swipe on a guide card does (GuideCards).
//
// People swipe the cards like photos (Dec 2026: two swipes on the repay guide that did nothing). A swipe now:
//  - right (back): the card before, always;
//  - left (forward): the next card, but only one they already got past with Done. On a card they haven't
//    done, it never skips ahead (that would let them swipe through "buy" and "send" without doing them);
//    the Done button wiggles instead, so the swipe isn't dead.
// Mostly-up-and-down moves are scrolling, not swipes.

export const SWIPE_MIN_PX = 50;

export type SwipeResult = { kind: 'move'; to: number } | { kind: 'nudge' } | null;

export function swipeTarget({ dx, dy, index, furthest }: { dx: number; dy: number; index: number; furthest: number }): SwipeResult {
   if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
   if (dx > 0) return index > 0 ? { kind: 'move', to: index - 1 } : null;
   return index < furthest ? { kind: 'move', to: index + 1 } : { kind: 'nudge' };
}
