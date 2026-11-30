import { describe, expect, it, vi } from 'vitest';

import { borrowerRemaining } from '@/lib/feeDiscount';
import { mergeFeeDiscounts, withMyFeeDiscounts } from '@/lib/myLoanFeeDiscounts';

// Migration 20261130200000: a loan's fee discount is team-only; the viewer's own loans get it from
// public.my_loan_fee_discounts(). Made-up ids.
const loans = [
   { id: 'loan-a', total_repayment_amount: 22, repaid_amount: 0, repayment_status: 'Unpaid' },
   { id: 'loan-b', total_repayment_amount: 22, repaid_amount: 0, repayment_status: 'Unpaid' }
];

const client = (opts: { session?: boolean; rows?: unknown; error?: unknown; throws?: boolean }) => {
   const rpc = vi.fn(async () => {
      if (opts.throws) throw new Error('network');
      return { data: opts.rows ?? null, error: opts.error ?? null };
   });
   return {
      rpc,
      auth: { getSession: vi.fn(async () => ({ data: { session: opts.session ? { user: { id: 'u1' } } : null } })) }
   };
};

describe('withMyFeeDiscounts', () => {
   it('merges the discount onto the viewer’s own loans only, under the old column names', async () => {
      const c = client({ session: true, rows: [{ loan_id: 'loan-a', amount: 1, state: 'attached' }] });
      const out = await withMyFeeDiscounts(c as never, loans);
      expect(c.rpc).toHaveBeenCalledWith('my_loan_fee_discounts');
      expect(out[0]).toMatchObject({ id: 'loan-a', fee_discount_amount: 1, fee_discount_state: 'attached' });
      expect(out[1]).toBe(loans[1]);
      expect('fee_discount_state' in out[1]).toBe(false);
      // and the borrower's own figure follows it, as before the move
      expect(
         borrowerRemaining({
            totalRepaymentAmount: 22,
            repaidAmount: 0,
            repaymentStatus: 'Unpaid',
            feeDiscountAmount: out[0].fee_discount_amount,
            feeDiscountState: out[0].fee_discount_state
         })
      ).toBe(21);
   });

   it('signed out: no call, rows unchanged', async () => {
      const c = client({ session: false });
      const out = await withMyFeeDiscounts(c as never, loans);
      expect(c.rpc).not.toHaveBeenCalled();
      expect(out).toEqual(loans);
   });

   it('an error, a throw, or no function yet: rows unchanged (no discount, like the switch off)', async () => {
      for (const c of [client({ session: true, error: { message: 'function does not exist' } }), client({ session: true, throws: true })]) {
         expect(await withMyFeeDiscounts(c as never, loans)).toEqual(loans);
      }
   });

   it('no rows: nothing asked', async () => {
      const c = client({ session: true, rows: [] });
      expect(await withMyFeeDiscounts(c as never, [])).toEqual([]);
      expect(c.rpc).not.toHaveBeenCalled();
   });

   it('mergeFeeDiscounts: same array when there is nothing to merge', () => {
      expect(mergeFeeDiscounts(loans, [])).toBe(loans);
   });
});
