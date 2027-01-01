import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { loadTeamDueRows, wasOnDueList } from './teamLoansDueRows.ts';

// Wed 28 Oct, 16:00 Bangkok: the list covers up to Tue 3 Nov (end of day) plus anything overdue.
const now = new Date('2026-10-28T09:00:00Z');

Deno.test('repost only for loans that were on the due list', () => {
   assertEquals(wasOnDueList({ due_date: '2026-10-29T00:00:00Z' }, now), true);
   assertEquals(wasOnDueList({ due_date: '2026-10-20T00:00:00Z' }, now), true); // overdue
   assertEquals(wasOnDueList({ due_date: '2026-11-03T16:59:00Z' }, now), true);
   assertEquals(wasOnDueList({ due_date: '2026-11-20T00:00:00Z' }, now), false);
   assertEquals(wasOnDueList({ due_date: null }, now), false);
});

Deno.test('two-payment loan counts when any part fell in the window', () => {
   const schedule = [{ due: '2026-10-30', amount: 10 }, { due: '2026-11-20', amount: 10 }];
   assertEquals(wasOnDueList({ due_date: '2026-11-20T00:00:00Z', repayment_schedule: schedule }, now), true);
});

// A stand-in database: each table answers its rows, whatever is filtered on the way. All people invented.
const db = (tables: Record<string, unknown[] | { error: string }>) => ({
   from: (table: string) => {
      const answer = tables[table] ?? [];
      const result = Array.isArray(answer) ? { data: answer, error: null } : { data: null, error: { message: answer.error } };
      const query: any = new Proxy({}, { get: (_t, key) => (key === 'then' ? (ok: (r: unknown) => void) => ok(result) : () => query) });
      return query;
   }
});
const lent = (id: string, who: string, due: string) => ({
   id,
   borrower_user_id: who,
   total_repayment_amount: 16.5,
   repaid_amount: 0,
   repayment_status: 'Unpaid',
   due_date: `${due}T00:00:00+00:00`
});
const people = [
   { id: 'u1', display_name: 'Amihan Reyes' },
   { id: 'u2', display_name: 'Tala Mabini' },
   { id: 'u3', display_name: 'Hiraya Cruz' }
];
const names = async (marks: unknown[] | { error: string }) =>
   (
      await loadTeamDueRows(
         db({
            loans: [lent('l1', 'u1', '2026-10-20'), lent('l2', 'u2', '2026-10-21'), lent('l3', 'u3', '2026-10-30')],
            users: people,
            loan_not_counted: marks
         }),
         now
      )
   ).map((row) => row.name);

Deno.test('a loan the team left out of the late number is not on the list, late or not', async () => {
   assertEquals(await names([]), ['Amihan Reyes', 'Tala Mabini', 'Hiraya Cruz']);
   assertEquals(await names([{ loan_id: 'l2' }]), ['Amihan Reyes', 'Hiraya Cruz']);
   assertEquals(await names([{ loan_id: 'l2' }, { loan_id: 'l3' }]), ['Amihan Reyes']);
});

Deno.test('marks that cannot be read leave nobody out', async () => {
   assertEquals(await names({ error: 'no such table' }), ['Amihan Reyes', 'Tala Mabini', 'Hiraya Cruz']);
});

Deno.test('a row carries the account id for the link, and which part of a loan in two parts', async () => {
   const parts = [{ due: '2026-10-30', amount: 10 }, { due: '2026-11-20', amount: 10 }];
   const rows = await loadTeamDueRows(
      db({
         loans: [{ ...lent('l1', 'u1', '2026-11-20'), total_repayment_amount: 20, repayment_schedule: parts }],
         users: people,
         loan_not_counted: []
      }),
      now
   );
   assertEquals(rows.map((r) => [r.userId, r.part, r.owedUsd, r.loanLeftUsd]), [['u1', 'part 1 of 2', 10, 20]]);
});

Deno.test('what they promised: asked only when the switch is on, and unreadable leaves the list as it is', async () => {
   const asked: unknown[] = [];
   const at = (answer: unknown) => ({
      ...db({ loans: [lent('l1', 'u1', '2026-10-20'), lent('l2', 'u2', '2026-10-21')], users: people, loan_not_counted: [] }),
      rpc: (fn: string, args: unknown) => (asked.push([fn, args]), Promise.resolve(answer))
   });
   const good = { data: [{ loan_id: 'l2', promised_on: '2026-10-30', extended_to: null, asked_days: false, no_answer: false }], error: null };
   const off = await loadTeamDueRows(at(good), now);
   assertEquals([asked.length, off.some((r) => 'said' in r)], [0, false]);
   const on = await loadTeamDueRows(at(good), now, { said: true });
   assertEquals(asked, [['loans_due_said', { p_loans: ['l1', 'l2'] }]]);
   assertEquals(on.map((r) => r.said?.promised_on ?? null), [null, '2026-10-30']);
   assertEquals((await loadTeamDueRows(at({ data: null, error: { message: 'no such function' } }), now, { said: true })).length, 2);
});
