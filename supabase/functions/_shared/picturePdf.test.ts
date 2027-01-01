// Screenshots made into a PDF on the phone: read page by page like screenshots, by the reader and by every look. Made-up pictures.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PDFDocument, StandardFonts } from 'npm:@cantoo/pdf-lib@2.11.1';

import { fileResults, withDrawn } from './fileChecks.ts';
import { type FileFacts, type PdfInfo, runChecks } from './incomeDocChecks.ts';
import { computeMetrics, type Extracted, normalizeExtracted, notePicturePdfs, photosForWords, readIncomeDoc } from './incomeDocs.ts';
import { madeWith } from './paperChecksRun.ts';
import { pagesAsPictures, PICTURE_PDF_MAX, picturePdfPages } from './picturePdf.ts';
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

// ── What the fake checks say (George, 2026-12-31: a PDF of screenshots must not look fake because it is one) ──
const read = (more: Partial<Extracted> = {}): Extracted => ({ ...normalizeExtracted({ readable: true, doc_type: 'bank_statement', institution: 'Sample Bank', currency: 'PHP', transactions: [] }), ...more });
const codes = (pdf: Partial<PdfInfo>, files: FileFacts[] = [], doc = read()) =>
   runChecks(doc, computeMetrics(doc), { pdfs: [{ encrypted: false, producer: null, creator: null, created: null, modified: null, ...pdf }], files, duplicateOf: [], rowMatches: [] } as never)
      .filter((f) => ['made_in_editor', 'edited_after_creation', 'edited_image', 'ai_label', 'ai_generator', 'pages_not_read'].includes(f.code))
      .map((f) => `${f.code} ${f.severity}`);

Deno.test('the app that put screenshots into one PDF is no mark; the same app on a bank PDF still is', () => {
   const saved = { created: 'D:20261201100000', modified: 'D:20261202110000' };
   for (const producer of ['iLovePDF', 'Microsoft® Word 2021', 'WPS Writer', 'Skia/PDF Google Docs Renderer', 'iOS Version 27.0 Quartz PDFContext']) {
      assertEquals(codes({ producer, pictures: true, ...saved }).filter((c) => !c.endsWith('info')), [], producer);
   }
   assertEquals(codes({ producer: 'iLovePDF', ...saved }), ['made_in_editor orange', 'edited_after_creation orange']);
   // An app that changes what a picture shows keeps its mark, as on a loose picture.
   assertEquals(codes({ producer: 'Adobe Photoshop 27', pictures: true, ...saved }), ['made_in_editor orange', 'edited_after_creation orange']);
});

// A page photo as a camera app writes it, with words of its own hidden in it.
const jpegWith = (words: string): Uint8Array => {
   const text = new TextEncoder().encode(words);
   const head = [0xff, 0xd8, 0xff, 0xfe, ((text.length + 2) >> 8) & 255, (text.length + 2) & 255, ...text, 0xff, 0xc0, 0, 17, 8, 0x09, 0x60, 0x04, 0x38, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0];
   const out = new Uint8Array(70_000).fill(7);
   out.set(head);
   return out;
};
/** A PDF of page photos, as they were. The second one sits past the first 256 KB, where nobody looked before. */
const photosPdf = (...photos: Uint8Array[]): Uint8Array<ArrayBuffer> => {
   const enc = (s: string) => new TextEncoder().encode(s);
   const parts: Uint8Array[] = [enc('%PDF-1.4\n')];
   photos.forEach((p, i) => parts.push(enc(`${i * 2 + 1} 0 obj\n<< /Type /Page >>\nendobj\n${i * 2 + 2} 0 obj\n<< /Subtype /Image /Filter /DCTDecode /Length ${p.length} >>\nstream\n`), p, enc('\nendstream\nendobj\n'), new Uint8Array(300_000).fill(32)));
   const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
   let at = 0;
   for (const p of parts) (out.set(p, at), (at += p.length));
   return out as Uint8Array<ArrayBuffer>;
};
Deno.test('a fake inside is still found: every page says what it says as a loose photo', async () => {
   const clean = photosPdf(jpegWith('Screenshot'), jpegWith('Screenshot'), jpegWith('Screenshot'));
   const fake = photosPdf(jpegWith('Screenshot'), jpegWith('Made with ChatGPT'), jpegWith('Screenshot'));
   assertEquals([clean, fake].map((b) => pagesAsPictures(b).length), [3, 3]);
   const ai = async (bytes: Uint8Array) => fileResults(await withDrawn({ files: [{ path: 'a.pdf', mime: 'application/pdf', bytes }], extracted: null } as never)).map((r) => (r as { ai?: { state?: string } }).ai?.state ?? JSON.stringify(r).slice(0, 200));
   assertEquals(madeWith([clean]), null);
   assertEquals(madeWith([fake]), 'carries a OpenAI / ChatGPT tag');
   assertEquals([(await ai(clean))[0] === (await ai(fake))[0]], [false]);
});

Deno.test({ name: 'a very long one: the first pages are read, and the team is told how many were not', ...opts, fn: async () => {
   const old = globalThis.fetch;
   let asked = 0;
   globalThis.fetch = (() => {
      asked++;
      const row = { date: '2026-12-01', amount: -asked, description: `Sample shop ${asked}`, balance: null, page: 1, source_text: '' };
      return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ readable: true, doc_type: 'bank_statement', institution: 'Sample Bank', currency: 'PHP', transactions: [row], fields: [], visual_anomalies: [] }) }] } }], usageMetadata: {} }));
   }) as typeof fetch;
   try {
      const { doc } = await readIncomeDoc('ds', [file(await shots(PICTURE_PDF_MAX + 5))], { photoReader: reader(), refuseUnread: true });
      assertEquals([asked, doc?.readable, doc?.transactions.length, doc?.pages_not_read], [PICTURE_PDF_MAX, true, PICTURE_PDF_MAX, 5]);
      assertEquals(codes({ pictures: true }, [], doc as Extracted), ['pages_not_read orange']);
   } finally {
      globalThis.fetch = old;
   }
} });
