import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   balanceBreaks,
   balanceSigns,
   dateOrder,
   dedupeRows,
   mergePrinted,
   printedOf,
   type ReaderRow,
   reconcile,
   referenceOf,
   timeOf,
   toReaderRow
} from './statementChecks.ts';

// Made-up rows: opening 100, then +500, −200, +50, −300 (oldest first).
const row = (date: string, time: string, amount: number, balance: number | null, reference: string | null): ReaderRow => ({
   date,
   time,
   description: amount > 0 ? 'Transfer from 09000000001 to 09170000000' : 'Payment to Puregold',
   reference,
   amount,
   balance,
   page: 1,
   source_text: ''
});
const oldestFirst = (): ReaderRow[] => [
   row('2026-11-01', '09:00', 500, 600, '1000000000001'),
   row('2026-11-02', '10:00', -200, 400, '1000000000002'),
   row('2026-11-03', '11:00', 50, 450, '1000000000003'),
   row('2026-11-04', '12:00', -300, 150, '1000000000004')
];

Deno.test('referenceOf: "Ref No." when printed, else a lone 13-digit run; a phone number is never taken', () => {
   assertEquals(referenceOf('Nov 3 Received GCash Ref No. 1234 567 890123 +500.00'), '1234567890123');
   assertEquals(referenceOf('2026-11-03 06:53 PM Transfer from 09001234567 to 09170000000 7472487163264 1,911.66'), '7472487163264');
   assertEquals(referenceOf('Transfer from 09001234567 to 09170000000'), null);
});

Deno.test('timeOf: 12-hour and 24-hour clock times → HH:MM', () => {
   assertEquals(timeOf('2026-11-03 06:53 PM'), '18:53');
   assertEquals(timeOf('12:05 AM'), '00:05');
   assertEquals(timeOf('at 09:15'), '09:15');
   assertEquals(timeOf('no time here 1,250.00'), null);
});

Deno.test("toReaderRow: a Gemini row's own reference and time win over the printed text", () => {
   const r = toReaderRow(
      { date: '2026-11-03', description: 'x', amount: -5, balance: 1, page: 2, source_text: '2026-11-03 01:00 AM 9999999999999' },
      { reference: '1111 222 3333 444', time: '06:53 PM' }
   );
   assertEquals([r.reference, r.time, r.page], ['11112223333444', '18:53', 2]);
   assertEquals(
      toReaderRow({
         date: '2026-11-03',
         description: 'x',
         amount: -5,
         balance: 1,
         page: 1,
         source_text: '2026-11-03 01:00 AM 9999999999999'
      }).reference,
      '9999999999999'
   );
});

Deno.test('dedupeRows: same reference, or same date+time+amount+balance with a misread reference, kept once in read order', () => {
   const rows = oldestFirst();
   const again = [{ ...rows[1] }, { ...rows[2], reference: '1000000000099' }, row('2026-11-05', '08:00', 10, 160, null)];
   const out = dedupeRows([...rows, ...again]);
   assertEquals(out.dropped, 2);
   assertEquals(
      out.rows.map((r) => r.date),
      ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']
   );
});

Deno.test('balanceSigns: oldest first — money in read as money out is turned back by the balance', () => {
   const read = oldestFirst();
   read[0] = { ...read[0], amount: -500 }; // first row: no row before it, can't be checked
   read[2] = { ...read[2], amount: -50 };
   read[3] = { ...read[3], amount: 300 };
   const out = balanceSigns(read);
   assertEquals(out.direction, 'oldest_first');
   assertEquals(out.flipped, 2);
   assertEquals(out.checked, 3);
   assertEquals(
      out.rows.map((r) => r.amount),
      [-500, -200, 50, -300]
   );
   assertEquals(read[2].amount, -50); // the reader's copy is left as it was
});

Deno.test('balanceSigns: newest first (GCash app style) works the same way', () => {
   const read = oldestFirst().reverse();
   read[0] = { ...read[0], amount: 300 }; // was −300
   read[1] = { ...read[1], amount: -50 }; // was +50
   const out = balanceSigns(read);
   assertEquals(out.direction, 'newest_first');
   assertEquals(out.flipped, 2);
   assertEquals(
      out.rows.map((r) => r.amount),
      [-300, 50, -200, 500]
   );
});

Deno.test('balanceSigns: an amount that does not match the balance change is left alone', () => {
   const read = oldestFirst();
   read[2] = { ...read[2], amount: -75 };
   const out = balanceSigns(read);
   assertEquals(out.flipped, 0);
   assertEquals(out.rows[2].amount, -75);
});

Deno.test('reconcile: rows that add up to the printed totals', () => {
   const r = reconcile(
      oldestFirst(),
      { total_debit: 500, total_credit: 550, ending_balance: 150 },
      { period_start: '2026-11-01', period_end: '2026-11-05' }
   );
   assertEquals(r.adds_up, 'yes');
   assertEquals([r.money_in, r.money_out, r.lowest_balance, r.ending_balance_rows], [550, 500, 150, 150]);
   assertEquals(r.below_zero, false);
   assertEquals(r.period.covered, true);
   assertEquals(r.order, { order: 'oldest_first', out_of_order: 0 });
   assertEquals(r.balance_breaks, 0);
   assertEquals(r.edit_flags, []);
});

Deno.test('reconcile: a wrong sign, a negative balance, rows out of order and a missing month end are all reported', () => {
   const rows = oldestFirst();
   rows[2] = { ...rows[2], amount: -50, balance: -450 };
   [rows[0], rows[1]] = [rows[1], rows[0]];
   const r = reconcile(
      rows,
      { total_debit: 500, total_credit: 550, ending_balance: null },
      { period_start: '2026-11-01', period_end: '2026-11-30' }
   );
   assertEquals(r.adds_up, 'no');
   assertEquals(r.totals.ending.printed, null);
   assertEquals(r.below_zero, true);
   assertEquals(r.below_zero_rows, 1);
   assertEquals(r.order.order, 'mixed');
   assertEquals(r.period.covered, false);
   assert(r.balance_breaks >= 2);
   assert(r.edit_flags.some((f) => f.code === 'running_balance'));
});

Deno.test('reconcile: no totals read; newest-first ending balance is the top row', () => {
   const r = reconcile([...oldestFirst()].reverse(), null);
   assertEquals(r.adds_up, 'no_totals');
   assertEquals(r.ending_balance_rows, 150);
   assertEquals(r.period.covered, null);
});

Deno.test('balanceBreaks: counts every break (runChecks names only six)', () => {
   const rows: ReaderRow[] = [];
   for (let i = 0; i < 10; i++) rows.push(row(`2026-11-${String(i + 1).padStart(2, '0')}`, '09:00', 10, i * 1000, null));
   assertEquals(balanceBreaks(rows), 9);
});

Deno.test('printedOf / mergePrinted: numbers or printed text; the last read that shows a total wins', () => {
   assertEquals(printedOf({ total_debit: '1,234.50', total_credit: null, ending_balance: 'PHP 10.00' }), {
      total_debit: 1234.5,
      total_credit: null,
      ending_balance: 10
   });
   assertEquals(printedOf({ total_debit: null }), null);
   assertEquals(printedOf(null), null);
   assertEquals(
      mergePrinted([
         { total_debit: 1, total_credit: 2, ending_balance: null },
         null,
         { total_debit: 5, total_credit: null, ending_balance: 9 }
      ]),
      { total_debit: 5, total_credit: 2, ending_balance: 9 }
   );
   assertEquals(mergePrinted([null, null]), null);
});

Deno.test('dateOrder: oldest first, newest first, mixed', () => {
   assertEquals(dateOrder(oldestFirst()).order, 'oldest_first');
   assertEquals(dateOrder([...oldestFirst()].reverse()).order, 'newest_first');
   const mixed = oldestFirst();
   [mixed[1], mixed[2]] = [mixed[2], mixed[1]];
   assertEquals(dateOrder(mixed), { order: 'mixed', out_of_order: 1 });
});
