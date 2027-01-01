import { DEAL_COPY, type DealLang, FIRST_LOAN, pesos, usd } from '@/app/screen/deal/dealCopy';

// What the first loan costs, under the title of the agreement: what she gets, the fee, what she pays back, and when. Until
// 2027-01-02 a card of its own before the agreement, which then said the same amounts again. Read like a price tag: the
// amounts end on one line. "Usually" because it is not a promise. Nothing about how a limit grows.

const BIG = 'text-[30px] font-black leading-[34px] tracking-[-0.03em]';
const INK = 'text-[#2a1d3a] dark:text-white';
// Large text on a small phone: the amount goes under its words, still at the right edge.
const ROW = 'flex flex-wrap items-baseline justify-between gap-x-2.5';
const WORDS = 'min-w-min flex-1 basis-[96px]';

function Amount({ dollars, rate, className }: { dollars: number; rate: number | null; className: string }) {
   const inPesos = pesos(dollars, rate);
   return (
      <dd className="ml-auto flex shrink-0 items-baseline justify-end gap-x-1.5 whitespace-nowrap tabular-nums">
         {inPesos ? <span className="text-[13px] font-semibold leading-[18px] text-[#65566f] dark:text-[#c3b6d4]">{inPesos}</span> : null}
         <span className={`${BIG} ${className}`}>{usd(dollars)}</span>
      </dd>
   );
}

export default function FirstLoanPrice({
   rate,
   lang
}: {
   /** Pesos for one dollar; null = show no pesos. */
   rate: number | null;
   lang: DealLang;
}) {
   const copy = DEAL_COPY[lang].card;
   return (
      <div className="bg-[#f3ecff] px-5 pb-2.5 pt-2 dark:bg-[#2b1d45]" data-testid="first-loan-price">
         <dl>
            <div className={ROW}>
               <dt className={`${WORDS} text-balance text-[15px] font-bold leading-[19px] ${INK}`}>{copy.usually}</dt>
               <Amount className="text-[#9a5b00] dark:text-[#f3cd85]" dollars={FIRST_LOAN.amount} rate={rate} />
            </div>
            <div className={`${ROW} pb-1.5`}>
               <dt className={`${WORDS} text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]`}>{copy.fee}</dt>
               <dd className={`ml-auto shrink-0 whitespace-nowrap text-[18px] font-bold leading-[22px] tabular-nums ${INK}`}>+ {usd(FIRST_LOAN.fee)}</dd>
            </div>
            <div className={`${ROW} border-t-2 border-[#2a1d3a] pt-1 dark:border-[#d9cfe8]`}>
               <dt className={`${WORDS} text-balance text-[17px] font-extrabold leading-[21px] ${INK}`}>{copy.payBack}</dt>
               <Amount className={INK} dollars={FIRST_LOAN.total} rate={rate} />
            </div>
         </dl>
         <p className="mt-0.5 text-pretty text-[15px] font-semibold leading-[20px] text-[#4a3d59] dark:text-[#ddd3ea]">{copy.day}</p>
      </div>
   );
}
