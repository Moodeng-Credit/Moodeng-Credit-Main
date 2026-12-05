import { describe, expect, it } from 'vitest';

import { hasLoanToRepay, loanToRepayState, repaySlot } from '@/lib/walletMoneyIn';
import type { Loan } from '@/types/loanTypes';

const ME = 'user-me';
const loan = (over: Partial<Loan>): Loan =>
   ({
      id: 'l1',
      borrowerUser: ME,
      loanStatus: 'Lent',
      repaymentStatus: 'Unpaid',
      totalRepaymentAmount: 16.5,
      repaidAmount: 0,
      ...over
   }) as unknown as Loan;

describe('hasLoanToRepay (same rule as the /repay list)', () => {
   it('is true for their own funded loan with something left to pay', () => {
      expect(hasLoanToRepay([loan({})], ME)).toBe(true);
      expect(hasLoanToRepay([loan({ repaymentStatus: 'Partial', repaidAmount: 8 })], ME)).toBe(true);
   });

   it('is false for paid, fully repaid, not yet funded, or someone else’s loan', () => {
      expect(hasLoanToRepay([loan({ repaymentStatus: 'Paid' })], ME)).toBe(false);
      expect(hasLoanToRepay([loan({ repaidAmount: 16.5 })], ME)).toBe(false);
      expect(hasLoanToRepay([loan({ loanStatus: 'Requested' })], ME)).toBe(false);
      expect(hasLoanToRepay([loan({ borrowerUser: 'someone-else' })], ME)).toBe(false);
      expect(hasLoanToRepay([], ME)).toBe(false);
      expect(hasLoanToRepay(null, ME)).toBe(false);
      expect(hasLoanToRepay([loan({})], null)).toBe(false);
   });
});

describe('loanToRepayState', () => {
   it('says yes as soon as an open loan is in the store', () => {
      expect(loanToRepayState([loan({})], ME, null)).toBe('yes');
   });

   it('says no only once this user’s loans were read', () => {
      expect(loanToRepayState([], ME, ME)).toBe('no');
      expect(loanToRepayState([loan({ repaymentStatus: 'Paid' })], ME, ME)).toBe('no');
   });

   it('stays unknown before the read, or when the read was for someone else', () => {
      expect(loanToRepayState([], ME, null)).toBe('unknown');
      expect(loanToRepayState([], ME, 'other-user')).toBe('unknown');
      expect(loanToRepayState([], null, null)).toBe('unknown');
   });
});

describe('repaySlot (wallet card button row: Cash out must not move when the answer arrives)', () => {
   const fresh = { readFailed: false, lastSeen: null } as const;

   it('shows Repay when they owe and Cash out alone when they don’t', () => {
      expect(repaySlot('yes', fresh)).toBe('button');
      expect(repaySlot('no', fresh)).toBe('none');
      expect(repaySlot('yes', { readFailed: true, lastSeen: 'no' })).toBe('button');
   });

   it('holds Repay’s place while loans are still being read', () => {
      expect(repaySlot('unknown', fresh)).toBe('placeholder');
      expect(repaySlot('unknown', { readFailed: false, lastSeen: 'yes' })).toBe('placeholder');
   });

   it('doesn’t hold it when this device last saw them owing nothing, or the read failed', () => {
      expect(repaySlot('unknown', { readFailed: false, lastSeen: 'no' })).toBe('none');
      expect(repaySlot('unknown', { readFailed: true, lastSeen: null })).toBe('none');
      expect(repaySlot('unknown', { readFailed: true, lastSeen: 'yes' })).toBe('none');
   });
});
