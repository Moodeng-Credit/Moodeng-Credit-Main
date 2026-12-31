// Screenshots made into a PDF on the phone: read page by page like screenshots, by the reader and by every look. Made-up pictures.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PDFDocument, StandardFonts } from 'npm:@cantoo/pdf-lib@2.11.1';

import { notePicturePdfs, photosForWords, readIncomeDoc } from './incomeDocs.ts';
import { PICTURE_PDF_MAX, picturePdfPages } from './picturePdf.ts';
import { makePhotoReader } from './photoReader.ts';
import { setMainAi } from './mainAi.ts';
import { scanForGambling } from './statementGambling.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

setMainAi({ gemini: false, key: null });

const opts = { sanitizeOps: false, sanitizeResources: false };
// One white dot as a PNG: a PDF keeps it as raw picture data (FlateDecode), as an iPhone does with a screenshot.
const DOT = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const shots = async (pages: number, text = false, packed = false): Promise<Uint8Array<ArrayBuffer>> => {
   const pdf = await PDFDocument.create();
   const dot = await pdf.embedPng(DOT);
   for (let i = 0; i < pages; i++) pdf.addPage([200, 400]).drawImage(dot, { x: 0, y: 0, width: 200, height: 400 });
   if (text) pdf.getPage(0).drawText('Hello', { font: await pdf.embedFont(StandardFonts.Helvetica) });
   return new Uint8Array(await pdf.save({ useObjectStreams: packed }));
};
const file = (bytes: Uint8Array<ArrayBuffer>) => ({ name: 'shots.pdf', mime: 'application/pdf', bytes });

Deno.test('only pictures on every page: how many pages', async () => {
   assertEquals(picturePdfPages(await shots(3)), 3);
   assertEquals(picturePdfPages(await shots(3, true)), 0);
   assertEquals(picturePdfPages(makeStatementPdf(['Dec 1 Sample 10.00'])), 0);
   assertEquals(picturePdfPages(DOT), 0);
});

Deno.test('a file with its objects packed says nothing by its bytes: it is opened, and that is kept with it', async () => {
   const bytes = await shots(3, false, true);
   assertEquals([picturePdfPages(bytes), photosForWords([file(bytes)])], [0, []]);
   const text = makeStatementPdf(['Dec 1 Sample Store 1,000.00 5,000.00', 'Dec 2 Sample Store 1,000.00 4,000.00']);
   const broken = new Uint8Array([...new TextEncoder().encode('%PDF-1.7 nothing in it')]);
   await notePicturePdfs([file(bytes), file(text), file(broken)]);
   assertEquals([bytes, text, broken].map(picturePdfPages), [3, 0, 0]);
   assertEquals(photosForWords([file(bytes), file(text)]), [{ mime: 'application/pdf', bytes }]);
});

Deno.test('what the looks see is what the reader sees', async () => {
   const bytes = await shots(2);
   assertEquals(photosForWords([file(bytes)]), [{ mime: 'application/pdf', bytes }]);
   assertEquals(photosForWords([file(makeStatementPdf(['Dec 1 Sample 10.00']))]), []);
});

const reader = () => makePhotoReader({ key: () => Promise.resolve('test-key'), calls: { backoffMs: [0, 0], minTryMs: 1 }, alert: () => Promise.resolve(), line: false });

Deno.test({ name: 'each page goes to the photo reader by itself, and days between two pages can be missing', ...opts, fn: async () => {
   const seen: string[] = [];
   const old = globalThis.fetch;
   const tx = (date: string, amount: number) => ({ date, amount, description: `Sample shop ${amount}`, balance: null, page: 1, source_text: `${date} Sample shop ${amount}` });
   const page = (a: string, b: string) => ({ readable: true, doc_type: 'bank_statement', institution: 'Sample Bank', currency: 'PHP', transactions: [tx(a, -10), tx(b, -20)], fields: [], visual_anomalies: [] });
   // deno-lint-ignore no-explicit-any
   globalThis.fetch = ((_url: any, init: any) => {
      // deno-lint-ignore no-explicit-any
      const parts = (JSON.parse(String(init?.body ?? '{}')).contents?.[0]?.parts ?? []) as any[];
      const n = seen.push(parts.map((p) => p.inlineData?.mimeType).filter(Boolean).join('+'));
      const answer = n === 1 ? page('2026-12-01', '2026-12-03') : page('2026-12-20', '2026-12-22');
      return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answer) }] } }], usageMetadata: {} }));
   }) as typeof fetch;
   try {
      const { doc } = await readIncomeDoc('ds', [file(await shots(2))], { photoReader: reader(), refuseUnread: true });
      assertEquals(seen, ['application/pdf', 'application/pdf']);
      assertEquals(doc?.transactions.length, 4);
      assertEquals(doc?.unseen, [{ from: '2026-12-04', to: '2026-12-19' }]);
      // Longer than we read: asked for again, never half of it handed on.
      seen.length = 0;
      const long = await readIncomeDoc('ds', [file(await shots(PICTURE_PDF_MAX + 1))], { photoReader: reader(), refuseUnread: true }).then((r) => r.read.readable, () => false);
      assertEquals([long, seen.length], [false, 0]);
   } finally {
      globalThis.fetch = old;
   }
} });

Deno.test({ name: 'every other look sees each page too', ...opts, fn: async () => {
   const asked: string[][] = [];
   const old = globalThis.fetch;
   // deno-lint-ignore no-explicit-any
   globalThis.fetch = ((_url: any, init: any) => {
      // deno-lint-ignore no-explicit-any
      const parts = (JSON.parse(String(init?.body ?? '{}')).contents?.[0]?.parts ?? []) as any[];
      asked.push(parts.map((p) => p.inlineData?.mimeType).filter(Boolean));
      return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"lines":[{"text":"Sample shop","betting":false,"name":null}]}' }] } }], usageMetadata: {} }));
   }) as typeof fetch;
   try {
      const g = await scanForGambling({ files: [file(await shots(3))], geminiKey: 'k', merchants: [] });
      assertEquals([g?.checked.unread_scans, g?.checked.images, asked.filter((q) => q[0] === 'application/pdf').length >= 3], [undefined, 3, true]);
   } finally {
      globalThis.fetch = old;
   }
} });
