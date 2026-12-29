// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/brokenPdfText.test.ts
// A payslip printed to PDF with Ghostscript: clear to the eye, but its letters are drawings with no name (a Type 3 font), so
// its text layer is control characters and wrong letters. It went to the AI as text, came back "unreadable", and the
// borrower was asked to send it again (2026-12-29). Now the photo reader looks at the pages themselves first.
// Made-up papers and faked answers, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { type LineQuestion, setLineStore } from './claudeLine.ts';
import { BROKEN_TEXT_NOTE, brokenPdfText, pdfText, pdfWords, photosForSample, PICTURE_PDF_PAGES, readIncomeDoc } from './incomeDocs.ts';
import { onePagePdfs } from './lockedPdfs.ts';
import { setMainAi } from './mainAi.ts';
import { makePhotoReader } from './photoReader.ts';
import { checkPhotosForGambling, hasPdfText, pdfLines, scanForGambling, scannedPdfNames } from './statementGambling.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

setMainAi({ gemini: false, key: null });
// deno-lint-ignore no-explicit-any
type Any = any;

const SLIP = [
   'Sample Widgets Inc. Payslip', 'Employee: DOE, JANE (made up)', 'Pay period: 2026-11-01 to 2026-11-15', 'Basic pay 9,000.00', 'Rice allowance 500.00',
   'SSS 450.00', 'PhilHealth 225.00', 'Total deductions 675.00', 'Net pay 8,825.00', 'Quick & vexed zebras jump: 13467 = ok?'
];
/** A PDF whose letters are nameless drawings, numbered from 0 as they come up: what Ghostscript makes of a printed page. */
const brokenPdf = (pages: string[][]): Uint8Array<ArrayBuffer> => {
   const codes = new Map<string, number>();
   for (const c of pages.flat().join('')) if (!codes.has(c)) codes.set(c, codes.size);
   const hex = (s: string) => [...s].map((c) => (codes.get(c) as number).toString(16).padStart(2, '0')).join('');
   const n = codes.size;
   const font = 3;
   const stream = (body: string) => `<</Length ${body.length}>>stream\n${body}\nendstream`;
   const objects = [
      '<</Type/Catalog/Pages 2 0 R>>',
      `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`,
      `<</Type/Font/Subtype/Type3/FontBBox[0 0 1000 1000]/FontMatrix[.001 0 0 .001 0 0]/FirstChar 0/LastChar ${n - 1}/Widths[${'600 '.repeat(n)}]/Resources<<>>` +
         `/Encoding<</Type/Encoding/Differences[0 ${Array.from({ length: n }, (_, i) => `/a${i}`).join('')}]>>/CharProcs<<${Array.from({ length: n }, (_, i) => `/a${i} 4 0 R`).join('')}>>>>`,
      stream('600 0 0 0 500 700 d1 0 0 500 700 re f'),
      ...pages.flatMap((lines, i) => [
         `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F ${font} 0 R>>>>/Contents ${6 + i * 2} 0 R>>`,
         stream(`BT /F 10 Tf 14 TL 40 750 Td ${lines.map((l) => `<${hex(l)}> Tj T*`).join(' ')} ET`)
      ])
   ];
   let out = '%PDF-1.4\n';
   const at = objects.map((o, i) => {
      const start = out.length;
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return `${String(start).padStart(10, '0')} 00000 n \n`;
   });
   const xref = out.length;
   out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.join('')}trailer\n<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
   return new TextEncoder().encode(out) as Uint8Array<ArrayBuffer>;
};

const slip = (over: Any = {}) => ({
   readable: true, unreadable_reason: null, doc_type: 'payslip', holder_name: 'Jane Doe', institution: 'Sample Widgets Inc.', currency: 'PHP',
   period_start: '2026-11-01', period_end: '2026-11-15', opening_balance: null, closing_balance: null, fields: [], transactions: [], visual_anomalies: [],
   payslip: { employer: 'Sample Widgets Inc.', gross_pay: 9500, net_pay: 8825, total_deductions: 675, deduction_sections: [{ label: 'Deductions', amount: 675 }] }, ...over
});
/** Every call to an AI is kept. A PDF gets the slip; text alone gets what the real reader said to the broken letters. */
const world = () => {
   const bodies: Any[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((url: Any, init: Any) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      bodies.push(body);
      if (String(url).includes('generativelanguage')) {
         return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(slip()) }] } }], usageMetadata: {} }));
      }
      const content = JSON.stringify(slip({ readable: false, unreadable_reason: 'broken letters', payslip: null }));
      return Promise.resolve(Response.json({ choices: [{ finish_reason: 'stop', message: { content } }], usage: {} }));
   }) as typeof fetch;
   return { bodies, done: () => void (globalThis.fetch = real) };
};
const reader = (line = false) => makePhotoReader({ key: () => Promise.resolve('test-key'), calls: { backoffMs: [0, 0], minTryMs: 1 }, alert: () => Promise.resolve(), line });
const partsIn = (body: Any): Any[] => body.contents?.[0]?.parts ?? [];
const pdfsIn = (body: Any) => partsIn(body).flatMap((p) => (p.inlineData?.mimeType === 'application/pdf' ? [Uint8Array.from(atob(p.inlineData.data), (c) => c.charCodeAt(0))] : []));
const file = (bytes: Uint8Array<ArrayBuffer>, name = 'payslip.pdf') => ({ name, mime: 'application/pdf', bytes });
const opts = { sanitizeOps: false, sanitizeResources: false };
const NUL = String.fromCharCode(0);

Deno.test({ name: 'a broken text layer is told apart from real text, a stray sign and icons', ...opts, fn: async () => {
   const broken = await pdfText(brokenPdf([SLIP]));
   assert(broken[0].includes(NUL) && !broken[0].includes('Net pay'));
   assertEquals(brokenPdfText(broken), true);
   assertEquals(brokenPdfText(await pdfText(makeStatementPdf(SLIP))), false);
   const row = '2026-11-05 Payment to Sample Store 1,250.00 8,825.00';
   const icon = String.fromCharCode(0xe001);
   assertEquals([brokenPdfText([`${row}${NUL}`]), brokenPdfText([`${icon} ${row}\n`.repeat(20)]), brokenPdfText([]), brokenPdfText([NUL.repeat(10)])], [false, false, false, false]);
} });

Deno.test({ name: 'three such payslips: each page is looked at as a picture, nobody is asked again, and no broken letters go out', ...opts, fn: async () => {
   const files = [1, 2, 3].map((i) => file(brokenPdf([[...SLIP, `No. ${i}`]]), `slip${i}.pdf`));
   const w = world();
   try {
      for (const o of [{}, { splitAccounts: true, refuseUnread: true }]) {
         w.bodies.length = 0;
         const { read, doc } = await readIncomeDoc('ds', files, { photoReader: reader(), ...o });
         assertEquals([read.readable, doc?.payslip?.net_pay], [true, 8825]);
         assertEquals(w.bodies.map((b) => pdfsIn(b)), files.map((f) => [f.bytes]));
         for (const b of w.bodies) {
            assertStringIncludes(partsIn(b)[0].text, 'Read only what you SEE');
            assert(!partsIn(b).some((p) => p.text?.includes(NUL)));
         }
      }
   } finally {
      w.done();
   }
} });

Deno.test({ name: 'more pages: one page at a time, never the whole file in one answer', ...opts, fn: async () => {
   const two = brokenPdf([SLIP, [...SLIP].reverse()]);
   const pages = await onePagePdfs(two, undefined, 2);
   assertEquals(pages?.length, 2);
   const text = await pdfText(two);
   assertEquals(await Promise.all((pages ?? []).map(async (p) => (await pdfText(p as Uint8Array<ArrayBuffer>))[0])), text);
   const w = world();
   try {
      await readIncomeDoc('ds', [file(two)], { photoReader: reader() });
      assertEquals(w.bodies.map((b) => pdfsIn(b).length), [1, 1]);
   } finally {
      w.done();
   }
} });

Deno.test({ name: 'as before: real text goes as text; so does a broken one with no photo reader, or with too many pages', ...opts, fn: async () => {
   const w = world();
   try {
      for (const [why, bytes, o] of [
         ['real text', makeStatementPdf(SLIP), { photoReader: reader() }],
         ['no photo reader', brokenPdf([SLIP]), {}],
         ['too many pages', brokenPdf(Array.from({ length: PICTURE_PDF_PAGES + 1 }, () => SLIP)), { photoReader: reader() }]
      ] as const) {
         w.bodies.length = 0;
         assertEquals((await readIncomeDoc('ds', [file(bytes)], o as Any)).read.readable, false, why);
         assertEquals([w.bodies.length > 0, w.bodies.flatMap(pdfsIn).length], [true, 0], why);
      }
   } finally {
      w.done();
   }
} });

// The line's database refuses a null character, so the broken text never reached Claude: Gemini got it instead.
Deno.test({ name: 'when Claude reads the papers, the page itself gets into its line', ...opts, fn: async () => {
   const asked: LineQuestion[] = [];
   setLineStore({ on: () => Promise.resolve(true), find: () => Promise.resolve(null), add: (q) => (asked.push(q), Promise.resolve()) });
   const w = world();
   try {
      const { read, failed } = (await readIncomeDoc('ds', [file(brokenPdf([SLIP]))], { photoReader: reader(true) })) as Any;
      assertEquals([read.readable, failed, w.bodies.length, asked.length], [false, true, 0, 1]);
      assertStringIncludes(read.problem, 'waits for Claude');
      assertEquals(asked[0].files.map((f) => f.mime), ['application/pdf']);
      assert(!JSON.stringify(asked[0].turns).includes('\\u0000'));
      assertStringIncludes(JSON.stringify(asked[0].turns), 'Read only what you SEE');
   } finally {
      setLineStore(null);
      w.done();
   }
} });

Deno.test({ name: 'the betting check never calls such a file searched, and the "sample" check looks at the page', ...opts, fn: async () => {
   const [broken, good] = [brokenPdf([SLIP]), makeStatementPdf(SLIP)];
   assertEquals([hasPdfText((await pdfLines(broken)) ?? []), hasPdfText((await pdfLines(good)) ?? [])], [false, true]);
   const g = await scanForGambling({ files: [file(broken)], geminiKey: null, merchants: [] });
   assertEquals([g?.error, g?.checked.lines], ['no Gemini key', 0]);
   const files = [file(good, 'good'), { name: 'photo', mime: 'image/jpeg', bytes: new Uint8Array([1]) }, file(broken, 'broken')];
   assertEquals(photosForSample(files, await pdfWords(files)).map((f) => (f as Any).name ?? f.mime), ['image/jpeg', 'broken']);
} });

Deno.test({ name: 'a newer Ghostscript calls the nameless letters little pictures: broken too. Accents, pesos and ticks are not', ...opts, fn: () => {
   assertEquals(brokenPdfText(['✁✂✄☎✆✝✞✁✟✠ ✓✌✌✏✔✟✍✝✟✁✂✆✕ ✚✆☛✎✏✜✕✝✢✣✢✤✥✦✦✥✣✦ ✍✏✝✢✣✢✤✥✦✦✥✧✣']), true);
   const rows = ['✓ 2026-11-03 Padala kay Niño Peña ₱1,250.00 + ₱15.00 = ₱1,265.00', '● 2026-11-04 Cafe\u0301 “Señorita” – 50% off™ ₱99.00', '2026-11-05\u2003Load\u00ad500 | balance: 3,400.10 → ok'];
   assertEquals(brokenPdfText(rows), false);
   // An icon or a table on short rows: one sign in ten or more, but always the same few.
   for (const row of ['● Load 50.00', '│ 2026-11-03 │ Load │ 50.00 │', '⬆ Sent 250.00 ⬇ Received 90.00 ✓ ★', '\ue001 Load 50.00 \ue002'])
      assertEquals(brokenPdfText([`${row}\n`.repeat(30)]), false, row);
} });

/** Gemini's betting read, faked: `answer` gives the rows of one page. Keeps every question. */
const betting = (answer: (page: number) => Any[]) => {
   const real = globalThis.fetch;
   const asked: Any[] = [];
   globalThis.fetch = ((_u: string, init: RequestInit) => {
      asked.push(JSON.parse(String(init.body)));
      const text = JSON.stringify({ lines: answer(asked.length) });
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] })));
   }) as typeof fetch;
   return { asked, done: () => (globalThis.fetch = real) };
};
const ROW = { text: 'Jollibee Cubao', betting: false, name: null };
const BET = { text: 'Payment to BingoPlus', betting: true, name: 'BingoPlus', amount: 500, dir: 'out', when: '2026-11-03' };
const check = (bytes: Uint8Array<ArrayBuffer>) => checkPhotosForGambling({ files: [file(bytes, 'history.pdf')], geminiKey: 'k', merchants: ['BingoPlus'], feature: 'test' });

Deno.test({ name: 'the betting check looks at every page of such a history, and a name on it counts like one on a photo', ...opts, fn: async () => {
   const w = betting((n) => (n === 2 ? [ROW, BET] : [ROW]));
   try {
      const r = await check(brokenPdf([SLIP, [...SLIP].reverse(), SLIP]));
      assertEquals([r?.ok, r?.listed, r?.lines], [true, [{ name: 'BingoPlus', count: 1 }], 4]);
      assertEquals(w.asked.map((q) => pdfsIn(q).length), [1, 1, 1]);
      for (const q of w.asked) {
         assertEquals((await pdfText(pdfsIn(q)[0])).length, 1);
         assertStringIncludes(partsIn(q).map((p) => p.text ?? '').join('\n'), BROKEN_TEXT_NOTE);
      }
   } finally {
      w.done();
   }
} });

Deno.test({ name: 'never "checked" when it was not: a page with no rows read, too many pages, only the letterhead', ...opts, fn: async () => {
   const logo = (pdf: Uint8Array<ArrayBuffer>) => {
      const jpeg = `\xff\xd8${'x'.repeat(60_000)}`;
      const at = new TextDecoder('latin1').decode(pdf).replace('%PDF-1.4\n', `%PDF-1.4\n90 0 obj\n<</Subtype/Image/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n${jpeg}\nendstream\nendobj\n`);
      return Uint8Array.from(at, (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
   };
   const long = Array.from({ length: PICTURE_PDF_PAGES + 1 }, () => SLIP);
   for (const [what, pdf, answer, ok, pages] of [
      ['a page with no rows', brokenPdf([SLIP, SLIP]), (n: number) => (n === 1 ? [ROW] : []), false, 2],
      ['too many pages', brokenPdf(long), () => [ROW], false, 0],
      ['a letterhead in it', logo(brokenPdf([SLIP, SLIP])), () => [ROW], true, 2]
   ] as Array<[string, Uint8Array<ArrayBuffer>, (n: number) => Any[], boolean, number]>) {
      const w = betting(answer);
      try {
         const r = await check(pdf);
         assertEquals([r?.ok, w.asked.flatMap(pdfsIn).length], [ok, pages], what);
      } finally {
         w.done();
      }
   }
   // Many pages at once: photos go in pairs then, these pages never do, so the one with no rows still shows.
   const w = betting(() => [ROW]);
   const page = (q: Any) => pdfsIn(q).length;
   try {
      const twice = await checkPhotosForGambling({ files: [1, 2].map((i) => file(brokenPdf(long.slice(0, 7)), `h${i}.pdf`)), geminiKey: 'k', merchants: [], feature: 'test' });
      assertEquals([twice?.ok, w.asked.map(page)], [true, Array.from({ length: 14 }, () => 1)]);
   } finally {
      w.done();
   }
   // The long scan's own check leaves it to the one above: its "unread" asks the borrower for the file again.
   assertEquals(await scannedPdfNames({ bytes: brokenPdf(long), geminiKey: null, merchants: [] }), null);
} });
