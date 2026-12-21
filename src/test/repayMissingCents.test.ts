import { describe, expect, it } from 'vitest';

import { autoPaySaidNo } from '@/hooks/useAutoRepaySetup';

import { missingCents } from '@/views/repay/missingCents';

describe('missingCents', () => {
   it('rounds what is missing up to the next cent', () => {
      // Dec 2026: $16.50 owed, $0.488513 left from the cash-out: 16.011487 missing was shown as 16.01.
      expect(missingCents(16.5, 0.488513)).toBe(16.02);
      expect(missingCents(16.5, 0.5)).toBe(16);
      expect(missingCents(16.5, 0)).toBe(16.5);
   });
   it('a fraction of a cent under is still missing a cent (Pay sends the exact amount)', () => {
      expect(missingCents(16.5, 16.498413)).toBe(0.01);
   });
   it('enough, or more than enough, is nothing missing', () => {
      expect(missingCents(16.5, 16.5)).toBe(0);
      expect(missingCents(16.5, 20)).toBe(0);
   });
});

describe('autoPaySaidNo', () => {
   const rows = [{ loanId: 'a', balance: 16.498413 }];
   it('only for this loan at the very balance auto-pay saw', () => {
      expect(autoPaySaidNo(rows, 'a', 16.498413)).toBe(true);
      expect(autoPaySaidNo(rows, 'a', 16.998413)).toBe(false);
      expect(autoPaySaidNo(rows, 'b', 16.498413)).toBe(false);
      expect(autoPaySaidNo(rows, 'a', null)).toBe(false);
      expect(autoPaySaidNo([], 'a', 16.498413)).toBe(false);
   });
});
