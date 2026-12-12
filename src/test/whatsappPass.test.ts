import { describe, expect, it } from 'vitest';

import { whatsappPassActive } from '@/config/contactVerification';

describe('whatsappPassActive', () => {
   const now = Date.parse('2026-12-12T02:00:00Z');
   it('holds until the time on the account', () => {
      expect(whatsappPassActive('2026-12-26T02:00:00Z', now)).toBe(true);
   });
   it('is over once that time has passed', () => {
      expect(whatsappPassActive('2026-12-12T01:59:59Z', now)).toBe(false);
      expect(whatsappPassActive('2026-12-12T02:00:00Z', now)).toBe(false);
   });
   it('is no pass when nothing (or nothing readable) is set', () => {
      expect(whatsappPassActive(null, now)).toBe(false);
      expect(whatsappPassActive(undefined, now)).toBe(false);
      expect(whatsappPassActive('soon', now)).toBe(false);
   });
});
