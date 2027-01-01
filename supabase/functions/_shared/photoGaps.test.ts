import { assertEquals } from 'jsr:@std/assert@1';

import { type Extracted, historyOnFile, readIncomeDoc, withUnseen } from './incomeDocs.ts';
import { datesOf, type GapRow, pageDays, photoGaps, tailCut, unseenDays } from './photoGaps.ts';
import { toIntakeRead } from './intakeRead.ts';
import { historyDays } from './intakeCards.ts';

// Invented rows only.
const row = (date: string, page: number, amount = 100, balance: number | null = null): GapRow => ({ date, page, amount, balance });

Deno.test('a photo from last year next to one from this week: the year between them is not shown', () => {
   const gaps = photoGaps([row('2025-11-02', 1), row('2025-11-04', 1), row('2026-11-28', 2), row('2026-12-07', 2)]);
   assertEquals(gaps, [{ from: '2025-11-05', to: '2026-11-27' }]);
   // 401 days first to last, 3 + 10 really shown
   assertEquals(401 - unseenDays(gaps, '2025-11-02', '2026-12-07'), 13);
});

Deno.test('a quiet stretch inside one photo counts: nothing is missing between its rows', () => {
   assertEquals(photoGaps([row('2026-11-01', 1), row('2026-11-25', 1)]), []);
   // a third photo that spans the stretch between the other two
   assertEquals(photoGaps([row('2026-11-01', 1), row('2026-11-25', 2), row('2026-11-01', 3), row('2026-11-25', 3)]), []);
});

Deno.test('photos that follow each other, or leave out less than 7 days, have no gap', () => {
   assertEquals(photoGaps([row('2026-11-01', 1), row('2026-11-10', 1), row('2026-11-10', 2), row('2026-11-20', 2)]), []);
   assertEquals(photoGaps([row('2026-11-10', 1), row('2026-11-17', 2)]), []); // 6 days
   assertEquals(photoGaps([row('2026-11-10', 1), row('2026-11-18', 2)]), [{ from: '2026-11-11', to: '2026-11-17' }]); // 7
});

Deno.test('pages whose balance joins up have nothing missing between them', () => {
   assertEquals(photoGaps([row('2026-11-02', 1, 500, 1500), row('2026-11-20', 2, -200, 1300)]), []);
   assertEquals(photoGaps([row('2026-11-02', 1, 500, 1500), row('2026-11-20', 2, -200, 900)]).length, 1);
});

Deno.test("a PDF's printed dates count whole, next to a photo", () => {
   const rows = [row('2026-11-02', 1), row('2026-11-12', 2), row('2026-12-03', 3)];
   const pdf = datesOf([{ period_start: '2026-11-01', period_end: '2026-11-30', transactions: rows.slice(0, 2) }])!;
   assertEquals(pdf, { from: '2026-11-01', to: '2026-11-30' });
   assertEquals(photoGaps(rows, new Map([[1, pdf], [2, pdf]])), []);
   assertEquals(photoGaps(rows).length, 2);
});

Deno.test('photos out of order, rows with no date or no page: no crash, no made-up gap', () => {
   assertEquals(photoGaps([row('2026-12-01', 1), row('2026-11-01', 2)]), [{ from: '2026-11-02', to: '2026-11-30' }]);
   assertEquals(photoGaps([]), []);
   assertEquals(photoGaps([{ date: null, page: 1 }, { date: '2026-11-01' }, { date: 'x', page: 2 }, { date: '2026-11-30' }]), []);
   assertEquals(unseenDays(undefined, '2026-11-01', '2026-11-30'), 0);
   assertEquals(unseenDays([null, {}, { from: '2026-11-25', to: '2026-12-05' }], '2026-11-01', '2026-11-30'), 6);
});

const tx = (date: string, page: number): Extracted['transactions'][number] => ({ date, page, amount: 500, balance: null, description: 'Received from A', source_text: date });
const history = (transactions: Extracted['transactions'], more: Partial<Extracted> = {}): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: null,
   institution: 'GCash',
   currency: 'PHP',
   period_start: transactions[0].date,
   period_end: transactions[transactions.length - 1].date,
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   visual_anomalies: [],
   transactions,
   ...more
});

Deno.test('a paper keeps the stretches its photos leave out, each account on its own', () => {
   const whole = history([tx('2026-11-01', 1), tx('2026-11-30', 1)]);
   assertEquals(withUnseen(whole), whole); // the same read, nothing added
   const holed = withUnseen(history([tx('2026-11-10', 1), tx('2026-11-11', 1), tx('2026-12-07', 2), tx('2026-12-10', 2)]));
   assertEquals(holed.unseen, [{ from: '2026-11-12', to: '2026-12-06' }]);
   const two = withUnseen({
      ...whole,
      accounts: [{ ...history([tx('2026-10-01', 2), tx('2026-12-01', 3)]), from_photos: true }]
   });
   assertEquals([two.unseen, two.accounts![0].unseen], [undefined, [{ from: '2026-10-02', to: '2026-11-30' }]]);
   const slip = { ...holed, doc_type: 'payslip' as const };
   delete slip.unseen;
   assertEquals(withUnseen(slip).unseen, undefined);
});

Deno.test('a month on file: the days no photo shows are taken off', () => {
   const doc = { doc_type: 'bank_statement', verdict: 'needs_review', decision: null, created_at: '2026-12-15T02:00:00Z', period_start: '2026-11-10', period_end: '2026-12-10' };
   assertEquals(historyOnFile([doc], []), true);
   assertEquals(historyOnFile([{ ...doc, unseen: [{ from: '2026-11-12', to: '2026-12-06' }] }], []), false);
   assertEquals(historyOnFile([{ ...doc, period_start: '2026-10-01', unseen: [{ from: '2026-11-12', to: '2026-11-20' }] }], []), true);
});

Deno.test('a sign-up history with a hole: shown_days, and only then', () => {
   const read = (d: Extracted) =>
      toIntakeRead('proof', 'p', { readable: true, doc_type: d.doc_type, currency: 'PHP', period_start: d.period_start, period_end: d.period_end, warnings: [], monthly_in: 1000 } as never, d, { today: '2026-12-14' });
   const holed = read(withUnseen(history([tx('2025-11-02', 1), tx('2025-11-04', 1), tx('2026-11-28', 2), tx('2026-12-07', 2)])));
   assertEquals([holed.period_days, holed.shown_days, historyDays(holed)], [401, 13, 13]);
   const whole = read(withUnseen(history([tx('2026-11-01', 1), tx('2026-11-30', 1)])));
   assertEquals('shown_days' in whole, false);
   assertEquals(historyDays(whole), 30);
});

// A small text PDF, one line per page (made up).
const manyPagePdf = (pageLines: string[]): Uint8Array<ArrayBuffer> => {
   const objs: string[] = [];
   const add = (body: string) => objs.push(body);
   add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
   const contents = pageLines.map((line) => {
      const stream = `BT /F1 9 Tf 40 780 Td (${line}) Tj ET`;
      return add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
   });
   const pagesId = objs.length + pageLines.length + 1;
   const kids = contents.map((c) => add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 842] /Contents ${c} 0 R /Resources << /Font << /F1 1 0 R >> >> >>`));
   add(`<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`);
   const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
   let out = '%PDF-1.4\n';
   const offsets: number[] = [];
   objs.forEach((o, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
   });
   const xref = out.length;
   out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
   out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
   return new TextEncoder().encode(out) as Uint8Array<ArrayBuffer>;
};

Deno.test({
   name: 'the whole reader, a PDF next to photos: the pages of the PDF count its printed dates, only the photos can leave a hole',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      // The PDF covers all of November with two rows, one per page, 17 quiet days apart. Two photos follow: Dec 2, Dec 20.
      const pdf = manyPagePdf(['TESTPDF GCash transaction history 2026-11-02 Received 500.00', 'TESTPDF GCash transaction history 2026-11-20 Received 500.00']);
      const photo = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, n]) as Uint8Array<ArrayBuffer>;
      const real = globalThis.fetch;
      globalThis.fetch = ((_u: unknown, i?: RequestInit) => {
         const inPdf = String(i?.body ?? '').includes('TESTPDF');
         const answer = inPdf
            ? { ...history([tx('2026-11-02', 1), tx('2026-11-20', 2)]), period_start: '2026-11-01', period_end: '2026-11-30' }
            : history([tx('2026-12-02', 1), tx('2026-12-20', 2)]); // pages counted from 1 again
         return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }] })));
      }) as typeof fetch;
      try {
         const files = [
            { name: 'nov.pdf', mime: 'application/pdf', bytes: pdf },
            { name: 'a.png', mime: 'image/png', bytes: photo(1) },
            { name: 'b.png', mime: 'image/png', bytes: photo(2) }
         ];
         const { doc } = await readIncomeDoc('key', files, { splitAccounts: true });
         const gaps = [doc?.unseen, ...(doc?.accounts ?? []).map((a) => a.unseen)].filter(Boolean);
         assertEquals(gaps, [[{ from: '2026-12-03', to: '2026-12-19' }]]);
         // Read together without the split: the PDF's dates are not known apart, nothing is taken off.
         assertEquals((await readIncomeDoc('key', files)).doc?.unseen, undefined);
      } finally {
         globalThis.fetch = real;
      }
   }
});

// 2026-12-24: page 1 of 7 of a bank statement counted as 29 days.
const paged = (over: Record<string, unknown> = {}) => ({
   period_end: '2026-11-30',
   opening_balance: 1000,
   closing_balance: 250,
   transactions: [row('2026-11-02', 1, 5000, 6000), row('2026-11-12', 1, -1000, 5000), row('2026-11-12', 1, -500, 4500)],
   ...over
});
Deno.test('a statement whose own balances say the end is missing: those days are not seen', () => {
   assertEquals(tailCut(paged()), { from: '2026-11-13', to: '2026-11-30' });
});
Deno.test('a quiet end of the month still counts', () => {
   // The last row already has the closing balance.
   assertEquals(tailCut(paged({ closing_balance: 4500 })), null);
   // Listed newest first: any row of the last day may be the last one.
   assertEquals(tailCut(paged({ closing_balance: 5000 })), null);
   // No balance on the rows, but the sum is right.
   assertEquals(tailCut(paged({ closing_balance: 4500, transactions: paged().transactions.map((t) => ({ ...t, balance: null })) })), null);
   // Under 7 days, or no balances printed: not known, nothing off.
   assertEquals(tailCut(paged({ period_end: '2026-11-18' })), null);
   assertEquals(tailCut(paged({ opening_balance: null })), null);
});

Deno.test('screenshots of a list with no balance overlap: the row they share stays on one, and no days are missing', () => {
   // Page 1 shows 1 to 15 Nov, page 2 shows 15 to 29 Nov. The shared row (15 Nov) is kept on page 1 only.
   const read = [row('2026-11-01', 1, -10), row('2026-11-15', 1, -20), row('2026-11-15', 2, -20), row('2026-11-29', 2, -30)];
   const once = read.filter((r) => !(r.page === 2 && r.amount === -20));
   assertEquals(photoGaps(once), [{ from: '2026-11-16', to: '2026-11-28' }]);
   assertEquals(photoGaps(once, undefined, pageDays(read)), []);
});

Deno.test('a picture whose rows all stayed on others still joins them, but only rows of this account', () => {
   const a = [row('2026-11-01', 1, -10), row('2026-11-05', 1, -20), row('2026-11-25', 2, -30), row('2026-11-28', 2, -40)];
   const between = [row('2026-11-05', 3, -20), row('2026-11-25', 3, -30)];
   assertEquals(photoGaps(a, undefined, pageDays([...a, ...between])), []);
   // The same days on a picture of another account say nothing about this one.
   const other = [row('2026-11-05', 3, -21), row('2026-11-25', 3, -31)];
   assertEquals(photoGaps(a, undefined, pageDays([...a, ...other])), [{ from: '2026-11-06', to: '2026-11-24' }]);
});

Deno.test('days nobody sent are still missing', () => {
   const read = [row('2026-11-01', 1), row('2026-11-05', 1), row('2026-11-20', 2), row('2026-11-25', 2)];
   assertEquals(photoGaps(read, undefined, pageDays(read)), [{ from: '2026-11-06', to: '2026-11-19' }]);
   // A day the reader was not sure of does not make a picture longer.
   const unsure = [...read, { ...row('2026-11-12', 2), date_unsure: true }];
   assertEquals(pageDays(unsure).get(2)?.from, '2026-11-20');
});
