import { paydayLabel } from '@/lib/paydayDates';
import { formatMilestoneDay } from '@/lib/repaymentSchedule';

const DAY_MS = 86400000;

/**
 * "We recommend paying the day after": shown when the repayment day they picked is not a payday + 1 (George,
 * 2026-12-13). One tap uses the suggested day; any other day is still fine. Shared by the request form and the edit
 * sheet, so both say the same (2026-12-27: a borrower moved a request from the day after payday to payday itself,
 * and the edit sheet said nothing).
 */
export default function PaydayDateAdvice({
   paydays,
   suggestion,
   todayDay,
   onUse
}: {
   paydays: number[];
   /** paydayDueSuggestion(...), YYYY-MM-DD. */
   suggestion: string;
   todayDay: string;
   onUse: (day: string) => void;
}) {
   const label = paydayLabel(paydays);
   const days = Math.round((Date.parse(`${suggestion}T00:00:00Z`) - Date.parse(`${todayDay}T00:00:00Z`)) / DAY_MS);

   return (
      <div
         className="flex flex-col gap-md-1 rounded-md-input border border-md-yellow-700 bg-md-yellow-100 p-md-2"
         data-testid="payday-date-advice"
         role="status"
      >
         <p className="text-md-b2 font-semibold text-md-heading">
            {label ? `Your payday${paydays.length > 1 ? 's are' : ' is'} the ${label[0].toLowerCase()}${label.slice(1)}.` : ''}
         </p>
         <p className="text-md-b3 font-normal leading-[18px] text-md-neutral-1200">
            We recommend paying the day after, when your salary is in.
         </p>
         <button
            className="self-start rounded-full border border-md-primary-1200 bg-md-neutral-100 px-md-3 py-md-1 text-md-b2 font-semibold text-md-primary-1200 transition duration-150 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900"
            data-testid="payday-date-use"
            onClick={() => onUse(suggestion)}
            type="button"
         >
            {`Use ${formatMilestoneDay(suggestion)} · ${days} days`}
         </button>
      </div>
   );
}
