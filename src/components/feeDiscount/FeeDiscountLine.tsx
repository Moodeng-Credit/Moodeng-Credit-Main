import { useEffect, useState } from 'react';

import Cards2Localized from '@/components/cards2/Cards2Localized';
import { useCardsV2Enabled } from '@/components/cards2/flag';
import FeeLineCard from '@/components/cards2/FeeLineCard';
import { discountedFee, type FeeDiscountQuote, quotedDiscount, shortDollars } from '@/lib/feeDiscount';
import {
   FEE_DISCOUNT_CHANGED_EVENT,
   fetchFeeDiscountQuote,
   fetchMyFeeDiscount,
   forgetShownFeeDiscount,
   rememberShownFeeDiscount
} from '@/lib/feeDiscountApi';

/**
 * Does this request get the fee discount? Returns the discount in dollars (0 = no).
 * It is only a yes when the server said so: the borrower holds one (earned by paying early), nothing is
 * overdue, and the reserve can cover it right now (the server then keeps that dollar for 30 minutes).
 *
 * Off / nobody eligible: one small read (my_fee_discount) when the form opens, then nothing.
 */
export function useFeeDiscountForRequest(amount: number, total: number, split: boolean, active: boolean): number {
   // Plain state, no react-query: the request form also renders where there is no QueryClientProvider.
   const [available, setAvailable] = useState(false);
   useEffect(() => {
      if (!active) return;
      let cancelled = false;
      void fetchMyFeeDiscount().then((mine) => {
         if (!cancelled) setAvailable(mine.available === true);
      });
      return () => {
         cancelled = true;
      };
   }, [active]);

   const [quote, setQuote] = useState<{ key: string; quote: FeeDiscountQuote } | null>(null);
   const [refresh, setRefresh] = useState(0);
   const key = `${amount}|${total}|${split ? 1 : 0}`;
   const canAsk = active && available && !split && amount > 0 && total > amount;
   useEffect(() => {
      if (!canAsk) return;
      let cancelled = false;
      // Wait for the amount to settle before asking: each ask re-reads the reserve on Base.
      const timer = window.setTimeout(() => {
         void fetchFeeDiscountQuote({ loanAmount: amount, total, split }).then((answer) => {
            if (!cancelled) setQuote({ key, quote: answer });
         });
      }, 600);
      return () => {
         cancelled = true;
         window.clearTimeout(timer);
      };
   }, [canAsk, key, amount, total, split, refresh]);

   const current = canAsk && quote?.key === key ? quote.quote : null;
   const discount = current ? discountedFee(amount, total, quotedDiscount(current)).off : 0;

   // The submit handler checks the discount on screen is still there (recheckFeeDiscountBeforeSubmit)...
   useEffect(() => {
      if (current) rememberShownFeeDiscount({ loanAmount: amount, total, split }, current);
      else forgetShownFeeDiscount();
   }, [current, amount, total, split]);
   // ...and when it says the discount is gone, the line must go too: ask again.
   useEffect(() => {
      const onChanged = () => {
         setQuote(null);
         setRefresh((n) => n + 1);
      };
      window.addEventListener(FEE_DISCOUNT_CHANGED_EVENT, onChanged);
      return () => {
         window.removeEventListener(FEE_DISCOUNT_CHANGED_EVENT, onChanged);
         forgetShownFeeDiscount();
      };
   }, []);

   return discount;
}

/**
 * The fee line on the loan request (card F1, "Check your loan"): the fee struck from $2 to $1 with the
 * "−$1 for paying early" tag. Renders nothing without a discount.
 * English text is translated in place by LocalizationDomBridge (src/i18n/coverage/filH.ts).
 */
export function FeeDiscountLine({ amount, total, discount }: { amount: number; total: number; discount: number }) {
   const cardsV2 = useCardsV2Enabled();
   const line = discountedFee(amount, total, discount);
   if (line.off <= 0) return null;
   // cards v2 hook (switch cards_v2): the same numbers, drawn as card F1's fee line. Off = the line below.
   if (cardsV2) {
      return (
         <Cards2Localized
            render={(copy) => <FeeLineCard fee={line.fee} feeToPay={line.feeToPay} off={line.off} copy={copy} format={shortDollars} />}
         />
      );
   }

   return (
      <div
         className="mt-1 flex flex-col gap-1 rounded-[14px] border border-[#cfe9cf] bg-[#f3fbf3] px-3 py-2 dark:border-[#2d4a31] dark:bg-[#16241a]"
         data-testid="fee-discount-line"
      >
         <div className="flex items-center gap-2">
            <img src="/fee-discount/angel-bow.webp" alt="" aria-hidden="true" className="h-10 w-10 shrink-0 select-none object-contain" draggable={false} />
            <span className="text-md-b2 font-[590] text-md-heading">Fee</span>
            <span className="flex items-baseline gap-1.5">
               <s className="text-[14px] font-extrabold text-[#b34a3a] decoration-2">{shortDollars(line.fee)}</s>
               <b className="text-[20px] font-extrabold leading-none text-[#2f7a3a] dark:text-[#7fd68b]" data-testid="fee-discount-new-fee">
                  {shortDollars(line.feeToPay)}
               </b>
            </span>
            <span className="ml-auto -rotate-2 rounded-[8px] bg-[#ffe27a] px-2 py-0.5 text-[12px] font-extrabold leading-[16px] text-[#5a3d00]">
               −{shortDollars(line.off)} for paying early
            </span>
         </div>
         <p className="text-md-b3 font-normal leading-[18px] text-md-neutral-1200">Your discount is used on this loan.</p>
      </div>
   );
}

export default FeeDiscountLine;
