import { assertEquals } from 'jsr:@std/assert@1';

import { type Extracted, historyOnFile, withUnseen } from './incomeDocs.ts';
import { datesOf, type GapRow, photoGaps, unseenDays } from './photoGaps.ts';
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
