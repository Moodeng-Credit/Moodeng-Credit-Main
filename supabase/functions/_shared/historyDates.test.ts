// Is a saved day really printed on the picture (historyDates.ts)? Made-up rows, no network.
import { assertEquals } from 'jsr:@std/assert@1';
import { anyUnsure, type DatedRow, dateDoubt, daysPrinted, doubtLine, markDates, saysDay, settleDates } from './historyDates.ts';

const TODAY = '2026-12-26';
const row = (date: string, source_text: string, amount = 100, page = 1): DatedRow & { page: number } => ({ date, source_text, amount, page });
const marks = (rows: DatedRow[]) => rows.map((r) => r.date_unsure === true);

Deno.test('days as papers print them', () => {
   const says = (t: string) => saysDay(t, '2026-11-17', TODAY);
   assertEquals(['Nov 17, 2026 3:15 PM', '17 NOV', 'November 17', '2026-11-17 03:15 PM', '17-Nov-2026', 'Thu, 17 Nov 2026', '11/17/2026', '17/11/26'].map(says), Array(8).fill(true));
   assertEquals(['3:15 PM Cash-in', 'Nov 2026', 'Nov 9, 2026', 'Nov 17, 2025', 'Ref No. 1117 2026 11', '', 'Marilou 17'].map(says), Array(7).fill(false));
   assertEquals(daysPrinted('Nov 17 3:15 PM'), [{ y: null, m: 11, d: 17 }]);
});

Deno.test('"Today" is the day they sent it, or the day before', () => {
   assertEquals(['2026-12-26', '2026-12-25', '2026-12-24'].map((d) => saysDay('Today', d, TODAY)), [true, true, false]);
   assertEquals(saysDay('Yesterday', '2026-12-25', TODAY), true);
});

Deno.test('a day from the row or from a date line is fine; any other day is marked', () => {
   const rows = [row('2026-11-17', '9:05 PM Web Pay'), row('2026-11-23', '3:15 PM Cash-in'), row('2026-10-14', 'Oct 14, 2026 2:20 PM'), row('', '8:40 PM Send Money')];
   assertEquals(marks(markDates(rows, ['Nov 17, 2026', 'Nov 23, 2026'], TODAY)), [false, false, false, false]);
   assertEquals(marks(markDates(rows, undefined, TODAY)), [true, true, false, false]);
   // The row prints another day: a date line of that day does not save it.
   assertEquals(marks(markDates([row('2026-11-04', 'Nov 24, 2026 Transfer')], ['Nov 4, 2026'], TODAY)), [true]);
});

Deno.test('the second look settles a day only when it says the same, from words that say it', () => {
   const rows = markDates([row('2026-11-23', '3:15 PM Cash-in', 4300)], [], TODAY);
   const look = (over: Record<string, unknown>) => ({ rows: [{ amount: 4300, time: '3:15 PM', day: '2026-11-23', printed: 'Nov 23, 2026', ...over }] });
   const left = (l: unknown) => anyUnsure(settleDates(rows, l, TODAY));
   assertEquals(left(look({})), false);
   assertEquals(left(look({ time: '15:15' })), false);
   assertEquals([look({ day: '2026-11-22', printed: 'Nov 22' }), look({ printed: '' }), look({ printed: 'As of Dec 25, 2026' }), look({ amount: 430 }), null, {}].map(left), Array(6).fill(true));
   // The same amount on two days, no clock on the row: not known which.
   const plain = markDates([row('2026-11-23', 'Cash-in', 4300)], [], TODAY);
   assertEquals(anyUnsure(settleDates(plain, { rows: [...look({}).rows, ...look({ day: '2026-11-22', printed: 'Nov 22' }).rows] }, TODAY)), true);
});

Deno.test('a row with no day never gets one', () => {
   const rows = markDates([row('', '8:40 PM Send Money', -85)], ['Nov 23, 2026'], TODAY);
   assertEquals(settleDates(rows, { rows: [{ amount: -85, time: '8:40 PM', day: '2026-11-20', printed: 'Nov 20' }] }, TODAY)[0].date, '');
});

Deno.test('what the team reads', () => {
   assertEquals(doubtLine(dateDoubt([row('2026-11-23', '', 1, 1)])), null);
   assertEquals(doubtLine(dateDoubt([row('', '', 1, 3), { ...row('2026-11-23', '', 1, 2), date_unsure: true }])), 'no date shows on page 3, and the dates on page 2 are not sure');
   assertEquals(doubtLine(dateDoubt(null)), null);
});
