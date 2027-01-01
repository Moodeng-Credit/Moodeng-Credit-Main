import { useRepayDayWords } from '@/i18n/repayDayWords';
import { paydayBefore } from '@/lib/paydayDates';

/**
 * "Right after payday is safer": shown when the repayment day they picked is not right after a payday (George,
 * 2026-12-13). One tap uses the suggested day; any other day is still fine. Shared by the request form and the edit
 * sheet, so both say the same (2026-12-27: a borrower moved a request from the day after payday to payday itself,
 * and the edit sheet said nothing).
 */
export default function PaydayDateAdvice({
   paydays,
   picked,
   suggestion,
   onUse
}: {
   paydays: number[];
   /** The day they picked, YYYY-MM-DD. */
   picked: string;
   /** paydayDueSuggestion(...), YYYY-MM-DD. */
   suggestion: string;
   onUse: (day: string) => void;
}) {
   const words = useRepayDayWords();

   return (
      <div
         className="flex flex-col items-start gap-md-1 rounded-md-input bg-md-primary-100 p-md-2"
         data-i18n-skip
         data-testid="payday-date-advice"
      >
         <p className="text-pretty text-md-b2 font-[590] text-md-heading">{words.salary(paydayBefore(suggestion, paydays), picked)}</p>
         <button
            className="min-h-[40px] rounded-full border border-md-primary-1200 bg-md-neutral-100 px-md-3 py-md-1 text-md-b2 font-semibold text-md-primary-1200 transition duration-150 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900"
            data-testid="payday-date-use"
            onClick={() => onUse(suggestion)}
            type="button"
         >
            {words.use(suggestion)}
         </button>
      </div>
   );
}
