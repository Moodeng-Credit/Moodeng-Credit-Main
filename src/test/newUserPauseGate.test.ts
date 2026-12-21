import { describe, expect, it } from 'vitest';

import { isNewUserPaused, NEW_USER_PAUSE_UNTIL } from '@/components/NewUserPauseGate';

const before = NEW_USER_PAUSE_UNTIL - 60_000;
const after = NEW_USER_PAUSE_UNTIL + 60_000;

describe('new-user pause', () => {
   it('ends on Saturday 12 Dec 2026, 00:00 Bangkok', () => {
      expect(new Date(NEW_USER_PAUSE_UNTIL).toISOString()).toBe('2026-12-11T17:00:00.000Z');
   });

   it('stops people still in registration', () => {
      expect(isNewUserPaused({ id: 'u', userRole: 'borrower', loanAccessStatus: 'none' }, before)).toBe(true);
      expect(isNewUserPaused({ id: 'u', userRole: null, loanAccessStatus: 'pending' }, before)).toBe(true);
   });

   it('lets approved borrowers, rejected people, lenders and affiliates through', () => {
      expect(isNewUserPaused({ id: 'u', userRole: 'borrower', loanAccessStatus: 'approved' }, before)).toBe(false);
      expect(isNewUserPaused({ id: 'u', userRole: 'borrower', loanAccessStatus: 'rejected' }, before)).toBe(false);
      expect(isNewUserPaused({ id: 'u', userRole: 'borrower', loanAccessStatus: undefined }, before)).toBe(false);
      expect(isNewUserPaused({ id: 'u', userRole: 'lender', loanAccessStatus: 'none' }, before)).toBe(false);
      expect(isNewUserPaused({ id: 'u', userRole: 'affiliate', loanAccessStatus: 'none' }, before)).toBe(false);
   });

   it('does nothing when signed out or after the pause ends', () => {
      expect(isNewUserPaused(null, before)).toBe(false);
      expect(isNewUserPaused({ id: 'u', userRole: 'borrower', loanAccessStatus: 'none' }, after)).toBe(false);
   });
});
