// Dev preview and tests: a history that asks for days of one month or another (@/lib/monthPicture). Made-up dates. `today` = the
// day to set the clock to; `month` = the month the picture shows.
import type { Paper } from '@/lib/papersStep';
import type { DayRange } from '@/lib/twoMonths';

type MonthState = { today: string; month: number; paper: Paper };
const day = (at: string, add: number) => new Date(Date.parse(`${at}T00:00:00Z`) + add * 86_400_000).toISOString().slice(0, 10);
/** The last 30 days are asked; all but the last `missing` of them are here. */
const lastDays = (today: string, missing: number): Paper => row(today, { from: day(today, -29), to: day(today, -missing) });
const row = (today: string, ...seen: DayRange[]): Paper => ({
   id: 'papers_history',
   label: 'One month of GCash or bank history',
   hint: 'The last 30 days, or last month’s full statement, with the dates showing',
   state: 'missing',
   code: null,
   days: null,
   doc: null,
   window: { from: day(today, -29), to: today, seen, app: 'gcash' }
});

/** month-1 … month-12: ten days missing up to the 28th of that month. */
export const MONTH_STATES: Record<string, MonthState> = Object.fromEntries(
   Array.from({ length: 12 }, (_, i) => {
      const today = `2026-${String(i + 1).padStart(2, '0')}-28`;
      return [String(i + 1), { today, month: i + 1, paper: lastDays(today, 10) }];
   })
);
