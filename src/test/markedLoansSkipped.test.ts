import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getAdminOverview, listAdminDefaultCases } from '@/app/admin/adminSupabase';

// A loan the team marked "not counted" (loanLabels.ts) is not on the Overdue page, nor in the overdue count when the page
// counts by itself (admin_overview_counts not answering). Every person is invented.

type Answer = unknown[] | { error: string };
const tables = vi.hoisted(() => ({ now: {} as Record<string, unknown[] | { error: string }> }));

vi.mock('@/lib/supabase/client', () => {
   // Each table answers its rows, whatever is filtered on the way.
   const query = (answer: unknown[] | { error: string }): unknown => {
      const result = Array.isArray(answer)
         ? { data: answer, count: answer.length, error: null }
         : { data: null, count: null, error: { message: answer.error } };
      return new Proxy({}, { get: (_t, key) => (key === 'then' ? (ok: (r: unknown) => void) => ok(result) : () => query(answer)) });
   };
   const client = {
      from: (table: string) => query(tables.now[table] ?? []),
      rpc: () => Promise.resolve({ data: null, error: { message: 'not there' } })
   };
   return { getSupabaseBrowserClient: () => client, isSupabaseBrowserConfigured: () => true };
});

const day = (days: number) => `${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T00:00:00+00:00`;
const lent = (id: string, days: number) => ({
   id,
   tracking_id: id.toUpperCase(),
   borrower_user_id: `u-${id}`,
   total_repayment_amount: 16.5,
   repaid_amount: 0,
   repayment_status: 'Unpaid',
   loan_status: 'Lent',
   due_date: day(days),
   due_timezone: 'Asia/Manila'
});
const set = (marks: Answer, more: Record<string, Answer> = {}) => {
   tables.now = { loans: [lent('l1', -5), lent('l2', -22), lent('l3', 4)], loan_not_counted: marks, ...more };
};
const listed = async () => (await listAdminDefaultCases()).map((row) => row.loan_id);
const counted = async () => (await getAdminOverview()).defaultedLoanCount;

describe('loans the team marked are skipped by the overdue page and count', () => {
   beforeEach(() => set([]));

   it('without marks every late loan is there, and one that is not due yet is not', async () => {
      expect(await listed()).toEqual(['l2', 'l1']);
      expect(await counted()).toBe(2);
   });

   it('a marked loan is in neither', async () => {
      set([{ loan_id: 'l2' }]);
      expect(await listed()).toEqual(['l1']);
      expect(await counted()).toBe(1);
   });

   it('a marked loan with an open recovery case stays on the page: somebody is working on it', async () => {
      set([{ loan_id: 'l2' }], {
         default_recovery_cases: [{ id: 'c1', status: 'active', borrower_user_id: 'u-l2' }],
         default_recovery_case_loans: [
            { id: 'r1', case_id: 'c1', loan_id: 'l2', status: 'in_recovery', amount_due: 16.5, due_date: day(-22) }
         ]
      });
      expect(await listed()).toEqual(['l2', 'l1']);
   });

   it('marks that cannot be read leave no loan out', async () => {
      set({ error: 'permission denied' });
      expect(await listed()).toEqual(['l2', 'l1']);
      expect(await counted()).toBe(2);
   });
});
