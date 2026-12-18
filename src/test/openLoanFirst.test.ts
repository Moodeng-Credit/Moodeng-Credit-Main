import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { filipinoCoverageG } from '@/i18n/coverage/filG';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { openLoanFirst } from '@/lib/openLoanFirst';
import { LoanStatus, RepaymentStatus } from '@/types/loanTypes';
import OpenLoanFirstCard from '@/views/dashboard/components/OpenLoanFirstCard';

const loan = {
   id: 'a',
   dueDate: '2027-01-21T00:00:00+00:00',
   loanStatus: LoanStatus.LENT,
   repaidAmount: 0,
   repaymentStatus: RepaymentStatus.UNPAID,
   totalRepaymentAmount: 115,
   repaymentSchedule: [
      { due: '2026-12-21', amount: 57.5 },
      { due: '2027-01-21', amount: 57.5 }
   ]
};
const halfPaid = { ...loan, repaidAmount: 57.5, repaymentStatus: RepaymentStatus.PARTIAL };
const single = { ...loan, id: 'b', dueDate: '2027-01-06T00:00:00+00:00', totalRepaymentAmount: 22, repaymentSchedule: undefined };

describe('openLoanFirst', () => {
   it('first of two payments made: the second one and its day are left', () => {
      expect(openLoanFirst([halfPaid])).toEqual({
         loanCount: 1,
         left: 57.5,
         partsDone: { done: 1, of: 2 },
         payments: [{ loanId: 'a', amount: 57.5, due: '2027-01-21' }]
      });
   });

   it('nothing paid yet: everything owed, not only the next payment', () => {
      const open = openLoanFirst([loan]);
      expect(open?.left).toBe(115);
      expect(open?.partsDone).toBeNull();
      expect(open?.payments.map((p) => p.due)).toEqual(['2026-12-21', '2027-01-21']);
   });

   it('part of a payment made: the rest of it', () => {
      expect(openLoanFirst([{ ...loan, repaidAmount: 60 }])?.payments).toEqual([{ loanId: 'a', amount: 55, due: '2027-01-21' }]);
      expect(openLoanFirst([{ ...loan, repaidAmount: 20 }])?.payments.map((p) => p.amount)).toEqual([37.5, 57.5]);
   });

   it('a fee discount comes off the last payment, so it agrees with the Repay page', () => {
      const open = openLoanFirst([{ ...halfPaid, feeDiscountAmount: 2, feeDiscountState: 'attached' }]);
      expect(open?.left).toBe(55.5);
   });

   it('several loans: all of them, soonest first, each counted once', () => {
      const open = openLoanFirst([halfPaid, single, halfPaid]);
      expect(open?.loanCount).toBe(2);
      expect(open?.left).toBe(79.5);
      expect(open?.partsDone).toBeNull();
      expect(open?.payments.map((p) => p.loanId)).toEqual(['b', 'a']);
   });

   it('nothing to repay: a waiting request or a paid loan is no reason to show it', () => {
      expect(openLoanFirst([])).toBeNull();
      expect(openLoanFirst([{ ...loan, loanStatus: LoanStatus.REQUESTED }])).toBeNull();
      expect(openLoanFirst([{ ...loan, repaidAmount: 115, repaymentStatus: RepaymentStatus.PAID }])).toBeNull();
   });
});

describe('OpenLoanFirstCard', () => {
   it('says what is left and when, and never the limit', () => {
      const open = openLoanFirst([halfPaid]);
      if (!open) throw new Error('expected an open loan');
      const html = renderToStaticMarkup(createElement(OpenLoanFirstCard, { open, onClose: () => undefined, onRepay: () => undefined }));
      expect(html).toContain('1 of 2 payments done');
      expect(html).toContain('$57.50');
      expect(html).toContain('Due Jan 21');
      expect(html).toContain('Repay');
      expect(html).not.toMatch(/limit/i);
   });
});

describe('loan form words while part of the limit is in use', () => {
   it('are translated for any amount', () => {
      const map = buildPhraseMap('fil', filipinoCoverageG);
      expect(getTranslation(map, 'Left to borrow: $')).toBe('Puwede pang hiramin: $');
      expect(getTranslation(map, 'You have $35 left to borrow right now.')).toBe('Puwede ka pang humiram ng $35 ngayon.');
   });
});
