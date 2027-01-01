// Dev preview and tests: a one-month history that says plain "missing" while we hold some of its days (heldMonth in
// @/lib/paperFaults). The shapes are from live, the dates are made up. Look at them with the clock at 31 Dec 2026.
import type { Paper, SawApp } from '@/lib/papersStep';
import type { DayRange } from '@/lib/twoMonths';

const ASKED = { from: '2026-12-02', to: '2026-12-31' };
const row = (...seen: DayRange[]): Paper => ({
   id: 'papers_history',
   label: 'One month of GCash or bank history',
   hint: 'The last 30 days, or last month’s full statement, with the dates showing',
   state: 'missing',
   code: null,
   days: null,
   doc: null,
   window: { ...ASKED, seen }
});
const dec = (from: number, to: number): DayRange => ({
   from: `2026-12-${String(from).padStart(2, '0')}`,
   to: `2026-12-${String(to).padStart(2, '0')}`
});

/** Their list stops on a day before today: the 30 days end there. */
const upTo = (window: DayRange, ...seen: DayRange[]): Paper => ({ ...row(), window: { ...window, seen } });
const from = (app: SawApp, paper: Paper): Paper => ({ ...paper, window: { ...paper.window!, app } });

export const HELD_STATES: Record<string, Paper> = {
   'first-22': row(dec(2, 23)),
   'first-8': row(dec(2, 9)),
   'first-11': row(dec(2, 12)),
   'middle-4': row(dec(7, 10)),
   'late-3': row(dec(23, 25)),
   'late-2': row(dec(23, 24)),
   'last-22': row(dec(10, 31)),
   'middle-10': row(dec(8, 17)),
   'two-stretches': row(dec(2, 10), dec(18, 31)),
   'four-holes': row(dec(6, 8), dec(13, 15), dec(20, 22)),
   // The server says which app the days came from.
   'gcash-first-22': from('gcash', row(dec(2, 23))),
   // A long bank name, a hole in the middle: both extra lines on one card.
   'securitybank-two-stretches': from('securitybank', row(dec(2, 10), dec(18, 31))),
   'gcash-two-stretches': from('gcash', row(dec(2, 10), dec(18, 31))),
   'gotyme-two-stretches': from('gotyme', row(dec(2, 10), dec(18, 31))),
   'unionbank-middle-10': from('unionbank', row(dec(8, 17))),
   'quiet-since-23': from('gcash', upTo({ from: '2026-11-24', to: '2026-12-23' }, dec(2, 23))),
   'quiet-three-weeks': from('gcash', upTo({ from: '2026-11-11', to: '2026-12-10' }, { from: '2026-11-20', to: '2026-12-10' })),
   'quiet-few': upTo({ from: '2026-11-26', to: '2026-12-25' }, dec(23, 25)),
   'gcash-late-3': from('gcash', row(dec(23, 25)))
};
