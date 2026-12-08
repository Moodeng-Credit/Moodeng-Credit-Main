import { describe, expect, it } from 'vitest';

import { swipeTarget } from '@/components/guide/guideSwipe';

describe('swipeTarget', () => {
   it('goes back one card on a right swipe', () => {
      expect(swipeTarget({ dx: 80, dy: 5, index: 3, furthest: 3 })).toEqual({ kind: 'move', to: 2 });
   });

   it('does nothing on a right swipe at the first card', () => {
      expect(swipeTarget({ dx: 80, dy: 0, index: 0, furthest: 0 })).toBeNull();
   });

   it('goes forward only to a card they already got past', () => {
      expect(swipeTarget({ dx: -80, dy: 0, index: 1, furthest: 4 })).toEqual({ kind: 'move', to: 2 });
   });

   it('never skips an undone card: it nudges the Done button instead', () => {
      expect(swipeTarget({ dx: -80, dy: 0, index: 2, furthest: 2 })).toEqual({ kind: 'nudge' });
   });

   it('ignores short moves and scrolling', () => {
      expect(swipeTarget({ dx: -30, dy: 0, index: 1, furthest: 4 })).toBeNull();
      expect(swipeTarget({ dx: -80, dy: 70, index: 1, furthest: 4 })).toBeNull();
   });
});
