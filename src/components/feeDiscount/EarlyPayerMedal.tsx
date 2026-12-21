import { useEffect, useState } from 'react';

import Cards2Localized from '@/components/cards2/Cards2Localized';
import EarlyPayerCard from '@/components/cards2/EarlyPayerCard';
import { useCardsV2Enabled } from '@/components/cards2/flag';

import { shortDollars } from '@/lib/feeDiscount';
import { fetchMyFeeDiscount, type MyFeeDiscount } from '@/lib/feeDiscountApi';

// The medal is for the repayment that just happened: only a discount earned in the last few minutes.
const FRESH_MS = 10 * 60_000;

/** Whether the "You paid early!" medal should show: a discount was earned just now. Pure. */
export const earnedJustNow = (mine: MyFeeDiscount | null | undefined, now: number = Date.now()): number => {
   if (!mine?.enabled || !mine.earned_at) return 0;
   const at = Date.parse(mine.earned_at);
   if (!Number.isFinite(at) || now - at > FRESH_MS || now - at < -60_000) return 0;
   const amount = Number(mine.earned_amount ?? 0);
   return Number.isFinite(amount) && amount > 0 ? amount : 0;
};

/**
 * Was the coupon earned by one of their loans (the medal), or bought in Moodeng's Panaderya (pandesal contract
 * CHANGES 11: then `earned_loan_id` is not a loan; show the plain fee tag, no "You paid early!")? Without a loan
 * list, or without an id, it reads as before (the medal). Pure.
 */
export const earnedByLoan = (mine: MyFeeDiscount | null | undefined, loanIds?: readonly string[] | null): boolean => {
   if (!loanIds || !mine?.earned_loan_id) return true;
   return loanIds.includes(mine.earned_loan_id);
};

/**
 * The Early Payer medal (card C1), shown on the "You're paid" screen after a loan was repaid in full before
 * its due date: "You paid early!" / "−$1 on your next fee" / "Use it within 60 days."
 * Renders nothing when no discount was just earned (always the case while the switch is off).
 * English text is translated in place by LocalizationDomBridge (src/i18n/coverage/filH.ts).
 */
export function EarlyPayerMedal({
   isPreview = false,
   className = '',
   loanIds = null
}: {
   isPreview?: boolean;
   className?: string;
   /** The borrower's loan ids: a coupon whose earned_loan_id is not one of them came from the bakery. */
   loanIds?: readonly string[] | null;
}) {
   const cardsV2 = useCardsV2Enabled();
   const [mine, setMine] = useState<MyFeeDiscount | null>(null);
   useEffect(() => {
      if (isPreview) return;
      let cancelled = false;
      void fetchMyFeeDiscount().then((answer) => {
         if (!cancelled) setMine(answer);
      });
      return () => {
         cancelled = true;
      };
   }, [isPreview]);
   const amount = earnedJustNow(mine);
   if (amount <= 0) return null;
   if (!earnedByLoan(mine, loanIds)) {
      // A bakery coupon: the plain fee tag, no medal.
      return (
         <div
            className={`flex w-full items-center gap-3 rounded-[18px] border border-[#f0d58a] bg-[#fff6dc] px-4 py-3 text-left dark:border-[#5c4a16] dark:bg-[#3a2e10] ${className}`}
            data-testid="fee-coupon-tag"
         >
            <img src="/pandesal/tag.webp" alt="" aria-hidden="true" className="h-[44px] w-auto shrink-0 select-none" draggable={false} />
            <div className="flex flex-col gap-0.5">
               <span className="text-[16px] font-extrabold leading-[20px] text-[#6b4a00] dark:text-[#ffe27a]">
                  −{shortDollars(amount)} on your next fee
               </span>
               <span className="text-[13px] leading-[18px] text-[#7a6a4f] dark:text-[#bfb29a]">Use it within 60 days.</span>
            </div>
         </div>
      );
   }
   // cards v2 hook (switch cards_v2): the same earned amount, drawn as card C1. Off = the medal below. (After the
   // bakery coupon above: a coupon is never shown as an Early Payer medal, in either look.)
   if (cardsV2)
      return <Cards2Localized render={(copy) => <EarlyPayerCard amount={amount} copy={copy} className={className} />} />;
   return (
      <div
         className={`flex w-full items-center gap-3 rounded-[18px] border border-[#f0d58a] bg-[#fff6dc] px-4 py-3 text-left dark:border-[#5c4a16] dark:bg-[#3a2e10] ${className}`}
         data-testid="early-payer-medal"
      >
         <img src="/fee-discount/medal.png" alt="" aria-hidden="true" className="h-[72px] w-auto shrink-0 select-none" draggable={false} />
         <div className="flex flex-col gap-0.5">
            <span className="text-[18px] font-extrabold leading-[22px] text-[#2b2116] dark:text-[#f5efe3]">You paid early!</span>
            <span className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#8a6a1c] dark:text-[#ffe27a]">Early Payer medal</span>
            <span className="text-[16px] font-extrabold leading-[20px] text-[#6b4a00] dark:text-[#ffe27a]">
               −{shortDollars(amount)} on your next fee
            </span>
            <span className="text-[13px] leading-[18px] text-[#7a6a4f] dark:text-[#bfb29a]">Use it within 60 days.</span>
         </div>
      </div>
   );
}

export default EarlyPayerMedal;
