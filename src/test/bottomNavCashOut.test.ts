import { describe, expect, it } from 'vitest';

import { freshFundedLoan, shouldShowCashOutTab } from '@/lib/bottomNavCashOut';
import type { Loan } from '@/types/loanTypes';

const NOW = Date.parse('2026-11-13T13:00:00Z');
const HOUR = 60 * 60 * 1000;

const loan = (overrides: Partial<Loan> = {}): Loan =>
   ({
      id: 'loan-1',
      borrowerUser: 'me',
      loanStatus: 'Lent',
      repaymentStatus: 'Pending',
      fundedAt: new Date(NOW - 2 * HOUR).toISOString(),
      ...overrides
   }) as Loan;

describe('shouldShowCashOutTab', () => {
   it('shows Cash out for a loan funded in the last 24h', () => {
      expect(shouldShowCashOutTab([loan()], 'me', NOW)).toBe(true);
   });

   it('switches back to Repay after 24h', () => {
      expect(shouldShowCashOutTab([loan({ fundedAt: new Date(NOW - 25 * HOUR).toISOString() })], 'me', NOW)).toBe(false);
   });

   it('ignores paid, unfunded and other people’s loans', () => {
      expect(shouldShowCashOutTab([loan({ repaymentStatus: 'Paid' })], 'me', NOW)).toBe(false);
      expect(shouldShowCashOutTab([loan({ loanStatus: 'Pending' })], 'me', NOW)).toBe(false);
      expect(shouldShowCashOutTab([loan({ borrowerUser: 'someone-else' })], 'me', NOW)).toBe(false);
      expect(shouldShowCashOutTab([loan({ fundedAt: undefined })], 'me', NOW)).toBe(false);
      expect(shouldShowCashOutTab([loan()], undefined, NOW)).toBe(false);
   });
});

describe('freshFundedLoan', () => {
   it('gives the loan the Cash out tab is about, the newest one if there are more', () => {
      const older = loan({ id: 'older', fundedAt: new Date(NOW - 20 * HOUR).toISOString() });
      const newer = loan({ id: 'newer', fundedAt: new Date(NOW - HOUR).toISOString() });
      expect(freshFundedLoan([older], 'me', NOW)?.id).toBe('older');
      expect(freshFundedLoan([older, newer], 'me', NOW)?.id).toBe('newer');
      expect(freshFundedLoan([newer, older], 'me', NOW)?.id).toBe('newer');
   });

   it('gives null from 24 hours on, for a time still to come and for a time it cannot read', () => {
      expect(freshFundedLoan([loan({ fundedAt: new Date(NOW - 24 * HOUR).toISOString() })], 'me', NOW)).toBeNull();
      expect(freshFundedLoan([loan({ fundedAt: new Date(NOW + HOUR).toISOString() })], 'me', NOW)).toBeNull();
      expect(freshFundedLoan([loan({ fundedAt: 'soon' })], 'me', NOW)).toBeNull();
   });

   it('gives null for paid, unfunded and other people’s loans, and without a user', () => {
      expect(freshFundedLoan([loan({ repaymentStatus: 'Paid' })], 'me', NOW)).toBeNull();
      expect(freshFundedLoan([loan({ loanStatus: 'Pending' })], 'me', NOW)).toBeNull();
      expect(freshFundedLoan([loan({ borrowerUser: 'someone-else' })], 'me', NOW)).toBeNull();
      expect(freshFundedLoan([loan()], undefined, NOW)).toBeNull();
      expect(freshFundedLoan([], 'me', NOW)).toBeNull();
   });
});
