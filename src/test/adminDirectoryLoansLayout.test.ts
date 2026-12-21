import { describe, expect, it } from 'vitest';

import { activeDirectoryFilterCount, directoryRowFacts, needsYouChips } from '@/app/admin/directoryLayout';
import { dueWording, summarizeLoans } from '@/app/admin/loanExplorerModel';

describe('directory "Needs you" strip', () => {
   it('leaves out anything at zero and puts overdue first', () => {
      const chips = needsYouChips({ openRequests: 3, overdueLoans: 2, callDecisions: 0, dailyCheckIssues: 0, dailyCheckStatus: 'success' });
      expect(chips.map((chip) => [chip.id, chip.count, chip.tab])).toEqual([
         ['overdue', 2, 'defaults'],
         ['requests', 3, 'requests']
      ]);
   });

   it('shows the daily check only when the last run was not clean, and it opens nothing', () => {
      const clean = needsYouChips({ openRequests: 0, overdueLoans: 0, callDecisions: 0, dailyCheckIssues: 4, dailyCheckStatus: 'success' });
      expect(clean).toEqual([]);
      const warned = needsYouChips({
         openRequests: 0,
         overdueLoans: 0,
         callDecisions: 1,
         dailyCheckIssues: 4,
         dailyCheckStatus: 'warning'
      });
      expect(warned.map((chip) => [chip.id, chip.count, chip.tab])).toEqual([
         ['calls', 1, 'calls'],
         ['daily', 4, null]
      ]);
      expect(needsYouChips({ openRequests: 0, overdueLoans: 0, callDecisions: 0, dailyCheckIssues: 0, dailyCheckStatus: null })).toEqual(
         []
      );
   });
});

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
