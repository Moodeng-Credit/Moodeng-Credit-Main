// Rows our reader lost, put back from the text of the PDF. Every name and number here is made up.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { balanceBreakRefs, dayIn } from './balanceOrder.ts';
import { balanceFlags, closeGap, dropInterestTable } from './incomeDocChecks.ts';
import { mergeExtracted, readIncomeDoc, withRowsOfFile } from './incomeDocs.ts';
import { type TextRow, withLostRows } from './rowsFromText.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const PEOPLE = ['Payment to Tindahan Uno', 'Send money to Ana R.', 'Buy load', 'Payment to LUCKY SPIN'];
/** A long wallet list that goes back to 0.06 again and again. */
const paper: TextRow[] = [];
let balance = 0.06;
for (let i = 0; i < 120; i++) {
   const amount = i % 2 ? -50 : 50;
   balance = Math.round((balance + amount) * 100) / 100;
   const date = `2026-11-${String(1 + Math.floor(i / 20)).padStart(2, '0')}`;
   paper.push({ date, amount, balance, description: i % 2 ? PEOPLE[i % 4] : 'Received from Jose S.', page: 1 + Math.floor(i / 30), source_text: '' });
}
const line = (r: TextRow, i: number) => `  ${r.date} 0${1 + (i % 9)}:15 PM   ${r.description}   90000000${10000 + i}   ${Math.abs(r.amount).toFixed(2)}      ${(r.balance as number).toFixed(2)}`;
const pagesOf = (rows: TextRow[]) => [1, 2, 3, 4].map((page) => ({ page, text: `Date Description Debit Credit Balance\n${rows.flatMap((r, i) => (r.page === page ? [line(r, i)] : [])).join('\n')}\nPage ${page} of 4` }));
const plain = (rows: TextRow[]) => rows.map((r) => [r.date, r.amount, r.balance]);
const without = (rows: TextRow[], ...gone: number[]) => rows.filter((_r, i) => !gone.includes(i));

Deno.test('why they went missing: the same amount and balance on two pages of one PDF was taken for one payment', () => {
   const read = (from: number): Any => ({ readable: true, doc_type: 'gcash_history', transactions: paper.filter((r) => r.page === from || r.page === from + 1), fields: [], visual_anomalies: [], opening_balance: null, closing_balance: null });
   const reads = [read(1), read(3)];
   assert(mergeExtracted(reads).transactions.length < 120, 'two pictures may overlap: there it stays one');
   assertEquals(mergeExtracted(reads, () => 0).transactions.length, 120);
   // Two files of the same days still count once.
   assert(mergeExtracted(reads, (page) => page).transactions.length < 120);
});

Deno.test('lost rows come back from the text, in their place, with their day and words; whichever way the list runs', () => {
   const pages = pagesOf(paper);
   assertEquals(withLostRows(paper, pages), { rows: paper, added: 0, fixed: 0 });
   // One, a pair that leaves no gap in the balance, and one on each side of a page.
   for (const gone of [[7], [40, 41], [29], [30], [29, 30, 31], [3, 50, 51, 52, 90]]) {
      const got = withLostRows(without(paper, ...gone), pages);
      assertEquals([got.added, plain(got.rows)], [gone.length, plain(paper)], String(gone));
   }
   const back = withLostRows(without(paper, 7), pages).rows[7];
   assertEquals([back.description.startsWith('Payment to LUCKY SPIN'), back.page], [true, 1], 'a bet that was lost is looked at again');
   const down = [...paper].reverse().map((r) => ({ ...r, page: 5 - r.page }));
   const newest = withLostRows(without(down, 9, 60, 61), pagesOf(down));
   assertEquals([newest.added, plain(newest.rows)], [3, plain(down)]);
   // The file lists the newest first, our list the oldest.
   const turned = withLostRows(without(paper, 9, 60), pagesOf(down));
   assertEquals([turned.added, plain(turned.rows)], [2, plain(paper)]);
});

Deno.test('a day on the line above or a name that wraps; a day nobody can know is not made up', () => {
   const rows = paper.slice(0, 20).map((r) => ({ ...r, page: 1 }));
   const wrapped = [{ page: 1, text: rows.map((r, i) => `Nov ${1 + Math.floor(i / 20)}, 2026    Payment to Aling   ${Math.abs(r.amount).toFixed(2)}   ${(r.balance as number).toFixed(2)}\n2:15 PM   Nena Store`).join('\n') }];
   const got = withLostRows(without(rows, 5), wrapped);
   assertEquals([got.added, got.rows[5].date, got.rows[5].description], [1, '2026-11-01', 'Payment to Aling Nena Store']);
   const noDay = [{ page: 1, text: rows.map((r) => `Payment ${Math.abs(r.amount).toFixed(2)} ${(r.balance as number).toFixed(2)}`).join('\n') }];
   assertEquals(withLostRows(without(rows, 5), noDay).added, 1, 'both neighbours are of one day');
   const two = rows.map((r, i) => (i > 5 ? { ...r, date: '2026-11-02' } : r));
   assertEquals(withLostRows(without(two, 5), noDay).added, 0, 'the last of one day or the first of the next?');
   assertEquals([dayIn('Dec 5, 2026 x'), dayIn('5 December 2026'), dayIn('2026-12-05 03:11'), dayIn('Feb 30, 2026'), dayIn('05/12/2026'), dayIn('x')], ['2026-12-05', '2026-12-05', '2026-12-05', null, null, null]);
});

Deno.test('a number we copied wrong gets the one of the file; a row the file does not have is never made', () => {
   const pages = pagesOf(paper);
   const wrong = paper.map((r, i) => (i === 33 ? { ...r, balance: 500.06 } : i === 70 ? { ...r, amount: 80 } : r));
   const got = withLostRows(wrong, pages);
   assertEquals([got.added, got.fixed, plain(got.rows)], [0, 2, plain(paper)]);
   // A screenshot of the same days has it already, without a balance: the file's row takes its place, the money is not counted twice.
   const shown = [...without(paper, 7), { ...paper[7], balance: null, page: 9, description: 'LUCKY SPIN' }];
   const once = withLostRows(shown, pages);
   assertEquals([once.added, once.fixed, plain(once.rows)], [0, 1, plain(paper)]);
   // A row taken out of the paper itself: the file has it nowhere, the place stays.
   const cut = without(paper, 11);
   assertEquals(withLostRows(cut, pagesOf(cut)).added, 0);
   assert(balanceBreakRefs(cut).length > 0);
   // Changed on the paper itself: our rows say the same as the file.
   const edited = paper.map((r, i) => (i === 33 ? { ...r, balance: 9_000.06 } : r));
   assertEquals(withLostRows(edited, pagesOf(edited)), { rows: edited, added: 0, fixed: 0 });
   assertEquals(withLostRows(cut, [{ page: 1, text: '' }]).added, 0);
});

Deno.test('every account of a send, and the read says how many', () => {
   const doc: Any = { transactions: without(paper, 7), accounts: [{ transactions: without(paper, 8, 9) }] };
   const got = withRowsOfFile(doc, pagesOf(paper));
   assertEquals([got.added, got.doc.rows_from_text, got.doc.transactions.length, got.doc.accounts?.[0].transactions.length], [3, 3, 120, 120]);
   assertEquals(withRowsOfFile({ transactions: paper } as Any, pagesOf(paper)).doc, { transactions: paper });
});

Deno.test('the closing balance: interest kept apart, and a row only the file has, are no red mark; a sum that is really off is one', () => {
   const bare = (d: number, amount: number, description = 'Transfer', balance: number | null = null) => ({ date: `2026-11-${String(d).padStart(2, '0')}`, amount, balance, description, page: 1, source_text: '' });
   const rows = [bare(3, 5000), bare(10, -3900), bare(12, -200), bare(14, -300)];
   const interest = Array.from({ length: 12 }, (_, i) => bare(15 + i, 0.4, 'Interest (gross 0.50)', 600));
   const doc = (transactions: Any[], closing_balance: number): Any => ({ doc_type: 'bank_statement', opening_balance: 100, closing_balance, transactions });
   const codes = (d: Any, text = '') => balanceFlags(d, false, text).map((f) => f.code);
   const apart = dropInterestTable(doc([...rows, ...interest], 704.8));
   assertEquals([apart.transactions.length, apart.interest_apart, codes(apart)], [4, 4.8, []]);
   assertEquals(codes(dropInterestTable(doc([...rows, ...interest], 700))), [], 'or the closing balance is without it');
   assertEquals(codes(dropInterestTable(doc([...rows, ...interest], 900))), ['balance_math']);
   const text = ['Opening balance 100.00', ...[...rows, bare(12, -200)].map((r) => `Nov ${Number(r.date.slice(8))}, 2026 Transfer ${Math.abs(r.amount).toFixed(2)}`)].join('\n');
   assertEquals([codes(doc(rows, 500)), codes(doc(rows, 500), text), codes(doc(rows, 450), text)], [['balance_math'], ['rows_incomplete'], ['balance_math']]);
   assertEquals(closeGap(doc(rows, 500), { causes: {}, still: [] }), -200);
});

Deno.test('from the PDF to the read: the AI leaves two rows out, the read has them', async () => {
   const rows = paper.slice(0, 40).map((r) => ({ ...r, page: 1 }));
   const short = without(rows, 7, 21);
   const real = globalThis.fetch;
   globalThis.fetch = ((u: Any) => {
      const answer = { readable: true, doc_type: 'gcash_history', holder_name: 'Maria Santos', institution: 'GCash', currency: 'PHP', opening_balance: 0.06, closing_balance: 0.06, transactions: short, fields: [], visual_anomalies: [] };
      return Promise.resolve(String(u?.url ?? u).includes('supabase') ? Response.json([]) : Response.json({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }], usage: {} }));
   }) as typeof fetch;
   try {
      const { doc } = await readIncomeDoc('k', [{ name: 'a.pdf', mime: 'application/pdf', bytes: makeStatementPdf(rows.map(line)) }] as Any);
      assertEquals([doc?.rows_from_text, plain(doc?.transactions as Any)], [2, plain(rows)]);
   } finally {
      globalThis.fetch = real;
   }
});
