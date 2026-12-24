import { describe, expect, it } from 'vitest';

import { decideBottomNav } from '@/lib/bottomNavMode';

const base = { onNavRoute: true, restricted: false, repayOnlyHere: false, overdueCheckPending: false, owes: false, onRepay: false };

describe('decideBottomNav', () => {
   it('gives a normal borrower the tabs, on /repay too when there is nothing to pay', () => {
      expect(decideBottomNav(base)).toBe('full');
      expect(decideBottomNav({ ...base, onRepay: true })).toBe('full');
   });

   it('gives no tabs on /repay while there is a loan to pay: they covered the gold button', () => {
      expect(decideBottomNav({ ...base, owes: true, onRepay: true })).toBe('pay-only');
      expect(decideBottomNav({ ...base, owes: true })).toBe('full');
   });

   it('gives an overdue borrower on /repay no tabs (each one bounced to /account-restricted)', () => {
      expect(decideBottomNav({ ...base, restricted: true, repayOnlyHere: true, onRepay: true })).toBe('pay-only');
   });

   it('treats a blocked borrower repaying an open loan the same', () => {
      expect(decideBottomNav({ ...base, restricted: true, repayOnlyHere: true, onRepay: true })).toBe('pay-only');
   });

   it('shows no bar to a restricted person anywhere else (they are being sent to /account-restricted)', () => {
      expect(decideBottomNav({ ...base, restricted: true })).toBe('none');
   });

   it('holds the tabs back on /repay until the overdue check answers (slow phones)', () => {
      expect(decideBottomNav({ ...base, overdueCheckPending: true, onRepay: true })).toBe('pay-only');
      expect(decideBottomNav({ ...base, overdueCheckPending: true })).toBe('full');
   });

   it('shows nothing off the bar pages', () => {
      expect(decideBottomNav({ ...base, onNavRoute: false })).toBe('none');
      expect(decideBottomNav({ ...base, onNavRoute: false, restricted: true, repayOnlyHere: true, onRepay: true })).toBe('none');
   });
});
