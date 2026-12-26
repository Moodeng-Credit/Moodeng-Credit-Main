// Is a saved day really printed on the picture (historyDates.ts)? Made-up rows, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { anyUnsure, type DatedRow, dateDoubt, dateLinesNote, daysPrinted, doubtLine, markDates, saysDay, saysNear, settleDates, undatedPay } from './historyDates.ts';
import { PAYSLIP_LIST_NOTE } from './incomeDocs.ts';
import { STATEMENT_NOTE } from './statementRead.ts';

const TODAY = '2026-12-26';
const row = (date: string, source_text: string, amount = 100, page = 1): DatedRow & { page: number } => ({ date, source_text, amount, page });
const marks = (rows: DatedRow[]) => rows.map((r) => r.date_unsure === true);

Deno.test('days as papers print them', () => {
   const says = (t: string) => saysDay(t, '2026-11-17');
   assertEquals(['Nov 17, 2026 3:15 PM', '17 NOV', 'November 17', '2026-11-17 03:15 PM', '17-Nov-2026', 'Thu, 17 Nov 2026', '11/17/2026', '17/11/26', '17Nov26 ATM 85.00'].map(says), Array(9).fill(true));
   assertEquals(['3:15 PM Cash-in', 'Nov 2026', 'Nov 9, 2026', 'Nov 17, 2025', 'Ref No. 1117 2026 11', '', 'Marilou 17'].map(says), Array(7).fill(false));
   assertEquals(daysPrinted('Nov 17 3:15 PM'), [{ y: null, m: 11, d: 17 }]);
});

Deno.test('"03Nov26": its year is not a day', () => {
   assertEquals(daysPrinted('03Nov26 ATM'), [{ y: 2026, m: 11, d: 3 }]);
   assertEquals(saysDay('03Nov26 ATM', '2026-11-26'), false);
});

Deno.test('"Today" and "Yesterday": the day of sending or the one before, never certain; any other day is not sure', () => {
   assertEquals(['2026-12-26', '2026-12-25', '2026-12-24'].map((d) => saysNear('Today', d, TODAY)), [true, true, false]);
   assertEquals(markDates([row('2026-12-25', '3:15 PM Cash-in'), row('2026-12-08', '3:15 PM Cash-in')], ['Yesterday'], TODAY).map((r) => r.date_unsure), ['near', true]);
});

Deno.test('the top rows of a screenshot that starts in the middle of a day keep their day, marked', () => {
   const top = { ...row('2026-11-17', '9:05 PM Web Pay'), no_line: true as const };
   assertEquals(markDates([top, row('2026-11-17', '8:00 PM Load')], ['Nov 17, 2026'], TODAY), [{ ...row('2026-11-17', '9:05 PM Web Pay'), date_unsure: 'near' }, row('2026-11-17', '8:00 PM Load')]);
   assertEquals(markDates([{ ...top, source_text: 'Nov 17, 2026 9:05 PM' }], [], TODAY)[0].date_unsure, undefined);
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
   const left = (l: unknown) => anyUnsure(settleDates(rows, l));
   assertEquals(left(look({})), false);
   assertEquals(left(look({ time: '15:15' })), false);
   assertEquals([look({ day: '2026-11-22', printed: 'Nov 22' }), look({ printed: '' }), look({ printed: 'As of Dec 25, 2026' }), look({ amount: 430 }), null, {}].map(left), Array(6).fill(true));
   // The same amount on two days, no clock on the row: not known which.
   const plain = markDates([row('2026-11-23', 'Cash-in', 4300)], [], TODAY);
   assertEquals(anyUnsure(settleDates(plain, { rows: [...look({}).rows, ...look({ day: '2026-11-22', printed: 'Nov 22' }).rows] })), true);
});

Deno.test('a row with no day never gets one', () => {
   const rows = markDates([row('', '8:40 PM Send Money', -85)], ['Nov 23, 2026'], TODAY);
   assertEquals(settleDates(rows, { rows: [{ amount: -85, time: '8:40 PM', day: '2026-11-20', printed: 'Nov 20' }] })[0].date, '');
});

Deno.test('what the team reads', () => {
   assertEquals(doubtLine(dateDoubt([row('2026-11-23', '', 1, 1)])), null);
   assertEquals(doubtLine(dateDoubt([row('', '', 1, 3), { ...row('2026-11-23', '', 1, 2), date_unsure: true }])), 'no date shows on page 3, and the dates on page 2 are not sure');
   assertEquals(doubtLine(dateDoubt(null)), null);
   // One row without a day on a page of days, or a day that is near: nothing worth a word.
   assertEquals(doubtLine(dateDoubt([row('', '', 1, 1), row('2026-11-23', '', 1, 1), { ...row('2026-11-23', '', 1, 2), date_unsure: 'near' }])), null);
});

Deno.test('the pay on a row with no sure day is found by its amount', () => {
   assertEquals(undatedPay([row('', '', 9000), row('2026-11-23', '', 8000)], 9000)?.amount, 9000);
   assertEquals([undatedPay([row('2026-11-23', '', 9000), row('', '', -9000), row('', '', 8900)], 9000), undatedPay(null, 9000)], [null, null]);
});

Deno.test('one rule per upload: sign-up leaves rows with no date line empty, the others keep a day; never both', () => {
   assertStringIncludes(STATEMENT_NOTE, 'return those rows with date "" (never guess a date), and when no row on the page can be dated');
   const [signup, other] = [dateLinesNote(STATEMENT_NOTE), dateLinesNote(PAYSLIP_LIST_NOTE)];
   assertStringIncludes(signup, 'their date is "", as said above. Add "no_line"');
   assertStringIncludes(other, 'the date of the group of rows right below them');
   assert(!signup.includes('right below them') && !other.includes('as said above'));
});
