// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/bizReadUpload.test.ts
// EVIDENCE business branch on the intake card read (check-loan-input prescreen_intake_read, cards biz0..biz3 / bizp /
// bizc): a fake database client and a fake DeepSeek. Off (either switch), the Indonesia track or no kind of business =
// nothing downloaded, read or written. On = the read saved first, then the photo row written by the server (source
// system) with the kind from the database, never from the phone. Made-up people only.
// Gap fixes: the "Something else" video row is written first with ai_read 'pending' (before the Gemini call), and
// intake_save_read (which deletes the photo's rows, modelled here) runs before the finished row is written. The goods
// photos (shelves, stall, stock) also say how full the shelves look (stock_level): on the team row only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { readIntakeUpload } from './intakeRead.ts';
import { setMainAi } from './mainAi.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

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

type Opts = {
   signup?: string;
   business?: string;
   market?: string;
   type?: string | null;
   sameFile?: boolean;
   mime?: string;
   geminiKey?: string;
   saveError?: boolean;
};
const fakeSvc = (o: Opts) => {
   const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const tables: string[] = [];
   const upserts: Array<Record<string, unknown>> = [];
   const order: string[] = [];
   // The evidence table, by key: upsert writes; intake_save_read for a business card deletes that photo's row.
   const store = new Map<string, Record<string, unknown>>();
   let downloads = 0;
   const settings = [
      { key: 'evidence_signup', value: o.signup ?? 'on' },
      { key: 'evidence_business', value: o.business ?? 'on' }
   ];
   let evidenceReads = 0;
   const svc = {
      from: (table: string) => {
         tables.push(table);
         if (table === 'pre_screenings') return chain({ data: { id: PS_ID, status: 'open', intake_flow: true }, error: null });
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
               store.set(String(row.key), row);
               const v = row.value as { status?: string; ai_read?: string };
               order.push(`upsert:${v.ai_read ?? v.status}`);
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
         if (fn === 'intake_save_read' && o.saveError) return Promise.resolve({ data: null, error: { message: 'bad_read' } });
         if (fn === 'intake_save_read') {
            const card = String(args.p_card);
            store.delete(`business:photo:${card === 'bizp' ? 'permit' : card === 'bizc' ? 'cash' : card.slice(-1)}`);
         }
         return Promise.resolve({ data: true, error: null });
      }
   };
   return { svc, rpcs, tables, upserts, store, order, downloads: () => downloads };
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
   assertEquals(r.order, ['intake_save_read', 'upsert:read']);
   const saved = r.rpcs[0].args as { p_id: string; p_card: string; p_read: Record<string, unknown> };
   assertEquals([saved.p_id, saved.p_card], [PS_ID, 'biz0']);
   assertEquals(r.out.read, saved.p_read as never);
   assertEquals((saved.p_read as { readable: boolean }).readable, true);
   assert(JSON.stringify(saved.p_read).length < 8000);
   const row = r.upserts.at(-1) as { key: string; claim: string; source: string; value: Record<string, unknown>; user_id: string };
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
   const row = r.upserts.at(-1) as { value: Record<string, unknown> };
   assertEquals([row.value.status, row.value.shown_in_call_needed, row.value.numbers], ['not_it', true, {}]);
});

Deno.test('the same file sent by someone else is a team warning', async () => {
   const r = await run({ sameFile: true });
   assertEquals((r.upserts.at(-1) as { value: { warnings: string[] } }).value.warnings, ['The same photo file was sent by another person']);
   // Team-only: the saved read carries no warning line.
   assertEquals((r.rpcs[0].args as { p_read: { warnings: string[] } }).p_read.warnings, []);
});

Deno.test('the "Something else" video with no Gemini key: no AI read, kept for a person (as before)', async () => {
   const r = await run({ type: 'other', mime: 'video/mp4' }, 'biz0');
   assertEquals(r.systems.length, 0);
   assertEquals((r.out.read as { readable: boolean; status: string }).readable, true);
   const row = r.upserts.at(-1) as { value: Record<string, unknown> };
   assertEquals([row.value.photo, row.value.status, row.value.model, row.value.shown_in_call_needed], ['video', 'sent', null, true]);
});

Deno.test('a phone recording stored with its codecs, or with no type, is still a video', async () => {
   for (const mime of ['video/webm;codecs=vp8,opus', 'application/octet-stream']) {
      const r = await run({ type: 'other', mime }, 'biz0');
      const row = r.upserts.at(-1) as { value: Record<string, unknown> };
      assertEquals(row.value.status, mime.startsWith('video') ? 'sent' : 'failed', mime);
   }
});

Deno.test('the permit and cash notebook cards use their own slots', async () => {
   const p = await run({ type: 'food' }, 'bizp', { matches_ask: true, what_it_shows: 'A barangay clearance', numbers: {} });
   assertEquals((p.upserts.at(-1) as { key: string }).key, 'business:photo:permit');
   const c = await run({ type: 'food' }, 'bizc', {
      matches_ask: true,
      what_it_shows: 'A notebook',
      numbers: { receipt_date: '2026-11-30' }
   });
   assertEquals((c.upserts.at(-1) as { key: string; value: { numbers: unknown } }).key, 'business:photo:cash');
   assertEquals((c.upserts.at(-1) as { value: { numbers: unknown } }).value.numbers, { receipt_date: '2026-11-30', receipt_total: null });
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
   const row = r.upserts.at(-1) as { key: string; value: Record<string, unknown> };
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
   const row = r.upserts.at(-1) as { value: Record<string, unknown> };
   assertEquals([row.value.ai_read, (row.value.video_read as { quality: string }).quality, row.value.shown_in_call_needed], ['not_ok', 'too_dark', true]);
});

Deno.test('the video read fails (an API error): the upload stands, the row says failed, the card goes on as before', async () => {
   const r = await runVideo(null, { status: 500 });
   const saved = r.rpcs.find((x) => x.fn === 'intake_save_read')!.args as { p_read: Record<string, unknown> };
   assertEquals([saved.p_read.status, saved.p_read.readable], ['read', true]);
   const row = r.upserts.at(-1) as { value: Record<string, unknown> };
   assertEquals([row.value.status, row.value.ai_read, row.value.shown_in_call_needed, 'video_read' in row.value], ['sent', 'failed', true, false]);
});

Deno.test('no Gemini key: the row and the read are exactly as before (no ai fields)', async () => {
   const withKey = await runVideo(VIDEO_OK, { key: '' });
   assertEquals(withKey.calls.length, 0);
   const row = withKey.upserts.at(-1) as { value: Record<string, unknown> };
   assertEquals('ai_read' in row.value, false);
   assertEquals(row.value.what_it_shows, null);
});

// ── Gap fix: a slow video read never vanishes ──────────────────────────────────────────────────────────────────
Deno.test('the video read: the row is written first with ai_read pending and a start time, then replaced', async () => {
   const before = Date.now();
   const r = await runVideo(VIDEO_OK);
   assertEquals(r.order, ['upsert:pending', 'intake_save_read', 'upsert:read']);
   const first = r.upserts[0] as { key: string; source: string; value: Record<string, unknown> };
   assertEquals([first.key, first.source, first.value.status, first.value.ai_read, first.value.shown_in_call_needed], [
      'business:photo:0',
      'system',
      'sent',
      'pending',
      true
   ]);
   assertEquals(first.value.path, `${TOKEN}/intake-biz0-1.mp4`);
   assert(Date.parse(String(first.value.started_at)) >= before - 1000);
   assertEquals('video_read' in first.value, false);
   const final = r.store.get('business:photo:0') as { value: Record<string, unknown> };
   assertEquals([final.value.ai_read, 'started_at' in final.value], ['read', false]);
});

Deno.test('the video read dies (Gemini never answers): the pending row stays for the team', async () => {
   const f = fakeSvc({ type: 'other', mime: 'video/mp4', geminiKey: 'gemini-test-key' });
   const realFetch = globalThis.fetch;
   let called = 0;
   globalThis.fetch = (() => {
      called += 1;
      return new Promise<Response>(() => {});
   }) as typeof fetch;
   try {
      void readIntakeUpload(f.svc as never, USER, TOKEN, 'biz0', [`${TOKEN}/intake-biz0-1.mp4`], 'deepseek-key');
      for (let i = 0; i < 50 && !called; i++) await new Promise((ok) => setTimeout(ok, 5));
      assertEquals(called, 1);
      assertEquals(f.order, ['upsert:pending']);
      assertEquals((f.store.get('business:photo:0')?.value as { ai_read: string }).ai_read, 'pending');
   } finally {
      globalThis.fetch = realFetch;
   }
});

Deno.test('the video read is done but saving it fails: the pending row is still settled', async () => {
   const f = fakeSvc({ type: 'other', mime: 'video/mp4', geminiKey: 'gemini-test-key', saveError: true });
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(VIDEO_OK) }] } }] }), { status: 200 })) as typeof fetch;
   try {
      await readIntakeUpload(f.svc as never, USER, TOKEN, 'biz0', [`${TOKEN}/intake-biz0-1.mp4`], 'deepseek-key');
      assertEquals(f.order, ['upsert:pending', 'intake_save_read', 'upsert:read']);
   } finally {
      globalThis.fetch = realFetch;
   }
});

Deno.test('a photo (not the video) never gets a pending row; a failed save writes no row, as before', async () => {
   const r = await run({});
   assertEquals(r.order, ['intake_save_read', 'upsert:read']);
   const f = fakeSvc({ saveError: true });
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"matches_ask":true,"what_it_shows":"x","numbers":{}}' }, finish_reason: 'stop' }] }), {
         status: 200
      })) as typeof fetch;
   try {
      await readIntakeUpload(f.svc as never, USER, TOKEN, 'biz0', [`${TOKEN}/intake-biz0-1.png`], 'k');
      assertEquals(f.order, ['intake_save_read']);
   } finally {
      globalThis.fetch = realFetch;
   }
});

// ── Gap fix: how full the shelves look (goods photos only, team row only) ─────────────────────────────────────
Deno.test('a sari-sari shelves photo: the prompt asks for stock_level, the team row has it, the saved read does not', async () => {
   const r = await run({ type: 'sari' }, 'biz0', { matches_ask: true, what_it_shows: 'Store shelves, mostly empty', numbers: {}, stock_level: 'nearly_empty' });
   assert(r.systems[0].includes('"stock_level": "full" | "some" | "nearly_empty" | "cannot_tell"'));
   assert(r.systems[0].includes('Judge only what is visible'));
   const row = r.upserts.at(-1) as { value: Record<string, unknown> };
   assertEquals([row.value.photo, row.value.stock_level], ['shelves', 'nearly_empty']);
   const seen = JSON.stringify(r.out) + JSON.stringify(r.rpcs[0].args);
   for (const word of ['stock_level', 'nearly_empty']) assert(!seen.includes(word), word);
});

Deno.test('a photo that is not a goods photo: no stock_level in its prompt or its row, even if the model sends one', async () => {
   const r = await run({}, 'biz0', { matches_ask: true, what_it_shows: 'A dashboard', numbers: { orders_total: 18500 }, stock_level: 'nearly_empty' });
   assert(!r.systems[0].includes('stock_level'));
   assertEquals('stock_level' in (r.upserts.at(-1) as { value: Record<string, unknown> }).value, false);
});
