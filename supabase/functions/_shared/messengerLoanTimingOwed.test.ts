import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { openLoanOwed } from './messengerLoanTiming.ts';

// What the Messenger timing bot says the borrower still owes. With no fee discount on the loan (the switch
// off, or the columns not there yet) it must be exactly the old figure: max(0, total − repaid).
const old = (total: unknown, repaid: unknown) => Math.max(0, Number(total ?? 0) - Number(repaid ?? 0));

Deno.test('timing bot owed: no discount on the loan = exactly total − repaid, as before', () => {
   const rows: Array<[unknown, unknown]> = [
      [22, 0],
      [22, 10],
      ['16.50', '4.25'],
      [11, null],
      [null, null],
      [20, 25],
      [27.499, 0.001]
   ];
   for (const [total, repaid] of rows) {
      assertEquals(openLoanOwed({ total_repayment_amount: total, repaid_amount: repaid }), old(total, repaid));
      // columns present but nothing attached
      for (const state of [null, 'released', 'void', 'top_up_pending']) {
         assertEquals(
            openLoanOwed({
               total_repayment_amount: total,
               repaid_amount: repaid,
               fee_discount_amount: state ? 1 : null,
               fee_discount_state: state
            }),
            old(total, repaid)
         );
      }
   }
});

Deno.test('timing bot owed: an attached discount comes off ($22 loan, $1 off: owes $21; after paying $10: $11)', () => {
   const loan = {
      total_repayment_amount: 22,
      repaid_amount: 0,
      fee_discount_amount: 1,
      fee_discount_state: 'attached',
      repayment_status: 'Unpaid'
   };
   assertEquals(openLoanOwed(loan), 21);
   assertEquals(openLoanOwed({ ...loan, repaid_amount: 10, repayment_status: 'Partial' }), 11);
});

Deno.test('timing bot: the open loan is read with every column and its owed amount goes through openLoanOwed', async () => {
   const src = await Deno.readTextFile(new URL('./messengerLoanTiming.ts', import.meta.url));
   assert(src.includes('owed: openLoanOwed(openRow)'));
   assert(!src.includes('Number(openRow.total_repayment_amount ?? 0) - Number(openRow.repaid_amount ?? 0)'));
});
