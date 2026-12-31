import { calendarOf, runsOf } from '@/lib/historyDays';
import type { PapersLanguage } from '@/lib/papersStep';
import type { DayRange } from '@/lib/twoMonths';

const MONTHS: Record<PapersLanguage, string[]> = {
   en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
   // FIL: native check
   fil: ['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre']
};
const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** The days we need as a calendar: a day that is in is one green band with its neighbours, a missing one stays open. */
export function HistoryCalendar({
   window: w,
   inHand,
   missing,
   language
}: {
   window: DayRange;
   inHand: readonly DayRange[];
   missing: readonly DayRange[];
   language: PapersLanguage;
}) {
   return (
      <div aria-hidden="true" className="select-none" data-testid="history-calendar">
         <div className="grid grid-cols-7 text-center text-[12px] font-semibold leading-[18px] text-[#70617f] dark:text-[#b9abcc]">
            {WEEK.map((d, i) => (
               <span key={i}>{d}</span>
            ))}
         </div>
         {calendarOf(w, inHand, missing).map(({ month, weeks }) => (
            <div key={month}>
               <p className="mb-1 mt-2 text-[14px] font-bold leading-[18px] text-[#3b2f4a] dark:text-[#f5f0ff]">
                  {MONTHS[language][Number(month.slice(5)) - 1]} {month.slice(0, 4)}
               </p>
               {weeks.map((week, n) => (
                  <div className="mb-[3px] grid grid-cols-7" key={n}>
                     {/* One band per run of days, under the numbers: no seams between neighbours. */}
                     {runsOf(week).map((r) => (
                        <span
                           className={`row-start-1 h-[26px] rounded-[8px] transition-colors duration-300 ease-out motion-reduce:transition-none ${
                              r.state === 'in'
                                 ? 'bg-[#d9f3df] dark:bg-[#1c3d28]'
                                 : 'border-2 border-dashed border-[#6b55f7] bg-[#f7f5ff] dark:border-[#8d7cff] dark:bg-[#211a35]'
                           }`}
                           key={`${r.state}${r.at}`}
                           style={{ gridColumn: `${r.at + 1} / span ${r.n}` }}
                        />
                     ))}
                     {week.map((cell, i) =>
                        cell ? (
                           <span
                              className={`row-start-1 grid h-[26px] place-items-center text-[14px] tabular-nums ${
                                 cell.state === 'in'
                                    ? 'font-semibold text-[#1f6a33] dark:text-[#8fe5ab]'
                                    : cell.state === 'open'
                                      ? 'font-bold text-[#4b36d6] dark:text-[#c3b8ff]'
                                      : 'text-[#70617f] dark:text-[#b9abcc]'
                              }`}
                              key={cell.day}
                              style={{ gridColumn: i + 1 }}
                           >
                              {Number(cell.day.slice(8))}
                           </span>
                        ) : null
                     )}
                  </div>
               ))}
            </div>
         ))}
      </div>
   );
}
