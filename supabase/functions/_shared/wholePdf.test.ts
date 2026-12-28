// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/wholePdf.test.ts
// A photo a phone saved as PDF ("save as PDF" on Android): the picture sits in a form pdfJpegs can't take out, and there is
// no text. A bill like that goes to the photo reader as the PDF itself (PdfOpen.wholePdf). Everything else stays strict:
// no reader, too many pages, a wrong paper, a money history or a payslip. The "this is a sample" check sees inside it too.
// Made-up papers and faked answers, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { evidenceCardDeps } from './evidenceCardRead.ts';
import { type Extracted, pdfJpegs, pdfWords, readIncomeDoc, WHOLE_PDF_PAGES } from './incomeDocs.ts';
import { keepDocumentScan } from './documentScans.ts';
import { setMainAi } from './mainAi.ts';
import { wholeScans } from './paperChecksRun.ts';
import { makePhotoReader, resetPhotoReaderCache } from './photoReader.ts';

setMainAi({ gemini: false, key: null });
// deno-lint-ignore no-explicit-any
type Any = any;
const enc = new TextEncoder();
const join = (parts: Uint8Array[]) => {
   const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
   let at = 0;
   for (const p of parts) (out.set(p, at), (at += p.length));
   return out;
};
const deflate = async (raw: Uint8Array) => new Uint8Array(await new Response(new Blob([raw as Any]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

/** A PDF as a phone makes it from a photo: `pages` pages, one flate-packed picture on each, no text (or `words` on each). */
const phonePdf = async (pages = 1, words = ''): Promise<Uint8Array<ArrayBuffer>> => {
   const raw = new Uint8Array(40 * 30 * 3).map((_, i) => (i * 37) % 251);
   const image = await deflate(raw);
   const kids = Array.from({ length: pages }, (_, i) => `${5 + i * 2} 0 R`).join(' ');
   const objects: Uint8Array[] = [
      enc.encode('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n'),
      enc.encode(`2 0 obj\n<</Type/Pages/Count ${pages}/Kids[${kids}]>>\nendobj\n`),
      join([enc.encode(`3 0 obj\n<</Type/XObject/Subtype/Image/Width 40/Height 30/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode/Length ${image.length}>>stream\n`), image, enc.encode('\nendstream\nendobj\n')]),
      enc.encode('4 0 obj\n<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>\nendobj\n')
   ];
   for (let i = 0; i < pages; i++) {
      const draw = `q 400 0 0 300 0 0 cm /I Do Q${words ? ` BT /F 12 Tf 20 700 Td (${words}) Tj ET` : ''}`;
      objects.push(enc.encode(`${5 + i * 2} 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</XObject<</I 3 0 R>>/Font<</F 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>\nendobj\n`));
      objects.push(enc.encode(`${6 + i * 2} 0 obj\n<</Length ${draw.length}>>stream\n${draw}\nendstream\nendobj\n`));
   }
   const head = enc.encode('%PDF-1.4\n');
   let at = head.length;
   const xref = objects.map((o) => {
      const line = `${String(at).padStart(10, '0')} 00000 n \n`;
      at += o.length;
      return line;
   });
   const size = objects.length + 1;
   return join([head, ...objects, enc.encode(`xref\n0 ${size}\n0000000000 65535 f \n${xref.join('')}trailer\n<</Size ${size}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`)]) as Uint8Array<ArrayBuffer>;
};

const paper = (over: Any = {}) => ({
   readable: true, unreadable_reason: null, doc_type: 'other', holder_name: null, institution: 'Sample Light Co', currency: 'PHP',
   period_start: null, period_end: null, opening_balance: null, closing_balance: null, payslip: null,
   fields: [{ key: 'amount_due', value: '812.50', page: 1 }, { key: 'due_date', value: '2027-01-09', page: 1 }], transactions: [], visual_anomalies: [], ...over
});
const answer = (raw: unknown) =>
   Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(raw) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
/** Every call to an AI is kept; nothing else may be reached. */
const world = (gemini: (body: Any) => Response) => {
   const bodies: Any[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((url: Any, init: Any) => {
      if (!String(url).includes('generativelanguage')) return Promise.resolve(new Response('no', { status: 500 }));
      const body = JSON.parse(String(init?.body ?? '{}'));
      bodies.push(body);
      return Promise.resolve(gemini(body));
   }) as typeof fetch;
   return { bodies, done: () => void (globalThis.fetch = real) };
};
const reader = () => makePhotoReader({ key: () => Promise.resolve('test-key'), calls: { backoffMs: [0, 0], minTryMs: 1 }, alert: () => Promise.resolve() });
const filesIn = (body: Any) => body.contents[0].parts.flatMap((p: Any) => (p.inlineData ? [p.inlineData] : []));
const file = (bytes: Uint8Array<ArrayBuffer>, name = 'bill.pdf') => ({ name, mime: 'application/pdf', bytes });
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: 'a bill photo saved as PDF: the AI gets the PDF itself, once, and the bill is read', ...opts, fn: async () => {
   const pdf = await phonePdf();
   assertEquals(pdfJpegs(pdf).length, 0);
   const w = world(() => answer(paper()));
   try {
      const { doc, read } = await readIncomeDoc('ds', [file(pdf)], { bill: true, wholePdf: true, photoReader: reader() });
      assertEquals(w.bodies.length, 1);
      const [sent, ...more] = filesIn(w.bodies[0]);
      assertEquals([sent.mimeType, more.length], ['application/pdf', 0]);
      assertEquals(Uint8Array.from(atob(sent.data), (c) => c.charCodeAt(0)), pdf);
      assertEquals([read.readable, doc?.institution, (doc as Any)?.fields?.[0]?.value], [true, 'Sample Light Co', '812.50']);
   } finally {
      w.done();
   }
} });

Deno.test({ name: 'strict as before: not asked for, no photo reader, or too many pages = no AI call, "send it again"', ...opts, fn: async () => {
   const [one, many, most] = [await phonePdf(), await phonePdf(WHOLE_PDF_PAGES + 1), await phonePdf(WHOLE_PDF_PAGES)];
   const w = world(() => answer(paper()));
   try {
      for (const [why, pdf, o] of [
         ['not asked for (a money history, a payslip)', one, { photoReader: reader() }],
         ['no photo reader', one, { wholePdf: true }],
         ['too long for a bill', many, { wholePdf: true, photoReader: reader() }]
      ] as const) {
         const out = await readIncomeDoc('ds', [file(pdf)], o as Any).catch(() => null);
         assertEquals([out?.read.readable ?? false, w.bodies.length], [false, 0], why);
      }
      assertEquals((await readIncomeDoc('ds', [file(most)], { bill: true, wholePdf: true, photoReader: reader() })).read.readable, true);
      assertEquals(w.bodies.length, 1);
   } finally {
      w.done();
   }
} });

Deno.test({ name: 'the AI still decides: a wrong or blurred paper in such a PDF is not readable', ...opts, fn: async () => {
   const w = world(() => answer(paper({ readable: false, unreadable_reason: 'not a bill', institution: null, fields: [] })));
   try {
      const { read } = await readIncomeDoc('ds', [file(await phonePdf())], { bill: true, wholePdf: true, photoReader: reader() });
      assertEquals([read.readable, w.bodies.length > 0], [false, true]);
   } finally {
      w.done();
   }
} });

Deno.test({ name: 'a PDF with real text is read as text, never sent whole', ...opts, fn: async () => {
   const pdf = await phonePdf(1, 'Sample Light Co statement of account, total amount due 812.50 pesos');
   assertStringIncludes((await pdfWords([file(pdf)]))[0], 'total amount due 812.50');
   const w = world(() => answer(paper()));
   try {
      await readIncomeDoc('ds', [file(pdf)], { bill: true, wholePdf: true, photoReader: reader() }).catch(() => null);
      assertEquals(w.bodies.flatMap(filesIn).length, 0);
   } finally {
      w.done();
   }
} });

Deno.test({ name: 'which PDFs the sample check opens whole: only those with no text and no photo to take out', ...opts, fn: async () => {
   const jpeg = new Uint8Array(70_000);
   jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
   const scan = join([enc.encode('%PDF-1.4\n1 0 obj\n<</Subtype/Image/Filter/DCTDecode/Length 70000>>stream\n'), jpeg, enc.encode('\nendstream\nendobj\n%%EOF')]) as Uint8Array<ArrayBuffer>;
   const files = [file(await phonePdf(), 'phone'), { name: 'photo', mime: 'image/jpeg', bytes: jpeg }, file(await phonePdf(2, 'words '.repeat(40)), 'text'), file(scan, 'scan'), file(await phonePdf(2, 'Page'), 'two')];
   assertEquals(wholeScans(files, await pdfWords(files)).map((f) => f.name), ['phone', 'two']);
} });

/** A database with every switch the loan form's bill uses; what is saved and closed is recorded. */
const USER = '00000000-0000-4000-8000-0000000000c5';
const database = () => {
   const log = { rpcs: [] as Any[], notes: [] as Any[] };
   const settings: Record<string, string> = { sample_papers: 'reject', statement_photo_reader: 'gemini', document_scans: 'on', paper_checks: 'on' };
   const svc = {
      storage: { from: () => ({}) },
      from: (table: string) => {
         let key = '';
         const data = () =>
            table === 'telegram_bot_settings' ? (key ? (settings[key] ? { value: settings[key] } : null) : Object.entries(settings).map(([k, value]) => ({ key: k, value }))) : table === 'kyc_identities' ? { full_name: 'Lina Santos Villar' } : [];
         const c: Any = {
            then: (ok: Any, no: Any) => Promise.resolve({ data: data(), error: null, count: 0 }).then(ok, no),
            maybeSingle: () => Promise.resolve({ data: Array.isArray(data()) ? null : data(), error: null }),
            insert: (row: Any) => (log.notes.push({ table, row }), Promise.resolve({ error: null }))
         };
         for (const m of ['select', 'not', 'order', 'limit', 'neq', 'overlaps', 'in', 'is', 'contains', 'update']) c[m] = () => c;
         c.eq = (col: string, v: string) => (col === 'key' && (key = v), c);
         return c;
      },
      rpc: (fn: string, args: Any) => (log.rpcs.push({ fn, args }), Promise.resolve({ data: fn === 'gemini_api_key' ? 'test-key' : fn === 'document_scan_save' ? '00000000-0000-4000-8000-00000000000b' : null, error: null }))
   };
   return { svc: svc as Any, log };
};

Deno.test({ name: 'a bill marked "sample" saved as such a PDF is seen, by two reads; a real one has nothing marked', ...opts, fn: async () => {
   const bytes = await phonePdf();
   for (const [printed, held] of [[['SAMPLE ONLY - not a real bill', 'This is a mockup document'], true], [[], false]] as const) {
      const w = world(() => answer({ lines: printed }));
      const { svc, log } = database();
      try {
         await keepDocumentScan(svc, { userId: USER, origin: 'income_doc', slot: 'dashboard_bill', paths: [`${USER}/evidence/bill-elec-1.pdf`], doc: paper() as unknown as Extracted, bytes: [bytes], holderName: null } as Any);
         const saved = log.rpcs.find((r) => r.fn === 'document_scan_checked');
         assert(saved, 'the checks are saved');
         assertEquals(saved.args.p_checks.hold.includes('sample'), held, JSON.stringify(saved.args.p_checks));
         assertEquals(w.bodies.flatMap(filesIn).map((f: Any) => f.mimeType), held ? ['application/pdf', 'application/pdf'] : ['application/pdf']);
      } finally {
         w.done();
      }
   }
} });

Deno.test({ name: 'the loan form opens such a PDF for a bill (evidenceCardDeps.readBill)', ...opts, fn: async () => {
   const { svc } = database();
   resetPhotoReaderCache();
   const w = world((body) => answer(String(body.systemInstruction.parts[0].text).includes('copy printed text') ? { lines: [] } : paper()));
   try {
      const deps = evidenceCardDeps(svc, 'ds') as Any;
      const out = await deps.readBill(USER, `${USER}/evidence/bill-elec-1.pdf`, file(await phonePdf()));
      assertEquals([out?.read.readable, out?.doc?.institution], [true, 'Sample Light Co']);
   } finally {
      resetPhotoReaderCache();
      w.done();
   }
} });
