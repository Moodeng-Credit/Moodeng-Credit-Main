// The live photo reader (statementPhotoLive.ts) against faked Gemini answers. Made-up rows only: no real
// statement, and no call to Gemini (2026-12-12: the account had no credit, so none could be made).
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { asksForPdf, type Extracted, type PhotoRead, photoReaderLine, pickPhotoRead } from './incomeDocs.ts';
import { geminiPhotoRead, makePhotoReader, onceEach, PHOTO_READER_KEY, photoReaderOn } from './statementPhotoLive.ts';

const photo = (name: string) => ({ name, mime: 'image/jpeg', bytes: new Uint8Array([255, 216, 255, 217]) });
const rows = (from: number, n: number, startBalance: number) => {
   let bal = startBalance;
   return Array.from({ length: n }, (_, i) => {
      const amount = i % 2 ? -50 - i : 120 + i;
      bal += amount;
      return { date: `2026-10-${String(from + i).padStart(2, '0')}`, description: `Row ${from + i}`, amount, balance: bal, page: 1, source_text: `ref 10000000${String(from + i).padStart(5, '0')}`, reference: `10000000${String(from + i).padStart(5, '0')}` };
   });
};
const answer = (transactions: unknown[], doc_type = 'gcash_history') => ({ readable: true, doc_type, institution: 'GCash', currency: 'PHP', holder_name: null, period_start: '2026-10-01', period_end: '2026-10-30', transactions });
const gemini = (body: unknown, finishReason = 'STOP') =>
   new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(body) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 } }), { status: 200 });
const fast = { backoffMs: [0, 0], sleep: () => Promise.resolve() };
const far = () => Date.now() + 120_000;

Deno.test('the switch: only the word gemini turns it on', () => {
   assert(photoReaderOn('gemini'));
   assert(photoReaderOn(' Gemini '));
   for (const v of [null, undefined, '', 'on', 'true', 'off', 'deepseek', 1]) assert(!photoReaderOn(v));
});

Deno.test('every photo read: rows keep their photo number and a row on two overlapping screenshots is kept once', async () => {
   const first = rows(1, 6, 500);
   const second = [first[5], ...rows(7, 4, first[5].balance)]; // the last row of photo 1 is the first of photo 2
   const answers = [answer(first), answer(second)];
   let calls = 0;
   const fetchImpl = (() => Promise.resolve(gemini(answers[calls++]))) as unknown as typeof fetch;
   const read = await geminiPhotoRead('k', [photo('a.jpg'), photo('b.jpg')], { deadline: far(), fetchImpl, calls: fast });
   assertEquals(calls, 2);
   assertEquals(read.why, null);
   assertEquals(read.doc?.transactions.length, 10);
   assertEquals(read.doc?.transactions.map((t) => t.page), [1, 1, 1, 1, 1, 1, 2, 2, 2, 2]);
   assertEquals(read.doc?.doc_type, 'gcash_history');
});

Deno.test('no credit (402): no read, said plainly, not tried again', async () => {
   let calls = 0;
   const fetchImpl = (() => {
      calls++;
      return Promise.resolve(new Response('{"error":{"message":"prepayment credits are depleted"}}', { status: 402 }));
   }) as unknown as typeof fetch;
   const read = await geminiPhotoRead('k', [photo('a.jpg'), photo('b.jpg')], { deadline: far(), fetchImpl, calls: fast });
   assertEquals(calls, 2); // one per photo, no retries
   assertEquals(read.doc, null);
   assert(read.noCredit);
   assert(read.why?.includes('no credit'));
});

Deno.test('busy (503) is tried again; one photo that never comes back means no read at all', async () => {
   let n = 0;
   const busyThenFine = (() => Promise.resolve(n++ === 0 ? new Response('busy', { status: 503 }) : gemini(answer(rows(1, 5, 100))))) as unknown as typeof fetch;
   const ok = await geminiPhotoRead('k', [photo('a.jpg')], { deadline: far(), fetchImpl: busyThenFine, calls: fast });
   assertEquals(n, 2);
   assertEquals(ok.doc?.transactions.length, 5);

   let m = 0;
   const secondCutOff = (() => Promise.resolve(m++ === 0 ? gemini(answer(rows(1, 5, 100))) : gemini({}, 'MAX_TOKENS'))) as unknown as typeof fetch;
   const part = await geminiPhotoRead('k', [photo('a.jpg'), photo('b.jpg')], { deadline: far(), fetchImpl: secondCutOff, calls: fast });
   assertEquals(part.doc, null); // never half a history
   assert(part.why?.includes('did not come back'));
   assert(!part.noCredit);
});

Deno.test('out of time: no call is started and there is no read', async () => {
   let calls = 0;
   const fetchImpl = (() => {
      calls++;
      return Promise.resolve(gemini(answer(rows(1, 5, 100))));
   }) as unknown as typeof fetch;
   const read = await geminiPhotoRead('k', [photo('a.jpg')], { deadline: Date.now() + 1_000, fetchImpl, calls: fast });
   assertEquals(calls, 0);
   assertEquals(read.doc, null);
});

Deno.test('the reader handed to the grading: off means no key is read and Gemini is never called', async () => {
   let fetched = 0;
   let keyAsked = 0;
   const fetchImpl = (() => {
      fetched++;
      return Promise.resolve(gemini(answer(rows(1, 5, 100))));
   }) as unknown as typeof fetch;
   const svc = (value: string | null, key: string | null = 'k') =>
      ({
         from: (table: string) => ({
            select: () => ({ eq: (_c: string, k: string) => ({ maybeSingle: () => Promise.resolve({ data: table === 'telegram_bot_settings' && k === PHOTO_READER_KEY && value != null ? { value } : null }) }) })
         }),
         rpc: () => {
            keyAsked++;
            return Promise.resolve({ data: key });
         }
         // deno-lint-ignore no-explicit-any
      }) as any;
   const off = await makePhotoReader(svc(null), fetchImpl)([photo('a.jpg')], { deadline: far() });
   assert(off.off);
   assertEquals([fetched, keyAsked], [0, 0]);
   const noKey = await makePhotoReader(svc('gemini', null), fetchImpl)([photo('a.jpg')], { deadline: far() });
   assert(!noKey.off);
   assert(noKey.why?.includes('no Gemini key'));
   assertEquals(fetched, 0);
   const on = await makePhotoReader(svc('gemini'), fetchImpl)([photo('a.jpg')], { deadline: far() });
   assertEquals(on.doc?.transactions.length, 5);
   assertEquals(fetched, 1);
});

Deno.test('which read is used: Gemini only for a history both agree on (or the live reader failed); the card says what happened', () => {
   const doc = (doc_type: string, n = 3, readable = true) => ({ readable, doc_type, transactions: rows(1, n, 100) }) as unknown as Extracted;
   const second = (d: Extracted | null, extra: Partial<PhotoRead> = {}): PhotoRead => ({ doc: d, why: null, noCredit: false, off: false, model: 'gemini-test', ...extra });
   const history = doc('gcash_history');
   assertEquals(pickPhotoRead(doc('gcash_history'), second(history)), history);
   assertEquals(pickPhotoRead(doc('bank_statement'), second(history)), history); // both a money history
   assertEquals(pickPhotoRead(null, second(history)), history); // the live reader failed
   assertEquals(pickPhotoRead(doc('gcash_history', 3, false), second(history)), history); // or couldn't read it
   assertEquals(pickPhotoRead(doc('payslip'), second(history)), null); // they disagree: the live read stands
   assertEquals(pickPhotoRead(doc('gcash_history'), second(doc('payslip'))), null); // payslips are not its job
   assertEquals(pickPhotoRead(doc('gcash_history'), second(doc('gcash_history', 0))), null); // no rows
   assertEquals(pickPhotoRead(doc('gcash_history'), second(null, { why: 'x' })), null);
   assertEquals(pickPhotoRead(doc('gcash_history'), null), null);

   assertEquals(photoReaderLine(null, false), '');
   assertEquals(photoReaderLine(second(null, { off: true }), false), ''); // off: not a word about it
   assert(photoReaderLine(second(history), true).includes('Rows read by the photo reader (gemini-test)'));
   assert(photoReaderLine(second(null, { why: 'Gemini has no credit left (top up in Google AI Studio)', noCredit: true }), false).includes('no credit left'));
   assert(photoReaderLine(second(doc('payslip')), false).includes('not a GCash / Maya / bank history'));
});

Deno.test('rows that share an account number are not repeats: only the same row on two screenshots is dropped', () => {
   const row = (date: string, amount: number, balance: number | null, reference: string | null, time: string | null = null) => ({ date, time, description: 'Transfer to account 123456789012', reference, amount, balance, page: 1, source_text: 'Transfer to account 123456789012' });
   // Three real transfers to one account: the 12-digit account number is read as each row's "reference".
   const real = [row('2026-10-01', -500, 1500, '123456789012'), row('2026-10-02', -500, 1000, '123456789012'), row('2026-10-02', -700, 300, '123456789012')];
   assertEquals(onceEach(real).length, 3);
   // The same row on two screenshots: once.
   assertEquals(onceEach([...real, { ...real[2], page: 2 }]).length, 3);
   // No reference and no balance printed: nothing to tell a repeat by, so both stay.
   assertEquals(onceEach([row('2026-10-03', -40, null, null), row('2026-10-03', -40, null, null)]).length, 2);
});

Deno.test('the PDF ask: only when what went wrong is our read of their screenshots', () => {
   const base = { badRead: true, risk: 'orange', fileWarnings: false, unasked: false };
   assert(asksForPdf(base));
   assert(!asksForPdf({ ...base, badRead: false }));
   assert(!asksForPdf({ ...base, risk: 'red' })); // a fraud sign is the team's to raise
   assert(!asksForPdf({ ...base, fileWarnings: true })); // so is a file that looks tampered with
   assert(!asksForPdf({ ...base, unasked: true })); // a photo dropped in Messenger unasked is never sent back
});
