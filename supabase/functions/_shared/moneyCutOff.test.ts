// A money list with the amount columns cut off is refused (George, 2026-12-21). incomeDocs.moneyCutOff.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type Extracted, mergeExtracted, MONEY_CUT_OFF_REASON, moneyCutOff, normalizeExtracted } from './incomeDocs.ts';
import { classifyRead } from './statementRead.ts';

const row = (date: string, description: string, amount: number | null) => ({ date, description, amount, balance: null, page: 1, source_text: `${date} ${description}` });
// What the reader gives for a GCash PDF shown so that only date, description and reference show.
const cutRows = [
   row('2026-11-01', 'Payment to Bancnet P2M Send', null),
   row('2026-11-01', 'Received GCash from SuperAce', null),
   row('2026-11-05', 'Payment to Play Zone', null),
   row('2026-11-05', 'Payment to Play Zone', null),
   row('2026-11-06', 'Transfer from 09170000000 to 09180000000', null)
];
const gcash = (extra: Record<string, unknown>) => ({ readable: true, doc_type: 'gcash_history', institution: 'GCash', period_start: '2026-11-01', period_end: '2026-11-26', ...extra });

Deno.test('the reader says the money columns are cut off: refused, no rows counted', () => {
   const doc = normalizeExtracted(gcash({ money_cut_off: true, transactions: [row('2026-11-01', 'x', 1), row('2026-11-02', 'y', 2)] }));
   assertEquals([doc.readable, doc.unreadable_reason, doc.money_cut_off, doc.transactions.length], [false, MONEY_CUT_OFF_REASON, true, 0]);
   // Still says what it was.
   assertEquals([doc.doc_type, doc.institution, doc.period_start], ['gcash_history', 'GCash', '2026-11-01']);
});

Deno.test('rows with a date and a description but no amount: cut off even when the reader did not say so', () => {
   assert(moneyCutOff(gcash({ transactions: cutRows })));
   assertEquals(normalizeExtracted(gcash({ transactions: cutRows })).readable, false);
   // Most rows priced, a quarter not: still cut off.
   assert(moneyCutOff(gcash({ transactions: [...cutRows.slice(0, 3), ...Array.from({ length: 9 }, (_, i) => row('2026-11-10', `t${i}`, 100))] })));
});

Deno.test('a normal history, a stray row without an amount, or another kind of paper is not cut off', () => {
   const priced = Array.from({ length: 12 }, (_, i) => row(`2026-11-${String(i + 1).padStart(2, '0')}`, `t${i}`, i % 2 ? 250 : -100));
   assertEquals(moneyCutOff(gcash({ transactions: priced })), false);
   assertEquals(moneyCutOff(gcash({ transactions: [...priced, row('2026-11-20', 'pending', null), row('2026-11-21', 'pending', null)] })), false);
   assertEquals(moneyCutOff({ doc_type: 'payslip', money_cut_off: true, transactions: cutRows }), false);
   const doc = normalizeExtracted(gcash({ money_cut_off: false, transactions: priced }));
   assertEquals([doc.readable, doc.money_cut_off, doc.transactions.length], [true, undefined, 12]);
   // Already unreadable for another reason: that reason stays.
   assertEquals(normalizeExtracted(gcash({ readable: false, unreadable_reason: 'too blurry', money_cut_off: true })).unreadable_reason, 'too blurry');
});

Deno.test('one cut-off page refuses the whole send', () => {
   const good = normalizeExtracted(gcash({ transactions: [row('2026-11-20', 'Received', 500)] }));
   const cut = normalizeExtracted(gcash({ money_cut_off: true, transactions: cutRows }));
   const merged = mergeExtracted([good, cut]);
   assertEquals([merged.readable, merged.money_cut_off], [false, true]);
});

Deno.test('statement step: a cut-off file is unreadable (asked again), not a wrong paper', () => {
   const doc = normalizeExtracted(gcash({ money_cut_off: true, transactions: cutRows })) as Extracted;
   const read = { readable: false, problem: doc.unreadable_reason, doc_type: doc.doc_type, period_start: doc.period_start, period_end: doc.period_end } as never;
   const c = classifyRead({ read, doc }, { accountNames: [] });
   // ...with its own card: the photo is clear, the amounts are missing (ReadReply.cut).
   assertEquals([c.problem, c.cut], ['unreadable', true]);
   // A blurry one is not "cut off".
   const blur = classifyRead({ read: { readable: false, problem: 'too blurry to read' } as never, doc: null }, { accountNames: [] });
   assertEquals([blur.problem, blur.cut], ['unreadable', undefined]);
});

Deno.test('the borrower is asked for the whole page, not a clearer photo', async () => {
   const { RESEND_TEXT } = await import('./incomeDocs.ts');
   assert(/cut off/.test(RESEND_TEXT.cut_off) && /PDF file/.test(RESEND_TEXT.cut_off) && /whole page/.test(RESEND_TEXT.cut_off) && /balance/.test(RESEND_TEXT.cut_off));
   assert(!/light|clearer|retake/i.test(RESEND_TEXT.cut_off));
});
