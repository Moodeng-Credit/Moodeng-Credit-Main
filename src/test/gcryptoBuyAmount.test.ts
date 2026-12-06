// GCrypto buy = what's left to pay + the 0.01 USDC send fee (owner 2026-12-05), never less than the 1 USDC minimum send.
import { describe, expect, it } from 'vitest';

import { suggestedBuyAmount } from '@/views/repay/gcryptoBuyAmount';

describe('suggestedBuyAmount (GCrypto)', () => {
   it('adds only the 0.01 send fee', () => {
      expect(suggestedBuyAmount(102.6)).toBe(102.61);
      expect(suggestedBuyAmount(121)).toBe(121.01);
      expect(suggestedBuyAmount(35)).toBe(35.01);
   });
   it('lands on whole cents (no float dust in the Copy amount)', () => {
      expect(suggestedBuyAmount(0.1 + 0.2 + 10).toFixed(2)).toBe('10.31');
      expect(suggestedBuyAmount(57.79)).toBe(57.8);
   });
   it('never below 1.01 (GCrypto will not send under 1 USDC)', () => {
      expect(suggestedBuyAmount(0.4)).toBe(1.01);
      expect(suggestedBuyAmount(1)).toBe(1.01);
   });
});
