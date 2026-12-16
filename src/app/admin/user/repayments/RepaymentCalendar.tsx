'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
   addMonths,
   bkkDay,
   partsLine,
   repayCalendar,
   type RepayCell,
   type RepayLoan,
   type RepayMark,
   type RepayMonth,
   repayMonth,
   type RepayRow,
   repayRows,
   type RepayScale,
   repayScale,
   repaySummary,
   type RepayTone,
   rowResult,
   shortDay,
   visibleMonths
} from '@/app/admin/user/repayments/repaymentCalendarModel';
import { usd } from '@/app/admin/user/userDossierModel';

// "How they repay" on the admin person page: one sentence, a bar per loan, then a month calendar.
// Every mark has a word or a sign as well as a color. All the thinking is in repaymentCalendarModel.ts.

/** Same colors as OUTCOME on the person page; grey = paid, but the date was not saved. */
const TONE: Record<RepayTone, { fill: string; text: string; sign: string }> = {
   on_time: { fill: 'bg-[#2ecc71]', text: 'text-emerald-300', sign: '✓' },
   late: { fill: 'bg-[#f5a524]', text: 'text-amber-300', sign: '!' },
   overdue: { fill: 'bg-[#ff4d5e]', text: 'text-red-300', sign: '✕' },
   open: { fill: 'bg-[#a06bff]', text: 'text-purple-300', sign: '…' },
   unknown: { fill: 'bg-[#a89bb8]', text: 'text-[#a89bb8]', sign: '?' }
};

const MARK: Record<RepayMark, string> = {
   sent: 'border-[#8336f0] bg-[#8336f0] text-white',
   due: 'border-[#a89bb8] text-white',
   due_done: 'border-[#4a3570] text-[#a89bb8] line-through',
   due_missed: 'border-[#ff4d5e] bg-[#ff4d5e] text-black',
   paid_on_time: 'border-[#2ecc71] bg-[#2ecc71] text-black',
   paid_late: 'border-[#f5a524] bg-[#f5a524] text-black'
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const FIRST_ROWS = 8;
/** Two months fit side by side, and the bars sit on one line with their text, from this card width. */
const WIDE_PX = 640;

function LoanBar({ row, scale, today }: { row: RepayRow; scale: RepayScale; today: string }) {
   const { tone } = rowResult(row, today);
   const at = (days: number) => `${Math.min(100, Math.max(0, (days / scale.days) * 100))}%`;
   const missed = row.parts.filter((p) => p.status === 'missed');
   return (
      <div className="relative mx-2.5 h-6" aria-hidden="true">
         {row.termDays != null ? (
            <span className="absolute left-0 top-2 h-2 rounded bg-[#34234f]" style={{ width: at(row.termDays) }} />
         ) : (
            <span className="absolute inset-x-0 top-2 h-2 rounded bg-[#34234f]" />
         )}
         {row.heldDays != null ? (
            <span className={`absolute left-0 top-2 h-2 rounded ${TONE[tone].fill}`} style={{ width: at(row.heldDays) }} />
         ) : null}
         {row.sentDay
            ? row.parts
                 .filter((p) => p.due !== row.dueDay)
                 .map((p) => (
                    <span
                       key={p.n}
                       title={`Part ${p.n} of ${p.count}, due ${shortDay(p.due, today)}`}
                       className={`absolute top-1 h-4 w-0.5 -translate-x-1/2 bg-current ${missed.includes(p) ? 'text-red-300' : 'text-[#a89bb8]'}`}
                       style={{ left: at((Date.parse(p.due) - Date.parse(row.sentDay as string)) / 86_400_000) }}
                    />
                 ))
            : null}
         {row.termDays != null ? (
            <span
               className="absolute top-0 h-6 w-[3px] -translate-x-1/2 rounded bg-current text-white"
               style={{ left: at(row.termDays) }}
            />
         ) : null}
         {row.heldDays != null ? (
            <span
               className={`absolute top-[3px] flex h-[18px] min-w-[18px] -translate-x-1/2 items-center justify-center rounded-full px-0.5 text-xs font-bold leading-none text-black ${TONE[tone].fill}`}
               style={{ left: at(row.heldDays) }}
            >
               {row.heldDays > scale.days ? '»' : TONE[tone].sign}
            </span>
         ) : null}
      </div>
   );
}

function LoanRow({ row, scale, today, wide }: { row: RepayRow; scale: RepayScale; today: string; wide: boolean }) {
   const { tone, label, detail } = rowResult(row, today);
   const parts = partsLine(row, today);
   const dates = `${row.sentDay ? `Sent ${shortDay(row.sentDay, today)}` : 'Sent date not saved'}, ${row.dueDay ? `due ${shortDay(row.dueDay, today)}` : 'no due date'}${row.paidDay ? `, repaid ${shortDay(row.paidDay, today)}` : ''}`;
   return (
      <li className="border-t border-[#2a1453] py-2 first:border-t-0">
         <div
            className={
               wide
                  ? 'grid grid-cols-[5rem_minmax(0,1fr)_15rem] items-center gap-3'
                  : 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3'
            }
         >
            <span className="text-base font-bold text-white">{row.amount == null ? 'Loan' : usd(row.amount)}</span>
            <div title={dates} className={wide ? '' : 'order-last col-span-2'}>
               <LoanBar row={row} scale={scale} today={today} />
            </div>
            <span className={`text-sm leading-tight ${wide ? '' : 'text-right'}`}>
               <span className={`font-bold ${TONE[tone].text}`}>{label}</span>
               {row.veryEarly ? <span className="font-bold text-white">, very early</span> : null}
               {detail ? <span className="block text-xs font-bold text-[#c9bde0]">{detail}</span> : null}
            </span>
         </div>
         <p className={`text-xs text-[#a89bb8] ${wide ? 'ml-[6.375rem]' : ''}`}>
            {dates}.{parts ? ` ${parts}` : ''}
         </p>
      </li>
   );
}

function Bars({ rows, today, wide }: { rows: RepayRow[]; today: string; wide: boolean }) {
   const [all, setAll] = useState(false);
   const scale = useMemo(() => repayScale(rows), [rows]);
   // An old loan they still owe is never hidden behind the button.
   const shown = all ? rows : rows.filter((r, i) => i < FIRST_ROWS || !r.settled);
   const more = rows.some((r, i) => i >= FIRST_ROWS && r.settled);
   return (
      <div className="mt-4">
         <p className="text-xs text-[#a89bb8]">
            Each bar starts the day we sent the money. The colored part is how long they kept it. The upright line is the due day.
         </p>
         <ul className="mt-1">
            {shown.map((row) => (
               <LoanRow key={row.id} row={row} scale={scale} today={today} wide={wide} />
            ))}
         </ul>
         <div className={wide ? 'grid grid-cols-[5rem_minmax(0,1fr)_15rem] gap-3' : ''} aria-hidden="true">
            {wide ? <span className="text-right text-[11px] text-[#a89bb8]">Days</span> : null}
            <div className="relative mx-2.5 h-5 border-t border-[#2a1453] text-[11px] tabular-nums text-[#a89bb8]">
               {scale.ticks.map((d) => (
                  <span
                     key={d}
                     className="absolute top-0.5 -translate-x-1/2 whitespace-nowrap"
                     style={{ left: `${(d / scale.days) * 100}%` }}
                  >
                     {d === 0 && !wide ? '0 days' : d}
                  </span>
               ))}
            </div>
         </div>
         {scale.cut ? (
            <p className="text-xs text-[#a89bb8]">» means the bar is longer than fits here. The real number of days is on the right.</p>
         ) : null}
         {more ? (
            <button
               type="button"
               onClick={() => setAll((v) => !v)}
               className="mt-2 rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-1.5 text-sm font-bold text-[#cfc6dd] hover:border-[#8336f0]"
            >
               {all ? 'Show fewer loans' : `Show all ${rows.length} loans`}
            </button>
         ) : null}
      </div>
   );
}

function DayCell({ cell }: { cell: RepayCell }) {
   const tint = cell.holding === 'past_due' ? 'bg-red-950/40' : cell.holding === 'holding' ? 'bg-[#2a1453]' : '';
   return (
      <td className={`h-14 border border-[#2a1453] p-0.5 align-top ${tint} ${cell.today ? 'ring-2 ring-inset ring-[#8336f0]' : ''}`}>
         <span className="sr-only">{cell.name}</span>
         <span className="flex items-center justify-between px-0.5 text-[11px] leading-4" aria-hidden="true">
            <span className={cell.today ? 'font-bold text-white' : 'text-[#a89bb8]'} title={cell.today ? 'Today' : undefined}>
               {cell.n}
            </span>
            {cell.payday ? <span title="Their payday" className="h-2 w-2 rounded-full bg-[#f5c542]" /> : null}
         </span>
         {cell.events.length ? (
            <ul className="mt-0.5 space-y-0.5">
               {cell.events.map((e) => (
                  <li
                     key={e.key}
                     title={e.detail}
                     className={`rounded border text-center text-[10px] font-bold leading-[13px] tracking-tight ${MARK[e.mark]}`}
                  >
                     <span aria-hidden="true">{e.label}</span>
                     <span className="sr-only">{e.detail}</span>
                  </li>
               ))}
            </ul>
         ) : null}
      </td>
   );
}

function Month({ month }: { month: RepayMonth }) {
   return (
      <table className="w-full min-w-0 table-fixed border-collapse self-start">
         <caption className="pb-1 text-left text-sm font-bold text-white">{month.title}</caption>
         <thead>
            <tr>
               {WEEKDAYS.map((d) => (
                  <th key={d} scope="col" abbr={d} className="pb-1 text-center text-[11px] font-bold text-[#a89bb8]">
                     {d.slice(0, 3)}
                  </th>
               ))}
            </tr>
         </thead>
         <tbody>
            {month.weeks.map((week) => (
               <tr key={week.find(Boolean)?.day}>
                  {week.map((cell, i) => (cell ? <DayCell key={cell.day} cell={cell} /> : <td key={WEEKDAYS[i]} />))}
               </tr>
            ))}
         </tbody>
      </table>
   );
}

function Legend({ marks, pastDue, payday }: { marks: Set<RepayMark>; pastDue: boolean; payday: boolean }) {
   const chip = (mark: RepayMark, label: string, text: string) =>
      marks.has(mark) ? (
         <span key={mark} className="inline-flex items-center gap-1.5">
            <span className={`rounded border px-1 text-[10px] font-bold leading-[13px] ${MARK[mark]}`}>{label}</span>
            {text}
         </span>
      ) : null;
   const swatch = (cls: string, text: string) => (
      <span className="inline-flex items-center gap-1.5">
         <span className={`h-3.5 w-3.5 rounded-sm border border-[#2a1453] ${cls}`} />
         {text}
      </span>
   );
   return (
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#a89bb8]">
         {chip('sent', 'Sent', 'money sent')}
         {chip('paid_on_time', 'Paid', 'repaid on time')}
         {chip('paid_late', 'Paid late', 'repaid late')}
         {chip('due', 'Due', 'still to pay')}
         {chip('due_done', 'Due', 'due day, already paid')}
         {chip('due_missed', 'Missed', 'due day passed, not paid')}
         {swatch('bg-[#2a1453]', 'they have our money')}
         {pastDue ? swatch('bg-red-950/40', 'they have it past the due day') : null}
         {payday ? (
            <span className="inline-flex items-center gap-1.5">
               <span className="h-2 w-2 rounded-full bg-[#f5c542]" />
               payday
            </span>
         ) : null}
         {swatch('ring-2 ring-inset ring-[#8336f0]', 'today')}
      </div>
   );
}

function Calendar({ rows, paydayDays, now, wide }: { rows: RepayRow[]; paydayDays?: number[] | null; now: number; wide: boolean }) {
   const cal = useMemo(() => repayCalendar(rows, paydayDays, now), [rows, paydayDays, now]);
   const [start, setStart] = useState<string | null>(null);
   const { months, hasPrev, hasNext } = visibleMonths(cal, start, wide ? 2 : 1);
   const shown = months.map((m) => repayMonth(cal, m));
   if (!shown.length) return null;
   const button =
      'rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-1.5 text-sm font-bold text-[#cfc6dd] hover:border-[#8336f0] disabled:opacity-40';
   return (
      <div className="mt-5">
         <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-white">Day by day</h3>
            <div className="flex gap-2">
               <button
                  type="button"
                  aria-label="Previous month"
                  disabled={!hasPrev}
                  onClick={() => setStart(addMonths(months[0], -1))}
                  className={button}
               >
                  <ChevronLeft aria-hidden="true" className="mx-auto size-4" />
               </button>
               <button
                  type="button"
                  aria-label="Next month"
                  disabled={!hasNext}
                  onClick={() => setStart(addMonths(months[0], 1))}
                  className={button}
               >
                  <ChevronRight aria-hidden="true" className="mx-auto size-4" />
               </button>
            </div>
         </div>
         <div className={wide ? 'grid grid-cols-2 gap-5' : ''}>
            {shown.map((m) => (
               <Month key={m.month} month={m} />
            ))}
         </div>
         <Legend
            marks={new Set(cal.events.map((e) => e.mark))}
            pastDue={cal.spans.some((s) => s.due != null && s.to > s.due)}
            payday={cal.paydays.length > 0}
         />
      </div>
   );
}

export default function RepaymentCalendar({ loans, paydayDays, now }: { loans: RepayLoan[]; paydayDays?: number[] | null; now?: number }) {
   const at = useMemo(() => now ?? Date.now(), [now]);
   const today = bkkDay(at) as string;
   const rows = useMemo(() => repayRows(loans, at), [loans, at]);
   // Measured, not a screen breakpoint: the card can sit in a half-width column on a big screen.
   const box = useRef<HTMLElement>(null);
   const [wide, setWide] = useState(false);
   useEffect(() => {
      const el = box.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const seen = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= WIDE_PX));
      seen.observe(el);
      return () => seen.disconnect();
   }, []);
   return (
      <section ref={box} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5">
         <h2 className="mb-2 text-lg font-bold text-white">How they repay</h2>
         <p className={rows.length ? 'text-base font-bold text-white' : 'text-sm text-[#a89bb8]'}>{repaySummary(rows, today)}</p>
         {rows.length ? (
            <>
               <Bars rows={rows} today={today} wide={wide} />
               <Calendar rows={rows} paydayDays={paydayDays} now={at} wide={wide} />
            </>
         ) : null}
      </section>
   );
}
