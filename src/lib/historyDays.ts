// The days of a money history while it is still being added, one screenshot after the other (George, 2026-12-31: "we need
// to figure out a better way for a person to mass send screenshots"). Two months is 15 screenshots for most people and 60
// for some apps, so the screen shows the days that are in and asks for the open ones by their dates. What is worked out
// here is for the eye only: the paper is counted by the server once it has been read (app_private.history_days_list).
import { type DayRange, type HistoryWindow, missingDays } from '@/lib/twoMonths';

/** Fewer days than this between two screenshots is a quiet week, not a hole: the server's rule (_shared/photoGaps.ts). */
const GAP_DAYS = 7;
const DAY = 86_400_000;
const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const dayPlus = (day: string, n: number): string => new Date(time(day) + n * DAY).toISOString().slice(0, 10);
const between = (a: string, b: string) => Math.round((time(b) - time(a)) / DAY) - 1;

/** The days in hand: what the server has seen and the dates on the new screenshots, as stretches, oldest first. Pure. */
export function daysInHand(seen: readonly DayRange[], photos: readonly DayRange[]): DayRange[] {
   const join = (list: readonly DayRange[], hole: number) => {
      const out: DayRange[] = [];
      for (const r of [...list].sort((a, b) => (a.from < b.from ? -1 : 1))) {
         const last = out.at(-1);
         if (last && between(last.to, r.from) < hole) last.to = r.to > last.to ? r.to : last.to;
         else out.push({ ...r });
      }
      return out;
   };
   return join([...seen, ...join(photos, GAP_DAYS)], 1);
}

/** What is still to send with these screenshots counted in. Pure. */
export const stillMissing = (w: DayRange, seen: readonly DayRange[], photos: readonly DayRange[], spare?: number): DayRange[] =>
   missingDays({ from: w.from, to: w.to, seen: daysInHand(seen, photos) } as HistoryWindow, spare);

export type CalendarDay = { day: string; state: 'in' | 'open' | 'small' };
export type CalendarWeek = Array<CalendarDay | null>;
export type CalendarMonth = { month: string; weeks: CalendarWeek[] };

/** The window as calendar weeks, Sunday first, month by month. small = open, but too short a hole to ask for. Pure. */
export function calendarOf(w: DayRange, inHand: readonly DayRange[], missing: readonly DayRange[]): CalendarMonth[] {
   const has = (list: readonly DayRange[], day: string) => list.some((r) => r.from <= day && day <= r.to);
   const months: CalendarMonth[] = [];
   for (let day = w.from; day <= w.to; day = dayPlus(day, 1)) {
      const month = day.slice(0, 7);
      if (months.at(-1)?.month !== month) months.push({ month, weeks: [] });
      const { weeks } = months[months.length - 1];
      const column = new Date(time(day)).getUTCDay();
      if (!weeks.length || column === 0) weeks.push(Array<CalendarDay | null>(7).fill(null));
      weeks[weeks.length - 1][column] = { day, state: has(inHand, day) ? 'in' : has(missing, day) ? 'open' : 'small' };
   }
   return months;
}

/** The coloured bands of one week: neighbours in the same state are one band. Pure. */
export function runsOf(week: CalendarWeek): Array<{ state: 'in' | 'open'; at: number; n: number }> {
   const out: Array<{ state: 'in' | 'open'; at: number; n: number }> = [];
   week.forEach((cell, at) => {
      if (!cell || cell.state === 'small') return;
      const last = out.at(-1);
      if (last && last.state === cell.state && last.at + last.n === at) last.n += 1;
      else out.push({ state: cell.state, at, n: 1 });
   });
   return out;
}
