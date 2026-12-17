// Repay with nothing left to pay (Dec 2026: a loan paid by auto-pay while the borrower was in GCash showed "No
// repayments yet … your first loan" when they came back).
import { describe, expect, it } from 'vitest';

import type { Loan } from '@/types/loanTypes';
import { paidLoans, paidWhileAway } from '@/views/repay/paidLoans';

const now = Date.parse('2026-12-17T06:00:00Z');
const loan = (over: Partial<Loan>) =>
   ({ id: 'a', borrowerUser: 'me', loanStatus: 'Lent', repaymentStatus: 'Paid', repaidAt: '2026-12-17T05:36:10Z', ...over }) as Loan;

describe('paidLoans', () => {
   it('keeps only their own paid loans, newest first', () => {
      const list = [
         loan({ id: 'old', repaidAt: '2026-11-01T00:00:00Z' }),
         loan({ id: 'new' }),
         loan({ id: 'open', repaymentStatus: 'Unpaid' as Loan['repaymentStatus'] }),
         loan({ id: 'funded-by-me', borrowerUser: 'someone' })
      ];
      expect(paidLoans(list, 'me').map((l) => l.id)).toEqual(['new', 'old']);
      expect(paidLoans(list, null)).toEqual([]);
   });
});

describe('paidWhileAway', () => {
   it('finds the loan whose steps this phone remembers', () => {
      expect(paidWhileAway([loan({})], 'me', () => true, now)?.id).toBe('a');
   });
   it('shows nothing once the steps are forgotten, so the paid screen shows once', () => {
      expect(paidWhileAway([loan({})], 'me', () => false, now)).toBeNull();
   });
   it('not for a loan paid more than a day ago, or with no paid time', () => {
      expect(paidWhileAway([loan({ repaidAt: '2026-12-15T05:00:00Z' })], 'me', () => true, now)).toBeNull();
      expect(paidWhileAway([loan({ repaidAt: undefined })], 'me', () => true, now)).toBeNull();
   });
   it('not for a loan that is still open', () => {
      expect(paidWhileAway([loan({ repaymentStatus: 'Unpaid' as Loan['repaymentStatus'] })], 'me', () => true, now)).toBeNull();
   });
});
