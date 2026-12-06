import { describe, expect, it } from 'vitest';

import { bareAdminTab, dailyCheckLines, HOME_SHORTCUTS, homeMoney, homeTasks } from '@/app/admin/adminHomeModel';
import { isAdminTab } from '@/app/admin/adminNav';

const NOTHING = { overdueLoans: 0, callDecisions: 0, openRequests: 0, preScreenings: 0, incomeDocs: 0, recoveryCases: 0 };

describe('admin home', () => {
   it('lists only what has something waiting, most urgent first', () => {
      expect(homeTasks(NOTHING)).toEqual([]);
      const tasks = homeTasks({ ...NOTHING, incomeDocs: 2, overdueLoans: 1, callDecisions: 3 });
      expect(tasks.map((task) => task.id)).toEqual(['overdue', 'calls', 'income-docs']);
      expect(tasks[0].title).toBe('1 loan overdue');
      expect(tasks[1].title).toBe('3 call decisions waiting');
      expect(tasks.every((task) => isAdminTab(task.tab))).toBe(true);
   });

   it('adds up money still owed, the late part, and what was paid back', () => {
      const money = homeMoney([
         { outstandingDue: 22, overdueLoanCount: 0, totalRepaidAmount: 44 },
         { outstandingDue: 33, overdueLoanCount: 1, totalRepaidAmount: 0 },
         { outstandingDue: 0, overdueLoanCount: 0, totalRepaidAmount: 11 }
      ]);
      expect(money).toEqual({ outstanding: 55, late: 33, repaid: 55, borrowersOwing: 2, borrowersLate: 1 });
   });

   it('spells out what the daily data check found, and nothing when it passed', () => {
      const summary = { issue_counts: { flagged_request_still_open: 1, overdue_loan_missing_recovery_case: 4, some_new_rule: 2 } };
      expect(dailyCheckLines({ status: 'success', summary })).toEqual([]);
      expect(dailyCheckLines(null)).toEqual([]);
      const lines = dailyCheckLines({ status: 'warning', summary });
      expect(lines.map((line) => line.count)).toEqual([4, 2, 1]);
      expect(lines[0]).toMatchObject({ label: 'Overdue loan with no recovery plan', tab: 'defaults' });
      expect(lines[1]).toMatchObject({ label: 'some new rule', tab: null });
      expect(dailyCheckLines({ status: 'warning', summary: {} })).toEqual([]);
   });

   it('lands bare /admin on Home but keeps old links working', () => {
      expect(bareAdminTab('')).toBe('home');
      expect(bareAdminTab('?look=figma')).toBe('home');
      expect(bareAdminTab('?tab=iou')).toBe('points');
      expect(bareAdminTab('?tab=trust')).toBe('trust-points');
      // The Telegram "Open in admin" cards: /admin?q=name&user=id opens the directory on that person.
      expect(bareAdminTab('?q=someone&user=abc')).toBe('users');
      expect(bareAdminTab('?user=abc')).toBe('users');
   });

   it('only offers shortcuts to real tools', () => {
      expect(HOME_SHORTCUTS.every(isAdminTab)).toBe(true);
   });
});
