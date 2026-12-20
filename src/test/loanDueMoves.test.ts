// "Move my due date" on the person page (M9): one line per move the borrower made, under that loan. Made-up loan.
import { describe, expect, it, vi } from 'vitest';

import { dueMoveLine, dueMovesFrom, loadLoanDueMoves } from '@/app/admin/user/loanDueMoves';

const fake = vi.hoisted(() => ({ data: null as unknown, error: null as unknown, calls: [] as unknown[][] }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (...args: unknown[]) => {
         fake.calls.push(args);
         return Promise.resolve({ data: fake.data, error: fake.error });
      }
   })
}));

const ROW = {
   loan_id: 'loan-1',
   days: 5,
   reason: 'pay_late',
   to: '2026-12-20',
   move_no: 1,
   max_moves: 2,
   created_at: '2026-12-14T02:00:00Z'
};

describe('person page: due date moved by the borrower', () => {
   it('the line the reviewer asked for', () => {
      expect(dueMoveLine(dueMovesFrom([ROW])[0])).toBe('Due date moved by the borrower: +5 days · pay is late · 20 Dec · move 1 of 2');
      expect(dueMoveLine(dueMovesFrom([{ ...ROW, days: 1, reason: null, move_no: 2 }])[0])).toBe(
         'Due date moved by the borrower: +1 day · 20 Dec · move 2 of 2'
      );
      // a setting lowered after the move: never "move 2 of 1"
      expect(dueMoveLine(dueMovesFrom([{ ...ROW, move_no: 2, max_moves: 1 }])[0]).endsWith('move 2 of 2')).toBe(true);
   });
   it('reads the server defensively', () => {
      expect(dueMovesFrom(null)).toEqual([]);
      expect(dueMovesFrom([{ ...ROW, to: 'junk' }, { ...ROW, days: 0 }, { ...ROW, loan_id: 3 }, 'x'])).toEqual([]);
   });
   it('loads through admin_loan_due_moves; an error (not an admin, not deployed yet) = nothing', async () => {
      fake.data = [ROW];
      expect(await loadLoanDueMoves('user-1')).toHaveLength(1);
      expect(fake.calls[0]).toEqual(['admin_loan_due_moves', { p_user: 'user-1' }]);
      fake.data = null;
      fake.error = { message: 'only the team can see this' };
      expect(await loadLoanDueMoves('user-1')).toEqual([]);
   });
});
