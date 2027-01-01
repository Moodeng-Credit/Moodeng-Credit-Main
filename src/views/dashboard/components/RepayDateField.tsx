import type { CSSProperties, ReactNode } from 'react';

import { CalendarDays } from 'lucide-react';

import { useRepayDayWords } from '@/i18n/repayDayWords';
import { movedFrom, type NoDueDay, PAYDAY_DUE_BUFFER_DAYS, paydayBefore } from '@/lib/paydayDates';
import { daysBetween } from '@/lib/repaymentSchedule';
import { repayWeek } from '@/lib/repayWeek';
import { inputShellClass } from '@/views/dashboard/components/BorrowerContextStep';
import PaydayDateAdvice from '@/views/dashboard/components/PaydayDateAdvice';
import '@/views/dashboard/components/repayDay.css';
import RepayWeekStrip from '@/views/dashboard/components/RepayWeekStrip';

/** Next to the sentence when a day moved, 48 px: resting in a hammock, or holding a birthday cake. */
const DUE_DAY_PICTURES = { holiday: '/hippos/due-day/holiday.webp', birthday: '/hippos/due-day/birthday.webp' };

/**
 * The repayment date on the request form and the edit sheet (George, 2026-12-31: "it automatically pushes it +2, and it
 * shows them, and if it hits a holiday or their birthday it goes past that and explains it"). The date in words, the row
 * of days from payday to that day, and one sentence that says why it is that day.
 */
export default function RepayDateField({
   id,
   day,
   todayDay,
   paydays,
   bestDays,
   noDays,
   filledDay,
   usualDay,
   suggestion,
   invalid = false,
   justFilled = false,
   onOpen,
   onUse,
   children
}: {
   id: string;
   /** YYYY-MM-DD, '' = none yet. */
   day: string;
   todayDay: string;
   /** Day(s) of the month they told us; [] = none, or it changes. */
   paydays: number[];
   /** paydayDueOptions(...) */
   bestDays: string[];
   noDays: NoDueDay[];
   /** The day the form fills in by itself. */
   filledDay: string | null;
   /** The day before it moved off a blocked one, when no payday explains it. */
   usualDay?: string;
   /** paydayDueSuggestion(...): shown instead of the sentence. */
   suggestion: string | null;
   invalid?: boolean;
   /** The form has just set the date by itself: the row of days shows the way there, once. */
   justFilled?: boolean;
   onOpen: () => void;
   onUse: (day: string) => void;
   /** Notes about the date, right under it. */
   children?: ReactNode;
}) {
   const words = useRepayDayWords();
   const count = day ? daysBetween(todayDay, day) : 0;
   const isBest = bestDays.includes(day);
   const moved = (isBest ? movedFrom(day, paydays, noDays) : null) ?? (day && usualDay ? movedFrom(day, paydays, noDays, usualDay) : null);
   const week = day ? repayWeek({ dueDay: day, paydays, bestDays, noDays, suggestion, moved: Boolean(moved) }) : [];

   const payday = isBest ? paydayBefore(day, paydays) : null;
   const hops = justFilled && payday && week.includes(payday) ? daysBetween(payday, day) : 0;
   // Their own day on the day after payday: the only other one that needs no advice.
   const isDayAfter = Boolean(day && !isBest && !suggestion && bestDays.length);
   const picture = moved && !moved.both ? DUE_DAY_PICTURES[moved.why] : undefined;

   const sentence = moved ? (
      <p className="min-w-0 flex-1 text-pretty text-md-b2 font-medium text-md-heading" data-i18n-skip data-testid="repay-why">
         {words.moved(moved, day)}
      </p>
   ) : isBest || isDayAfter ? (
      <p className="min-w-0 flex-1 text-pretty text-md-b2 font-medium text-md-heading" data-testid="repay-why">
         {!isBest
            ? '1 day after your payday.'
            : day === filledDay
              ? `${PAYDAY_DUE_BUFFER_DAYS} days after your payday, when your salary is in.`
              : `${PAYDAY_DUE_BUFFER_DAYS} days after your payday.`}
      </p>
   ) : null;

   return (
      <>
         <button
            aria-haspopup="dialog"
            aria-label={day ? words.field(day, count) : 'Choose repayment date'}
            // Darker while the thumb is on it: an answer before the calendar is drawn on a slow phone.
            className={`flex min-h-[48px] w-full items-stretch text-left ${inputShellClass} focus-visible:outline-none active:!bg-md-primary-100 ${invalid ? '!border-md-red-500' : '!border-md-primary-900'}`}
            id={id}
            onClick={onOpen}
            type="button"
         >
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-md-1 self-center px-md-3 py-[10px]">
               {day ? (
                  <>
                     <span className="text-md-b1 font-[590] text-md-heading" data-day={day} data-i18n-skip>
                        {words.day(day)}
                     </span>
                     <span className="text-md-b2 text-md-neutral-1200">{`${count} days`}</span>
                  </>
               ) : null}
            </span>
            <span className="flex w-[56px] shrink-0 items-center justify-center bg-md-primary-1200 text-md-neutral-100">
               <CalendarDays aria-hidden="true" className="h-6 w-6" strokeWidth={1.6} />
            </span>
         </button>
         {children}
         {week.length ? (
            <RepayWeekStrip bestDays={bestDays} days={week} dueDay={day} hops={hops} noDays={noDays} onTap={onOpen} paydays={paydays} />
         ) : null}
         {/* Always here, so a date that moves by itself is read out. Empty, it takes no room. */}
         <div className={`empty:-mt-md-1 ${hops ? 'repay-hopped' : ''}`} role="status" style={{ '--hop': hops } as CSSProperties}>
            {suggestion ? (
               <PaydayDateAdvice onUse={onUse} paydays={paydays} picked={day} suggestion={suggestion} />
            ) : sentence ? (
               <div className={`flex items-center gap-[10px] ${hops ? 'repay-says' : ''}`}>
                  {picture ? <img alt="" className="size-12 shrink-0 object-contain" height={48} src={picture} width={48} /> : null}
                  {sentence}
               </div>
            ) : null}
         </div>
      </>
   );
}
