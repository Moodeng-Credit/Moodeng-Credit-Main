// Fee discount: since migration 20261201140000_fee_discount_private_columns.sql a loan's discount lives in
// public.loan_fee_discounts (team only), not on public.loans, so a loans select no longer carries it. Readers that
// pass loan rows to feeDiscountAmount.ts merge it back with these, under the old names (fee_discount_amount /
// fee_discount_state), so the helpers there work unchanged. Service role only (the table has no other grant).
//
// Fail-soft: if the table can't be read (not migrated yet, a network error), the rows come back as they were, with
// no discount on them: the same as the switch off. Rows without a discount row are returned untouched.

// deno-lint-ignore no-explicit-any
type Svc = any;

export type FeeDiscountFields = { fee_discount_amount?: number | string | null; fee_discount_state?: string | null };
type DiscountRow = { loan_id: string; amount: number | string | null; state: string | null };

const CHUNK = 150;

/** The discount rows for these loan ids (empty on any error). */
export async function loadFeeDiscounts(svc: Svc, loanIds: ReadonlyArray<unknown>): Promise<Map<string, DiscountRow>> {
   const ids = [...new Set(loanIds.filter((id): id is string => typeof id === 'string' && id.length > 0))];
   const out = new Map<string, DiscountRow>();
   if (!ids.length || !svc?.from) return out;
   try {
      for (let i = 0; i < ids.length; i += CHUNK) {
         const { data, error } = await svc
            .from('loan_fee_discounts')
            .select('loan_id, amount, state')
            .in('loan_id', ids.slice(i, i + CHUNK));
         if (error) {
            console.warn('feeDiscountRows: could not read loan_fee_discounts', error.message ?? error);
            return new Map();
         }
         for (const row of (data ?? []) as DiscountRow[]) out.set(row.loan_id, row);
      }
   } catch (err) {
      console.warn('feeDiscountRows: could not read loan_fee_discounts', err instanceof Error ? err.message : err);
      return new Map();
   }
   return out;
}

/** The rows with their discount merged on (by `key`, default the loan's `id`). Same objects when none has one. */
export async function withFeeDiscounts<T extends object>(
   svc: Svc,
   rows: ReadonlyArray<T> | null | undefined,
   key = 'id'
): Promise<Array<T & FeeDiscountFields>> {
   const list: Array<T & FeeDiscountFields> = [...(rows ?? [])];
   if (!list.length) return list;
   const found = await loadFeeDiscounts(
      svc,
      list.map((r) => (r as Record<string, unknown>)[key])
   );
   if (!found.size) return list;
   return list.map((r) => {
      const d = found.get(String((r as Record<string, unknown>)[key]));
      return d ? { ...r, fee_discount_amount: d.amount, fee_discount_state: d.state } : r;
   });
}

/** One row (or nothing) with its discount merged on. */
export async function withFeeDiscount<T extends object>(
   svc: Svc,
   row: T | null | undefined,
   key = 'id'
): Promise<(T & FeeDiscountFields) | null> {
   if (!row) return null;
   return (await withFeeDiscounts(svc, [row], key))[0] ?? row;
}
