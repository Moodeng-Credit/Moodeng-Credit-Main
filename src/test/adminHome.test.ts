import { describe, expect, it } from 'vitest';

import { bareAdminTab, bareAdminTarget, dailyCheckLines, dailyCheckResult, homeMoney } from '@/app/admin/adminHomeModel';

describe('admin home', () => {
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
      // Late loans without a recovery plan are never listed: nobody uses recovery plans.
      expect(lines.map((line) => line.count)).toEqual([2, 1]);
      expect(lines[0]).toMatchObject({ label: 'some new rule', tab: null });
      expect(lines[1]).toMatchObject({ label: 'Flagged request still open', tab: 'requests' });
      expect(dailyCheckLines({ status: 'warning', summary: {} })).toEqual([]);
   });

   it('passes the daily check when all it found is late loans without a recovery plan, and never hides a real failure', () => {
      const nag = { overdue_loan_missing_recovery_case: 16 };
      expect(dailyCheckResult({ status: 'warning', issue_count: 16, summary: { issue_counts: nag } })).toEqual({
         ok: true,
         issues: 0,
         lines: []
      });
      const mixed = dailyCheckResult({
         status: 'warning',
         issue_count: 18,
         summary: { issue_counts: { ...nag, verified_borrower_missing_wallet: 2 } }
      });
      expect(mixed).toMatchObject({ ok: false, issues: 2 });
      expect(mixed.lines.map((line) => line.code)).toEqual(['verified_borrower_missing_wallet']);
      // Found more than it names, or broke: not passed.
      expect(dailyCheckResult({ status: 'warning', issue_count: 18, summary: { issue_counts: nag } })).toMatchObject({
         ok: false,
         issues: 18
      });
      expect(dailyCheckResult({ status: 'error', issue_count: 0, summary: {} }).ok).toBe(false);
      expect(dailyCheckResult({ status: 'success', issue_count: 0, summary: {} }).ok).toBe(true);
   });

   it('lands bare /admin on Home but keeps old links working', () => {
      expect(bareAdminTab('')).toBe('home');
      expect(bareAdminTab('?look=figma')).toBe('home');
      for (const gone of ['iou', 'points', 'trust', 'trust-points']) expect(bareAdminTab(`?tab=${gone}`)).toBe('users');
      // The Telegram "Open in admin" cards: /admin?q=name&user=id opens the directory on that person.
      expect(bareAdminTab('?q=someone&user=abc')).toBe('users');
      expect(bareAdminTab('?user=abc')).toBe('users');
   });

   it('forwards bare /admin to a real address, keeping what came after it', () => {
      expect(bareAdminTarget('')).toBe('/admin/home');
      expect(bareAdminTarget('?look=figma', '#late')).toBe('/admin/home?look=figma#late');
      expect(bareAdminTarget('?q=someone&user=abc')).toBe('/admin/users?q=someone&user=abc');
   });
});
