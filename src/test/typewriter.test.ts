import { describe, expect, it } from 'vitest';

import { PAUSE_HARD_MS, PAUSE_SOFT_MS, TYPE_MS, typedCount, typeDuration, typeSchedule } from '@/lib/intake/typewriter';

describe('the dialogue box typewriter (designer handoff)', () => {
   it('36 characters a second, +90 ms after , ; : and +240 ms after . ? ! …', () => {
      expect(TYPE_MS).toBe(28);
      expect(typeSchedule('abc')).toEqual([0, 28, 56]);
      expect(typeSchedule('a, b')).toEqual([0, 28, 28 + 28 + PAUSE_SOFT_MS, 28 + 28 + PAUSE_SOFT_MS + 28]);
      expect(typeSchedule('a? b')[2]).toBe(28 + 28 + PAUSE_HARD_MS);
      expect(typeSchedule('a… b')[2]).toBe(28 + 28 + PAUSE_HARD_MS);
      expect(typeDuration('abc')).toBe(84);
      expect(typeDuration('')).toBe(0);
   });
   it('how much is showing at a moment; an emoji or ₱ is one character', () => {
      const s = typeSchedule('₱11,800 a month?');
      expect(s).toHaveLength(16);
      expect(typedCount(s, -1)).toBe(0);
      expect(typedCount(s, 0)).toBe(1);
      expect(typedCount(s, 1e9)).toBe(16);
      expect(typeSchedule('👍ok')).toHaveLength(3);
   });
});
