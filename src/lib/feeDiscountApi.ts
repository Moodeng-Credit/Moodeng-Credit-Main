import { type FeeDiscountQuote, quotedDiscount } from '@/lib/feeDiscount';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** What the borrower has (no chain read). Any error = nothing. */
export type MyFeeDiscount = {
   enabled: boolean;
   available: boolean;
   amount?: number | null;
   expires_at?: string | null;
   earned_loan_id?: string | null;
   earned_at?: string | null;
   earned_amount?: number | null;
   earned_expires_at?: string | null;
};

const NONE: MyFeeDiscount = { enabled: false, available: false };

export const fetchMyFeeDiscount = async (): Promise<MyFeeDiscount> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_fee_discount' as never);
      if (error || !data || typeof data !== 'object') return NONE;
      return data as MyFeeDiscount;
   } catch {
      return NONE;
   }
};

/**
 * Asks the server whether this request gets the discount. The server reads the reserve on Base and, on yes,
 * keeps the dollar for this borrower for 30 minutes. Any error = no discount (the normal fee is shown).
 */
export const fetchFeeDiscountQuote = async (args: { loanAmount: number; total: number; split: boolean }): Promise<FeeDiscountQuote> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('confirm-loan-payment', {
         body: { action: 'fee_discount_quote', ...args }
      });
      if (error || !data || typeof data !== 'object') return { ok: false, reason: 'error' };
      return data as FeeDiscountQuote;
   } catch {
      return { ok: false, reason: 'error' };
   }
};

// ── what the request form is showing right now ─────────────────────────────────────────────────────────
// FeeDiscountLine records the discount it is showing for the current amount; the submit handler checks it
// is still there before the request is sent, so the fee a borrower saw is the fee they get.
export const FEE_DISCOUNT_CHANGED_EVENT = 'moodeng:fee-discount-changed';
type QuoteArgs = { loanAmount: number; total: number; split: boolean };
const keyOf = (args: QuoteArgs) => `${args.loanAmount}|${args.total}|${args.split ? 1 : 0}`;
let shown: { key: string; discount: number } | null = null;

export const rememberShownFeeDiscount = (args: QuoteArgs, quote: FeeDiscountQuote | null) => {
   shown = { key: keyOf(args), discount: quotedDiscount(quote) };
};

export const forgetShownFeeDiscount = () => {
   shown = null;
};

/**
 * Right before a request is sent. 'none' = no discount was on screen (nothing is asked of the server);
 * 'ok' = it was shown and the server still holds it; 'gone' = it was shown but is no longer available:
 * stop, show the normal fee, let them send again.
 */
export const recheckFeeDiscountBeforeSubmit = async (args: QuoteArgs): Promise<'none' | 'ok' | 'gone'> => {
   if (!shown || shown.key !== keyOf(args) || shown.discount <= 0) return 'none';
   const fresh = await fetchFeeDiscountQuote(args);
   const stillThere = quotedDiscount(fresh) === shown.discount;
   shown = { key: keyOf(args), discount: quotedDiscount(fresh) };
   if (!stillThere && typeof window !== 'undefined') window.dispatchEvent(new Event(FEE_DISCOUNT_CHANGED_EVENT));
   return stillThere ? 'ok' : 'gone';
};
