import {
   type ButtonHTMLAttributes,
   type HTMLAttributes,
   type KeyboardEvent,
   type MouseEvent,
   type PointerEvent,
   useEffect,
   useId,
   useLayoutEffect,
   useRef,
   useState
} from 'react';

import { X } from 'lucide-react';
import { type CalendarDay, type CalendarWeek, DayPicker, type Modifiers, useDayPicker } from 'react-day-picker';

import { useRepayDayWords } from '@/i18n/repayDayWords';
import {
   addDaysIso,
   movedFrom,
   nextDueDay,
   type NoDueDay,
   PAYDAY_DUE_BUFFER_DAYS,
   paydayDueSuggestion,
   paydaysBetween
} from '@/lib/paydayDates';
import { daysBetween } from '@/lib/repaymentSchedule';
import '@/views/dashboard/components/repayDay.css';
import { COIN_IN_DAY, PaydayCoin, repayDayLook } from '@/views/dashboard/components/RepayDayMark';

/** For this long after the calendar opened, a tap on it is still meant for the box that opened it. */
export const CALENDAR_SETTLE_MS = 450;
/** As long as the sheet takes to leave (repayDay.css). */
const LEAVE_MS = 180;
/** Pulled down this far, the sheet closes. */
const PULL_TO_CLOSE_PX = 80;

const toDate = (day: string) => {
   const [year, month, date] = day.split('-').map(Number);
   return new Date(year, month - 1, date);
};
const toDay = (date: Date) =>
   `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const firstOfMonth = (day: string) => toDate(`${day.slice(0, 7)}-01`);
const monthsFrom = (from: string, to: string) =>
   (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;

type SheetProps = {
   todayDay: string;
   minDay: string;
   maxDay: string;
   /** The day in the form, YYYY-MM-DD. */
   selected: string;
   /** Day(s) of the month they told us; [] = none, or it changes. */
   paydays: number[];
   /** paydayDueOptions(...) */
   bestDays: string[];
   noDays: NoDueDay[];
   /** The date in the form that opened this: gets the focus back. */
   fieldId: string;
   onUse: (day: string) => void;
   onClose: () => void;
};

/**
 * The calendar of the repayment date: a sheet from the bottom with every day they can pick on one screen, no month arrows.
 * A holiday or their birthday can be tapped and says what it is; nothing is picked until "Use Sat, Jan 2".
 */
export default function RepayDaySheet({ open, ...sheet }: SheetProps & { open: boolean }) {
   const [phase, setPhase] = useState<'closed' | 'open' | 'leaving'>('closed');
   const [turn, setTurn] = useState(0);
   useEffect(() => {
      setPhase((now) => (open ? 'open' : now === 'closed' ? 'closed' : 'leaving'));
      if (open) setTurn((now) => now + 1);
   }, [open]);
   useEffect(() => {
      if (phase !== 'leaving') return undefined;
      const timer = window.setTimeout(() => setPhase('closed'), LEAVE_MS);
      return () => window.clearTimeout(timer);
   }, [phase]);

   if (phase === 'closed') return null;
   return <Sheet {...sheet} key={turn} leaving={phase === 'leaving'} />;
}

function Sheet({
   todayDay,
   minDay,
   maxDay,
   selected,
   paydays,
   bestDays,
   noDays,
   fieldId,
   onUse,
   onClose,
   leaving
}: SheetProps & { leaving: boolean }) {
   const words = useRepayDayWords();
   const titleId = useId();
   const sheetRef = useRef<HTMLDivElement>(null);
   const daysRef = useRef<HTMLDivElement>(null);
   const openedAt = useRef(Date.now());

   const offOn = (day: string) => noDays.find((d) => d.day === day);
   const isOut = (day: string) => day < minDay || day > maxDay;
   const [draft, setDraft] = useState(() =>
      selected && !isOut(selected) && !offOn(selected) ? selected : (bestDays[bestDays.length - 1] ?? nextDueDay(minDay, noDays))
   );
   /** The last tap was on a day they can't pick: which one, so it can say why. */
   const [refused, setRefused] = useState<string | null>(null);

   // From the week of today to the week of the last day they can pick.
   const gridStart = addDaysIso(todayDay, -toDate(todayDay).getDay());
   const gridEnd = addDaysIso(maxDay, 6 - toDate(maxDay).getDay());
   const paydayDays = paydaysBetween(paydays, gridStart, gridEnd);
   const offDays = noDays.filter((d) => d.day >= gridStart && d.day <= gridEnd);

   // Focus on the chosen day, in view; back to the date in the form when it closes.
   useLayoutEffect(() => {
      const days = daysRef.current;
      const chosen = days?.querySelector<HTMLElement>('[data-selected] button');
      if (days && chosen) {
         const [box, day] = [days.getBoundingClientRect(), chosen.getBoundingClientRect()];
         days.scrollTop += day.top - box.top - (box.height - day.height) / 2;
      }
      (chosen ?? sheetRef.current)?.focus({ preventScroll: true });
   }, []);
   useEffect(() => {
      if (leaving) document.getElementById(fieldId)?.focus({ preventScroll: true });
   }, [leaving, fieldId]);

   // Before the form's own Escape, which would close the whole form.
   useEffect(() => {
      if (leaving) return undefined;
      const onKeyDown = (event: globalThis.KeyboardEvent) => {
         if (event.key !== 'Escape') return;
         event.stopImmediatePropagation();
         onClose();
      };
      document.addEventListener('keydown', onKeyDown, true);
      return () => document.removeEventListener('keydown', onKeyDown, true);
   }, [leaving, onClose]);

   const keepFocusInside = (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'Tab') return;
      const stops = [...(sheetRef.current?.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])') ?? [])];
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (!stops.length || (document.activeElement !== edge && document.activeElement !== sheetRef.current)) return;
      event.preventDefault();
      (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
   };

   // Pull the top of the sheet down to close it.
   const pullFrom = useRef<number | null>(null);
   const pulled = (event: PointerEvent) => Math.max(0, event.clientY - (pullFrom.current ?? event.clientY));
   const move = (px: number) => {
      if (sheetRef.current) sheetRef.current.style.transform = px ? `translateY(${px}px)` : '';
   };
   const startPull = (event: PointerEvent<HTMLDivElement>) => {
      if ((event.target as Element).closest('button')) return;
      pullFrom.current = event.clientY;
      event.currentTarget.setPointerCapture?.(event.pointerId);
   };
   const endPull = (event: PointerEvent<HTMLDivElement>) => {
      const far = pulled(event) > PULL_TO_CLOSE_PX;
      pullFrom.current = null;
      if (far) onClose();
      else move(0);
   };

   const tapDay = (date: Date, _modifiers: Modifiers, event: MouseEvent) => {
      const day = toDay(date);
      if (!offOn(day) && !isOut(day)) {
         setRefused(null);
         setDraft(day);
         return;
      }
      setRefused(day);
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      event.currentTarget.animate?.(
         { transform: ['translateX(0)', 'translateX(-3px)', 'translateX(3px)', 'translateX(-3px)', 'translateX(3px)', 'translateX(0)'] },
         { duration: 160 }
      );
   };

   const toPay = `${daysBetween(todayDay, draft)} days to pay.`;
   const isBest = bestDays.includes(draft);
   const moved = isBest ? movedFrom(draft, paydays, noDays) : null;
   const refusedOff = refused ? offOn(refused) : undefined;
   // `own` = already in their language (a date or a name in it); the others go through the page translator.
   const says: { text: string; own?: boolean } = refused
      ? { text: refusedOff ? words.nobodyPays(refusedOff) : words.pickInRange(minDay, maxDay), own: true }
      : moved
        ? { text: words.nextFree(daysBetween(todayDay, draft), moved), own: true }
        : isBest
          ? { text: `${toPay} ${PAYDAY_DUE_BUFFER_DAYS} days after your payday.` }
          : bestDays.length && paydayDueSuggestion(paydays, todayDay, draft, noDays)
            ? { text: `${toPay} Right after payday is safer.` }
            : { text: toPay };

   return (
      <div
         className={`fixed inset-0 z-[90] flex items-end justify-center ${leaving ? 'repay-out pointer-events-none' : ''}`}
         onClickCapture={(event) => {
            if (Date.now() - openedAt.current < CALENDAR_SETTLE_MS) event.stopPropagation();
         }}
         onMouseDown={(event) => event.stopPropagation()}
      >
         <div aria-hidden="true" className="repay-scrim absolute inset-0 bg-[#1f1b29]/[0.32]" data-testid="repay-scrim" onClick={onClose} />
         <div
            aria-labelledby={titleId}
            aria-modal="true"
            className="repay-sheet relative flex max-h-[92vh] w-full max-w-[440px] flex-col rounded-t-[20px] bg-md-neutral-100 px-md-3 pb-[max(16px,env(safe-area-inset-bottom))] text-md-heading shadow-[0_24px_80px_rgba(44,19,82,0.18)] outline-none supports-[height:1dvh]:max-h-[92dvh] max-[339px]:px-md-2"
            data-testid="repay-sheet"
            onKeyDown={keepFocusInside}
            ref={sheetRef}
            role="dialog"
            tabIndex={-1}
         >
            <div
               className="shrink-0 touch-none pt-[10px]"
               onPointerCancel={endPull}
               onPointerDown={startPull}
               onPointerMove={(event) => pullFrom.current !== null && move(pulled(event))}
               onPointerUp={endPull}
            >
               <div aria-hidden="true" className="mx-auto mb-[10px] h-1 w-11 rounded bg-[#cec6d7]" />
               <div className="flex items-start justify-between gap-md-1">
                  <div className="min-w-0">
                     <h2 className="text-md-h5" id={titleId}>
                        Pick your repayment day
                     </h2>
                     <p className="text-md-b2 text-md-neutral-1200" data-i18n-skip>
                        {words.range(minDay, maxDay)}
                     </p>
                  </div>
                  <button
                     aria-label="Close"
                     className="-mr-[10px] -mt-[10px] grid size-11 shrink-0 place-items-center rounded-full text-md-neutral-1200 active:bg-md-neutral-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900"
                     onClick={onClose}
                     type="button"
                  >
                     <X aria-hidden="true" className="size-5" strokeWidth={1.8} />
                  </button>
               </div>
            </div>
            <div aria-hidden="true" className="mt-md-1 grid shrink-0 grid-cols-7 gap-[2px]" data-i18n-skip>
               {Array.from({ length: 7 }, (_, i) => (
                  <span className="text-center text-md-b3 leading-4 text-md-neutral-1200" key={i}>
                     {words.weekday(addDaysIso(gridStart, i))}
                  </span>
               ))}
            </div>
            <div className="relative min-h-[88px] overflow-y-auto overscroll-contain" data-i18n-skip data-testid="repay-days" ref={daysRef}>
               <DayPicker
                  classNames={{
                     // All of them named here: the app's other calendars bring DayPicker's own styles, months side by side.
                     root: 'block',
                     months: 'block',
                     month: 'block',
                     caption_label: '',
                     outside: '',
                     today: '',
                     selected: '',
                     month_caption: 'mb-1 ml-1 mt-[10px] text-md-b2 font-[590] text-md-heading',
                     month_grid: 'block w-full',
                     weeks: 'flex flex-col gap-[2px]',
                     week: 'grid grid-cols-7 gap-[2px]',
                     day: 'block p-0'
                  }}
                  components={{ CaptionLabel: MonthName, DayButton: SheetDay, Week: SheetWeek }}
                  endMonth={firstOfMonth(maxDay)}
                  formatters={{ formatCaption: (month) => words.month(toDay(month)) }}
                  hidden={{ before: toDate(gridStart), after: toDate(gridEnd) }}
                  hideNavigation
                  hideWeekdays
                  labels={{
                     labelGrid: (month) => words.month(toDay(month)),
                     labelDayButton: (date) => {
                        const day = toDay(date);
                        const best = bestDays.includes(day);
                        return words.dayLabel(day, {
                           payday: paydayDays.includes(day),
                           best: best ? (movedFrom(day, paydays, noDays) ? 'moved' : 'usual') : null,
                           off: offOn(day) ?? null,
                           out: isOut(day),
                           chosen: day === draft
                        });
                     }
                  }}
                  mode="single"
                  modifiers={{
                     payday: paydayDays.map(toDate),
                     best: bestDays.map(toDate),
                     off: offDays.map((d) => toDate(d.day)),
                     out: { before: toDate(minDay), after: toDate(maxDay) },
                     refused: refused ? toDate(refused) : []
                  }}
                  month={firstOfMonth(todayDay)}
                  numberOfMonths={monthsFrom(todayDay, maxDay)}
                  onDayClick={tapDay}
                  // The tap is handled above: a day they can't pick answers instead of being chosen.
                  onSelect={() => undefined}
                  required
                  selected={toDate(draft)}
                  startMonth={firstOfMonth(todayDay)}
                  today={toDate(todayDay)}
                  weekStartsOn={0}
               />
            </div>
            {paydayDays.length || offDays.length ? (
               <div
                  className="mt-[10px] flex shrink-0 flex-wrap gap-x-[14px] gap-y-1 text-md-b3 text-md-neutral-1200"
                  data-testid="repay-key"
               >
                  {paydayDays.length ? (
                     <span className="inline-flex items-center gap-1.5">
                        <span className="grid size-[18px] place-items-center">
                           <PaydayCoin />
                        </span>
                        <span>Payday</span>
                     </span>
                  ) : null}
                  {bestDays.length ? (
                     <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="size-[18px] rounded-[5px] bg-md-primary-100" />
                        <span>After payday</span>
                     </span>
                  ) : null}
                  {offDays.length ? (
                     <span className="inline-flex items-center gap-1.5">
                        <span
                           aria-hidden="true"
                           className="grid size-[18px] place-items-center rounded-[5px] bg-md-neutral-300 text-[11px] leading-none line-through"
                        >
                           {Number(offDays[0].day.slice(8))}
                        </span>
                        <span>Holiday or your birthday</span>
                     </span>
                  ) : null}
               </div>
            ) : null}
            <div className="mt-[10px] flex min-h-[40px] shrink-0 items-center" role="status">
               <p
                  className="repay-says text-pretty text-md-b2 font-medium leading-5"
                  data-i18n-skip={says.own || undefined}
                  key={says.text}
               >
                  {says.text}
               </p>
            </div>
            <button
               className="mt-md-1 min-h-[48px] w-full shrink-0 rounded-md-input bg-md-primary-1200 px-md-2 py-[10px] text-md-b1 font-semibold text-md-neutral-100 transition duration-150 ease-out active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
               data-i18n-skip
               data-testid="repay-day-use"
               onClick={() => onUse(draft)}
               type="button"
            >
               {words.use(draft)}
            </button>
         </div>
      </div>
   );
}

/** The month is a heading here, not news: DayPicker would have it read out each time. */
function MonthName({ children }: HTMLAttributes<HTMLSpanElement>) {
   return <span>{children}</span>;
}

/** Weeks before today and after the last day they can pick are left out. */
function SheetWeek({ week, ...row }: { week: CalendarWeek } & HTMLAttributes<HTMLTableRowElement>) {
   const { getModifiers } = useDayPicker();
   return week.days.every((day) => getModifiers(day).hidden || day.outside) ? <></> : <tr {...row} />;
}

/** One day, 44 px (40 on a short phone). A day they can't pick keeps its tap and its focus, so it can say why. */
function SheetDay({
   day,
   modifiers,
   children,
   ...button
}: { day: CalendarDay; modifiers: Modifiers } & ButtonHTMLAttributes<HTMLButtonElement>) {
   const ref = useRef<HTMLButtonElement>(null);
   useEffect(() => {
      if (modifiers.focused && document.activeElement !== ref.current) ref.current?.focus();
   }, [modifiers.focused]);
   const { selected: chosen, off, out, best, payday, today, refused } = modifiers;
   const ring = refused ? 'shadow-[inset_0_0_0_2px_#040033]' : today ? 'shadow-[inset_0_0_0_1px_#b5acbe]' : '';
   return (
      <button
         {...button}
         aria-disabled={off || out || undefined}
         className={`relative grid min-h-11 w-full place-items-center rounded-md-xs text-md-b1 leading-none tabular-nums transition-colors duration-150 [@media(max-height:599px)]:min-h-[40px] ${repayDayLook({ chosen, off, out, best }, 'text-md-heading')} ${ring}`}
         data-date={day.isoDate}
         ref={ref}
         type="button"
      >
         {children}
         {payday ? <PaydayCoin className={COIN_IN_DAY} onChosen={chosen} /> : null}
      </button>
   );
}
