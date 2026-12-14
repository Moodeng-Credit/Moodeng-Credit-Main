import { assertEquals, assertStrictEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { borrowerOwes, feeDiscountSides } from './feeDiscountAmount.ts';
import { withFeeDiscount, withFeeDiscounts } from './feeDiscountRows.ts';

// Migration 20261201140000: the discount is in loan_fee_discounts, merged back onto loan rows. Made-up ids.
const svc = (rows: unknown[] | null, error: unknown = null, onIn?: (ids: string[]) => void) => ({
   from: (table: string) => ({
      select: () => ({
         in: (_col: string, ids: string[]) => {
            onIn?.(ids);
            assertEquals(table, 'loan_fee_discounts');
            return Promise.resolve({ data: rows, error });
         }
      })
   })
});
const loans = [
   { id: 'loan-a', total_repayment_amount: 22, repaid_amount: 0, repayment_status: 'Unpaid' },
   { id: 'loan-b', total_repayment_amount: 22, repaid_amount: 22, repayment_status: 'Paid' }
];

Deno.test('merged under the old names; the helpers read them as before', async () => {
   const out = await withFeeDiscounts(
      svc([
         { loan_id: 'loan-a', amount: 1, state: 'attached' },
         { loan_id: 'loan-b', amount: 1, state: 'top_up_pending' }
      ]),
      loans
   );
   assertEquals(borrowerOwes(out[0]), 21);
   assertEquals(feeDiscountSides(out[1]), { borrowerPaid: 21, topUp: 1, state: 'top_up_pending' });
});

Deno.test('a loan with no discount row is the same object; nothing to look up = no query', async () => {
   let asked = 0;
   const out = await withFeeDiscounts(
      svc([{ loan_id: 'loan-a', amount: 1, state: 'attached' }], null, () => asked++),
      loans
   );
   assertStrictEquals(out[1], loans[1]);
   assertEquals(asked, 1);
   assertEquals(
      await withFeeDiscounts(
         svc([], null, () => asked++),
         []
      ),
      []
   );
   assertEquals(asked, 1);
});

Deno.test('fail-soft: table missing or an error → rows unchanged (no discount, like the switch off)', async () => {
   const out = await withFeeDiscounts(svc(null, { message: 'relation "loan_fee_discounts" does not exist' }), loans);
   assertEquals(out, loans);
   const thrower = { from: () => ({ select: () => ({ in: () => Promise.reject(new Error('network')) }) }) };
   assertEquals(await withFeeDiscounts(thrower, loans), loans);
   assertEquals(await withFeeDiscount(svc([]), null), null);
});

Deno.test('a single row, and a key other than id', async () => {
   const one = await withFeeDiscount(svc([{ loan_id: 'loan-a', amount: 2, state: 'attached' }]), loans[0]);
   assertEquals(one?.fee_discount_amount, 2);
   const keyed = await withFeeDiscounts(svc([{ loan_id: 'loan-a', amount: 1, state: 'sent' }]), [{ loan_id: 'loan-a' }], 'loan_id');
   assertEquals((keyed[0] as { fee_discount_state?: string }).fee_discount_state, 'sent');
});
