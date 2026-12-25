'use client';

import { type CSSProperties, useState } from 'react';

import { dollars, peopleWords, usdCompact } from '@/app/admin/charts/chartModel';

// Admin: what comes due on each of the next days, one column per day, today on butter. The line under the columns says
// the day under the pointer (or the picked one) in full, so it works on a phone too. Tap a day to pick it. Only draws
// what it is given; put it in a ChartCard for the title, the takeaway and the loading / failed states.

export interface DueDay {
   /** YYYY-MM-DD */
   date: string;
   /** "Mon 28" */
   label: string;
   people: number;
   dollars: number;
   isToday?: boolean;
}

const CAP_ROOM = 18;
const dayWords = (day: DueDay) =>
   `${day.isToday ? `Today, ${day.label}` : day.label}: ${day.people > 0 ? `${peopleWords(day.people)}, ${dollars(day.dollars)}` : 'nothing due'}`;

export default function DueCalendarChart({
   days,
   activeDate = null,
   onPick,
   compact = false
}: {
   days: DueDay[];
   activeDate?: string | null;
   onPick?: (date: string) => void;
   /** A small version for a Home card. */
   compact?: boolean;
}) {
   const [over, setOver] = useState<string | null>(null);
   const height = compact ? 72 : 132;
   const most = Math.max(0, ...days.map((day) => day.dollars));
   const biggest = most > 0 ? days.find((day) => day.dollars === most)?.date : undefined;
   const said =
      days.find((day) => day.date === over) ?? days.find((day) => day.date === activeDate) ?? days.find((day) => day.isToday) ?? days[0];

   return (
      <div className="ck-chart ck-days-box" data-testid="due-calendar-chart">
         <ol
            aria-label="Money coming due, day by day"
            className="ck-days"
            onPointerLeave={() => setOver(null)}
            style={{ '--ck-days': days.length } as CSSProperties}
         >
            {days.map((day) => {
               const bar = most > 0 ? Math.round((Math.max(0, day.dollars) / most) * (height - CAP_ROOM)) : 0;
               const active = day.date === activeDate;
               const [weekday, ...rest] = day.label.split(' ');
               const column = {
                  'aria-label': dayWords(day),
                  className: 'ck-day w-full',
                  'data-empty': day.dollars <= 0,
                  'data-today': Boolean(day.isToday),
                  onPointerEnter: () => setOver(day.date)
               };
               const inside = (
                  <>
                     <span className="ck-day-plot" style={{ height }}>
                        {day.dollars > 0 ? (
                           <span
                              className="ck-day-cap"
                              data-minor={day.date !== biggest && !active}
                              style={{ top: height - Math.max(bar, 3) }}
                           >
                              {usdCompact(day.dollars)}
                           </span>
                        ) : null}
                        <span className="ck-day-bar" data-some={day.dollars > 0} style={{ height: bar }} />
                     </span>
                     <span className="ck-day-label">
                        <span>{weekday}</span>
                        <b>{rest.join(' ')}</b>
                     </span>
                  </>
               );
               return (
                  <li className="min-w-0" key={day.date}>
                     {onPick ? (
                        <button
                           {...column}
                           aria-pressed={active}
                           onBlur={() => setOver(null)}
                           onClick={() => onPick(day.date)}
                           onFocus={() => setOver(day.date)}
                           type="button"
                        >
                           {inside}
                        </button>
                     ) : (
                        <div {...column} role="group">
                           {inside}
                        </div>
                     )}
                  </li>
               );
            })}
         </ol>
         {said ? (
            <p aria-hidden className={`ck-ink2 tabular-nums ${compact ? 'mt-1 text-xs' : 'mt-2 text-sm'}`} data-testid="due-calendar-said">
               {dayWords(said)}
            </p>
         ) : null}
      </div>
   );
}
