import { assert, assertEquals, assertRejects, assertThrows } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { jsonIn, realType, toClaudeContent } from './backupReader.ts';
import { NOT_ADDED_UP, readCallFollowupAnswers } from './callFollowups.ts';
import { backupAnswer, BACKUP_EMPTY_TEXT, checkBackupCredit } from './geminiCredit.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const PDF = new TextEncoder().encode('%PDF-1.4 made up');
const COPY = { payslips: [], histories: [], bills: [] };
const READ = { lines: ['A payslip of a made-up shop'], worry: 'none', why: [] };

type Answer = (n: number, body: string, signal?: AbortSignal | null) => Response | Promise<Response>;
const gemini = (out: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
/** Right answer for either question. */
const answerFor = (body: string) => (body.includes('You copy numbers from documents') ? COPY : READ);
const claude = (out: unknown, stop = 'end_turn') => {
   const events = [
      { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: typeof out === 'string' ? out : JSON.stringify(out) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 20 } },
      { type: 'message_stop' }
   ];
   return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
};
const claudeError = (status: number, type: string, message: string) =>
   new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json' } });

const run = async (o: { key?: string | null; gemini: Answer; claude?: Answer; file?: Uint8Array; mime?: string; forMs?: number; backupOnly?: boolean; photoToo?: boolean; elsewhere?: string[] }) => {
   const seen = { gemini: [] as string[], claude: [] as string[] };
   const single = { select: () => single, eq: () => single, in: () => single, order: () => single, limit: () => single, maybeSingle: () => Promise.resolve({ data: null }), then: undefined };
   const costs: unknown[] = [];
   const svc = {
      from: (t: string) => (t === 'ai_usage' ? { insert: (r: unknown) => Promise.resolve(costs.push(r)) } : single),
      rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? 'g' : (o.key ?? null), error: null }),
      storage: { from: () => ({ download: (path: string) => Promise.resolve({ data: new Blob([(path === 'b' ? PNG : (o.file ?? PNG)) as Uint8Array<ArrayBuffer>]) }) }) }
   };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string | URL | Request, init: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      const body = String(init?.body ?? '');
      if (u.includes('generativelanguage')) return Promise.resolve(o.gemini(seen.gemini.push(body), body, init?.signal));
      if (u.includes('anthropic.com')) return Promise.resolve((o.claude ?? (() => claudeError(500, 'api_error', 'x')))(seen.claude.push(body), body, init?.signal));
      return Promise.resolve(new Response('{}'));
   }) as typeof fetch;
   try {
      const read = await readCallFollowupAnswers(
         svc,
         {
            user_id: 'made-up',
            items: [{ id: 'cf_payslips', kind: 'proof', label: 'Payslips' }],
            answers: {},
            files: [{ item: 'cf_payslips', path: 'a', name: 'a.jpg', mime: o.mime ?? 'image/jpeg', size: 10 }, ...(o.photoToo ? [{ item: 'cf_payslips', path: 'b', name: 'b.png', mime: 'image/png', size: 10 }] : [])]
         },
         { histories: () => Promise.resolve([]), forMs: o.forMs, backupOnly: o.backupOnly, ...(o.elsewhere ? { elsewhere: () => Promise.resolve(o.elsewhere as string[]) } : {}) }
      );
      return { read, costs, ...seen };
   } finally {
      globalThis.fetch = real;
   }
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const test = (name: string, fn: () => Promise<void> | void) => Deno.test({ name, ...opts, fn });
const down = () => new Response('overloaded', { status: 503 });

test('what a file really is comes from its bytes, not its name', () => {
   const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
   assertEquals(realType(b64(PNG)), 'image/png');
   assertEquals(realType(b64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))), 'image/jpeg');
   assertEquals(realType(b64(PDF)), 'application/pdf');
   assertEquals(realType(b64(new TextEncoder().encode('RIFF0000WEBP'))), 'image/webp');
   // An iPhone HEIC: the whole read fails, so the team is told, instead of a read that skipped it.
   assertThrows(() => toClaudeContent([{ inlineData: { mimeType: 'image/heic', data: b64(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])) } }]));
});

test('the JSON is found in a code block; no JSON is an error', async () => {
   assertEquals(jsonIn('```json\n{"a":1}\n```'), { a: 1 });
   await assertRejects(() => Promise.resolve().then(() => jsonIn('Sorry')));
});

test('no backup key: Gemini alone, and nothing goes anywhere else', async () => {
   const r = await run({ gemini: (_n, b) => gemini(answerFor(b)) });
   assertEquals([r.read?.lines, r.read?.by, r.gemini.length, r.claude.length], [READ.lines, undefined, 2, 0]);
   const off = await run({ gemini: () => new Response('', { status: 402 }) });
   assertEquals([off.read, off.claude.length], [null, 0]);
});

test('papers sent another way: the AI is told, and the team sees them in a line of our own', async () => {
   const r = await run({ gemini: (_n, b) => gemini(answerFor(b)), elsewhere: ['GCash history 21 Oct to 21 Nov'] });
   assertEquals(r.gemini.filter((b) => b.includes("don't judge them): GCash history 21 Oct to 21 Nov")).length, 1);
   assertEquals(r.read?.checks, [{ tone: 'note', text: 'Also sent to us another way: GCash history 21 Oct to 21 Nov' }]);
   assertEquals(r.read?.worry, 'none');
   const none = await run({ gemini: (_n, b) => gemini(answerFor(b)), elsewhere: [] });
   assertEquals([none.read?.checks, none.gemini.some((b) => b.includes("we have these, you don't get the files"))], [undefined, false]);
});

test('Gemini answers: the backup is never asked', async () => {
   const r = await run({ key: 'k', gemini: (_n, b) => gemini(answerFor(b)) });
   assertEquals([r.read?.by, r.gemini.length, r.claude.length], [undefined, 2, 0]);
});

test('Gemini overloaded or out of credit: the backup reads all of it, Gemini is asked once', async () => {
   for (const status of [503, 402, 429]) {
      const r = await run({ key: 'k', gemini: () => new Response('', { status }), claude: (_n, b) => claude(answerFor(b)) });
      assertEquals([r.read?.lines, r.read?.by, r.gemini.length, r.claude.length], [READ.lines, 'Claude', 1, 2]);
      const body = JSON.parse(r.claude[0]);
      assertEquals(body.model, 'claude-opus-5-5');
      assertEquals(r.costs[0], { feature: 'proof_backup', model: 'claude-opus-5-5', input_tokens: 10, output_tokens: 20 });
      // The PNG named .jpg goes as what it is.
      assertEquals(body.messages[0].content[1].source.media_type, 'image/png');
   }
});

test('a dead Google key counts as down; a file Gemini can’t open does not', async () => {
   const key = await run({ key: 'k', gemini: () => new Response('API key not valid', { status: 400 }), claude: (_n, b) => claude(answerFor(b)) });
   assertEquals(key.read?.by, 'Claude');
   const noPdf = (b: string) => (b.includes('application/pdf') ? new Response('no pages', { status: 400 }) : gemini(answerFor(b)));
   const two = { key: 'k', file: PDF, mime: 'application/pdf' };
   // The backup opens it: nothing is left out.
   const opened = await run({ ...two, gemini: (_n, b) => noPdf(b), claude: (_n, b) => claude(answerFor(b)) });
   assertEquals([opened.read?.by, opened.read?.lines, opened.read?.unchecked], ['Claude', READ.lines, undefined]);
   // Neither opens it: the read comes from Gemini without it, and says so.
   const closed = await run({ ...two, photoToo: true, gemini: (_n, b) => noPdf(b), claude: () => claudeError(400, 'invalid_request_error', 'bad pdf') });
   assert(closed.read?.lines.at(-1)?.includes("couldn't open"));
   assertEquals([closed.read?.unchecked, closed.read?.checks?.[0].text.startsWith('Not checked: a.jpg')], [undefined, true]);
});

test('a busy moment of Claude is not the end of it', async () => {
   const r = await run({ key: 'k', gemini: () => new Response('', { status: 402 }), claude: (n, b) => (n === 1 ? claudeError(529, 'overloaded_error', 'busy') : claude(answerFor(b))) });
   assertEquals([r.read?.by, r.read?.unchecked, r.gemini.length, r.claude.length], ['Claude', undefined, 1, 3]);
});

test('Claude says 400 (a photo too big, a spending limit): Gemini is asked again', async () => {
   for (const message of ['image exceeds 10 MB', 'You have reached your specified API usage limits']) {
      const r = await run({ key: 'k', gemini: (n, b) => (n === 1 ? down() : gemini(answerFor(b))), claude: () => claudeError(400, 'invalid_request_error', message) });
      assertEquals([r.read?.lines, r.read?.by, r.read?.unchecked], [READ.lines, undefined, undefined]);
   }
});

test('Claude says wait (429): no sleeping, Gemini is asked again and used from then on', async () => {
   const t0 = Date.now();
   const limited = () => new Response(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '120' } });
   const r = await run({ key: 'k', gemini: (n, b) => (n === 1 ? down() : gemini(answerFor(b))), claude: limited });
   assertEquals([r.read?.lines, r.read?.unchecked, r.claude.length, r.gemini.length, Date.now() - t0 < 3000], [READ.lines, undefined, 1, 3, true]);
});

test('a photo too big for Claude is not blamed on the PDF', async () => {
   const r = await run({ key: 'k', file: PDF, mime: 'application/pdf', photoToo: true, gemini: (n, b) => (n === 1 ? down() : gemini(answerFor(b))), claude: () => claudeError(400, 'invalid_request_error', 'image exceeds 10 MB') });
   assertEquals([r.read?.lines, r.read?.checks], [READ.lines, undefined]);
});

test('Gemini too slow for its turn, Claude too: the read is Gemini’s alone, with all of its time', async () => {
   const wait = (out: () => Response, ms: number, signal?: AbortSignal | null) => new Promise<Response>((ok, no) => (setTimeout(() => ok(out()), ms), signal?.addEventListener('abort', () => no(signal.reason))));
   const r = await run({ key: 'k', forMs: 13_000, gemini: (n, b, s) => (n === 1 ? wait(() => gemini(COPY), 9000, s) : gemini(answerFor(b))), claude: (_n, b, s) => wait(() => claude(answerFor(b)), 9000, s) });
   assertEquals([r.read?.lines, r.read?.unchecked, r.claude.length], [READ.lines, true, 1]);
});

test('Gemini busy once, then Claude hangs: the next step tries Gemini again', async () => {
   const hang = (signal?: AbortSignal | null) => new Promise<Response>((_ok, no) => signal?.addEventListener('abort', () => no(signal.reason)));
   const r = await run({ key: 'k', forMs: 13_000, gemini: (n, b) => (n === 1 ? down() : gemini(answerFor(b))), claude: (_n, _b, s) => hang(s) });
   assertEquals([r.read?.lines, r.read?.by, r.claude.length], [READ.lines, undefined, 1]);
});

test('a payslip with its sum checked: the AI is told the result, and the read goes through', async () => {
   const PAY = { payslips: [{ employer: 'Made-up Shop', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-15', pay_date: '2026-11-20', paid_to: 'BPI', earnings: [{ label: 'Basic', amount: 10000 }], gross_pay: 10000, deductions: [], total_deductions: 1000, net_pay: 9000 }], histories: [], bills: [] };
   const r = await run({ gemini: (_n, b) => gemini(b.includes('You copy numbers from documents') ? PAY : READ) });
   assert(r.read?.checks?.some((c) => c.tone === 'good' && c.text.includes('add up')));
   assert(r.gemini.at(-1)?.includes('ALREADY CHECKED BY OUR SYSTEM'));
});

test('an empty copy is not "nothing wrong"', async () => {
   const r = await run({ gemini: (_n, b) => (b.includes('You copy numbers from documents') ? new Response('{}') : gemini(READ)) });
   assertEquals([r.read?.unchecked, r.read?.worry], [true, 'some']);
});

test('the backup has no credit: Gemini is asked again, the old way', async () => {
   const r = await run({
      key: 'k',
      gemini: (n, b) => (n === 1 ? down() : gemini(answerFor(b))),
      claude: () => claudeError(402, 'billing_error', 'no credit')
   });
   assertEquals([r.read?.lines, r.read?.by, r.claude.length], [READ.lines, undefined, 1]);
   assertEquals(r.read?.unchecked, undefined);
});

test('half an answer is no answer', async () => {
   const r = await run({ key: 'k', backupOnly: true, gemini: () => gemini(READ), claude: () => claude(READ, 'max_tokens') });
   assertEquals([r.read, r.gemini.length], [null, 0]);
});

test('the numbers can’t be copied but the read came: yellow, and it says so', async () => {
   const r = await run({ gemini: (_n, b) => (b.includes('You copy numbers from documents') ? new Response('', { status: 500 }) : gemini(READ)) });
   assertEquals([r.read?.unchecked, r.read?.worry, r.read?.checks?.[0].text], [true, 'some', NOT_ADDED_UP]);
});

test('both down: no read, so the team is told', async () => {
   const r = await run({ key: 'k', forMs: 9_000, gemini: down, claude: () => claudeError(529, 'overloaded_error', 'busy') });
   assertEquals(r.read, null);
});

test('testing the backup: Gemini is skipped; without a key it says so by not reading', async () => {
   const r = await run({ key: 'k', backupOnly: true, gemini: () => gemini(READ), claude: (_n, b) => claude(answerFor(b)) });
   assertEquals([r.read?.by, r.gemini.length], ['Claude', 0]);
   assertEquals((await run({ backupOnly: true, gemini: () => gemini(READ) })).read, null);
});

test('the backup’s credit: no key = nothing asked; a refused key is told once', async () => {
   assertEquals([backupAnswer(401, ''), backupAnswer(402, ''), backupAnswer(400, 'Your credit balance is too low'), backupAnswer(404, ''), backupAnswer(429, 'enforced_spend_limit_reached'), backupAnswer(429, 'rate limit'), backupAnswer(529, ''), backupAnswer(200, '')], ['empty', 'empty', 'empty', 'empty', 'empty', 'unknown', 'unknown', 'ok']);
   const rows: Record<string, string> = { kyc_alert_chat_id: '-1' };
   const svc = (key: string | null) => ({
      from: () => ({
         select: () => ({ in: (_: string, keys: string[]) => Promise.resolve({ data: keys.filter((k) => rows[k]).map((k) => ({ key: k, value: rows[k] })) }) }),
         upsert: (r: { key: string; value: string }) => ((rows[r.key] = r.value), Promise.resolve({ error: null }))
      }),
      rpc: () => Promise.resolve({ data: key })
   });
   const sent: string[] = [];
   // deno-lint-ignore no-explicit-any
   const check = (key: string | null, now: Date) => checkBackupCredit(svc(key) as any, { now, ask: () => Promise.resolve('empty'), send: (_c, t) => Promise.resolve(sent.push(t)) });
   const t = new Date('2026-12-16T00:00:00Z');
   assertEquals((await check(null, t)).answer, 'no_key');
   assertEquals((await check('k', t)).posted, true);
   assertEquals((await check('k', new Date(t.getTime() + 3_600_000))).answer, 'not_yet');
   assertEquals((await check('k', new Date(t.getTime() + 6 * 3_600_000))).posted, false);
   assertEquals(sent, [BACKUP_EMPTY_TEXT]);
   assert(!('gemini_credit_state' in rows));
});
