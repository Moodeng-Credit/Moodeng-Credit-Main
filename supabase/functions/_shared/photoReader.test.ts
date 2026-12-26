// Photos read by Gemini (photoReader.ts): made-up papers and faked answers, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { type Extracted, READER_MODEL, readIncomeDoc, readIncomeProof } from './incomeDocs.ts';
import { makePhotoReader, PHOTO_NOT_READ, photoReaderFor, historyDatesOn, photoReaderOnValue, photoRequests, resetPhotoReaderCache } from './photoReader.ts';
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

// ---- Two payslips in one send (2026-12-22: read together they came back as one, with a take-home pay on neither) ----
const slip = (from: string, to: string, gross: number, taken: number, net: number, over: Any = {}) =>
   history([], {
      doc_type: 'payslip', institution: 'Sample Corp', period_start: from, period_end: to,
      payslip: { employer: 'Sample Corp', gross_pay: gross, total_deductions: taken, net_pay: net, deduction_sections: [{ label: 'Deductions', amount: taken }] },
      ...over
   });
const OLDER = slip('2026-11-16', '2026-11-30', 30000, 4000, 26000);
const NEWER = slip('2026-12-01', '2026-12-15', 36000, 5000, 31000);
const listed = (s: Any) => ({ period_start: s.period_start, period_end: s.period_end, gross_pay: s.payslip.gross_pay, net_pay: s.payslip.net_pay, employer: 'Sample Corp', frequency: null });

Deno.test('two payslips, one per photo: the newest whole one as printed, both on the list, and the month added up, in any order', async () => {
   for (const order of [[OLDER, NEWER], [NEWER, OLDER]]) {
      const w = world(([b]) => answer(order[b - 1]));
      try {
         const { doc, read } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)], { scan: true, photoReader: reader() });
         assertEquals(w.calls.gemini.length, 2);
         assertEquals([doc?.payslip?.gross_pay, doc?.payslip?.total_deductions, doc?.payslip?.net_pay], [36000, 5000, 31000]);
         assertEquals(doc?.slips?.map((s) => s.net_pay).sort(), [26000, 31000]);
         assertEquals([read.net_pay, read.gross_pay, read.total_deductions, read.months_covered], [57000, 66000, 9000, 1]);
         assertStringIncludes(system(w.calls.gemini[0]), 'one entry for EVERY separate payslip');
      } finally {
         w.done();
      }
   }
});

Deno.test('a joint read whose take-home pay is on no photo is not used', async () => {
   const half = slip('2026-11-16', '2026-11-30', 30000, 4000, 26000);
   half.payslip = { ...half.payslip, gross_pay: null } as Any;
   const mixed = slip('2026-11-16', '2026-12-15', 36000, 9000, 27000);
   const w = world((seen) => answer(seen.length > 1 ? mixed : seen[0] === 1 ? half : NEWER));
   try {
      const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)], { photoReader: reader() });
      assertEquals(doc?.payslip?.net_pay, 31000);
   } finally {
      w.done();
   }
});

Deno.test('one payslip over two photos is still read together', async () => {
   const top = slip('2026-12-01', '2026-12-15', 36000, 5000, 31000);
   top.payslip = { ...top.payslip, net_pay: null } as Any;
   const bottom = slip('2026-12-01', '2026-12-15', 36000, 5000, 31000);
   bottom.payslip = { ...bottom.payslip, gross_pay: null } as Any;
   const w = world((seen) => answer(seen.length > 1 ? NEWER : seen[0] === 1 ? top : bottom));
   try {
      const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)], { photoReader: reader() });
      assertEquals([doc?.payslip?.gross_pay, doc?.payslip?.net_pay, w.calls.gemini.length], [36000, 31000, 3]);
   } finally {
      w.done();
   }
});

Deno.test('several payslips on one page: a "payslip" that is none of the listed ones is replaced by the newest listed', async () => {
   const mixed = { ...slip('2026-11-16', '2026-12-15', 36000, 9000, 27000), payslips: [listed(OLDER), listed(NEWER)] };
   const right = { ...NEWER, payslips: [listed(OLDER), listed(NEWER)] };
   for (const [raw, taken] of [[mixed, null], [right, 5000]] as const) {
      const w = world(() => answer(raw));
      try {
         const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1)], { photoReader: reader() });
         assertEquals([doc?.payslip?.gross_pay, doc?.payslip?.net_pay, doc?.payslip?.total_deductions], [36000, 31000, taken]);
      } finally {
         w.done();
      }
   }
});

Deno.test('the same payslip photographed twice is one on the list, and half a month stays half', async () => {
   const w = world(() => answer(NEWER));
   try {
      const { doc, read } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2)], { photoReader: reader() });
      assertEquals([doc?.slips?.length, read.net_pay, read.months_covered], [1, 31000, 0.49]);
   } finally {
      w.done();
   }
});

Deno.test('a photo with no answer is asked again alone; the ones that answered are kept', async () => {
   const asked: number[] = [];
   const w = world(([b]) => {
      asked.push(b);
      if (b === 2 && asked.filter((x) => x === 2).length === 1) return new Promise<Response>(() => {}); // never answers
      return answer(history([row(`2026-12-0${b}`, b * 100, `Pay ${b}`)]));
   });
   try {
      const read = reader({ budgetMs: 2_000, calls: { backoffMs: [0, 0], minTryMs: 1, askAgainAtMs: [0, 40] } });
      const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1), photo('b.jpg', 2), photo('c.jpg', 3)], { photoReader: read });
      assertEquals(asked, [1, 2, 3, 2]);
      assertEquals(doc?.transactions.map((t) => t.amount), [100, 200, 300]);
   } finally {
      w.done();
   }
});

Deno.test('dates: a day on no date line gets one more look at that picture only; what stays open is marked, never dropped', async () => {
   const looks: number[] = [];
   const w = world(([b], body) => {
      if (system(body).includes('You check dates')) {
         looks.push(b);
         assert(!JSON.stringify(body).includes('2026-11-2'), 'the look is never told the first answer');
         return answer({ rows: [{ amount: 4300, time: '3:15 PM', day: b === 2 ? '2026-11-23' : '2026-11-28', printed: b === 2 ? 'Nov 23, 2026' : 'Nov 28, 2026' }] });
      }
      if (b === 1) return answer(history([row('2026-11-17', -35, '9:05 PM Web Pay')], { date_lines: ['Nov 17, 2026'] }));
      if (b === 2) return answer(history([row('2026-11-23', 4300, '3:15 PM Cash-in')], { date_lines: [] }));
      if (b === 3) return answer(history([row('2026-11-25', 4300, '3:15 PM Cash-in')], { date_lines: [] }));
      return answer(history([row('', -85, '8:40 PM Send Money')], { date_lines: [] }));
   });
   try {
      const { doc } = await readIncomeDoc('ds', [1, 2, 3, 4].map((n) => photo(`${n}.jpg`, n)), { photoReader: reader({ dates: () => Promise.resolve(true) }) });
      assertEquals(looks.sort(), [2, 3]);
      assertEquals(doc?.transactions.map((t) => [t.page, t.date, t.date_unsure ?? false]), [[4, '', false], [1, '2026-11-17', false], [2, '2026-11-23', false], [3, '2026-11-25', true]]);
   } finally {
      w.done();
   }
});

Deno.test('dates: a second look that fails keeps the read, with the mark', async () => {
   const w = world((_s, body) => (system(body).includes('You check dates') ? new Response('no', { status: 400 }) : answer(history([row('2026-11-23', 4300, '3:15 PM Cash-in')], { date_lines: [] }))));
   try {
      const { doc, failed } = await readIncomeDoc('ds', [photo('a.jpg', 1)], { photoReader: reader({ dates: () => Promise.resolve(true) }) });
      assertEquals([failed ?? false, doc?.transactions[0].date, doc?.transactions[0].date_unsure], [false, '2026-11-23', true]);
   } finally {
      w.done();
   }
});

Deno.test('dates: the switch is off unless it says on; off = the same prompt and no mark', async () => {
   const svc = (value: unknown, error: unknown = null) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { value }, error }) }) }) }) });
   assertEquals(await Promise.all([svc(' On '), svc('off'), svc(null), svc('on', { message: 'x' }), {}].map(historyDatesOn)), [true, false, false, false, false]);
   const w = world(() => answer(history([row('2026-11-23', 4300, '3:15 PM Cash-in')])));
   try {
      const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1)], { photoReader: reader() });
      assertEquals([w.calls.gemini.length, 'date_unsure' in (doc?.transactions[0] as Any), system(w.calls.gemini[0]).includes('date_lines')], [1, false, false]);
   } finally {
      w.done();
   }
});

Deno.test('dates: a row with no date line above it keeps its day and costs no second look', async () => {
   const w = world(() => answer(history([row('2026-11-17', -35, '9:05 PM Web Pay', { no_line: true }), row('2026-11-17', 60, '8:00 PM Cash-in')], { date_lines: ['Nov 17, 2026'] })));
   try {
      const { doc } = await readIncomeDoc('ds', [photo('a.jpg', 1)], { photoReader: reader({ dates: () => Promise.resolve(true) }) });
      assertEquals([w.calls.gemini.length, doc?.transactions.map((t) => [t.date, t.date_unsure ?? 'ok', 'no_line' in t])], [1, [['2026-11-17', 'near', false], ['2026-11-17', 'ok', false]]]);
   } finally {
      w.done();
   }
});
