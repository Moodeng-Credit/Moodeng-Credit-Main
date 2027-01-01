import { calendarOf, runsOf } from '@/lib/historyDays';
import type { OtherLanguage } from '@/lib/otherLanguages';
import type { PapersLanguage } from '@/lib/papersStep';
import type { DayRange } from '@/lib/twoMonths';

type Language = PapersLanguage | OtherLanguage;
// The phone's own names of the months and days; Thai with our year, as on every other date here.
const LOCALE: Record<Language, string> = { en: 'en-GB', fil: 'fil-PH', id: 'id-ID', th: 'th-TH-u-ca-gregory', vi: 'vi-VN' };
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const monthName = (month: string, language: Language) =>
   new Intl.DateTimeFormat(LOCALE[language], { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(at(`${month}-01`));
/** Sunday first. 2026-11-01 is a Sunday. */
const weekDays = (language: Language) =>
   [1, 2, 3, 4, 5, 6, 7].map((d) =>
      new Intl.DateTimeFormat(LOCALE[language], { weekday: 'narrow', timeZone: 'UTC' }).format(at(`2026-11-0${d}`))
   );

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
   language: Language;
}) {
   return (
      <div aria-hidden="true" className="select-none" data-i18n-skip="true" data-testid="history-calendar">
         <div className="grid grid-cols-7 text-center text-[12px] font-semibold leading-[18px] text-[#70617f] dark:text-[#b9abcc]">
            {weekDays(language).map((d, i) => (
               <span key={i}>{d}</span>
            ))}
         </div>
         {calendarOf(w, inHand, missing).map(({ month, weeks }) => (
            <div key={month}>
               <p className="mb-1 mt-2 text-[14px] font-bold leading-[18px] text-[#3b2f4a] dark:text-[#f5f0ff]">
                  {monthName(month, language)}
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
