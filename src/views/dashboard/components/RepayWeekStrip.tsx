import type { CSSProperties } from 'react';

import { useRepayDayWords } from '@/i18n/repayDayWords';
import { type NoDueDay, paydaysBetween } from '@/lib/paydayDates';
import '@/views/dashboard/components/repayDay.css';
import { COIN_IN_DAY, PaydayCoin, repayDayLook } from '@/views/dashboard/components/RepayDayMark';

/**
 * The row of days under the repayment date: a coin on payday, struck-out days nobody pays on, the due day in purple. So
 * they see the form go from payday to the due day, and what it went past. A picture of the sentence under it, so screen
 * readers skip it; a tap opens the calendar like the date above it does.
 */
export default function RepayWeekStrip({
   days,
   dueDay,
   paydays,
   noDays,
   bestDays,
   hops,
   onTap
}: {
   /** repayWeek(...), YYYY-MM-DD. */
   days: string[];
   dueDay: string;
   /** Day(s) of the month. */
   paydays: number[];
   noDays: NoDueDay[];
   bestDays: string[];
   /** The form has just moved the date by itself: days from payday to the due day, lit one by one. 0 = no movement. */
   hops: number;
   onTap: () => void;
}) {
   const words = useRepayDayWords();
   const coins = paydaysBetween(paydays, days[0], days[days.length - 1]);
   const dueAt = days.indexOf(dueDay);

   return (
      <div
         aria-hidden="true"
         className={`grid cursor-pointer gap-1 ${days.length === 8 ? 'grid-cols-8' : 'grid-cols-7'}`}
         data-i18n-skip
         data-testid="repay-week"
         onClick={onTap}
      >
         {days.map((day) => (
            <span className="text-center text-md-b3 leading-4 text-md-neutral-1200" key={day}>
               {words.weekday(day)}
            </span>
         ))}
         {days.map((day, at) => {
            const chosen = day === dueDay;
            const off = noDays.some((d) => d.day === day);
            const hop = hops ? at - (dueAt - hops) : -1;
            const passing = hop >= 0 && at < dueAt && !off;
            const number = Number(day.slice(8));
            const look = repayDayLook({ chosen: chosen && !hops, off, best: bestDays.includes(day) && !chosen }, 'text-md-neutral-1200');
            return (
               <span
                  className={`relative grid min-h-[40px] place-items-center rounded-md-xs text-md-b1 leading-none tabular-nums ${look}`}
                  data-day={day}
                  data-look={[chosen && 'chosen', off && 'off', coins.includes(day) && 'payday'].filter(Boolean).join(' ') || undefined}
                  key={day}
                  style={hop >= 0 ? ({ '--hop': hop } as CSSProperties) : undefined}
               >
                  {number}
                  {passing || (chosen && hops) ? (
                     <span
                        className={`absolute inset-0 grid place-items-center rounded-md-xs ${chosen ? 'repay-land' : 'repay-hop opacity-0'} ${repayDayLook({ chosen: true }, '')}`}
                     >
                        {number}
                     </span>
                  ) : null}
                  {coins.includes(day) ? <PaydayCoin className={COIN_IN_DAY} onChosen={chosen} /> : null}
               </span>
            );
         })}
      </div>
   );
}
