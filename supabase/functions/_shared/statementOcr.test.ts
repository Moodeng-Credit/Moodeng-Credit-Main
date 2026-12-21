// Fake fetch only: no reader is called, no key is used (the key below is a made-up string).
import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { GEMINI_LITE_31, GEMINI_LITE_35 } from './geminiModel.ts';
import { OCR_URL, ocrText } from './statementOcr.ts';
import { type ArmId, DEFAULT_PRICES, runArm, type TestFile } from './statementPhotoRead.ts';

const file = (name: string): TestFile => ({ name, mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]) });
type Sent = { url: string; auth: string | null; fields: string[]; purpose: string; name: string };
const run = async (arm: ArmId, files: TestFile[], answers: Array<() => Response>) => {
   const sent: Sent[] = [];
   const fetchImpl = (async (url: string, init: RequestInit) => {
      const form = init.body as FormData;
      sent.push({
         url,
         auth: new Headers(init.headers).get('Authorization'),
         fields: [...form.keys()].sort(),
         purpose: String(form.get('purpose')),
         name: (form.get('file') as File).name
      });
      return await Promise.resolve(answers[sent.length - 1]());
   }) as unknown as typeof fetch;
   const out = await runArm(arm, files, {
      deepseekKey: 'ds-test',
      geminiKey: () => Promise.resolve(null),
      settings: { payslipMonth: false, scan: false, definitions: false },
      prices: DEFAULT_PRICES,
      fetchImpl,
      calls: { backoffMs: [0, 0] }
   });
   return { sent, out };
};
const page = (text: string, finish_reason = 'stop') => ({
   page_count: 1,
   pages: [{ index: 0, text, finish_reason }],
   usage: { input_tokens: 1500, output_tokens: 400 }
});
// The service sends blank lines while it reads, then the json.
const ok = (text: string, finish?: string) => () => new Response(`\n\n\n${JSON.stringify(page(text, finish))}`);

Deno.test('text reader: one upload per photo with only file + purpose; the words come back untouched, billed per page', async () => {
   const { sent, out } = await run('deepseek_ocr', [file('a.jpg'), file('b.jpg')], [ok('Jollibee 100.00'), ok('Grab 55.00')]);
   assertEquals(
      sent.map((s) => [s.url, s.auth, s.fields, s.purpose]),
      [
         [OCR_URL, 'Bearer ds-test', ['file', 'purpose'], 'text_recognition'],
         [OCR_URL, 'Bearer ds-test', ['file', 'purpose'], 'text_recognition']
      ]
   );
   assertEquals(sent.map((s) => s.name).sort(), ['a.jpg', 'b.jpg']);
   assertEquals(out.text, ['Jollibee 100.00', 'Grab 55.00']);
   assertEquals(out.rows, []);
   assertEquals(out.stats.cost_usd, 0.00045);
   assertEquals(out.stats.error, null);
});

Deno.test('text reader keeping tables: the other purpose', async () => {
   const { sent } = await run('deepseek_ocr_layout', [file('a.jpg')], [ok('x')]);
   assertEquals(sent[0].purpose, 'rich_layout_recognition');
});

Deno.test('text reader: a read that fails inside a 200 is an error, never text', async () => {
   const { out } = await run('deepseek_ocr', [file('a.jpg')], [() => new Response('\n{"error":{"message":"recognition timed out"}}')]);
   assertEquals(out.text, [null]);
   assertEquals(out.stats.cost_usd, 0);
   assertStringIncludes(out.stats.error ?? '', 'recognition timed out');
});

Deno.test('text reader: a page stopped by the length limit says cut off and keeps the text so far', async () => {
   const { out } = await run('deepseek_ocr', [file('a.jpg')], [ok('half', 'length')]);
   assertEquals(out.stats.cut_off, true);
   assertEquals(out.text, ['half']);
});

Deno.test('text reader: busy (503) is tried again, no money (402) is not', async () => {
   const busy = await run('deepseek_ocr', [file('a.jpg')], [() => new Response('busy', { status: 503 }), ok('read')]);
   assertEquals([busy.sent.length, busy.out.text?.[0]], [2, 'read']);
   const broke = await run('deepseek_ocr', [file('a.jpg')], [() => new Response('Insufficient Balance', { status: 402 })]);
   assertEquals(broke.sent.length, 1);
   assertStringIncludes(broke.out.stats.error ?? '', '402');
});

Deno.test('ocrText: several pages joined; nothing read = empty', () => {
   assertEquals(ocrText({ page_count: 2, pages: [{ text: 'a' }, { text: 'b' }] }), { text: 'a\nb', pages: 2 });
   assertEquals(ocrText(null), { text: '', pages: 0 });
});

Deno.test('the two smaller Geminis: their own model is called and priced', async () => {
   for (const [arm, model, cost] of [
      ['gemini_lite_31', GEMINI_LITE_31, 0.00175],
      ['gemini_lite_35', GEMINI_LITE_35, 0.0028]
   ] as const) {
      let url = '';
      const fetchImpl = ((u: string) => {
         url = u;
         const answer = {
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"transactions":[]}' }] } }],
            usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 1000 }
         };
         return Promise.resolve(new Response(JSON.stringify(answer)));
      }) as unknown as typeof fetch;
      const out = await runArm(arm, [file('a.jpg')], {
         deepseekKey: null,
         geminiKey: () => Promise.resolve('gem-test'),
         settings: { payslipMonth: false, scan: false, definitions: false },
         prices: DEFAULT_PRICES,
         fetchImpl
      });
      assertStringIncludes(url, `/models/${model}:generateContent`);
      assertEquals([out.stats.cost_usd, out.stats.model, out.stats.error], [cost, model, null]);
   }
});
