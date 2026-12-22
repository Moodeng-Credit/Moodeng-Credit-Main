// A money list with the amount columns cut off is refused (George, 2026-12-21). incomeDocs.moneyCutOff.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type Extracted, mergeExtracted, MONEY_CUT_OFF_REASON, moneyCutOff, normalizeExtracted, readerSystem, readIncomeDoc } from './incomeDocs.ts';
import { setMainAi } from './mainAi.ts';
import { makePhotoReader, PHOTO_NOTE } from './photoReader.ts';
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

// ---- The Gemini photo reader (made-up papers, faked answers) ----
// deno-lint-ignore no-explicit-any
type Any = any;
const goodRows = Array.from({ length: 6 }, (_, i) => ({ ...row(`2026-11-${10 + i}`, `Received ${i}`, 500 + i), balance: 1000 + i, reference: `100${i}`, time: '06:53 PM' }));
const good = (extra: Record<string, unknown> = {}) => gcash({ transactions: goodRows, printed: { total_debit: null, total_credit: null, ending_balance: null }, ...extra });
const cutPage = gcash({ money_cut_off: true, transactions: cutRows });
/** One Gemini answer per photo, picked by the photo's last byte (1 = the first). */
const readPhotosOf = async (answers: unknown[], opts: Any = {}) => {
   setMainAi({ gemini: false, key: null });
   const prompts: string[] = [];
   const fetchImpl = ((_u: Any, init: Any) => {
      const body = JSON.parse(String(init.body));
      prompts.push(body.systemInstruction.parts[0].text);
      const at = atob(body.contents[0].parts.find((p: Any) => p.inlineData).inlineData.data).charCodeAt(3);
      return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answers[at - 1]) }] } }], usageMetadata: {} }));
   }) as typeof fetch;
   const files = answers.map((_, i) => ({ name: `p${i + 1}.jpg`, mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, i + 1]) }));
   const photoReader = makePhotoReader({ key: () => Promise.resolve('k'), fetchImpl, alert: () => Promise.resolve() });
   return { ...(await readIncomeDoc('ds', files, { splitAccounts: true, photoReader, ...opts })), prompts };
};

Deno.test('Gemini photo reader: its prompt asks for the mark, says when it is false, and that readable does not change', async () => {
   const { prompts } = await readPhotosOf([good()]);
   assert(prompts[0].includes(readerSystem(PHOTO_NOTE)));
   for (const words of ['- money_cut_off: an extra mark, only for a GCash, Maya or bank transaction history', 'one part of a longer list, a last screen with a few rows', 'Always false for any other paper (payslip, bill, receipt, ID)', 'decide readable the way you would without it', '"money_cut_off":false'])
      assert(prompts[0].includes(words), words);
});

Deno.test('Gemini photo reader: a marked photo is refused as cut off, down to the statement card', async () => {
   const { read, doc } = await readPhotosOf([cutPage]);
   assertEquals([read.readable, read.problem, doc?.money_cut_off, doc?.read_by, doc?.money_cut_off === true], [false, MONEY_CUT_OFF_REASON, true, 'gemini-3.8-flash', true]);
   const c = classifyRead({ read, doc }, { accountNames: [] });
   assertEquals([c.problem, c.cut], ['unreadable', true]);
   // The reader may call such a page unreadable itself: still the cut-off ask. A blurry photo keeps its own.
   const own = await readPhotosOf([gcash({ readable: false, unreadable_reason: 'amount column not visible', money_cut_off: true, transactions: [] })]);
   assertEquals(own.read.problem, MONEY_CUT_OFF_REASON);
   const blurry = await readPhotosOf([gcash({ readable: false, unreadable_reason: 'too blurry', money_cut_off: true, transactions: [] })]);
   assertEquals([blurry.read.problem, blurry.doc?.money_cut_off === true], ['too blurry', false]);
});

Deno.test('Gemini photo reader: a complete history, and one ending in a short last screen, are not refused', async () => {
   for (const pages of [[good()], [good(), gcash({ money_cut_off: false, transactions: [row('2026-11-20', 'Received', 90)] })]]) {
      const { read, doc } = await readPhotosOf(pages);
      assertEquals([read.readable, doc?.money_cut_off, doc?.transactions.length], [true, undefined, pages.length === 1 ? 6 : 7]);
   }
});

Deno.test('several good pages + one cut page: the whole send is refused, wherever the cut page is', async () => {
   const page = (i: number) => gcash({ transactions: goodRows.map((r) => ({ ...r, date: `2026-1${i}-05`, description: `p${i}` })) });
   for (const pages of [[page(0), page(1), cutPage], [cutPage, page(0), page(1)]]) {
      const { doc } = await readPhotosOf(pages);
      assertEquals([doc?.money_cut_off === true, doc?.transactions.length], [true, 0]);
   }
   assert((await readPhotosOf([cutPage, cutPage])).doc?.money_cut_off === true);
   // Next to another account of theirs, and next to a half payslip (which is read again together): refused too.
   const bank = gcash({ doc_type: 'bank_statement', institution: 'Sample Bank', currency: 'SAR', transactions: goodRows });
   assert((await readPhotosOf([page(0), bank, cutPage])).doc?.money_cut_off === true);
   const half = { readable: true, doc_type: 'payslip', payslip: { employer: 'Sample Co', gross_pay: 10_000, net_pay: null } };
   assert((await readPhotosOf([half, cutPage])).doc?.money_cut_off === true);
});

Deno.test('a mark on a payslip, a bill or an ID means nothing, alone or among good pages', async () => {
   for (const doc_type of ['payslip', 'other', 'remittance', 'gig_earnings']) {
      const odd = { readable: true, doc_type, money_cut_off: true, transactions: cutRows };
      const { read, doc } = await readPhotosOf([good(), odd]);
      assertEquals([doc_type, read.readable, doc?.money_cut_off], [doc_type, true, undefined]);
   }
});

