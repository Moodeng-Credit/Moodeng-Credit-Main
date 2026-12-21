// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/appsReadUpload.test.ts
// EVIDENCE apps recording on the intake card read (check-loan-input prescreen_intake_read, cards apps / appsshots): a
// fake database client and a fake Gemini. Off (either switch) or the Indonesia track = nothing downloaded, read or
// written. On = the read saved first (status, readable, quality only), then the team row written by the server (source
// system) with the groups. Made-up people and apps only.
// Since the gap fix: the team row is written FIRST as pending (once the file is stored), so a read that dies after the
// phone stopped waiting still leaves a row; intake_save_read (which deletes apps rows, modelled here) runs after the
// read, and the finished row is written right after it.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { readIntakeUpload } from './intakeRead.ts';

const TOKEN = 'e'.repeat(32);
const USER = '00000000-0000-4000-8000-000000000005';
const PS_ID = '20000000-0000-4000-8000-000000000005';

const chain = (result: unknown) => {
   const c: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'in', 'order', 'limit', 'is', 'not', 'neq', 'filter']) c[m] = () => c;
   c.maybeSingle = () => Promise.resolve(result);
   c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
   return c;
};

type Opts = {
   signup?: string;
   apps?: string;
   market?: string;
   mime?: string;
   size?: number;
   merchants?: string[];
   saveError?: boolean;
   /** Rows already on file (by key), e.g. an old "in the call" row. */
   rows?: Record<string, Record<string, unknown>>;
};
const fakeSvc = (o: Opts) => {
   const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const upserts: Array<Record<string, unknown>> = [];
   const order: string[] = [];
   // The evidence table, by key: upsert writes; intake_save_read for apps / appsshots deletes apps:recording and apps:call.
   const store = new Map<string, Record<string, unknown>>(Object.entries(o.rows ?? {}));
   let downloads = 0;
   const settings = [
      { key: 'evidence_signup', value: o.signup ?? 'on' },
      { key: 'evidence_apps_recording', value: o.apps ?? 'on' },
      ...(o.merchants ? [{ key: 'gambling_merchants', value: JSON.stringify(o.merchants) }] : [])
   ];
   const svc = {
      from: (table: string) => {
         if (table === 'pre_screenings') return chain({ data: { id: PS_ID, status: 'open', intake_flow: true }, error: null });
         if (table === 'telegram_bot_settings') return chain({ data: settings, error: null });
         if (table === 'users') return chain({ data: { market: o.market ?? null }, error: null });
         if (table === 'borrower_evidence') {
            const c = chain({ data: null, error: null });
            c.upsert = (row: Record<string, unknown>) => {
               upserts.push(row);
               store.set(String(row.key), row);
               order.push(`upsert:${String((row.value as { status?: string }).status)}`);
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
               return { data: new Blob([new Uint8Array(o.size ?? 64)], { type: o.mime ?? 'video/mp4' }), error: null };
            }
         })
      },
      rpc: (fn: string, args: Record<string, unknown>) => {
         if (fn === 'gemini_api_key') return Promise.resolve({ data: 'gemini-test-key', error: null });
         rpcs.push({ fn, args });
         order.push(fn);
         if (fn === 'intake_save_read' && o.saveError) return Promise.resolve({ data: null, error: { message: 'bad_read' } });
         if (fn === 'intake_save_read' && ['apps', 'appsshots'].includes(String(args.p_card))) {
            store.delete('apps:recording');
            store.delete('apps:call');
         }
         return Promise.resolve({ data: true, error: null });
      }
   };
   return { svc, rpcs, upserts, store, order, downloads: () => downloads };
};

const GOOD = {
   is_app_screens: true,
   quality: 'ok',
   banks_wallets: ['GCash', 'Maya', 'Sample Bank'],
   lending: ['Tala'],
   betting: ['Mobile Legends'],
   games: ['BingoPlus', 'Roblox'],
   other_count: 21
};

const run = async (o: Opts, card = 'apps', reply: unknown = GOOD, paths?: string[]) => {
   const f = fakeSvc(o);
   const calls: Array<{ url: string; body: Record<string, unknown> | null }> = [];
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async (url: string, init: RequestInit) => {
      const u = String(url);
      if (u.includes('/upload/v1beta/files')) {
         calls.push({ url: u, body: null });
         return new Response('{}', { status: 200, headers: { 'x-goog-upload-url': 'https://upload.example/session' } });
      }
      if (u === 'https://upload.example/session') {
         calls.push({ url: u, body: null });
         return new Response(JSON.stringify({ file: { name: 'files/abc', uri: 'https://files.example/abc', state: 'ACTIVE' } }), {
            status: 200
         });
      }
      calls.push({ url: u, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 });
   }) as typeof fetch;
   try {
      const list = paths ?? [`${TOKEN}/intake-${card}-1.${card === 'apps' ? 'mp4' : 'jpg'}`];
      const out = await readIntakeUpload(f.svc as never, USER, TOKEN, card, list, 'deepseek-key-not-used');
      return { ...f, calls, out };
   } finally {
      globalThis.fetch = realFetch;
   }
};

Deno.test('off: either switch off, test mode without them, or the Indonesia track → nothing downloaded, read or written', async () => {
   for (const o of [{ apps: 'off' }, { signup: 'off' }, { apps: 'test' }, { market: 'ID' }] as Opts[]) {
      const r = await run(o);
      assertEquals(r.out, { ok: false, error: 'off' }, JSON.stringify(o));
      assertEquals([r.downloads(), r.calls.length, r.rpcs.length, r.upserts.length], [0, 0, 0, 0]);
   }
});

Deno.test('a path of another card, or too many files, is refused or cut before anything', async () => {
   const f = fakeSvc({});
   assertEquals(await readIntakeUpload(f.svc as never, USER, TOKEN, 'apps', [`${TOKEN}/intake-appsshots-1.jpg`], 'k'), {
      ok: false,
      error: 'bad_path'
   });
   const shots = await run(
      { mime: 'image/jpeg' },
      'appsshots',
      GOOD,
      Array.from({ length: 12 }, (_, i) => `${TOKEN}/intake-appsshots-${i}.jpg`)
   );
   assertEquals(shots.downloads(), 8);
   const parts = (shots.calls[0].body as { contents: Array<{ parts: unknown[] }> }).contents[0].parts;
   assertEquals(parts.filter((p) => (p as { inlineData?: unknown }).inlineData).length, 8);
});

Deno.test('on: Gemini with the dated prompt, the read saved first with no groups, then the team row by the server', async () => {
   const r = await run({});
   assert(r.out.ok);
   assertEquals(r.calls.length, 1);
   assert(r.calls[0].url.includes(':generateContent'));
   const system = (r.calls[0].body as { systemInstruction: { parts: Array<{ text: string }> } }).systemInstruction.parts[0].text;
   assert(system.startsWith('Today is '));
   assert(system.includes('A game is NEVER betting'));
   assertEquals(r.order, ['upsert:pending', 'intake_save_read', 'upsert:read']);
   const saved = r.rpcs[0].args as { p_id: string; p_card: string; p_read: Record<string, unknown> };
   assertEquals([saved.p_id, saved.p_card], [PS_ID, 'apps']);
   assertEquals(r.out.read, saved.p_read as never);
   assertEquals(saved.p_read, {
      path: `${TOKEN}/intake-apps-1.mp4`,
      status: 'read',
      readable: true,
      doc_type: 'apps',
      monthly_php: null,
      period_days: null,
      currency: null,
      warnings: [],
      apps: { quality: 'ok' }
   });
   // Nothing the borrower can see says what was found.
   const seen = JSON.stringify(r.out) + JSON.stringify(saved.p_read);
   for (const word of ['BingoPlus', 'GCash', 'Tala', 'Roblox', 'Mobile Legends', 'betting', 'banks', 'games', 'lending'])
      assert(!seen.includes(word), word);
   const row = r.upserts.at(-1) as { key: string; claim: string; source: string; value: Record<string, unknown>; user_id: string };
   assertEquals([row.user_id, row.key, row.claim, row.source], [USER, 'apps:recording', 'apps', 'system']);
   // The AI swapped a game and a betting app: the code puts them back.
   assertEquals(row.value.betting, ['BingoPlus']);
   assertEquals(row.value.games, ['Mobile Legends', 'Roblox']);
   assertEquals(row.value.lending, ['Tala']);
   assertEquals(row.value.counts, { banks_wallets: 3, lending: 1, betting: 1, games: 2, other: 21 });
   assertEquals([row.value.via, row.value.status, row.value.quality], ['recording', 'read', 'ok']);
});

Deno.test('a recording that is too fast to read: unreadable with its quality, the row says not_it', async () => {
   const r = await run({}, 'apps', { ...GOOD, quality: 'too_fast' });
   assertEquals([(r.out.read as { readable: boolean }).readable, (r.out.read as { status: string }).status], [false, 'unreadable']);
   assertEquals((r.out.read as unknown as { apps: unknown }).apps, { quality: 'too_fast' });
   assertEquals((r.upserts.at(-1) as { value: { status: string } }).value.status, 'not_it');
});

Deno.test('not a video, or bigger than the bucket allows: no AI call, a failed read, the row says failed', async () => {
   for (const o of [{ mime: 'image/png' }, { size: 21 * 1024 * 1024 }] as Opts[]) {
      const r = await run(o);
      assertEquals(r.calls.length, 0, JSON.stringify(o));
      assertEquals((r.out.read as { status: string }).status, 'failed');
      assertEquals((r.upserts.at(-1) as { value: { status: string } }).value.status, 'failed');
   }
});

Deno.test('a recording too big to send inline goes through the Gemini Files API', async () => {
   const r = await run({ size: 15 * 1024 * 1024 });
   assertEquals(r.calls.length, 3);
   assert(r.calls[0].url.includes('/upload/v1beta/files'));
   const parts = (r.calls[2].body as { contents: Array<{ parts: Array<Record<string, unknown>> }> }).contents[0].parts;
   assertEquals(parts[1], { fileData: { mimeType: 'video/mp4', fileUri: 'https://files.example/abc' } });
   assertEquals((r.out.read as { status: string }).status, 'read');
});

Deno.test('the screenshots fallback: the same reader, the row says screenshots with every file', async () => {
   const paths = [1, 2, 3].map((i) => `${TOKEN}/intake-appsshots-${i}.jpg`);
   const r = await run({ mime: 'image/jpeg' }, 'appsshots', GOOD, paths);
   assertEquals((r.rpcs[0].args as { p_card: string }).p_card, 'appsshots');
   const row = r.upserts.at(-1) as { value: Record<string, unknown> };
   assertEquals([row.value.via, row.value.status, row.value.paths], ['screenshots', 'read', paths]);
});

Deno.test('the team’s own betting list is used: a name only on it is betting', async () => {
   const r = await run({ merchants: ['Lucky Sample'] }, 'apps', { ...GOOD, betting: [], games: ['Lucky Sample'] });
   assertEquals((r.upserts.at(-1) as { value: { betting: string[] } }).value.betting, ['Lucky Sample']);
});

// ── Gap fix: a slow read never vanishes ─────────────────────────────────────────────────────────────────────────
Deno.test('the team row is written first as pending: the file, its size and the start time, no groups', async () => {
   const before = Date.now();
   const r = await run({ size: 1234 });
   const first = r.upserts[0] as { key: string; claim: string; source: string; value: Record<string, unknown> };
   assertEquals([first.key, first.claim, first.source], ['apps:recording', 'apps', 'system']);
   const { started_at, ...rest } = first.value as { started_at: string };
   assertEquals(rest, {
      via: 'recording',
      status: 'pending',
      path: `${TOKEN}/intake-apps-1.mp4`,
      paths: [`${TOKEN}/intake-apps-1.mp4`],
      bytes: 1234
   });
   assert(Date.parse(started_at) >= before - 1000 && Date.parse(started_at) <= Date.now() + 1000);
   // The finished read replaced it.
   assertEquals((r.store.get('apps:recording')?.value as { status: string }).status, 'read');
});

Deno.test('the read dies after the pending row (the call never comes back): the pending row stays, nothing else', async () => {
   const f = fakeSvc({});
   const realFetch = globalThis.fetch;
   let called = 0;
   // Gemini never answers (the function is stopped at its time limit while waiting).
   globalThis.fetch = (() => {
      called += 1;
      return new Promise<Response>(() => {});
   }) as typeof fetch;
   try {
      void readIntakeUpload(f.svc as never, USER, TOKEN, 'apps', [`${TOKEN}/intake-apps-1.mp4`], 'k');
      for (let i = 0; i < 50 && !called; i++) await new Promise((ok) => setTimeout(ok, 5));
      assertEquals(called, 1);
      assertEquals(f.order, ['upsert:pending']);
      assertEquals(f.rpcs.length, 0);
      const row = f.store.get('apps:recording') as { value: Record<string, unknown>; source: string };
      assertEquals([row.value.status, row.value.via, row.source], ['pending', 'recording', 'system']);
      assert(typeof row.value.started_at === 'string');
   } finally {
      globalThis.fetch = realFetch;
   }
});

Deno.test('the read errors after the phone left: the pending row becomes failed (never left pending)', async () => {
   const f = fakeSvc({});
   const realFetch = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(new Response('quota', { status: 500 }))) as typeof fetch;
   try {
      const out = await readIntakeUpload(f.svc as never, USER, TOKEN, 'apps', [`${TOKEN}/intake-apps-1.mp4`], 'k');
      assertEquals((out.read as { status: string }).status, 'failed');
      assertEquals(f.order, ['upsert:pending', 'intake_save_read', 'upsert:failed']);
      assertEquals((f.store.get('apps:recording')?.value as { status: string }).status, 'failed');
   } finally {
      globalThis.fetch = realFetch;
   }
});

Deno.test('intake_save_read clears the old rows (an old "in the call" one too), then the finished row is written', async () => {
   const r = await run({ rows: { 'apps:call': { key: 'apps:call', value: { status: 'call', shown_in_call_needed: true } } } });
   assertEquals(r.order, ['upsert:pending', 'intake_save_read', 'upsert:read']);
   assertEquals([...r.store.keys()], ['apps:recording']);
   assertEquals((r.store.get('apps:recording')?.value as { status: string }).status, 'read');
});

Deno.test('the read is done but saving it fails: the pending row is still settled with the finished read', async () => {
   const r = await run({ saveError: true });
   assertEquals(r.order, ['upsert:pending', 'intake_save_read', 'upsert:read']);
   assertEquals((r.store.get('apps:recording')?.value as { status: string }).status, 'read');
});

Deno.test('no file stored: no pending row, the failed row as before', async () => {
   const f = fakeSvc({});
   (f.svc.storage as unknown as { from: () => unknown }).from = () => ({
      download: async () => ({ data: null, error: { message: 'gone' } })
   });
   await readIntakeUpload(f.svc as never, USER, TOKEN, 'apps', [`${TOKEN}/intake-apps-1.mp4`], 'k');
   assertEquals(f.order, ['intake_save_read', 'upsert:failed']);
});
