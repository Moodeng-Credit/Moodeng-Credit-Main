// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/bizReadUpload.test.ts
// EVIDENCE business branch on the intake card read (check-loan-input prescreen_intake_read, cards biz0..biz3 / bizp /
// bizc): a fake database client and a fake DeepSeek. Off (either switch), the Indonesia track or no kind of business =
// nothing downloaded, read or written. On = the read saved first, then the photo row written by the server (source
// system) with the kind from the database, never from the phone. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { readIntakeUpload } from './intakeRead.ts';

const TOKEN = 'd'.repeat(32);
const USER = '00000000-0000-4000-8000-000000000003';
const PS_ID = '20000000-0000-4000-8000-000000000003';

const chain = (result: unknown) => {
   const c: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'in', 'order', 'limit', 'is', 'not', 'neq', 'filter']) c[m] = () => c;
   c.maybeSingle = () => Promise.resolve(result);
   c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
   return c;
};

type Opts = { signup?: string; business?: string; market?: string; type?: string | null; sameFile?: boolean; mime?: string; geminiKey?: string };
const fakeSvc = (o: Opts) => {
   const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const tables: string[] = [];
   const upserts: Array<Record<string, unknown>> = [];
   const order: string[] = [];
   let downloads = 0;
   const settings = [
      { key: 'evidence_signup', value: o.signup ?? 'on' },
      { key: 'evidence_business', value: o.business ?? 'on' }
   ];
   let evidenceReads = 0;
   const svc = {
      from: (table: string) => {
         tables.push(table);
         if (table === 'pre_screenings') return chain({ data: { id: PS_ID, intake_flow: true }, error: null });
         if (table === 'telegram_bot_settings') return chain({ data: settings, error: null });
         if (table === 'users') return chain({ data: { market: o.market ?? null }, error: null });
         if (table === 'borrower_evidence') {
            evidenceReads += 1;
            const c = chain(
               evidenceReads === 1
                  ? { data: o.type === null ? null : { value: { type: o.type ?? 'online' } }, error: null }
                  : { data: o.sameFile ? [{ user_id: 'someone-else' }] : [], error: null }
            );
            c.upsert = (row: Record<string, unknown>) => {
               upserts.push(row);
               order.push('upsert');
               return Promise.resolve({ data: null, error: null });
            };
            return c;
         }
         throw new Error(`unexpected table ${table}`);
      },
      storage: {
         from: () => ({
            download: async () => {
               downloads += 1;
               return { data: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: o.mime ?? 'image/png' }), error: null };
            }
         })
      },
      rpc: (fn: string, args: Record<string, unknown>) => {
         if (fn === 'gemini_api_key' && o.geminiKey !== undefined) return Promise.resolve({ data: o.geminiKey, error: null });
         rpcs.push({ fn, args });
         order.push(fn);
         return Promise.resolve({ data: true, error: null });
      }
   };
   return { svc, rpcs, tables, upserts, order, downloads: () => downloads };
};

const run = async (
   o: Opts,
   card = 'biz0',
   reply: unknown = { matches_ask: true, what_it_shows: 'A Shopee seller dashboard', numbers: { orders_total: 18500 } }
) => {
   const f = fakeSvc(o);
   const systems: string[] = [];
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async (_url: string, init: RequestInit) => {
      systems.push(JSON.parse(String(init.body)).messages[0].content);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] }), {
         status: 200
      });
   }) as typeof fetch;
   try {
      const out = await readIntakeUpload(f.svc as never, USER, TOKEN, card, [`${TOKEN}/intake-${card}-1.png`], 'test-key');
      return { ...f, systems, out };
   } finally {
      globalThis.fetch = realFetch;
   }
};

Deno.test('off: either switch off, the Indonesia track, or no kind of business → nothing downloaded, read or written', async () => {
   for (const o of [{ business: 'off' }, { signup: 'off' }, { market: 'ID' }, { business: 'test' }] as Opts[]) {
      const r = await run(o);
      assertEquals(r.out, { ok: false, error: 'off' }, JSON.stringify(o));
      assertEquals([r.downloads(), r.systems.length, r.rpcs.length, r.upserts.length], [0, 0, 0, 0]);
   }
   const none = await run({ type: null });
   assertEquals(none.out, { ok: false, error: 'bad_request' });
   assertEquals([none.downloads(), none.systems.length, none.rpcs.length], [0, 0, 0]);
});

Deno.test('a card that is not a business card, or a path of another card, is refused before anything', async () => {
   const f = fakeSvc({});
   assertEquals(await readIntakeUpload(f.svc as never, USER, TOKEN, 'biz9', [`${TOKEN}/intake-biz9-1.png`], 'k'), {
      ok: false,
      error: 'bad_request'
   });
   assertEquals(await readIntakeUpload(f.svc as never, USER, TOKEN, 'biz0', [`${TOKEN}/intake-proof-1.png`], 'k'), {
      ok: false,
      error: 'bad_path'
   });
   assertEquals(f.tables, []);
});

Deno.test('on: the table’s prompt, the read saved first, then the photo row by the server', async () => {
   const r = await run({});
   assert(r.out.ok);
   assertEquals(r.systems.length, 1);
   assert(r.systems[0].includes('seller dashboard'));
   assert(r.systems[0].includes('"orders_total"'));
   assertEquals(r.order, ['intake_save_read', 'upsert']);
   const saved = r.rpcs[0].args as { p_id: string; p_card: string; p_read: Record<string, unknown> };
   assertEquals([saved.p_id, saved.p_card], [PS_ID, 'biz0']);
   assertEquals(r.out.read, saved.p_read as never);
   assertEquals((saved.p_read as { readable: boolean }).readable, true);
   assert(JSON.stringify(saved.p_read).length < 8000);
   const row = r.upserts[0] as { key: string; claim: string; source: string; value: Record<string, unknown>; user_id: string };
   assertEquals([row.user_id, row.key, row.claim, row.source], [USER, 'business:photo:0', 'business', 'system']);
   assertEquals(row.value.type, 'online');
   assertEquals(row.value.photo, 'dashboard');
   assertEquals(row.value.status, 'read');
   assertEquals(row.value.numbers, { orders_total: 18500 });
   assertEquals(typeof row.value.sha256, 'string');
   assertEquals(row.value.warnings, []);
});

Deno.test('a photo that is not what was asked: unreadable, no numbers, marked for a person', async () => {
   const r = await run({}, 'biz0', { matches_ask: false, what_it_shows: 'A cat', numbers: { orders_total: 99 } });
   assertEquals((r.out.read as { readable: boolean }).readable, false);
   const row = r.upserts[0] as { value: Record<string, unknown> };
   assertEquals([row.value.status, row.value.shown_in_call_needed, row.value.numbers], ['not_it', true, {}]);
});

Deno.test('the same file sent by someone else is a team warning', async () => {
   const r = await run({ sameFile: true });
   assertEquals((r.upserts[0] as { value: { warnings: string[] } }).value.warnings, ['The same photo file was sent by another person']);
   // Team-only: the saved read carries no warning line.
   assertEquals((r.rpcs[0].args as { p_read: { warnings: string[] } }).p_read.warnings, []);
});

Deno.test('the "Something else" video with no Gemini key: no AI read, kept for a person (as before)', async () => {
   const r = await run({ type: 'other', mime: 'video/mp4' }, 'biz0');
   assertEquals(r.systems.length, 0);
   assertEquals((r.out.read as { readable: boolean; status: string }).readable, true);
   const row = r.upserts[0] as { value: Record<string, unknown> };
   assertEquals([row.value.photo, row.value.status, row.value.model, row.value.shown_in_call_needed], ['video', 'sent', null, true]);
});

Deno.test('a phone recording stored with its codecs, or with no type, is still a video', async () => {
   for (const mime of ['video/webm;codecs=vp8,opus', 'application/octet-stream']) {
      const r = await run({ type: 'other', mime }, 'biz0');
      const row = r.upserts[0] as { value: Record<string, unknown> };
      assertEquals(row.value.status, mime.startsWith('video') ? 'sent' : 'failed', mime);
   }
});

Deno.test('the permit and cash notebook cards use their own slots', async () => {
   const p = await run({ type: 'food' }, 'bizp', { matches_ask: true, what_it_shows: 'A barangay clearance', numbers: {} });
   assertEquals((p.upserts[0] as { key: string }).key, 'business:photo:permit');
   const c = await run({ type: 'food' }, 'bizc', {
      matches_ask: true,
      what_it_shows: 'A notebook',
      numbers: { receipt_date: '2026-11-30' }
   });
   assertEquals((c.upserts[0] as { key: string; value: { numbers: unknown } }).key, 'business:photo:cash');
   assertEquals((c.upserts[0] as { value: { numbers: unknown } }).value.numbers, { receipt_date: '2026-11-30', receipt_total: null });
});

// The "Something else" video's own AI read (owner 2026-12-07), in addition to a person.
const VIDEO_OK = {
   shows_work: true,
   what_it_shows: 'A woman frying banana cue at a roadside stall with customers waiting',
   work_kind: 'food stall',
   tools_or_stock_seen: true,
   people_or_customers_seen: true,
   place: 'street',
   quality: 'ok'
};
const runVideo = async (reply: unknown, opts: { status?: number; key?: string } = {}) => {
   const f = fakeSvc({ type: 'other', mime: 'video/mp4', geminiKey: opts.key ?? 'gemini-test-key' });
   const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
      if (opts.status) return new Response('nope', { status: opts.status });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 });
   }) as typeof fetch;
   try {
      const out = await readIntakeUpload(f.svc as never, USER, TOKEN, 'biz0', [`${TOKEN}/intake-biz0-1.mp4`], 'deepseek-key');
      return { ...f, calls, out };
   } finally {
      globalThis.fetch = realFetch;
   }
};

Deno.test('the video read: Gemini with its own dated prompt; the row gets what it shows and still says a person looks', async () => {
   const r = await runVideo(VIDEO_OK);
   assertEquals(r.calls.length, 1);
   assert(r.calls[0].url.includes(':generateContent'));
   const system = (r.calls[0].body as { systemInstruction: { parts: Array<{ text: string }> } }).systemInstruction.parts[0].text;
   assert(system.startsWith('Today is '));
   assert(system.includes('"shows_work"'));
   const saved = r.rpcs.find((x) => x.fn === 'intake_save_read')!.args as { p_read: Record<string, unknown> };
   // The phone's read is as before: received, no findings.
   assertEquals([saved.p_read.status, saved.p_read.readable], ['read', true]);
   assertEquals((saved.p_read.biz as { what_it_shows: unknown }).what_it_shows, null);
   assert(!JSON.stringify(saved.p_read).includes('banana'));
   const row = r.upserts[0] as { key: string; value: Record<string, unknown> };
   assertEquals(row.key, 'business:photo:0');
   assertEquals([row.value.status, row.value.shown_in_call_needed, row.value.ai_read], ['sent', true, 'read']);
   assertEquals(row.value.what_it_shows, VIDEO_OK.what_it_shows);
   assertEquals(row.value.video_read, {
      shows_work: true,
      work_kind: 'food stall',
      tools_or_stock_seen: true,
      people_or_customers_seen: true,
      place: 'street',
      quality: 'ok'
   });
});

Deno.test('a video that does not show the work: a try for the phone (unreadable), the row says not_ok', async () => {
   const r = await runVideo({ ...VIDEO_OK, shows_work: false, quality: 'too_dark' });
   const saved = r.rpcs.find((x) => x.fn === 'intake_save_read')!.args as { p_read: Record<string, unknown> };
   assertEquals([saved.p_read.status, saved.p_read.readable], ['unreadable', false]);
   const row = r.upserts[0] as { value: Record<string, unknown> };
   assertEquals([row.value.ai_read, (row.value.video_read as { quality: string }).quality, row.value.shown_in_call_needed], ['not_ok', 'too_dark', true]);
});

Deno.test('the video read fails (an API error): the upload stands, the row says failed, the card goes on as before', async () => {
   const r = await runVideo(null, { status: 500 });
   const saved = r.rpcs.find((x) => x.fn === 'intake_save_read')!.args as { p_read: Record<string, unknown> };
   assertEquals([saved.p_read.status, saved.p_read.readable], ['read', true]);
   const row = r.upserts[0] as { value: Record<string, unknown> };
   assertEquals([row.value.status, row.value.ai_read, row.value.shown_in_call_needed, 'video_read' in row.value], ['sent', 'failed', true, false]);
});

Deno.test('no Gemini key: the row and the read are exactly as before (no ai fields)', async () => {
   const withKey = await runVideo(VIDEO_OK, { key: '' });
   assertEquals(withKey.calls.length, 0);
   const row = withKey.upserts[0] as { value: Record<string, unknown> };
   assertEquals('ai_read' in row.value, false);
   assertEquals(row.value.what_it_shows, null);
});
