// What they SAID they earn, never the band we placed them in. Invented answers only.
import { describe, expect, it } from 'vitest';

import { claimedIncome, isPlacedBand, saidPay, saidPayCode, saidPayText, withSaidPay } from '../../supabase/functions/_shared/saidPay';

describe('claimedIncome', () => {
   it('reads both the dollar bands and the peso bands', () => {
      expect(claimedIncome('400_700')).toMatchObject({ lo: 23_000, label: '₱23k–41k' });
      expect(claimedIncome('10_14k')).toMatchObject({ lo: 10_000, hi: 14_000 });
      for (const none of ['nonsense', 'constructor', null, undefined, 25_000]) expect(claimedIncome(none)).toBeNull();
   });
});

describe('what they said they earn', () => {
   it('their sign-up answer wins over the band we lowered them to', () => {
      expect(saidPay('10_14k', { band: 'b25' })).toEqual({ lo: 25_000, hi: null, label: '₱25k+', from: 'sign_up' });
      expect(saidPayText('10_14k', { band: 'b25' })).toBe('₱25k+ a month');
   });
   it('what they tapped on their profile counts when there were no income questions', () => {
      for (const none of [null, undefined, {}, [], { band: null }, { band: 'x' }])
         expect(saidPay('under_200', none)).toMatchObject({ label: 'under ₱12k', from: 'profile' });
   });
   it('our own band alone is never "they said"', () => {
      expect(isPlacedBand('10_14k')).toBe(true);
      expect(isPlacedBand('200_400')).toBe(false);
      expect(saidPay('10_14k', null)).toBeNull();
      expect(saidPayText('10_14k', null)).toBe('₱10k–14k a month (the band we placed them in)');
      for (const none of [null, '', 25_000, 'x']) expect(saidPayText(none, null)).toBeNull();
   });
   it('the same as the code the ladder line starts from', () => {
      expect(saidPayCode('under_10k', { band: 'b20' })).toBe('20_25k');
      expect(saidPayCode('200_400', null)).toBe('200_400');
      for (const none of [null, {}, { band: 'x' }]) expect(saidPayCode('under_10k', none)).toBeNull();
   });
   it('a profile an AI reads as "what they told us" holds their pay in words, or none', () => {
      expect(withSaidPay({ profession: 'Cook', monthly_income: 'under_10k' }, { band: 'b20' })).toEqual({ profession: 'Cook', monthly_income: '₱20k–25k a month' });
      expect(withSaidPay({ profession: 'Cook', monthly_income: 'under_10k' }, null)).toEqual({ profession: 'Cook' });
      expect(withSaidPay(null, null)).toEqual({});
   });
});
