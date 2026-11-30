import { describe, expect, it } from 'vitest';

import { looksLikeCardNumber, luhnOk } from '@/lib/cardNumber';

describe('looksLikeCardNumber', () => {
   it('flags standard test card numbers', () => {
      expect(looksLikeCardNumber('4111111111111111')).toBe(true); // Visa
      expect(looksLikeCardNumber('5555 5555 5555 4444')).toBe(true); // Mastercard, spaced
      expect(looksLikeCardNumber('2223003122003222')).toBe(true); // Mastercard 2-series
      expect(looksLikeCardNumber('378282246310005')).toBe(true); // Amex, 15 digits
      expect(looksLikeCardNumber('6200000000000005')).toBe(true); // UnionPay
   });

   it('lets ordinary PH account numbers through', () => {
      expect(looksLikeCardNumber('1234567890')).toBe(false); // 10 digits (BPI, Landbank)
      expect(looksLikeCardNumber('001234567890')).toBe(false); // 12 digits (BDO, UnionBank)
      expect(looksLikeCardNumber('1234567890123')).toBe(false); // 13 digits (Metrobank)
      expect(looksLikeCardNumber('4111111111111112')).toBe(false); // card-length but bad check digit
      expect(looksLikeCardNumber('1000000000000009')).toBe(false); // passes Luhn, no card prefix
   });

   it('luhn basics', () => {
      expect(luhnOk('79927398713')).toBe(true);
      expect(luhnOk('79927398710')).toBe(false);
   });
});
