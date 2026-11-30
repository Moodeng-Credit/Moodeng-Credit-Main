import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Fee discount (migration 20261130200000_fee_discount_private_columns.sql): a loan's discount is no longer on the
 * public loans row. The borrower and the lender of a loan read theirs through public.my_loan_fee_discounts(); it is
 * merged onto the loan rows under the old column names (fee_discount_amount / fee_discount_state), so
 * mapSupabaseLoanToLoan and src/lib/feeDiscount.ts work unchanged.
 *
 * Signed out, any error, or the function not there yet: the rows come back as they are, with no discount (the same
 * as the switch off). Never throws.
 */
type DiscountRow = { loan_id: string; amount: number | string | null; state: string | null };
export type WithFeeDiscount = { fee_discount_amount?: number | string | null; fee_discount_state?: string | null };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

export const mergeFeeDiscounts = <T extends { id?: string | null }>(rows: T[], discounts: ReadonlyArray<DiscountRow>): Array<T & WithFeeDiscount> => {
   if (!discounts.length) return rows;
   const byLoan = new Map(discounts.map((d) => [d.loan_id, d]));
   return rows.map((row) => {
      const d = row.id ? byLoan.get(row.id) : undefined;
      return d ? { ...row, fee_discount_amount: d.amount, fee_discount_state: d.state } : row;
   });
};

/** The signed-in person's loan discounts ([] signed out or on any error). Start it alongside the loans select. */
export const fetchMyLoanFeeDiscounts = async (supabase: AnyClient): Promise<DiscountRow[]> => {
   try {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth?.session) return [];
      const { data, error } = await supabase.rpc('my_loan_fee_discounts' as never);
      return error || !Array.isArray(data) ? [] : (data as DiscountRow[]);
   } catch {
      return [];
   }
};

export const withMyFeeDiscounts = async <T extends { id?: string | null }>(
   supabase: AnyClient,
   rows: T[],
   discounts?: Promise<DiscountRow[]>
): Promise<Array<T & WithFeeDiscount>> => {
   if (!rows.length) return rows;
   return mergeFeeDiscounts(rows, await (discounts ?? fetchMyLoanFeeDiscounts(supabase)));
};
