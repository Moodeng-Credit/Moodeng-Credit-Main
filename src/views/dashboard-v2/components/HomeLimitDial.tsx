import { type ReactNode, useId, useState } from 'react';

import { Check } from 'lucide-react';

import LimitDial from '@/components/limitDial/LimitDial';
import { dialFraction, dialUsd, movingUsd } from '@/components/limitDial/limitDialMath';
import { useDialMove } from '@/components/limitDial/useDialMove';

import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import type { HomeCopy } from '@/views/dashboard-v2/homeCopy';
import type { DashboardV2Model } from '@/views/dashboard-v2/types';

const PURPLE_BUTTON =
   'flex h-[52px] w-full items-center justify-center rounded-full bg-gradient-to-br from-[#6b55f7] to-[#4f36ef] text-[17px] font-bold text-white transition-transform duration-150 active:scale-[0.98]';
const MUTED = 'text-[#70617f] dark:text-[#a99cb8]';

/**
 * "How much can I borrow" (design "credit line dial", 2026-12-22): one line, one number. It drains as they borrow, and it
 * ends at the limit they have today. Late: small, grey and "On hold". Not verified: dotted, "No limit yet".
 */
export default function HomeLimitDial({
   model,
   copy,
   onVerify,
   onRequest,
   nothingToPay,
   pesos = null
}: {
   model: Pick<DashboardV2Model, 'isVerified' | 'creditLimit' | 'creditInUse' | 'dues'>;
   copy: HomeCopy;
   /** Null = another card on the screen already has the button for their next step. */
   onVerify: (() => void) | null;
   /** Opens the loan form. Null = a request would not be taken right now: no button. */
   onRequest: (() => void) | null;
   /** Their loans are loaded and none is out. */
   nothingToPay: boolean;
   /** Dollars as pesos ("₱534"), where the borrower is likely in the Philippines. */
   pesos?: ((usd: number) => string) | null;
}) {
   const [isTipOpen, setIsTipOpen] = useState(false);
   const tipId = useId();
   const available = Math.round(Math.max(model.creditLimit - model.creditInUse, 0) * 100) / 100;
   const shown = useDialMove({ available, limit: model.creditLimit });

   if (!model.isVerified) {
      return (
         <div className="flex flex-col items-center" data-tour-target="dashboard-credit-level">
            <LimitDial fraction={0} tone="none">
               <DesignImage src={DASHBOARD_V2_ASSETS.lock} className="mb-1 h-[26px] w-[26px] object-contain opacity-75" />
               <span className="text-[22px] font-bold leading-7 text-[#040033] dark:text-[#f3eefc]">{copy.noLimitYet}</span>
            </LimitDial>
            {onVerify ? (
               <button type="button" onClick={onVerify} className={`mt-7 ${PURPLE_BUTTON}`}>
                  {copy.getVerified}
               </button>
            ) : null}
         </div>
      );
   }

   const onHold = model.dues.some((due) => due.isOverdue);
   const ends = (
      <p
         className={`mt-[3px] flex w-full justify-between text-[13px] font-medium leading-[18px] tabular-nums ${MUTED} ${onHold ? 'max-w-[220px]' : 'max-w-[280px]'}`}
         aria-hidden="true"
      >
         <span>$0</span>
         <span>
            {copy.limit}{' '}
            <span className="font-semibold text-[#4d4359] dark:text-[#c9bfd6]">
               {movingUsd(shown.limit, shown.from.limit, model.creditLimit)}
            </span>
         </span>
      </p>
   );

   if (onHold) {
      return (
         <div className="flex flex-col items-center pb-1.5" data-tour-target="dashboard-credit-level">
            <LimitDial
               size="small"
               tone="hold"
               fraction={dialFraction(shown.available, shown.limit)}
               meter={{ label: copy.available, max: model.creditLimit, now: 0, text: copy.meterHold }}
            >
               <span className={`text-[14px] font-medium leading-[18px] ${MUTED}`} aria-hidden="true">
                  {copy.available}
               </span>
               <span className="text-[22px] font-bold leading-7 text-[#040033] dark:text-[#f3eefc]" aria-hidden="true">
                  {copy.onHold}
               </span>
            </LimitDial>
            {ends}
            <p className={`mt-1.5 text-center text-[14px] leading-[18px] ${MUTED}`}>{copy.payToBorrowAgain}</p>
         </div>
      );
   }

   let state: ReactNode = null;
   if (nothingToPay) {
      state = (
         <>
            <p className="mt-2.5 flex items-center gap-1.5 text-[14px] font-medium leading-[18px] text-[#0d7a3c] dark:text-[#7fd693]">
               <Check className="h-[15px] w-[15px]" strokeWidth={2.6} aria-hidden="true" />
               {copy.nothingToPay}
            </p>
            {onRequest ? (
               <button type="button" onClick={onRequest} className={`mt-2 ${PURPLE_BUTTON}`} data-testid="home-request-loan">
                  {copy.requestLoan}
               </button>
            ) : null}
         </>
      );
   }

   return (
      <div className="flex flex-col items-center">
         <div className="relative flex w-full flex-col items-center" data-tour-target="dashboard-credit-level">
            <LimitDial
               fraction={dialFraction(shown.available, shown.limit)}
               meter={{
                  label: copy.available,
                  max: model.creditLimit,
                  now: available,
                  text: copy.meter(dialUsd(available), dialUsd(model.creditLimit))
               }}
            >
               <span className={`flex items-center gap-1 text-[14px] font-medium leading-[18px] ${MUTED}`}>
                  <span aria-hidden="true">{copy.available}</span>
                  {/* 15px to look at, 44px to tap (PostHog: rage-taps on the old 14px one). */}
                  <button
                     type="button"
                     onClick={() => setIsTipOpen((isOpen) => !isOpen)}
                     className="relative flex h-[15px] w-[15px] touch-manipulation items-center justify-center rounded-full border-[1.5px] border-[#4f36ef] text-[10px] font-bold leading-none text-[#4f36ef] before:absolute before:-inset-4 before:content-[''] dark:border-[#b3a6ff] dark:text-[#b3a6ff]"
                     aria-label={copy.aboutLimit}
                     aria-expanded={isTipOpen}
                     aria-controls={isTipOpen ? tipId : undefined}
                  >
                     i
                  </button>
               </span>
               <span
                  className="text-[40px] font-bold leading-[44px] tracking-[-0.04em] text-[#040033] tabular-nums dark:text-[#f3eefc]"
                  aria-hidden="true"
                  data-testid="home-available"
               >
                  {movingUsd(shown.available, shown.from.available, available)}
               </span>
               {pesos ? <span className={`text-[14px] font-medium leading-[18px] ${MUTED}`}>≈ {pesos(shown.available)}</span> : null}
            </LimitDial>
            {isTipOpen ? (
               <div id={tipId} role="tooltip" className="absolute left-1/2 top-[calc(100%-4px)] z-10 w-[232px] -translate-x-1/2">
                  <span className="mx-auto block h-0 w-0 border-x-[7px] border-b-[8px] border-x-transparent border-b-[#34268e]" />
                  <p className="rounded-[12px] bg-[#34268e] px-3 py-2 text-center text-[14px] font-medium leading-[18px] text-white">
                     Pay back a full-limit loan in its best days and your limit will probably go up.
                  </p>
               </div>
            ) : null}
         </div>
         {ends}
         {state}
      </div>
   );
}
