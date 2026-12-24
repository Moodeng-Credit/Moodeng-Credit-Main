import { CalendarDays } from 'lucide-react';

import { DEAL_COPY, type DealLang, FIRST_LOAN, pesos, usd } from '@/app/screen/deal/dealCopy';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// The first loan card, right before the agreement and the income questions. People ask "how much is the loan?":
// this answers in two seconds. $15 is the first thing seen; "usually" is in the heading because it is not a promise.
// One button. Nothing about how a limit grows. The picture sits beside the words, never over them.

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7]';
const PESO = 'text-[14px] font-semibold leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]';

export default function FirstLoanCard({
   rate,
   lang,
   onNext,
   onBack
}: {
   /** Pesos for one dollar; null = show no pesos. */
   rate: number | null;
   lang: DealLang;
   onNext: () => void;
   onBack?: () => void;
}) {
   const copy = DEAL_COPY[lang].card;
   const amountPesos = pesos(FIRST_LOAN.amount, rate);
   const totalPesos = pesos(FIRST_LOAN.total, rate);
   return (
      <section
         className="flex flex-col gap-3 rounded-[20px] bg-white px-5 pb-3 pt-5 dark:bg-dv2-card"
         data-i18n-skip
         data-testid="first-loan-card"
         lang={lang}
      >
         <div className="flex items-center gap-2 rounded-[20px] bg-gradient-to-b from-[#f3ecff] to-[#faf7ff] py-3 pl-2 pr-3 dark:from-[#241a38] dark:to-[#1b1429]">
            <img
               alt=""
               aria-hidden="true"
               className="h-[120px] w-[84px] shrink-0 select-none object-contain drop-shadow-[0_6px_10px_rgba(89,77,101,0.18)] dark:drop-shadow-none [@media(max-height:600px)]:h-[96px] [@media(max-height:600px)]:w-[68px] [@media(max-width:340px)]:h-[96px] [@media(max-width:340px)]:w-[68px]"
               decoding="async"
               draggable={false}
               src="/intake-interview/h-income.webp"
            />
            <h1 className="flex min-w-0 flex-1 flex-col">
               <span className="text-[17px] font-extrabold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.usually}</span>
               <span className="mt-1 text-[68px] font-black leading-[68px] tracking-[-0.04em] text-[#9a5b00] dark:text-[#f3cd85] [@media(max-width:340px)]:text-[60px] [@media(max-width:340px)]:leading-[60px]">
                  {usd(FIRST_LOAN.amount)}
               </span>
               {amountPesos ? <span className={PESO}>{amountPesos}</span> : null}
            </h1>
         </div>
         <dl className="flex flex-col px-1">
            <div className="flex items-baseline justify-between gap-3 border-b border-dashed border-[#e2dcee] py-2.5 dark:border-[#3a2d4f]">
               <dt className="text-[16px] leading-[22px] text-[#594d65] dark:text-[#d9cfe8]">{copy.fee}</dt>
               <dd className="text-[18px] font-bold leading-[22px] text-[#3b2f4a] dark:text-[#f5f0ff]">+ {usd(FIRST_LOAN.fee)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
               <dt className="text-[18px] font-extrabold leading-[22px] text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.payBack}</dt>
               <dd className="flex flex-col items-end">
                  <span className="text-[28px] font-black leading-[30px] tracking-[-0.02em] text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {usd(FIRST_LOAN.total)}
                  </span>
                  {totalPesos ? <span className={PESO}>{totalPesos}</span> : null}
               </dd>
            </div>
         </dl>
         <p className="flex items-center gap-2.5 rounded-[14px] bg-[#f3ecff] px-3 py-2.5 text-[15px] font-semibold leading-[20px] text-[#594d65] dark:bg-[#2a1740] dark:text-[#d9cfe8]">
            <CalendarDays aria-hidden="true" className="size-5 shrink-0 text-[#6b55f7] dark:text-[#b4a6ff]" />
            <span className="min-w-0">{copy.day}</span>
         </p>
         <div className="flex flex-col">
            <PrimaryButton className={FOCUS} data-testid="first-loan-next" onClick={onNext}>
               {copy.next}
            </PrimaryButton>
            {onBack ? (
               <GhostButton className={`mt-1 ${FOCUS}`} data-testid="first-loan-back" onClick={onBack}>
                  {copy.back}
               </GhostButton>
            ) : null}
         </div>
      </section>
   );
}
