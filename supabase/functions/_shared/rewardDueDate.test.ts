import { assert, assertEquals } from 'jsr:@std/assert@1';
import { isEarly, type OpenLoan, payFromAt } from './messengerLoanTiming.ts';
import { rewardDueDate } from './rewardDueDate.ts';

// V2 (review of #2412): the Messenger timing replies ("pay from …", "paying now is early") and the auto-repay /
// wallet-arrival nudges read the reward day before the borrower's own moves. Made-up loan: 30 days, funded 15 Dec,
// due 14 Jan, moved +7 to 21 Jan.
const FUNDED = '2026-12-15T00:00:00.000Z';
const ORIGINAL = '2027-01-14T00:00:00.000Z';
const MOVED = '2027-01-21T00:00:00.000Z';
const NOW = Date.parse('2026-12-31T03:00:00.000Z'); // in the 2nd half of the loan as lent, not of the moved one
const loan = (over: Partial<OpenLoan>): OpenLoan => ({ funded_at: FUNDED, due_date: MOVED, due_timezone: 'Asia/Manila', owed: 30, rule: 'step', ...over });

Deno.test('V2 rewardDueDate: whole days on the loan clock; nothing moved = the same value', () => {
   assertEquals(rewardDueDate(MOVED, 7, 'Asia/Manila'), ORIGINAL);
   assertEquals(rewardDueDate('2027-03-16T07:00:00Z', 5, 'America/Los_Angeles'), '2027-03-11T08:00:00.000Z');
   for (const d of [0, null, undefined, -1, 'x']) assertEquals(rewardDueDate(MOVED, d, 'Asia/Manila'), MOVED);
});

Deno.test('V2 Messenger timing: a moved loan reads like the loan as lent; 0 days = today exactly', () => {
   for (const rule of ['step', 'budget', 'old_spin'] as const) {
      const moved = loan({ due_moved_days: 7, rule });
      const lent = loan({ due_date: ORIGINAL, rule });
      assertEquals(payFromAt(moved, NOW)?.toISOString(), payFromAt(lent, NOW)?.toISOString(), rule);
      assertEquals(isEarly(moved, NOW), isEarly(lent, NOW), rule);
      assertEquals(payFromAt(loan({ due_moved_days: 0, rule }), NOW)?.toISOString(), payFromAt(loan({ rule }), NOW)?.toISOString(), rule);
      assertEquals(isEarly(loan({ due_moved_days: 0, rule }), NOW), isEarly(loan({ rule }), NOW), rule);
   }
   // The bug it fixes: on the moved date alone, paying on 31 Dec is "early" and the day to pay is in January.
   assert(isEarly(loan({ rule: 'step' }), NOW));
   assert(!isEarly(loan({ due_moved_days: 7, rule: 'step' }), NOW));
});
