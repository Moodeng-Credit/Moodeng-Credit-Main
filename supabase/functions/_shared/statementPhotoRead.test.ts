// Fake fetch only: no model is called, no key is used (the keys below are made-up strings).
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { encodeBase64 } from 'https://deno.land/std@0.224.0/encoding/base64.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { PAYSLIP_LIST_NOTE, readIncomeDoc } from './incomeDocs.ts';
import {
   costUsd,
   countingDeepseek,
   DEFAULT_PRICES,
   liveReadOptions,
   runArm,
   statementReaderTest,
   type TestFile
} from './statementPhotoRead.ts';

// One fetch for the whole file; each test sets `handler`. A run wraps it while it lasts and puts it back after.
type Call = { url: string; body: Record<string, unknown> };
let calls: Call[] = [];
let handler: (url: string, body: Record<string, unknown>) => Response | Promise<Response> = () => new Response('{}');
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
   const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
   const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
   calls.push({ url, body });
   return await handler(url, body);
}) as typeof fetch;
const testFetch = globalThis.fetch;

const FIXTURE = new URL('./fixtures/statement-photo/', import.meta.url);
const shot = async (n: 1 | 2): Promise<TestFile> => ({
   name: `gcash-statement-shot${n}.jpg`,
   mime: 'image/jpeg',
   bytes: await Deno.readFile(new URL(`gcash-statement-shot${n}.jpg`, FIXTURE))
});

const deepseekAnswer = (rows: unknown[], usage = { prompt_tokens: 1000, completion_tokens: 200 }) =>
   new Response(
      JSON.stringify({
         choices: [
            {
               finish_reason: 'stop',
               message: {
                  content: JSON.stringify({
                     readable: true,
                     doc_type: 'gcash_history',
                     currency: 'PHP',
                     period_start: '2026-11-01',
                     period_end: '2026-11-30',
                     transactions: rows
                  })
               }
            }
         ],
         usage
      })
   );
const tx = (date: string, amount: number, balance: number, ref: string) => ({
   date,
   description: 'Transfer',
   amount,
   balance,
   page: 1,
   source_text: `${date} 09:00 AM Transfer ${ref}`
});

const OFF = { payslipMonth: false, scan: false, definitions: false };
const deps = (over: Record<string, unknown> = {}) => ({
   deepseekKey: 'ds-test',
   geminiKey: () => Promise.resolve('gem-test'),
   settings: OFF,
   prices: DEFAULT_PRICES,
   ...over
});

Deno.test("current: exactly the live reader's request (same prompt, same batching) for the same photos and settings", async () => {
   const files = [await shot(1), await shot(2)];
   handler = () => deepseekAnswer([tx('2026-11-01', 500, 600, '1000000000001')]);
   for (const settings of [OFF, { payslipMonth: true, scan: true, definitions: true }]) {
      calls = [];
      await readIncomeDoc('ds-test', files, settings.payslipMonth ? { note: PAYSLIP_LIST_NOTE, scan: true, definitions: true } : {});
      const live = calls.map((c) => c.body);
      calls = [];
      const out = await runArm('current', files, deps({ settings }));
      assertEquals(
         calls.map((c) => c.body),
         live
      );
      assertEquals(live.length, 1); // 2 photos ≤ 3 pages: one read, as live
      assertEquals(out.stats.ai_calls, 1);
      assertEquals([out.stats.input_tokens, out.stats.output_tokens], [1000, 200]);
      assertEquals(out.stats.cost_usd, costUsd('deepseek-flash', 1000, 200));
      assertEquals(out.printed, null);
   }
   assertEquals(liveReadOptions({ payslipMonth: true, scan: false, definitions: false }), {
      note: PAYSLIP_LIST_NOTE,
      feature: 'reader_test'
   });
});

Deno.test('deepseek_single: one call per photo, same prompt, rows merged by the live merge', async () => {
   const files = [await shot(1), await shot(2)];
   calls = [];
   let n = 0;
   handler = () => {
      n++;
      return n === 1
         ? deepseekAnswer([tx('2026-11-01', 500, 600, '1000000000001'), tx('2026-11-02', -200, 400, '1000000000002')])
         : deepseekAnswer([tx('2026-11-02', -200, 400, '1000000000002'), tx('2026-11-03', 50, 450, '1000000000003')]);
   };
   const out = await runArm('deepseek_single', files, deps());
   assertEquals(calls.length, 2);
   for (const c of calls) {
      const content = (c.body.messages as Array<{ content: unknown }>)[1].content as Array<{ type: string }>;
      assertEquals(content.filter((p) => p.type === 'image_url').length, 1);
   }
   assertEquals(
      out.rows.map((r) => [r.date, r.amount, r.page]),
      [
         ['2026-11-01', 500, 1],
         ['2026-11-02', -200, 1],
         ['2026-11-03', 50, 2]
      ]
   );
   assertEquals(out.stats.ai_calls, 2);
   assertEquals(out.stats.error, null);
});

const geminiAnswer = (rows: unknown[], printed: unknown) =>
   new Response(
      JSON.stringify({
         candidates: [
            {
               finishReason: 'STOP',
               content: {
                  parts: [
                     {
                        text: JSON.stringify({
                           readable: true,
                           doc_type: 'gcash_history',
                           period_start: '2026-11-01',
                           period_end: '2026-11-30',
                           transactions: rows,
                           printed
                        })
                     }
                  ]
               }
            }
         ],
         usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 400, thoughtsTokenCount: 100 }
      })
   );
const gRow = (date: string, time: string, amount: number, balance: number, reference: string) => ({
   date,
   time,
   reference,
   description: 'Transfer',
   amount,
   balance,
   page: 1,
   source_text: `${date} ${time} ${reference}`
});

const geminiFake = () => {
   calls = [];
   handler = (url, body) => {
      if (!url.includes('generativelanguage')) return new Response('{}');
      const text = JSON.stringify(body);
      return text.includes('Photo 1 of 2')
         ? geminiAnswer(
              [gRow('2026-11-01', '09:00 AM', 500, 600, '1000000000001'), gRow('2026-11-02', '10:00 AM', 200, 400, '1000000000002')],
              null
           )
         : geminiAnswer(
              [gRow('2026-11-02', '10:00 AM', 200, 400, '1000000000002'), gRow('2026-11-03', '11:00 AM', 50, 450, '1000000000003')],
              { total_debit: 200, total_credit: 550, ending_balance: 450 }
           );
   };
};

Deno.test('gemini_whole: one call per photo, high resolution, rows de-duplicated, printed totals and checks', async () => {
   geminiFake();
   const out = await runArm('gemini_whole', [await shot(1), await shot(2)], deps());
   assertEquals(calls.length, 2);
   for (const c of calls) {
      assertEquals((c.body.generationConfig as Record<string, unknown>).mediaResolution, 'MEDIA_RESOLUTION_HIGH');
      const parts = (c.body.contents as Array<{ parts: Array<Record<string, unknown>> }>)[0].parts;
      assertEquals(parts.filter((p) => p.inlineData).length, 1);
   }
   assertEquals(out.rows.length, 3);
   assertEquals(out.duplicates_dropped, 1);
   assertEquals(
      out.rows.map((r) => r.time),
      ['09:00', '10:00', '11:00']
   );
   assertEquals(out.printed, { total_debit: 200, total_credit: 550, ending_balance: 450 });
   // The reader said +200 where the balance fell by 200: the balance check turns it, and then it adds up.
   assertEquals(out.balance_signs.flipped, 1);
   assertEquals(out.reconcile.adds_up, 'no');
   assertEquals(out.reconcile_after_signs.adds_up, 'yes');
   assertEquals([out.stats.ai_calls, out.stats.input_tokens, out.stats.output_tokens], [2, 4000, 1000]);
   assertEquals(out.stats.cost_usd, costUsd('gemini-3.8-flash', 4000, 1000));
   assertEquals(out.stats.error, null);
});

Deno.test('gemini_ultra: per-picture ultra-high setting, no global one', async () => {
   geminiFake();
   await runArm('gemini_ultra', [await shot(1), await shot(2)], deps());
   for (const c of calls) {
      assert(!('mediaResolution' in (c.body.generationConfig as Record<string, unknown>)));
      const pics = (c.body.contents as Array<{ parts: Array<Record<string, unknown>> }>)[0].parts.filter((p) => p.inlineData);
      assertEquals(
         pics.map((p) => p.mediaResolution),
         [{ level: 'MEDIA_RESOLUTION_ULTRA_HIGH' }]
      );
   }
});

Deno.test('gemini_bands / gemini_bands_2x: each photo as 4 strips in one call, with the image time measured', async () => {
   for (const arm of ['gemini_bands', 'gemini_bands_2x'] as const) {
      geminiFake();
      const out = await runArm(arm, [await shot(1), await shot(2)], deps());
      assertEquals(calls.length, 2);
      const parts = (calls[0].body.contents as Array<{ parts: Array<Record<string, unknown>> }>)[0].parts;
      assertEquals(parts.filter((p) => p.inlineData).length, 4);
      assertStringIncludes(String(parts[0].text), 'cut into 4 horizontal strips');
      assertEquals((calls[0].body.generationConfig as Record<string, unknown>).mediaResolution, 'MEDIA_RESOLUTION_HIGH');
      assert(out.stats.image_ms > 0);
      assertEquals(out.rows.length, 3);
   }
});

Deno.test('gemini_bands: cut on Vercel when the key works; Supabase on request; the stats say where', async () => {
   const { localCutter } = await import('./imageStrips.ts');
   const b64 = (bytes: Uint8Array) => encodeBase64(bytes);
   const local = await localCutter.cut((await shot(1)).bytes, 'image/jpeg', 1);
   const vercelBody = JSON.stringify({
      strips: local.strips.map((s) => ({ mime: s.mime, data: b64(s.bytes), top: s.top, height: s.height, width: s.width })),
      ms: 90
   });
   geminiFake();
   const gemini = handler;
   handler = (url, body) =>
      url === 'https://moodeng.app/api/image-strips'
         ? new Response(vercelBody, { headers: { 'Content-Type': 'application/json' } })
         : gemini(url, body);
   const onVercel = await runArm('gemini_bands', [await shot(1), await shot(2)], deps({ stripsKey: () => Promise.resolve('made-up-key') }));
   assertEquals(calls.filter((c) => c.url.includes('image-strips')).length, 2);
   assertEquals([onVercel.stats.cut_on, onVercel.stats.vercel_ms, onVercel.stats.image_ms], ['Vercel', 180, 0]);
   assertEquals(onVercel.stats.error, null);
   calls = [];
   const here = await runArm(
      'gemini_bands',
      [await shot(1), await shot(2)],
      deps({ cutOn: 'supabase', stripsKey: () => Promise.resolve('made-up-key') })
   );
   assertEquals(calls.filter((c) => c.url.includes('image-strips')).length, 0);
   assertEquals(here.stats.cut_on, 'Supabase (chosen)');
   assert(here.stats.image_ms > 0);
   const noKey = await runArm('gemini_bands', [await shot(1)], deps());
   assertEquals(noKey.stats.cut_on, 'Supabase (fallback: no key (image_strips_secret not set up))');
   const whole = await runArm('gemini_whole', [await shot(1)], deps());
   assertEquals(whole.stats.cut_on, null);
   // Vercel answers with a web page (route not deployed): asked once, then the other photo is cut here straight away.
   calls = [];
   handler = (url, body) =>
      url === 'https://moodeng.app/api/image-strips'
         ? new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })
         : gemini(url, body);
   const page = await runArm('gemini_bands', [await shot(1), await shot(2)], deps({ stripsKey: () => Promise.resolve('made-up-key') }));
   assertEquals(calls.filter((c) => c.url.includes('image-strips')).length, 1);
   assertEquals(page.stats.cut_on, 'Supabase (fallback: Vercel sent a page, not strips (is /api/image-strips deployed?))');
   assertEquals(page.stats.error, null);
});

Deno.test('the DeepSeek counter leaves fetch as it found it once a run is over', async () => {
   handler = (url) => (url.startsWith('https://api.deepseek.com/') ? deepseekAnswer([]) : new Response('{}'));
   await runArm('current', [await shot(1)], deps());
   assert(globalThis.fetch === testFetch);
});

Deno.test('gemini_bands_2x: a full-size original is refused with the reason, before any call', async () => {
   calls = [];
   const big: TestFile = {
      name: 'full.png',
      mime: 'image/png',
      bytes: await Deno.readFile(new URL('gcash-statement-shot1-full.png', FIXTURE))
   };
   const out = await runArm('gemini_bands_2x', [big], deps());
   assertStringIncludes(out.stats.error ?? '', '1440 px wide');
   assertEquals(calls.length, 0);
});

Deno.test('countingDeepseek: counts only inside its own run; overlapping runs keep their own counts', async () => {
   calls = [];
   handler = async (url) => {
      await new Promise((r) => setTimeout(r, 5));
      return url.startsWith('https://api.deepseek.com/')
         ? deepseekAnswer([], { prompt_tokens: 10, completion_tokens: 1 })
         : new Response('{}');
   };
   const hit = () => fetch('https://api.deepseek.com/chat/completions', { method: 'POST', body: '{}' });
   const [a, b] = await Promise.all([
      countingDeepseek(async () => {
         await hit();
         await hit();
      }),
      countingDeepseek(async () => {
         await hit();
      })
   ]);
   assertEquals([a.calls, a.input, a.output], [2, 20, 2]);
   assertEquals([b.calls, b.input, b.output], [1, 10, 1]);
   // Outside a run the call goes through untouched.
   const res = await hit();
   assertEquals(res.status, 200);
   assertEquals(calls.length, 4);
});

// --- the request: gate and form -------------------------------------------------------------------------------------
const svcWith = () => {
   const svc = fakeSvc(
      {
         admin_users: [{ user_id: 'u-admin', active: true, role: 'admin' }],
         telegram_bot_settings: [{ key: 'ai_prices', value: '{"gemini-3.8-flash":{"in":1,"out":2}}' }]
      },
      { gemini_api_key: 'gem-test' }
   );
   return Object.assign(svc, {
      auth: {
         getUser: (jwt: string) =>
            Promise.resolve(
               jwt === 'admin-jwt'
                  ? { data: { user: { id: 'u-admin' } }, error: null }
                  : jwt === 'user-jwt'
                    ? { data: { user: { id: 'u-borrower' } }, error: null }
                    : { data: { user: null }, error: new Error('bad jwt') }
            )
      }
   });
};
const formReq = async (headers: Record<string, string>, arm = 'gemini_whole', files?: File[]) => {
   const form = new FormData();
   form.set('action', 'statement_reader_test');
   form.set('arm', arm);
   for (const f of files ?? [
      new File([(await shot(1)).bytes], 'shot1.jpg', { type: 'image/jpeg' }),
      new File([(await shot(2)).bytes], 'shot2.jpg', { type: 'image/jpeg' })
   ])
      form.append('files', f);
   return new Request('https://example.test/admin-messenger', { method: 'POST', headers, body: form });
};

Deno.test('gate: no session, a bad session, a borrower and a wrong admin token are all refused before anything runs', async () => {
   calls = [];
   const svc = svcWith();
   assertEquals((await statementReaderTest(await formReq({}), svc)).status, 401);
   assertEquals((await statementReaderTest(await formReq({ Authorization: 'Bearer nope' }), svc)).status, 401);
   const borrower = await statementReaderTest(await formReq({ Authorization: 'Bearer user-jwt' }), svc);
   assertEquals(borrower, { status: 403, body: { error: 'Forbidden: admin account required' } });
   assertEquals((await statementReaderTest(await formReq({ 'X-Admin-Token': 'guess' }), svc, { adminToken: 'real-token' })).status, 401);
   assertEquals((await statementReaderTest(await formReq({ 'X-Admin-Token': 'guess' }), svc, {})).status, 401);
   assertEquals(calls.length, 0);
   assertEquals(svc.writes, []);
});

Deno.test('request: an admin runs an arm; prices come from the settings table; nothing is written', async () => {
   geminiFake();
   const svc = svcWith();
   const out = await statementReaderTest(await formReq({ Authorization: 'Bearer admin-jwt' }), svc);
   assertEquals(out.status, 200);
   const body = out.body as { stats: { cost_usd: number; error: string | null }; rows: unknown[] };
   assertEquals(body.stats.error, null);
   assertEquals(body.rows.length, 3);
   assertEquals(body.stats.cost_usd, costUsd('gemini-3.8-flash', 4000, 1000, { 'gemini-3.8-flash': { in: 1, out: 2 } }));
   assertEquals(svc.writes, []);
   assert(!JSON.stringify(out.body).includes('gem-test'));
});

Deno.test('request: bad forms are refused in plain words', async () => {
   const svc = svcWith();
   const admin = { Authorization: 'Bearer admin-jwt' };
   assertEquals((await statementReaderTest(await formReq(admin, 'nope'), svc)).body, { error: 'pick a reader' });
   assertEquals((await statementReaderTest(await formReq(admin, 'current', []), svc)).body, { error: 'add 1 to 6 photos' });
   const seven = Array.from({ length: 7 }, (_, i) => new File([new Uint8Array([0xff, 0xd8, 0xff])], `${i}.jpg`, { type: 'image/jpeg' }));
   assertEquals((await statementReaderTest(await formReq(admin, 'current', seven), svc)).body, { error: 'at most 6 photos' });
   const pdf = [new File([new Uint8Array([1])], 'a.pdf', { type: 'application/pdf' })];
   assertEquals((await statementReaderTest(await formReq(admin, 'current', pdf), svc)).body, { error: 'a.pdf: JPEG, PNG or WebP only' });
   const huge = [new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' })];
   assertEquals((await statementReaderTest(await formReq(admin, 'current', huge), svc)).body, { error: 'big.jpg is over 5 MB' });
});

// --- MiMo arms, retries, time budget, cut-off replies, stats on failure (all fake fetch) -----------------------------
const mimoAnswer = (rows: unknown[], printed: unknown, finish = 'stop') =>
   new Response(
      JSON.stringify({
         choices: [
            {
               index: 0,
               finish_reason: finish,
               message: {
                  role: 'assistant',
                  content: JSON.stringify({
                     readable: true,
                     doc_type: 'gcash_history',
                     period_start: '2026-11-01',
                     period_end: '2026-11-30',
                     transactions: rows,
                     printed
                  })
               }
            }
         ],
         usage: { prompt_tokens: 3000, completion_tokens: 600, completion_tokens_details: { reasoning_tokens: 0 } }
      })
   );
const photo1Rows = [gRow('2026-11-01', '09:00 AM', 500, 600, '1000000000001'), gRow('2026-11-02', '10:00 AM', 200, 400, '1000000000002')];
const photo2Rows = [gRow('2026-11-02', '10:00 AM', 200, 400, '1000000000002'), gRow('2026-11-03', '11:00 AM', 50, 450, '1000000000003')];
const mimoFake = (over: (n: number, photo: 1 | 2) => Response | null = () => null) => {
   calls = [];
   const seen = { 1: 0, 2: 0 };
   handler = (url, body) => {
      if (!url.startsWith('https://api.xiaomimimo.com/')) return new Response('{}');
      const photo = JSON.stringify(body).includes('Photo 1 of 2') ? 1 : 2;
      seen[photo]++;
      return (
         over(seen[photo], photo) ??
         (photo === 1 ? mimoAnswer(photo1Rows, null) : mimoAnswer(photo2Rows, { total_debit: 200, total_credit: 550, ending_balance: 450 }))
      );
   };
};
const mimoDeps = (over: Record<string, unknown> = {}) =>
   deps({ mimoKey: () => Promise.resolve('mimo-test'), calls: { backoffMs: [0, 0], sleep: () => Promise.resolve() }, ...over });
type MimoBody = {
   model: string;
   thinking: { type: string };
   max_completion_tokens: number;
   response_format: unknown;
   messages: Array<{ role: string; content: unknown }>;
};

Deno.test('mimo_pro / mimo_pro_thinking / mimo_flash: one call per photo, the Gemini prompt and parts, thinking as named', async () => {
   // The Gemini whole-photo arm's prompt and part texts, to compare.
   geminiFake();
   await runArm('gemini_whole', [await shot(1), await shot(2)], deps());
   const gem = calls[0].body as {
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ parts: Array<Record<string, unknown>> }>;
   };
   const gemTexts = gem.contents[0].parts.filter((p) => 'text' in p).map((p) => p.text);
   for (const [arm, model, thinking] of [
      ['mimo_pro', 'mimo-v2.6-pro', 'disabled'],
      ['mimo_pro_thinking', 'mimo-v2.6-pro', 'enabled'],
      ['mimo_flash', 'mimo-v2.6-flash', 'disabled']
   ] as const) {
      mimoFake();
      const out = await runArm(arm, [await shot(1), await shot(2)], mimoDeps());
      assertEquals(calls.length, 2);
      for (const c of calls) {
         const b = c.body as unknown as MimoBody;
         assertEquals(c.url, 'https://api.xiaomimimo.com/v1/chat/completions');
         assertEquals([b.model, b.thinking.type, b.max_completion_tokens], [model, thinking, 65_536]);
         assertEquals(b.response_format, { type: 'json_object' });
         assertEquals(b.messages[0], { role: 'system', content: gem.systemInstruction.parts[0].text });
         const content = b.messages[1].content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
         assertEquals(content.filter((p) => p.type === 'image_url').length, 1);
         assert(content.find((p) => p.type === 'image_url')?.image_url?.url.startsWith('data:image/jpeg;base64,/9j/'));
      }
      const first = (calls.find((c) => JSON.stringify(c.body).includes('Photo 1 of 2'))?.body as unknown as MimoBody).messages[1]
         .content as Array<{ type: string; text?: string }>;
      assertEquals(
         first.filter((p) => p.type === 'text').map((p) => p.text),
         gemTexts
      );
      assertEquals(out.rows.length, 3);
      assertEquals(out.duplicates_dropped, 1);
      assertEquals(out.printed, { total_debit: 200, total_credit: 550, ending_balance: 450 });
      assertEquals(
         [out.stats.ai_calls, out.stats.tries, out.stats.input_tokens, out.stats.output_tokens, out.stats.cut_off],
         [2, 2, 6000, 1200, false]
      );
      assertEquals(out.stats.finish_reasons, ['stop', 'stop']);
      assertEquals(out.stats.model, model);
      assertEquals(out.stats.cost_usd, costUsd(model, 6000, 1200));
      assertEquals(out.stats.error, null);
   }
   // The in-code fallback prices (test only).
   assertEquals(DEFAULT_PRICES['mimo-v2.6-pro'], { in: 0.435, out: 0.87 });
   assertEquals(DEFAULT_PRICES['mimo-v2.6-flash'], { in: 0.14, out: 0.28 });
});

Deno.test('mimo_pro_strips: cut on Vercel exactly as gemini_bands, 4 strips per call, thinking off', async () => {
   const { localCutter } = await import('./imageStrips.ts');
   const local = await localCutter.cut((await shot(1)).bytes, 'image/jpeg', 1);
   const vercelBody = JSON.stringify({
      strips: local.strips.map((s) => ({ mime: s.mime, data: encodeBase64(s.bytes), top: s.top, height: s.height, width: s.width })),
      ms: 90
   });
   mimoFake();
   const mimo = handler;
   handler = (url, body) =>
      url === 'https://moodeng.app/api/image-strips'
         ? new Response(vercelBody, { headers: { 'Content-Type': 'application/json' } })
         : mimo(url, body);
   const out = await runArm(
      'mimo_pro_strips',
      [await shot(1), await shot(2)],
      mimoDeps({ stripsKey: () => Promise.resolve('made-up-key') })
   );
   const strips = calls.filter((c) => c.url.includes('image-strips'));
   assertEquals(strips.length, 2);
   assertEquals((strips[0].body as { scale: number }).scale, 1);
   const ask = calls.filter((c) => c.url.startsWith('https://api.xiaomimimo.com/'));
   assertEquals(ask.length, 2);
   const b = ask[0].body as unknown as MimoBody;
   assertEquals([b.model, b.thinking.type], ['mimo-v2.6-pro', 'disabled']);
   const content = b.messages[1].content as Array<{ type: string; text?: string }>;
   assertEquals(content.filter((p) => p.type === 'image_url').length, 4);
   assertStringIncludes(String(content[0].text), 'cut into 4 horizontal strips');
   assertEquals([out.stats.cut_on, out.stats.vercel_ms, out.stats.error], ['Vercel', 180, null]);
   assertEquals(out.rows.length, 3);
});

Deno.test('MiMo with no key: the plain error and no call at all (not even a picture cut)', async () => {
   for (const mimoKey of [() => Promise.resolve(null), () => Promise.reject(new Error('function public.mimo_api_key() does not exist'))]) {
      mimoFake();
      const out = await runArm('mimo_pro_strips', [await shot(1)], mimoDeps({ mimoKey, stripsKey: () => Promise.resolve('made-up-key') }));
      assertEquals(out.stats.error, 'No MiMo key yet (vault secret MIMO_API_KEY)');
      assertEquals(calls.length, 0);
      assertEquals([out.stats.ai_calls, out.stats.cost_usd], [0, 0]);
   }
   // Through the request: the vault RPC answers nothing yet (migration or secret missing).
   mimoFake();
   const res = await statementReaderTest(await formReq({ Authorization: 'Bearer admin-jwt' }, 'mimo_pro'), svcWith());
   assertEquals((res.body as { stats: { error: string } }).stats.error, 'No MiMo key yet (vault secret MIMO_API_KEY)');
   assertEquals(calls.length, 0);
});

Deno.test('retry: MiMo 503 then an answer is tried again and counted; 402 (no balance) is not retried', async () => {
   mimoFake((n, photo) => (photo === 2 && n === 1 ? new Response('{"error":"overloaded"}', { status: 503 }) : null));
   const busy = await runArm('mimo_pro', [await shot(1), await shot(2)], mimoDeps());
   assertEquals(calls.length, 3);
   assertEquals([busy.stats.ai_calls, busy.stats.tries, busy.stats.error], [2, 3, null]);
   assertEquals(busy.rows.length, 3);
   mimoFake(() => new Response('{"error":{"message":"Insufficient balance"}}', { status: 402 }));
   const broke = await runArm('mimo_pro', [await shot(1), await shot(2)], mimoDeps());
   assertEquals(calls.length, 2);
   assertEquals([broke.stats.ai_calls, broke.stats.tries, broke.rows.length], [2, 2, 0]);
   assertStringIncludes(broke.stats.error ?? '', 'photo 1: mimo 402 (no balance left)');
   assertEquals(broke.stats.finish_reasons, [null, null]);
});

Deno.test('retry: Gemini 503 twice then an answer = 3 tries for that photo; the Gemini arms ask for 65,536 tokens', async () => {
   geminiFake();
   const gemini = handler;
   let busy = 0;
   handler = (url, body) =>
      JSON.stringify(body).includes('Photo 1 of 2') && busy++ < 2 ? new Response('high demand', { status: 503 }) : gemini(url, body);
   const out = await runArm(
      'gemini_whole',
      [await shot(1), await shot(2)],
      deps({ calls: { backoffMs: [0, 0], sleep: () => Promise.resolve() } })
   );
   assertEquals([out.stats.ai_calls, out.stats.tries, out.stats.error, out.rows.length], [2, 4, null, 3]);
   assertEquals(out.stats.finish_reasons, ['STOP', 'STOP']);
   assertEquals((calls[0].body.generationConfig as Record<string, unknown>).maxOutputTokens, 65_536);
});

Deno.test('cut off: a MiMo reply stopped by length is reported as cut off, its photo adds no rows; Gemini MAX_TOKENS too', async () => {
   mimoFake((_n, photo) => (photo === 2 ? mimoAnswer(photo2Rows, null, 'length') : null));
   const out = await runArm('mimo_pro_thinking', [await shot(1), await shot(2)], mimoDeps());
   assertEquals(out.stats.cut_off, true);
   assertEquals(out.stats.finish_reasons, ['stop', 'length']);
   assertEquals(out.stats.error, 'photo 2: mimo answer cut off (length, at 65536 tokens)');
   assertEquals(out.rows.length, 2); // photo 1's rows only, and the error says why
   assertEquals(out.stats.output_tokens, 1200); // the cut-off answer's tokens still count
   geminiFake();
   const gemini = handler;
   handler = (url, body) =>
      JSON.stringify(body).includes('Photo 1 of 2')
         ? new Response(
              JSON.stringify({
                 candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"tra' }] } }],
                 usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 65_536 }
              })
           )
         : gemini(url, body);
   const g = await runArm('gemini_whole', [await shot(1), await shot(2)], deps());
   assertEquals([g.stats.cut_off, g.stats.finish_reasons, g.rows.length], [true, ['MAX_TOKENS', 'STOP'], 2]);
   assertEquals(g.stats.error, 'photo 1: gemini answer too long (stopped at 65536 tokens)');
});

Deno.test('time budget: a slow call is stopped when the run is out of time; what was read comes back with a plain error', async () => {
   calls = [];
   // Photo 1 answers at once; photo 2 never does (until its signal stops it). Timers are cleared on abort.
   const slowFetch = ((input: string, init: RequestInit) => {
      const body = String(init.body);
      calls.push({ url: input, body: {} });
      if (body.includes('Photo 1 of 2')) return Promise.resolve(mimoAnswer(photo1Rows, null));
      return new Promise<Response>((resolve, reject) => {
         const timer = setTimeout(() => resolve(mimoAnswer(photo2Rows, null)), 5_000);
         init.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('The signal has been aborted', 'AbortError'));
         });
      });
   }) as unknown as typeof fetch;
   const t0 = Date.now();
   const out = await runArm(
      'mimo_pro',
      [await shot(1), await shot(2)],
      mimoDeps({ fetchImpl: slowFetch, budgetMs: 400, calls: { minTryMs: 10, backoffMs: [0, 0], sleep: () => Promise.resolve() } })
   );
   assert(Date.now() - t0 < 3_000);
   assertEquals(out.stats.error, 'Ran out of time after 1 of 2 calls');
   assertEquals(out.rows.length, 2);
   assertEquals(out.stats.finish_reasons, ['stop', null]);
   assertEquals([out.stats.ai_calls, out.stats.tries], [2, 2]);
});

Deno.test('stats on failure: where the picture was cut and its ms stay when the model call then fails', async () => {
   geminiFake();
   handler = (url) =>
      url.includes('generativelanguage') ? new Response('{"error":{"message":"bad"}}', { status: 400 }) : new Response('{}');
   const out = await runArm('gemini_bands', [await shot(1)], deps({ cutOn: 'supabase' }));
   assertEquals(out.stats.error, 'gemini 400: {"error":{"message":"bad"}}');
   assertEquals(out.stats.cut_on, 'Supabase (chosen)');
   assert(out.stats.image_ms > 0);
   assertEquals([out.stats.ai_calls, out.stats.tries], [1, 1]);
});

Deno.test('stats on failure: the live reader that ends in an error still shows its DeepSeek calls, tokens and cost', async () => {
   calls = [];
   handler = (url) =>
      url.startsWith('https://api.deepseek.com/')
         ? new Response(
              JSON.stringify({
                 choices: [{ finish_reason: 'stop', message: { content: 'not json at all' } }],
                 usage: { prompt_tokens: 1000, completion_tokens: 200 }
              })
           )
         : new Response('{}');
   const out = await runArm('current', [await shot(1)], deps());
   assert(out.stats.error);
   const sent = calls.filter((c) => c.url.startsWith('https://api.deepseek.com/')).length;
   assert(sent > 0);
   assertEquals(out.stats.ai_calls, sent);
   assertEquals([out.stats.input_tokens, out.stats.output_tokens], [1000 * sent, 200 * sent]);
   assertEquals(out.stats.cost_usd, costUsd('deepseek-flash', 1000 * sent, 200 * sent));
   assert(globalThis.fetch === testFetch);
});
