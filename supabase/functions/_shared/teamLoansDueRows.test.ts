import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { wasOnDueList } from './teamLoansDueRows.ts';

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
   const schedule = [
      { due: '2026-10-30', amount: 10 },
      { due: '2026-11-20', amount: 10 }
   ];
   assertEquals(wasOnDueList({ due_date: '2026-11-20T00:00:00Z', repayment_schedule: schedule }, now), true);
});
