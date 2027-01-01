// A money list with the amount columns cut off is refused (George, 2026-12-21). incomeDocs.moneyCutOff.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { cutOffRefused, type Extracted, mergeExtracted, MONEY_CUT_OFF_REASON, moneyCutOff, normalizeExtracted as normalize, PAYSLIP_LIST_NOTE, readerSystem, readIncomeDoc } from './incomeDocs.ts';
import { setMainAi } from './mainAi.ts';
import { paperCutOffOn } from './paperCutOff.ts';
import { makePhotoReader, PHOTO_NOTE } from './photoReader.ts';
import { classifyRead } from './statementRead.ts';

// The refusal itself: the switch paper_cut_off on (off is tested below).
const normalizeExtracted = (raw: Record<string, unknown>) => normalize(raw, { refuseCutOff: true });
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
   // Two rows, no amount on either: too few for the rows to say it, the reader's mark does.
   const doc = normalizeExtracted(gcash({ money_cut_off: true, transactions: [row('2026-11-01', 'x', null), row('2026-11-02', 'y', null)] }));
   assertEquals([doc.readable, doc.unreadable_reason, doc.money_cut_off, doc.transactions.length], [false, MONEY_CUT_OFF_REASON, true, 0]);
   // Still says what it was.
   assertEquals([doc.doc_type, doc.institution, doc.period_start], ['gcash_history', 'GCash', '2026-11-01']);
});

Deno.test('the reader marks it, but the rows show their amounts: not cut off (a floating button over a few rows)', () => {
   // Seen on a real bank app list, 2026-12-22: 23 rows, 4 without an amount, the reader's mark on.
   const rows = [...Array.from({ length: 19 }, (_, i) => row('2026-12-10', `t${i}`, -100 - i)), ...Array.from({ length: 4 }, (_, i) => row('2026-12-10', `hidden${i}`, null))];
   assertEquals(moneyCutOff({ ...gcash({ money_cut_off: true, transactions: rows }), doc_type: 'bank_statement' }), false);
   const doc = normalizeExtracted({ ...gcash({ money_cut_off: true, transactions: rows }), doc_type: 'bank_statement' });
   assertEquals([doc.readable, doc.money_cut_off], [true, undefined]);
   // The mark with one row that shows its amount: still not cut off.
   assertEquals(moneyCutOff(gcash({ money_cut_off: true, transactions: [row('2026-11-01', 'x', 1), row('2026-11-02', 'y', null)] })), false);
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

// ---- The switch, and the Gemini photo reader (made-up papers, faked answers) ----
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

Deno.test('the switch: only "on" is on', () => {
   assertEquals(['on', ' ON ', 'off', 'test', '', null].map((value) => paperCutOffOn([{ key: 'paper_cut_off', value }])), [true, true, false, false, false, false]);
   assertEquals([paperCutOffOn([]), paperCutOffOn(null), paperCutOffOn([{ key: 'paper_retry', value: 'on' }])], [false, false, false]);
});

Deno.test('Gemini photo reader: its prompt asks for the mark, says when it is false, and that readable does not change', async () => {
   const { prompts } = await readPhotosOf([good()]);
   assert(prompts[0].includes(readerSystem(PAYSLIP_LIST_NOTE + PHOTO_NOTE)));
   for (const words of ['- money_cut_off: an extra mark, only for a GCash, Maya or bank transaction history', 'one part of a longer list, a last screen with a few rows', 'Always false for any other paper (payslip, bill, receipt, ID)', 'decide readable the way you would without it', '"money_cut_off":false'])
      assert(prompts[0].includes(words), words);
});

Deno.test('Gemini photo reader, switch on: a marked photo is refused as cut off, down to the statement card', async () => {
   const { read, doc } = await readPhotosOf([cutPage], { refuseCutOff: true });
   assertEquals([read.readable, read.problem, doc?.money_cut_off, doc?.read_by, cutOffRefused(doc)], [false, MONEY_CUT_OFF_REASON, true, 'gemini-3.8-flash', true]);
   const c = classifyRead({ read, doc }, { accountNames: [] });
   assertEquals([c.problem, c.cut], ['unreadable', true]);
   // The reader may call such a page unreadable itself: still the cut-off ask. A blurry photo keeps its own.
   const own = await readPhotosOf([gcash({ readable: false, unreadable_reason: 'amount column not visible', money_cut_off: true, transactions: [] })], { refuseCutOff: true });
   assertEquals(own.read.problem, MONEY_CUT_OFF_REASON);
   const blurry = await readPhotosOf([gcash({ readable: false, unreadable_reason: 'too blurry', money_cut_off: true, transactions: [] })], { refuseCutOff: true });
   assertEquals([blurry.read.problem, cutOffRefused(blurry.doc)], ['too blurry', false]);
});

Deno.test('Gemini photo reader, switch on: a complete history, and one ending in a short last screen, are not refused', async () => {
   for (const pages of [[good()], [good(), gcash({ money_cut_off: false, transactions: [row('2026-11-20', 'Received', 90)] })]]) {
      const { read, doc } = await readPhotosOf(pages, { refuseCutOff: true });
      assertEquals([read.readable, doc?.money_cut_off, doc?.transactions.length], [true, undefined, pages.length === 1 ? 6 : 7]);
   }
});

Deno.test('several good pages + one cut page: the whole send is refused, wherever the cut page is', async () => {
   const page = (i: number) => gcash({ transactions: goodRows.map((r) => ({ ...r, date: `2026-1${i}-05`, description: `p${i}` })) });
   for (const pages of [[page(0), page(1), cutPage], [cutPage, page(0), page(1)]]) {
      const { doc } = await readPhotosOf(pages, { refuseCutOff: true });
      assertEquals([cutOffRefused(doc), doc?.transactions.length], [true, 0]);
   }
   assert(cutOffRefused((await readPhotosOf([cutPage, cutPage], { refuseCutOff: true })).doc));
   // Next to another account of theirs, and next to a half payslip (which is read again together): refused too.
   const bank = gcash({ doc_type: 'bank_statement', institution: 'Sample Bank', currency: 'SAR', transactions: goodRows });
   assert(cutOffRefused((await readPhotosOf([page(0), bank, cutPage], { refuseCutOff: true })).doc));
   const half = { readable: true, doc_type: 'payslip', payslip: { employer: 'Sample Co', gross_pay: 10_000, net_pay: null } };
   assert(cutOffRefused((await readPhotosOf([half, cutPage], { refuseCutOff: true })).doc));
});

Deno.test('a mark on a payslip, a bill or an ID means nothing, alone or among good pages', async () => {
   for (const doc_type of ['payslip', 'other', 'remittance', 'gig_earnings']) {
      const odd = { readable: true, doc_type, money_cut_off: true, transactions: cutRows };
      const { read, doc } = await readPhotosOf([good(), odd], { refuseCutOff: true });
      assertEquals([doc_type, read.readable, doc?.money_cut_off], [doc_type, true, undefined]);
   }
});

Deno.test('switch off: the same read as without the mark, on every kind of send; the mark is only carried', async () => {
   const { money_cut_off: _m, ...plain } = cutPage as Any;
   const some = { ...cutPage, transactions: [...cutRows, ...goodRows] };
   for (const [marked, bare] of [[[some], [{ ...some, money_cut_off: false, transactions: goodRows }]], [[good(), cutPage], [good(), { ...plain, transactions: [] }]]] as Any[]) {
      const [a, b] = [await readPhotosOf(marked), await readPhotosOf(bare)];
      const { money_cut_off: mark, ...doc } = a.doc as Any;
      assertEquals([mark, a.read, doc], [true, b.read, b.doc]);
      const c = classifyRead({ read: a.read, doc: a.doc }, { accountNames: [] });
      assertEquals(c.cut, undefined);
   }
   // Unreadable in the reader's own words, "cut off" included: today's card.
   const own = await readPhotosOf([gcash({ readable: false, unreadable_reason: 'cut off at the right side', money_cut_off: true, transactions: [] })]);
   const c = classifyRead({ read: own.read, doc: own.doc }, { accountNames: [] });
   assertEquals([own.read.problem, c.problem, c.cut], ['cut off at the right side', 'unreadable', undefined]);
});

Deno.test('PDF text has every column: never marked, never refused', () => {
   const doc = normalize(gcash({ money_cut_off: true, transactions: cutRows }), { refuseCutOff: true, text: true });
   assertEquals([doc.readable, doc.money_cut_off], [true, undefined]);
});
Deno.test('phone load notices print no price: they are not cut off, other rows with no amount still are', () => {
   const load = ['Load Payment Submitted: DITO 20', 'Successful Load Payment DITO 20', 'Load Payment Submitted: DATA 50', 'Successful Load Payment DATA 50'].map((d) => row('2026-12-09', d, null));
   const page = { ...gcash({ transactions: [...load, row('2026-12-09', 'Bank Transfer to a friend', -200)] }), doc_type: 'bank_statement' };
   assertEquals(moneyCutOff(page), false);
   assert(moneyCutOff({ ...page, transactions: [...load, ...cutRows.slice(0, 3)] }));
});
