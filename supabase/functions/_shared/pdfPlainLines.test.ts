// deno test -A --no-lock supabase/functions/_shared/pdfPlainLines.test.ts
// Real PDFs made here, opened by the real pdf library. Invented rows only.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { textLook } from './agentTextLook.ts';
import { pdfText } from './incomeDocs.ts';
import { pdfPlainLines } from './pdfPlainLines.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

/** A PDF that puts each piece of text at its own place, as a table does: [x, y, text]. */
const tablePdf = (pages: Array<Array<[number, number, string]>>): Uint8Array => {
   const objects = [
      '<</Type/Catalog/Pages 2 0 R>>',
      `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_p, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`,
      '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
      ...pages.flatMap((cells, i) => {
         const body = `BT /F 7 Tf ${cells.map(([x, y, t]) => `1 0 0 1 ${x} ${y} Tm (${t}) Tj`).join(' ')} ET`;
         return [
            `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`,
            `<</Length ${body.length}>>stream\n${body}\nendstream`
         ];
      })
   ];
   let out = '%PDF-1.4\n';
   const at = objects.map((o, i) => {
      const start = out.length;
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return `${String(start).padStart(10, '0')} 00000 n \n`;
   });
   const xref = out.length;
   out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.join('')}trailer\n<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
   return new TextEncoder().encode(out);
};
/** One row in the columns of GCash's list. The numbers are drawn first, and a little higher: the order in the file is not the order on the page. */
const row = (y: number, when: string, words: string, amount: string, balance: string): Array<[number, number, string]> => [
   [540, y + 1, balance],
   [430, y + 1, amount],
   [40, y, when],
   [140, y, words],
   [330, y, '0000123456789']
];
const TABLE = tablePdf([
   [
      [40, 740, 'GCash Transaction History'],
      ...row(700, '2026-12-04 01:49 AM', 'Payment to Play Zone', '10.00', '7.00'),
      ...row(686, '2026-12-04 02:10 AM', 'Payment to Shop A', '5.00', '2.00')
   ],
   row(740, '2026-12-05 03:00 PM', 'Received from Play Zone', '1,250.00', '1,252.00')
]);

Deno.test('a row of a table is one line that starts with its date, on every page', async () => {
   const lines = await pdfPlainLines(TABLE);
   assertEquals(
      lines?.map((l) => l.trim().replace(/\s+/g, ' ')),
      [
         'GCash Transaction History',
         '2026-12-04 01:49 AM Payment to Play Zone 0000123456789 10.00 7.00',
         '2026-12-04 02:10 AM Payment to Shop A 0000123456789 5.00 2.00',
         '2026-12-05 03:00 PM Received from Play Zone 0000123456789 1,250.00 1,252.00'
      ]
   );
   assertEquals(
      textLook(lines!, ['Play Zone'], '2026-12-31').map((r) => [r.way, r.php, r.day, r.at]),
      [
         ['out', 10, '2026-12-04', '01:49'],
         ['in', 10, '2026-12-04', '01:49'],
         ['out', 1250, '2026-12-05', '15:00'],
         ['in', 1250, '2026-12-05', '15:00']
      ]
   );
});

Deno.test('the same lines as pdfText in incomeDocs.ts', async () => {
   for (const pdf of [TABLE, makeStatementPdf(['GCash Transaction History', '2026-12-04 01:49 AM Payment to Play Zone 10.00 7.00'])])
      assertEquals(
         await pdfPlainLines(pdf),
         (await pdfText(new Uint8Array(pdf))).flatMap((p) => p.split('\n'))
      );
});

Deno.test('locked, broken or too long = null; no text = no lines; the bytes stay usable', async () => {
   assertEquals(await pdfPlainLines(makeStatementPdf(['A'], 'secret')), null);
   assertEquals(await pdfPlainLines(new TextEncoder().encode('not a pdf')), null);
   assertEquals(await pdfPlainLines(TABLE, { maxPages: 1 }), null);
   assertEquals((await pdfPlainLines(TABLE, { maxPages: 2 }))?.length, 4);
   assertEquals(await pdfPlainLines(tablePdf([[]])), []);
});
