import { describe, expect, it } from 'vitest';

import { cleanWho, MAX_WHO, validPledge } from '@/lib/householdPledge';

describe('household pledge', () => {
   it('needs a name when someone they live with is on Moodeng', () => {
      expect(validPledge({ declared: false, who: '' })).toBe(true);
      expect(validPledge({ declared: true, who: ' ' })).toBe(false);
      expect(validPledge({ declared: true, who: 'Ana Cruz' })).toBe(true);
      expect(validPledge(null)).toBe(false);
   });

   it('tidies and caps the name', () => {
      expect(cleanWho('  Ana   Cruz ')).toBe('Ana Cruz');
      expect(cleanWho('x'.repeat(200))).toHaveLength(MAX_WHO);
   });
});
