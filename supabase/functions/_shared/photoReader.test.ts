// Photos read by Gemini (photoReader.ts): made-up papers and faked answers, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { type Extracted, READER_MODEL, readIncomeDoc, readIncomeProof } from './incomeDocs.ts';
import { makePhotoReader, PHOTO_NOT_READ, photoReaderFor, photoReaderOnValue, photoRequests, resetPhotoReaderCache } from './photoReader.ts';
import { STATEMENT_NOTE } from './statementGemini.ts';
import { setMainAi } from './mainAi.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

// deno-lint-ignore no-explicit-any
type Any = any;
const photo = (name: string, byte: number) => ({ name, mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, byte]) });
const row = (date: string, amount: number, description: string, over: Any = {}) => ({ date, amount, description, balance: null, page: 1, source_text: description, ...over });
const history = (transactions: Any[], over: Any = {}) => ({
   readable: true, unreadable_reason: null, doc_type: 'gcash_history', holder_name: 'Juan Sample', institution: 'GCash', currency: 'PHP',
   period_start: null, period_end: null, opening_balance: null, closing_balance: null, payslip: null, fields: [], transactions, visual_anomalies: [], ...over
});
const answer = (raw: unknown, finishReason = 'STOP') =>
   Response.json({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(raw) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });

/** Gemini answers by the picture's last byte (or 'all' for a joint read); DeepSeek is counted and must stay silent unless given. */
const world = (gemini: (seen: number[], body: Any) => Response | Promise<Response>, deepseek?: (body: Any) => unknown) => {
   const calls = { gemini: [] as Any[], deepseek: [] as Any[] };
   const real = globalThis.fetch;
   globalThis.fetch = (async (url: Any, init: Any) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (String(url).includes('generativelanguage')) {
         calls.gemini.push(body);
         const seen = body.contents[0].parts.flatMap((p: Any) => (p.inlineData ? [atob(p.inlineData.data).charCodeAt(3)] : []));
         return await gemini(seen, body);
      }
      if (String(url).includes('deepseek')) {
         calls.deepseek.push(body);
         if (!deepseek) return new Response('no', { status: 500 });
         return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(deepseek(body)) } }] });
      }
      throw new Error(`unexpected call ${url}`);
   }) as typeof fetch;
   return { calls, done: () => void (globalThis.fetch = real) };
};
const reader = (over: Any = {}) => makePhotoReader({ key: () => Promise.resolve('test-key'), calls: { backoffMs: [0, 0], minTryMs: 1 }, alert: () => Promise.resolve(), ...over });
const system = (body: Any) => body.systemInstruction.parts[0].text as string;

Deno.test('the switch: only "gemini" is on; off, a missing row and an error give nothing', async () => {
   assertEquals([' Gemini ', 'off', 'on', null, ''].map(photoReaderOnValue), [true, false, false, false, false]);
   const svc = (data: unknown, error: unknown = null) =>
      ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data, error }) }) }) }), rpc: () => Promise.resolve({ data: 'k' }) }) as Any;
   for (const [s, on] of [[svc({ value: 'gemini' }), true], [svc({ value: 'off' }), false], [svc(null), false], [svc({ value: 'gemini' }, { message: 'x' }), false], [{}, false]] as const) {
      resetPhotoReaderCache();
      assertEquals('photoReader' in (await photoReaderFor(s as Any)), on);
   }
   resetPhotoReaderCache();
});

Deno.test('off: photos go to DeepSeek in one call as before, and the read says nothing new', async () => {
   const w = world(() => answer({}), () => history([row('2026-12-01', 500, 'Pay')]));
   try {
      const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)]);
      assertEquals([w.calls.deepseek.length, w.calls.gemini.length], [1, 0]);
      assertEquals('read_by' in (doc as Extracted), false);
   } finally {
      w.done();
   }
});

Deno.test('on: one Gemini call per photo with the tested settings; rows sit on their own page; an overlap counts once', async () => {
   const w = world(([b]) =>
      answer(
         b === 1
            ? history([row('2026-12-01', 500, 'Pay A', { page: 2 }), row('2026-12-02', -40, 'Load')])
            : history([row('2026-12-02', -40, 'Load'), row('2026-12-03', -70, 'Jeep', { page: 3 })], { institution: null })
      )
   );
   try {
      const { doc, read } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)], { splitAccounts: true, scan: true, photoReader: reader() });
      assertEquals([w.calls.deepseek.length, w.calls.gemini.length], [0, 2]);
      const body = w.calls.gemini[0];
      assertEquals(body.generationConfig.mediaResolution, 'MEDIA_RESOLUTION_HIGH');
      assertEquals(body.generationConfig.thinkingConfig, { thinkingLevel: 'low' });
      assertStringIncludes(system(body), STATEMENT_NOTE);
      assert(!system(body).includes('page_accounts'));
      assertEquals(read.readable, true);
      assertEquals(doc?.transactions.map((t) => [t.date, t.amount, t.page]), [['2026-12-01', 500, 1], ['2026-12-02', -40, 1], ['2026-12-03', -70, 2]]);
      assertEquals(doc?.read_by, 'gemini-3.8-flash');
      assertEquals('page_accounts' in (doc as Any), false);
   } finally {
      w.done();
   }
});

Deno.test('Gemini down or cut off on ONE photo: the whole read is our failure, no rows, and DeepSeek is never asked', async () => {
   const good = () => answer(history([row('2026-12-01', 500, 'Pay')]));
   const bad: Array<[string, () => Response]> = [
      ['402', () => new Response('no credit', { status: 402 })],
      ['503', () => new Response('busy', { status: 503 })],
      ['too long', () => answer(history([row('2026-12-01', 1, 'x')]), 'MAX_TOKENS')],
      ['not json', () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"a":' }] } }] })]
   ];
   for (const [words, res] of bad) {
      const told: number[] = [];
      const w = world(([b]) => (b === 1 ? good() : res()));
      try {
         const out = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)], {
            splitAccounts: true,
            onPagesFailed: () => told.push(-1),
            photoReader: reader({ alert: (_s: string, status: number) => Promise.resolve(void told.push(status)) })
         });
         assertEquals([out.failed, out.doc, out.read.readable, out.read.transactions], [true, null, false, 0], words);
         assert(out.read.problem?.startsWith(PHOTO_NOT_READ), out.read.problem ?? '');
         assertStringIncludes(out.read.problem ?? '', words);
         assertEquals(w.calls.deepseek.length, 0);
         assertEquals(told, words === '402' ? [402] : []);
      } finally {
         w.done();
      }
   }
   const none = await readIncomeDoc('ds', [photo('a.jpg', 1)], { photoReader: reader({ key: () => Promise.resolve(null) }) });
   assertEquals([none.failed, none.read.problem], [true, `${PHOTO_NOT_READ}no Gemini key`]);
});

Deno.test('two wallets in one send stay two accounts, each photo read alone', async () => {
   const w = world(([b]) =>
      answer(b === 1 ? history([row('2026-12-01', 5000, 'Pay'), row('2026-12-02', -40, 'Load')]) : history([row('2026-12-01', 90, 'In')], { doc_type: 'bank_statement', institution: 'Sample Bank', currency: 'SAR' }))
   );
   try {
      const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)], { splitAccounts: true, photoReader: reader() });
      assertEquals([doc?.currency, doc?.transactions.length, doc?.accounts?.length], ['PHP', 2, 1]);
      assertEquals([doc?.accounts?.[0].currency, doc?.accounts?.[0].transactions[0].page], ['SAR', 2]);
   } finally {
      w.done();
   }
});

Deno.test('a payslip over two photos: half of it on one photo means both are read together', async () => {
   const slip = (gross: number | null, net: number | null, ded: number | null) =>
      history([], { doc_type: 'payslip', payslip: { employer: 'Sample Co', gross_pay: gross, total_deductions: ded, net_pay: net, deduction_sections: ded ? [{ label: 'Government', amount: ded }] : [] } });
   const w = world((seen) => answer(seen.length === 2 ? slip(10_000, 9_000, 1_000) : seen[0] === 1 ? slip(10_000, null, null) : slip(null, 9_000, null)));
   try {
      const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)], { photoReader: reader() });
      assertEquals(w.calls.gemini.length, 3);
      assertEquals([doc?.payslip?.gross_pay, doc?.payslip?.net_pay], [10_000, 9_000]);
   } finally {
      w.done();
   }
});

Deno.test('readIncomeProof uses it too, and a joint request numbers the photos', async () => {
   const w = world(() => answer(history([row('2026-12-01', 500, 'Pay')])));
   try {
      assertEquals((await readIncomeProof('', [photo('a.jpg', 1)], { photoReader: reader() })).readable, true);
      assertEquals([w.calls.deepseek.length, w.calls.gemini.length], [0, 1]);
   } finally {
      w.done();
   }
   const p = { name: 'x', mime: 'image/png', data: 'AA' };
   assertEquals([photoRequests([p, p]).length, photoRequests([p, p], true).length], [2, 1]);
   assertEquals(READER_MODEL, 'deepseek-flash');
});

Deno.test('a PDF with text and a photo in one send: the text goes to DeepSeek, the photo to Gemini', async () => {
   const { PDFDocument } = await import('npm:@cantoo/pdf-lib@2.11.1');
   const pdf = await PDFDocument.create();
   pdf.addPage([400, 400]).drawText('Sample Bank statement 2026-12-01 Salary 9000.00 balance 9500.00', { x: 10, y: 200, size: 10 });
   const file = { name: 's.pdf', mime: 'application/pdf', bytes: new Uint8Array(await pdf.save()) };
   for (const splitAccounts of [false, true]) {
      const w = world(
         () => answer(history([row('2026-12-02', -40, 'Load')])),
         () => history([row('2026-12-01', 9000, 'Salary')])
      );
      try {
         const { doc } = await readIncomeDoc('ds', [file, photo('b.jpg', 2)], { splitAccounts, photoReader: reader() });
         assertEquals([w.calls.deepseek.length, w.calls.gemini.length], [1, 1]);
         assert(!JSON.stringify(w.calls.deepseek[0]).includes('image_url'));
         assertEquals(doc?.transactions.map((t) => [t.amount, t.page]), [[9000, 1], [-40, 2]]);
      } finally {
         w.done();
      }
      const text = world(() => answer({}), () => history([row('2026-12-01', 9000, 'Salary')]));
      try {
         const { doc } = await readIncomeDoc('ds', [file], { splitAccounts, photoReader: reader() });
         assertEquals([text.calls.gemini.length, 'read_by' in (doc as Any)], [0, false]);
      } finally {
         text.done();
      }
   }
});
