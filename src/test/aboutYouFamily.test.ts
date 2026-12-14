// "About you" with family size, and the one-time family card's pure parts. Made-up answers.
import { describe, expect, it } from 'vitest';

import { familyCardStateFrom, validAboutYou, validFamily } from '@/lib/aboutYou';

describe('validAboutYou', () => {
   const base = { gender: 'female' as const, age: 27, kids: 2 };
   it('takes the answer with and without the other people (an answer parked by an older app)', () => {
      expect(validAboutYou({ ...base, others: 0 })).toBe(true);
      expect(validAboutYou({ ...base, others: 5 })).toBe(true);
      expect(validAboutYou(base)).toBe(true);
   });
   it('refuses a count that is not one', () => {
      expect(validAboutYou({ ...base, others: -1 })).toBe(false);
      expect(validAboutYou({ ...base, others: 21 })).toBe(false);
      expect(validAboutYou({ ...base, others: 1.5 })).toBe(false);
      expect(validAboutYou({ ...base, kids: 21 })).toBe(false);
   });
});

describe('family card', () => {
   it('needs both counts', () => {
      expect(validFamily({ kids: 0, others: 0 })).toBe(true);
      expect(validFamily({ kids: 2 })).toBe(false);
      expect(validFamily({ kids: 2, others: 30 })).toBe(false);
      expect(validFamily(null)).toBe(false);
   });
   it('shows only on a clear yes from the server', () => {
      expect(familyCardStateFrom({ show: true, kids: 2 })).toEqual({ show: true, kids: 2 });
      expect(familyCardStateFrom({ show: true, kids: null })).toEqual({ show: true, kids: null });
      expect(familyCardStateFrom({ show: 'true', kids: 2 })).toEqual({ show: false, kids: 2 });
      expect(familyCardStateFrom(null)).toEqual({ show: false, kids: null });
      expect(familyCardStateFrom([])).toEqual({ show: false, kids: null });
   });
});
