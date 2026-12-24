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
      expect(tasks.map((task) => `${task.count} ${task.short}`)).toEqual(['1 Overdue', '3 Call decisions', '2 Income docs']);
      expect(tasks.every((task) => isAdminTab(task.tab))).toBe(true);
   });

   it('adds up money still owed, the late part, and what was paid back, from the loans', () => {
      const now = Date.parse('2026-12-07T12:00:00Z');
      const loan = (borrower: string, total: number, repaid: number, status: string, due: string, funded = true) => ({
         borrower_user_id: borrower,
         total_repayment_amount: total,
         repaid_amount: repaid,
         repayment_status: status,
         funded_at: funded ? '2026-11-20T00:00:00Z' : null,
         due_date: due
      });
      const money = homeMoney(
         [
            loan('a', 22, 0, 'Unpaid', '2026-12-20T00:00:00Z'),
            loan('a', 44, 44, 'Paid', '2026-11-01T00:00:00Z'),
            loan('b', 40, 7, 'Unpaid', '2026-12-01T00:00:00Z'),
            loan('c', 11, 11, 'Paid', '2026-11-01T00:00:00Z'),
            loan('d', 50, 0, 'Unpaid', '2026-12-20T00:00:00Z', false)
         ],
         now
      );
      expect(money).toEqual({ outstanding: 55, late: 33, repaid: 62, activeLoans: 2, borrowersOwing: 2, borrowersLate: 1 });
   });

   it('a loan the team left out of the late number is still owed, but not late money', () => {
      const now = Date.parse('2026-12-07T12:00:00Z');
      const loan = (id: string, borrower: string, total: number, due: string) => ({
         id,
         borrower_user_id: borrower,
         total_repayment_amount: total,
         repaid_amount: 0,
         repayment_status: 'Unpaid',
         funded_at: '2026-11-20T00:00:00Z',
         due_date: due
      });
      const loans = [loan('x', 'a', 22, '2026-12-01T00:00:00Z'), loan('y', 'b', 40, '2026-12-01T00:00:00Z')];
      expect(homeMoney(loans, now)).toMatchObject({ outstanding: 62, late: 62, borrowersLate: 2 });
      expect(homeMoney(loans, now, (l) => l.id !== 'y')).toMatchObject({ outstanding: 62, late: 22, borrowersOwing: 2, borrowersLate: 1 });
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
