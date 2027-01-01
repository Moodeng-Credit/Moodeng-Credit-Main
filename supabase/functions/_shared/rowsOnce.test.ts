import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { gcashRefIssues } from './fileForensics.ts';
import { balanceFlags } from './incomeDocChecks.ts';
import { computeMetrics, type Extracted, mergeExtracted, normalizeExtracted } from './incomeDocs.ts';
import { rowsOnce, twiceWords } from './rowsOnce.ts';

type R = { date: string; amount: number; description: string; balance: number | null; page: number; source_text: string; date_unsure?: 'near' };
const row = (day: number, amount: number, description: string, more: Partial<R> = {}): R => ({
   date: `2026-12-${String(day).padStart(2, '0')}`,
   amount,
   description,
   balance: null,
   page: 1,
   source_text: description,
   ...more
});
const kept = (...reads: R[][]) => rowsOnce(reads).rows.length;
const doc = (transactions: R[], more: Partial<Extracted> = {}): Extracted => ({
   ...normalizeExtracted({ readable: true, doc_type: 'gcash_history', institution: 'GCash', currency: 'PHP', transactions }),
   ...more
});

Deno.test('a PDF and screenshots of the same days: every payment once, and the balance still adds up', () => {
   const ref = (n: number) => `Ref No. 90000000000${n}0`;
   const pdf = [
      row(14, 5000, `Received from Sample Store ${ref(1)}`, { balance: 5100, source_text: 'Dec 14 9000000000010 5,000.00 5,100.00' }),
      row(15, -100, `Buy load ${ref(2)}`, { balance: 5000 }),
      // the read of the PDF missed the -56 here
      row(15, -44, `Cash out ${ref(3)}`, { balance: 4900, page: 2 })
   ];
   const shot = [
      row(14, 5000, 'Received from Sample Store', { page: 3, source_text: 'Received from Sample Store Dec 14, 2026 6:59 AM +5,000.00' }),
      row(15, -100, 'Buy load', { page: 3, source_text: 'Buy load 7:10 AM' }),
      row(15, -56, 'Sample fare', { page: 3, source_text: 'Sample fare 7:23 AM' }),
      row(15, -44, 'Cash out', { page: 3, source_text: 'Cash out 8:01 AM' })
   ];
   for (const reads of [
      [pdf, shot],
      [shot, pdf]
   ]) {
      const m = mergeExtracted(reads.map((r) => doc(r)));
      assertEquals(
         m.transactions.map((t) => [t.amount, t.balance]),
         [
            [5000, 5100],
            [-100, 5000],
            [-56, null],
            [-44, 4900]
         ]
      );
      assertEquals([m.rows_twice, computeMetrics(m).total_in], [3, 5000]);
      assertEquals([balanceFlags(m, false), gcashRefIssues(m.transactions).repeated], [[], []]);
   }
});

Deno.test('the same screenshot five times is one screenshot, with two equal rows on it still two', () => {
   const shot = (page: number) => [
      row(1, -100, 'Buy load', { page }),
      row(1, -100, 'Buy load', { page }),
      row(2, 900, 'Received from Sample Store', { page })
   ];
   assertEquals(kept(...[1, 2, 3, 4, 5].map(shot)), 3);
   assertEquals(kept([1, 2, 3, 4, 5].flatMap(shot)), 3);
});

Deno.test('two real equal payments on one day', () => {
   const load = (source_text: string, page: number, balance: number | null = null, description = 'Buy load') =>
      row(3, -100, description, { page, balance, source_text });
   assertEquals(kept([load('Ref No. 9000000000010', 1)], [load('Ref No. 9000000000020', 2)]), 2, 'another number');
   assertEquals(kept([load('9:01 AM', 1)], [load('4:40 PM', 2)]), 2, 'another time');
   assertEquals(kept([load('', 1, 500)], [load('', 2, 400)]), 2, 'another balance');
   assertEquals(kept([load('', 1, null, 'Pay Store A')], [load('', 2, null, 'Pay Store B')]), 2, 'other words');
   assertEquals(kept([load('', 1, 500, 'Pay Store A')], [load('', 2, null, 'Pay Store B')]), 2, 'other words, one with a balance');
   // no number, no time: both on one page, and a second file shows one or both of them again
   const two = (page: number) => [load('', page), load('', page)];
   assertEquals([kept(two(1)), kept(two(1), [load('', 2)]), kept(two(1), two(2)), kept([load('', 2)], two(1))], [2, 2, 2, 2]);
   const pdf = [load('', 1, 500), load('', 1, 400)];
   assertEquals([kept(pdf, two(2)), kept(two(2), pdf), kept(pdf, [load('', 2)])], [2, 2, 2]);
   // money in, out and in again: the same balance, with another number and another time
   assertEquals(kept([load('Ref No. 9000000000010 9:01 AM', 1, 500)], [load('Ref No. 9000000000020 4:40 PM', 2, 500)]), 2);
   // an account number that is on every row says nothing
   assertEquals(kept([load('from 123456789012', 1, null, 'Store A')], [load('from 123456789012', 2, null, 'Store B')]), 2);
});

Deno.test('a row two photos share: once, however each photo words it', () => {
   const at = (description: string, source_text: string, page: number) => row(4, 3100, description, { source_text, page });
   assertEquals(kept([at('1:15 PM Cashin from Sample Bank', '1:15 PM', 1)], [at('Cash in', '13:15', 2)]), 1);
   assertEquals(kept([at('Cash in', '1:15', 1)], [at('Cash in', '1:15 PM', 2)]), 1, 'no AM or PM on one of them');
   assertEquals(kept([at('Received Ref No. 9000 000 000010', '', 1)], [at('Sample Store', 'Ref No. 9000000000010', 2)]), 1);
   // the time decides which of two is the copy: the second photo shows the later one again, and one more
   const load = (time: string, page: number) => row(5, -100, 'Buy load', { page, source_text: `Buy load ${time}` });
   assertEquals(kept([load('9:01 AM', 1), load('9:30 AM', 1)], [load('9:30 AM', 2), load('9:55 AM', 2)]), 3);
});

Deno.test('the team is told how many', () => {
   assertEquals(twiceWords(12, true), '12 rows came twice (PDF and screenshots) and were counted once');
   assertEquals([twiceWords(1, false), twiceWords(undefined, true)], ['1 row came twice (pages that overlap) and was counted once', null]);
});

Deno.test('the top row of a screenshot, its date line above the picture: once, on its own day', () => {
   const sure = row(9, -120, 'Payment to Sample Store 2:31 PM');
   // The next picture starts under the date line of the 9th, so the row got the day of the group below it.
   const top = row(7, -120, 'Payment to Sample Store 2:31 PM', { page: 2, date_unsure: 'near' });
   const { rows, copies } = rowsOnce([[sure], [top, row(7, -50, 'Buy load 9:00 AM', { page: 2 })]]);
   assertEquals([rows.map((r) => [r.date, r.amount]), copies.length], [[['2026-12-09', -120], ['2026-12-07', -50]], 1]);
   // Whichever picture comes first.
   assertEquals(rowsOnce([[top], [sure]]).rows.map((r) => r.date), ['2026-12-09']);
});

Deno.test('a top row that is a payment of its own stays', () => {
   const top = (more: Partial<R>) => row(7, -120, 'Payment to Sample Store 2:31 PM', { page: 2, date_unsure: 'near', ...more });
   const sure = row(9, -120, 'Payment to Sample Store 2:31 PM');
   assertEquals(kept([sure], [top({ description: 'Payment to Sample Store 2:35 PM', source_text: '' })]), 2);
   assertEquals(kept([sure], [top({ description: 'Payment to Other Shop 2:31 PM', source_text: '' })]), 2);
   assertEquals(kept([sure], [top({ amount: -121 })]), 2);
   // No time and no number: the words alone are not enough.
   assertEquals(kept([row(9, -120, 'Buy load')], [row(7, -120, 'Buy load', { page: 2, date_unsure: 'near' })]), 2);
   // More than a week away.
   assertEquals(kept([row(20, -120, 'Payment to Sample Store 2:31 PM')], [top({})]), 2);
   // Both days are printed: two payments.
   assertEquals(kept([sure], [top({ date_unsure: undefined })]), 2);
});
