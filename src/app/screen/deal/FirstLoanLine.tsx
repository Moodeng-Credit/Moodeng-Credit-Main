import { FIRST_LOAN, pesos, usd } from '@/app/screen/deal/dealCopy';
import type { LoanLineView } from '@/lib/firstLoanLine';

// One calm line, the same on Connect Messenger and the first record screen: "First loans are usually $15", "You pay back
// $16.50". Read in two seconds. "Usually" because it is not a promise. Gold only on the amount.
// The words are whole text nodes for the page translator; the numbers sit in their own nodes and are left alone.
// view "hold" keeps the room without showing anything, so an answer that comes late moves nothing.

const LABEL = 'text-[13px] font-semibold leading-[17px] text-[#594d65] dark:text-[#d9cfe8]';
const SMALL = 'text-[12px] font-semibold leading-[17px] text-[#594d65] dark:text-[#d9cfe8]';
// Never shown: about as wide as the widest pesos can be.
const WIDEST_PESOS = '≈ 0,000';

export default function FirstLoanLine({ view, rate, className = '' }: { view: LoanLineView; rate: number | null; className?: string }) {
   if (view === 'none') return null;
   const shown = view === 'show';
   const amountPesos = pesos(FIRST_LOAN.amount, rate);
   return (
      <div
         aria-hidden={shown ? undefined : true}
         className={`flex flex-col rounded-[14px] border border-[#e5ddf0] bg-white px-3 py-1.5 transition-opacity duration-300 motion-reduce:transition-none dark:border-[#3a2d4f] dark:bg-[#1b1429] ${
            shown ? 'opacity-100' : 'opacity-0'
         } ${className}`}
         data-testid="first-loan-line"
      >
         <p className={LABEL}>First loans are usually</p>
         <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="flex items-baseline gap-1.5 whitespace-nowrap">
               <span
                  className="text-[26px] font-black leading-[28px] tracking-[-0.02em] text-[#9a5b00] dark:text-[#f3cd85]"
                  data-i18n-skip
                  data-testid="first-loan-line-amount"
               >
                  {usd(FIRST_LOAN.amount)}
               </span>
               {/* The pesos slot is always the same width (held, shown, no rate), so the row wraps the same way
                   before and after the answer. The real pesos lie on top of a hidden widest one. */}
               <span className={`relative inline-block ${SMALL}`} data-i18n-skip data-testid="first-loan-line-slot">
                  <span aria-hidden="true" className="invisible">
                     {WIDEST_PESOS}
                  </span>
                  {shown && amountPesos ? (
                     <span className="absolute left-0 top-0" data-testid="first-loan-line-pesos">
                        {amountPesos}
                     </span>
                  ) : null}
               </span>
            </p>
            <p className="flex flex-wrap items-baseline gap-x-1.5">
               <span className={`whitespace-nowrap ${SMALL}`}>You pay back</span>
               <span
                  className="whitespace-nowrap text-[17px] font-extrabold leading-[28px] text-[#3b2f4a] dark:text-[#f5f0ff]"
                  data-i18n-skip
                  data-testid="first-loan-line-total"
               >
                  {usd(FIRST_LOAN.total)}
               </span>
            </p>
         </div>
      </div>
   );
}
