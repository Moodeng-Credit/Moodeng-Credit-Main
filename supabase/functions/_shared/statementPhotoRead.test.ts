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
   readerTestGate,
   runArm,
   statementReaderTest,
   type TestFile
} from './statementPhotoRead.ts';
import { setMainAi } from './mainAi.ts';
import { MFA_REQUIRED } from './secondStep.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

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
      await readIncomeDoc('ds-test', files, settings.payslipMonth ? { note: PAYSLIP_LIST_NOTE, scan: true, definitions: true } : { note: '' });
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

Deno.test('gemini_live: the forms\' own path with the photo reader on; DeepSeek is not called; calls and cost show', async () => {
   geminiFake();
   const out = await runArm('gemini_live', [await shot(1), await shot(2)], deps());
   assertEquals(calls.length, 2);
   assert(calls.every((c) => c.url.includes('generativelanguage')));
   assertEquals(out.rows.length, 3);
   assertEquals([out.stats.error, out.stats.ai_calls, out.stats.input_tokens, out.stats.output_tokens], [null, 2, 4000, 1000]);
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

Deno.test('gate: an admin with an authenticator app has to pass the code; the server token does not', async () => {
   const session = (aal: string) => `x.${btoa(JSON.stringify({ aal })).replace(/=+$/, '')}.x`;
   const factors = [{ factor_type: 'totp', status: 'verified' }];
   const svc = Object.assign(svcWith(), {
      auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u-admin', factors } }, error: null }) }
   });
   const ask = (headers: Record<string, string>) => readerTestGate(new Request('https://example.test', { headers }), svc, 'real-token');
   assertEquals(await ask({ Authorization: `Bearer ${session('aal1')}` }), { status: 403, ...MFA_REQUIRED });
   assertEquals(await ask({ Authorization: `Bearer ${session('aal2')}` }), null);
   assertEquals(await ask({ 'X-Admin-Token': 'real-token' }), null);
   const out = await statementReaderTest(await formReq({ Authorization: `Bearer ${session('aal1')}` }), svc);
   assertEquals(out, { status: 403, body: { ...MFA_REQUIRED } });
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

// --- retries, time budget, cut-off replies, stats on failure (all fake fetch) ---------------------------------------
const photo1Rows = [gRow('2026-11-01', '09:00 AM', 500, 600, '1000000000001'), gRow('2026-11-02', '10:00 AM', 200, 400, '1000000000002')];
const photo2Rows = [gRow('2026-11-02', '10:00 AM', 200, 400, '1000000000002'), gRow('2026-11-03', '11:00 AM', 50, 450, '1000000000003')];
const quick = { calls: { backoffMs: [0, 0], sleep: () => Promise.resolve() } };

Deno.test('a clean Gemini run: one try per call, each answer ended STOP, nothing cut off', async () => {
   geminiFake();
   const out = await runArm('gemini_whole', [await shot(1), await shot(2)], deps(quick));
   assertEquals([out.stats.ai_calls, out.stats.tries, out.stats.cut_off, out.stats.error], [2, 2, false, null]);
   assertEquals(out.stats.finish_reasons, ['STOP', 'STOP']);
});

Deno.test('Gemini with no key: the plain error and no call at all (not even a picture cut)', async () => {
   for (const geminiKey of [() => Promise.resolve(null), () => Promise.resolve('')]) {
      geminiFake();
      const out = await runArm('gemini_bands', [await shot(1)], deps({ geminiKey, stripsKey: () => Promise.resolve('made-up-key') }));
      assertEquals(out.stats.error, 'Gemini key not available on the server');
      assertEquals(calls.length, 0);
      assertEquals([out.stats.ai_calls, out.stats.cost_usd, out.stats.cut_on], [0, 0, null]);
   }
});

Deno.test('retry: Gemini 402 is not retried; the error names the photo', async () => {
   geminiFake();
   const gemini = handler;
   handler = (url, body) =>
      url.includes('generativelanguage') ? new Response('{"error":{"message":"billing"}}', { status: 402 }) : gemini(url, body);
   const broke = await runArm('gemini_whole', [await shot(1), await shot(2)], deps(quick));
   assertEquals(calls.length, 2);
   assertEquals([broke.stats.ai_calls, broke.stats.tries, broke.rows.length], [2, 2, 0]);
   assertStringIncludes(broke.stats.error ?? '', 'photo 1: gemini 402');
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

Deno.test('cut off: a Gemini reply stopped by MAX_TOKENS is reported as cut off, its photo adds no rows', async () => {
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
   assertEquals(g.stats.output_tokens, 65_536 + 500); // the cut-off answer's tokens still count
});

Deno.test('time budget: a slow call is stopped when the run is out of time; what was read comes back with a plain error', async () => {
   calls = [];
   // Photo 1 answers at once; photo 2 never does (until its signal stops it). Timers are cleared on abort.
   const slowFetch = ((input: string, init: RequestInit) => {
      const body = String(init.body);
      calls.push({ url: input, body: {} });
      if (body.includes('Photo 1 of 2')) return Promise.resolve(geminiAnswer(photo1Rows, null));
      return new Promise<Response>((resolve, reject) => {
         const timer = setTimeout(() => resolve(geminiAnswer(photo2Rows, null)), 5_000);
         init.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('The signal has been aborted', 'AbortError'));
         });
      });
   }) as unknown as typeof fetch;
   const t0 = Date.now();
   const out = await runArm(
      'gemini_whole',
      [await shot(1), await shot(2)],
      deps({ fetchImpl: slowFetch, budgetMs: 400, calls: { minTryMs: 10, backoffMs: [0, 0], sleep: () => Promise.resolve() } })
   );
   assert(Date.now() - t0 < 3_000);
   assertEquals(out.stats.error, 'Ran out of time after 1 of 2 calls');
   assertEquals(out.rows.length, 2);
   assertEquals(out.stats.finish_reasons, ['STOP', null]);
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
