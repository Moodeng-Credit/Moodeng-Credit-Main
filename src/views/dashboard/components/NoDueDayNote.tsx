import type { NoDueDay } from '@/lib/paydayDates';
import { formatMilestoneDay } from '@/lib/repaymentSchedule';

const DAY_MS = 86400000;

/** What the calendar says under the days that can't be picked. */
export const noDueDaysLine = (noDays: NoDueDay[]): string => {
   const holiday = noDays.some((d) => d.why === 'holiday');
   const birthday = noDays.some((d) => d.why === 'birthday');
   if (holiday && birthday) return "Holidays and your birthday can't be picked";
   return birthday ? "Your birthday can't be picked" : "Holidays can't be picked";
};

/**
 * The edit sheet's date field is the phone's own, so it can't grey out a day: when they pick a holiday or their
 * birthday, this says so and offers the nearest free day (George, 2026-12-31).
 */
export default function NoDueDayNote({
   why,
   suggestion,
   todayDay,
   onUse
}: {
   why: NoDueDay['why'];
   /** freeDueDay(...), YYYY-MM-DD. */
   suggestion: string;
   todayDay: string;
   onUse: (day: string) => void;
}) {
   const days = Math.round((Date.parse(`${suggestion}T00:00:00Z`) - Date.parse(`${todayDay}T00:00:00Z`)) / DAY_MS);

   return (
      <div
         className="flex flex-col gap-md-1 rounded-md-input border border-md-yellow-700 bg-md-yellow-100 p-md-2"
         data-testid="no-due-day-note"
         role="status"
      >
         <p className="text-md-b2 font-semibold text-md-heading">
            {why === 'birthday' ? 'That day is your birthday.' : 'That day is a holiday.'}
         </p>
         <p className="text-md-b3 font-normal leading-[18px] text-md-neutral-1200">Enjoy it, and repay on another day.</p>
         <button
            className="self-start rounded-full border border-md-primary-1200 bg-md-neutral-100 px-md-3 py-md-1 text-md-b2 font-semibold text-md-primary-1200 transition duration-150 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900"
            data-testid="no-due-day-use"
            onClick={() => onUse(suggestion)}
            type="button"
         >
            {`Use ${formatMilestoneDay(suggestion)} · ${days} days`}
         </button>
      </div>
   );
}
