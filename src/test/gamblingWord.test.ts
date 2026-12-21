import { describe, expect, it } from 'vitest';

import { boxText, gamblingWord } from '@/app/admin/scorecard/scorecardModel';

describe('gambling is shown as a word, not a number', () => {
   it('none found (100, or 75 for a short history) = None; said only (50) = Said; found (0) = Found', () => {
      expect([100, 75, 70].map(gamblingWord)).toEqual(['None', 'None', 'None']);
      expect(gamblingWord(50)).toBe('Said');
      expect(gamblingWord(0)).toBe('Found');
      expect(gamblingWord(null)).toBeNull();
   });

   it('only the gambling box uses the word', () => {
      expect(boxText('gambling', 100)).toBe('None');
      expect(boxText('job', 70)).toBe('70');
   });
});
