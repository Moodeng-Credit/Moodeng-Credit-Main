import { describe, expect, it } from 'vitest';

import { activeDirectoryFilterCount, directoryRowFacts } from '@/app/admin/directoryLayout';
import { cappedNote, dueWording, sortLoans, summarizeLoans } from '@/app/admin/loanExplorerModel';

describe('directory filters count', () => {
   it('counts only the dropdowns that are set', () => {
      const none = { joined: 'any', verification: 'all', country: 'all', status: 'all', role: 'all' };
      expect(activeDirectoryFilterCount(none)).toBe(0);
      expect(activeDirectoryFilterCount({ ...none, joined: '7d', role: 'lender' })).toBe(2);
   });
});

describe('directory row facts', () => {
   const base = { outstandingDue: 0, activeLoanCount: 0, openRequestCount: 0, paidLoanCount: 0, borrowedLoanCount: 0, lentLoanCount: 0 };

   it('picks at most two facts, money owed first', () => {
      expect(directoryRowFacts(base)).toEqual(['no loans']);
      expect(directoryRowFacts({ ...base, outstandingDue: 44, activeLoanCount: 1, paidLoanCount: 3, borrowedLoanCount: 4 })).toEqual([
         '$44 owed',
         '3 repaid'
      ]);
      expect(directoryRowFacts({ ...base, outstandingDue: 27.5, openRequestCount: 1, paidLoanCount: 2, borrowedLoanCount: 3 })).toEqual([
         '$27.50 owed',
         'asked for a loan'
      ]);
      expect(directoryRowFacts({ ...base, lentLoanCount: 6 })).toEqual(['6 funded']);
   });
});

describe('loans summary line', () => {
   const now = new Date('2026-10-11T12:00:00Z');

   it('buckets loans the same way the status badge does', () => {
      const summary = summarizeLoans(
         [
            {
               loan_status: 'Requested',
               repayment_status: 'Unpaid',
               due_date: '2026-10-30',
               total_repayment_amount: 22,
               repaid_amount: null
            },
            { loan_status: 'Lent', repayment_status: 'Unpaid', due_date: '2026-10-20', total_repayment_amount: 44, repaid_amount: null },
            { loan_status: 'Lent', repayment_status: 'Partial', due_date: '2026-10-01', total_repayment_amount: 66, repaid_amount: 30 },
            { loan_status: 'Lent', repayment_status: 'Paid', due_date: '2026-10-01', total_repayment_amount: 33, repaid_amount: 33 },
            {
               loan_status: 'Lent',
               repayment_status: 'Unpaid',
               due_date: '2026-10-01',
               total_repayment_amount: 99,
               repaid_amount: null,
               refunded_at: '2026-10-02T00:00:00Z'
            }
         ],
         now
      );
      expect(summary).toEqual({ requested: 1, active: 1, overdue: 1, repaid: 1, outNow: 80 });
   });
});

describe('loans order', () => {
   const now = new Date('2026-10-11T12:00:00Z');
   const loan = (id: string, created: string, due: string | null, more: Record<string, unknown> = {}) => ({
      id,
      created_at: created,
      due_date: due,
      loan_status: 'Lent',
      repayment_status: 'Unpaid',
      total_repayment_amount: 20,
      repaid_amount: 0,
      ...more
   });
   const loans = [
      loan('soon', '2026-10-01', '2026-10-13'),
      loan('repaid', '2026-09-01', '2026-09-10', { repayment_status: 'Paid', repaid_amount: 20 }),
      loan('late', '2026-09-20', '2026-10-05'),
      loan('asked', '2026-10-10', '2026-10-06', { loan_status: 'Requested' }),
      loan('very late', '2026-09-05', '2026-09-15'),
      loan('undated', '2026-10-09', null)
   ];
   const ids = (order: 'newest' | 'oldest' | 'due') => sortLoans(loans, order, now).map((l) => l.id);

   it('goes by the day they asked, both ways', () => {
      expect(ids('newest')).toEqual(['asked', 'undated', 'soon', 'late', 'very late', 'repaid']);
      expect(ids('oldest')).toEqual([...ids('newest')].reverse());
   });

   it('by due date: most late, then soonest, then loans with nothing to pay', () => {
      expect(ids('due')).toEqual(['very late', 'late', 'soon', 'asked', 'undated', 'repaid']);
   });

   it('by due date: a loan paid in parts goes by its next unpaid part', () => {
      const parts = loan('parts', '2026-09-01', '2026-11-30', {
         total_repayment_amount: 40,
         repayment_schedule: [
            { due: '2026-10-01', amount: 20 },
            { due: '2026-11-30', amount: 20 }
         ]
      });
      expect(
         sortLoans([...loans, parts], 'due', now)
            .map((l) => l.id)
            .slice(0, 3)
      ).toEqual(['very late', 'parts', 'late']);
   });
});

describe('loans capped note', () => {
   it('speaks up only when some loans were not read', () => {
      expect(cappedNote(155, 155, 500)).toBeNull();
      expect(cappedNote(500, 500, 500)).toBeNull();
      expect(cappedNote(null, 155, 500)).toBeNull();
      expect(cappedNote(null, 500, 500)).toBe('Counts only the newest 500 loans');
      expect(cappedNote(812, 90, 500)).toBe('Counts only the newest 500 loans of 812');
   });
});

describe('due wording', () => {
   const now = new Date('2026-10-11T12:00:00Z');

   it('says how far away or how late, only for loans that are out', () => {
      expect(dueWording('funded', '2026-10-14', 'Asia/Manila', now)).toBe('in 3 days');
      expect(dueWording('funded', '2026-10-12', 'Asia/Manila', now)).toBe('due tomorrow');
      expect(dueWording('funded', '2026-10-11', 'Asia/Manila', now)).toBe('due today');
      expect(dueWording('overdue', '2026-10-09', 'Asia/Manila', now)).toBe('2 days late');
      expect(dueWording('overdue', '2026-10-10', 'Asia/Manila', now)).toBe('1 day late');
   });

   it('says nothing for repaid, requested or undated loans', () => {
      expect(dueWording('repaid', '2026-10-01', 'Asia/Manila', now)).toBeNull();
      expect(dueWording('requested', '2026-10-20', 'Asia/Manila', now)).toBeNull();
      expect(dueWording('funded', null, 'Asia/Manila', now)).toBeNull();
      expect(dueWording('funded', 'not a date', 'Asia/Manila', now)).toBeNull();
   });
});
