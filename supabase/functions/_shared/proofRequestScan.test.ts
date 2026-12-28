// deno test --no-check -A supabase/functions/_shared/proofRequestScan.test.ts
// After-call proof links (proofRequests.pingProofRequest): Gemini reads what they sent; with document_scans on, the
// files of each asked item also get one background DeepSeek read whose only use is the copy (origin proof_request).
// Off: no DeepSeek call, no copy, the Gemini read and the team post exactly as before. Fake database, fake AIs.
// Made-up people and files only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { DOCUMENT_SCANS_KEY, GEMINI_COPY_FEATURE } from './documentScans.ts';
import { type Extracted, SCAN_NOTE } from './incomeDocs.ts';
import { copyProofFiles, pingProofRequest } from './proofRequests.ts';
import { setMainAi } from './mainAi.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

type Call = { table: string; op: string; cols?: string; payload?: unknown; filters: unknown[][]; single?: boolean };

const REQ = '00000000-0000-0000-0000-0000000000b1';
const USER = '00000000-0000-0000-0000-0000000000a2';
const JPG = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, n, n]);

const fakeSvc = (answer: (c: Call) => unknown, rpc: (fn: string) => Promise<{ data: unknown; error: unknown }>) => {
   const calls: Call[] = [];
   const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const from = (table: string) => {
      const c: Call = { table, op: 'select', filters: [] };
      calls.push(c);
      // deno-lint-ignore no-explicit-any
      const b: any = new Proxy(
         {},
         {
            get(_t, prop: string) {
               if (prop === 'then') {
                  const data = answer(c);
                  return (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
                     Promise.resolve({ data, error: null }).then(ok, bad);
               }
               if (prop === 'select') return (cols?: string) => (c.op === 'select' ? (c.cols = cols) : null, b);
               if (['update', 'insert', 'upsert', 'delete'].includes(prop))
                  return (payload?: unknown) => ((c.op = prop), (c.payload = payload), b);
               if (prop === 'maybeSingle' || prop === 'single') return () => ((c.single = true), b);
               return (...args: unknown[]) => (c.filters.push([prop, ...args]), b);
            }
         }
      );
      return b;
   };
   const files: Record<string, Uint8Array<ArrayBuffer>> = {
      [`${USER}/bank-1.jpg`]: JPG(1),
      [`${USER}/bank-2.jpg`]: JPG(2),
      [`${USER}/slip.jpg`]: JPG(3)
   };
   const svc = {
      from,
      rpc: (fn: string, args: Record<string, unknown>) => {
         rpcs.push({ fn, args });
         return rpc(fn);
      },
      storage: { from: () => ({ download: (path: string) => Promise.resolve({ data: new Blob([files[path]]), error: null }) }) }
   };
   return { svc, calls, rpcs };
};

const ROW = {
   id: REQ,
   user_id: USER,
   items: [
      { id: 'cf_bank', kind: 'proof', label: 'Bank or GCash history, last 2 months' },
      { id: 'cf_payslips', kind: 'proof', label: 'Your last payslips' },
      { id: 'cfq_1', kind: 'question', label: 'Who else in your house works?' }
   ],
   answers: { cfq_1: { text: 'My sister, she sells food.' } },
   files: [
      { item: 'cf_bank', path: `${USER}/bank-1.jpg`, name: 'bank-1.jpg', mime: 'image/jpeg', size: 7 },
      { item: 'cf_bank', path: `${USER}/bank-2.jpg`, name: 'bank-2.jpg', mime: 'image/jpeg', size: 7 },
      { item: 'cf_payslips', path: `${USER}/slip.jpg`, name: 'slip.jpg', mime: 'image/jpeg', size: 7 }
   ],
   submit_count: 1,
   created_by: 'Emma'
};
const READ = { lines: ['Statement: salary ₱8,900 on the 15th and 30th', 'Payslip: net ₱17,850 for November'], worry: 'none' };
const DOC = {
   readable: true,
   doc_type: 'gcash_history',
   holder_name: 'Lito Ramos',
   currency: 'PHP',
   transactions: [{ date: '2026-11-15', description: 'Salary', amount: 8900, balance: null, page: 1, source_text: 'Salary 8,900' }],
   fields: [],
   visual_anomalies: [],
   id_numbers: [{ type: 'sss', value: '34-0000000-1' }]
};

const run = async (scans: 'on' | 'off', opts: { deepseekFails?: boolean; saveFails?: boolean } = {}) => {
   const gemini: string[] = [];
   /** The betting check's own reads (proofBets.ts), one photo each. */
   const betting: string[] = [];
   const deepseek: Array<{ system: string; files: number }> = [];
   const other: string[] = [];
   const answer = (c: Call): unknown => {
      // What was saved is what the next look reads: the betting check waits for the AI's own read.
      if (c.table === 'proof_requests' && c.op === 'select') return calls.reduce((r, x) => (x.table === c.table && x.op === 'update' ? { ...r, ...(x.payload as object) } : r), ROW);
      if (c.table === 'users')
         return c.single ? { username: 'lito_r', display_name: 'Lito R', profession: 'Cook', monthly_income: '18000' } : [];
      if (c.table === 'kyc_identities') return c.single ? { full_name: 'Lito Ramos' } : [];
      // The copy is there at once, so the betting check does not wait for it.
      if (c.table === 'document_scans') return [{ doc_type: 'gcash_history', paths: ROW.files.map((f) => f.path), rows: [] }];
      if (c.table === 'telegram_bot_settings' && c.filters.some((f) => f[0] === 'in'))
         return [
            { key: 'kyc_alert_chat_id', value: '-100' },
            { key: DOCUMENT_SCANS_KEY, value: scans }
         ];
      return c.single ? null : [];
   };
   const { svc, calls, rpcs } = fakeSvc(answer, (fn) =>
      fn === 'gemini_api_key'
         ? Promise.resolve({ data: 'gk', error: null })
         : fn === 'document_scan_save' && opts.saveFails
           ? Promise.reject(new Error('db down'))
           : Promise.resolve({ data: null, error: null })
   );
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string, init: RequestInit) => {
      const u = String(url);
      if (u.includes('generativelanguage')) {
         (String(init.body).includes('screenshot(s) of their history') ? betting : gemini).push(String(init.body));
         return Promise.resolve(
            new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(READ) }] } }] }), { status: 200 })
         );
      }
      if (u.includes('deepseek')) {
         const body = JSON.parse(String(init.body));
         deepseek.push({
            system: body.messages[0].content,
            files: body.messages[1].content.filter((p: { type: string }) => p.type === 'image_url').length
         });
         if (opts.deepseekFails) return Promise.resolve(new Response('down', { status: 500 }));
         return Promise.resolve(
            new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(DOC) }, finish_reason: 'stop' }] }), {
               status: 200
            })
         );
      }
      other.push(`${u} ${String(init?.body ?? '')}`);
      return Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}', { status: 200 }));
   }) as typeof fetch;
   try {
      return await withEnv({ DEEPSEEK_API_KEY: 'ds-test', TELEGRAM_API_TOKEN: 'tg-test' }, async () => {
         const result = await pingProofRequest(svc as never, REQ);
         await new Promise((r) => setTimeout(r, 80));
         return { result, gemini, betting, deepseek, other, calls, rpcs };
      });
   } finally {
      globalThis.fetch = real;
   }
};

/** Set env vars for one run, then put back whatever was there (a later test file must not reach a real API). */
const withEnv = async <T>(vars: Record<string, string | null>, fn: () => Promise<T>): Promise<T> => {
   const before = Object.fromEntries(Object.keys(vars).map((k) => [k, Deno.env.get(k)]));
   for (const [k, v] of Object.entries(vars)) v === null ? Deno.env.delete(k) : Deno.env.set(k, v);
   try {
      return await fn();
   } finally {
      for (const [k, v] of Object.entries(before)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
   }
};

const saves = (rpcs: Array<{ fn: string; args: Record<string, unknown> }>) => rpcs.filter((r) => r.fn === 'document_scan_save');
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({
   name: 'proof link, setting off: no DeepSeek read, no copy; the Gemini read and the team post as before',
   ...opts,
   fn: async () => {
      const off = await run('off');
      assertEquals(off.result, { ok: true });
      assertEquals(off.deepseek, []);
      assertEquals(saves(off.rpcs), []);
      // Two requests: the numbers copied for our own sums (proofChecks.ts), then the read itself.
      assertEquals(off.gemini.length, 2);
      assert(off.gemini[0].includes('You copy numbers from documents'));
      assert(off.gemini[1].includes('You check documents a new borrower sent'));
      // Every photo is read for betting on its own: two of the history, one of the payslip.
      assertEquals(off.betting.length, 3);
      // The read was saved for the team.
      const saved = off.calls.find((c) => c.table === 'proof_requests' && c.op === 'update');
      assertEquals((saved?.payload as { ai_read: { lines: string[] } }).ai_read.lines, READ.lines);
      // The team chat comes from the one settings query (with document_scans folded in); the betting check has its own.
      // Both posts reach it, and "Betting not checked": not one line came back for the history, and that is no check.
      assertEquals(off.calls.filter((c) => c.table === 'telegram_bot_settings' && c.filters.some((f) => f[0] === 'in')).length, 2);
      const posts = off.other.filter((o) => o.includes('sendMessage') && o.includes('"chat_id":"-100"'));
      assertEquals([posts.length, posts.filter((o) => o.includes('Betting not checked')).length], [3, 1]);
   }
});

Deno.test({
   name: 'proof link, setting on: one copy read per asked item, saved as proof_request; Gemini and the team post unchanged',
   ...opts,
   fn: async () => {
      const off = await run('off');
      const on = await run('on');
      assertEquals(on.result, off.result);
      // Gemini got exactly the same request, and the team got the same posts.
      assertEquals(on.gemini, off.gemini);
      assertEquals(on.other, off.other);
      // The same writes, plus "where your pay arrives" worked out again after each history / payslip copy (2026-12-15,
      // documentScans.ts landingAfterScan) and which account they spend from (spendingAccount.ts): only with the setting on.
      assertEquals(
         on.calls
            .filter((c) => c.op !== 'select' && c.table !== 'pay_landings' && c.table !== 'spending_seen')
            .map((c) => [c.table, c.op, JSON.stringify({ ...(c.payload as object), ai_read: undefined, ...('bet_find' in (c.payload as object) ? { bet_find: 'x' } : {}) })]),
         off.calls
            .filter((c) => c.op !== 'select')
            .map((c) => [c.table, c.op, JSON.stringify({ ...(c.payload as object), ai_read: undefined, ...('bet_find' in (c.payload as object) ? { bet_find: 'x' } : {}) })])
      );
      assert(on.calls.some((c) => c.table === 'pay_landings' && c.op !== 'select'));
      assertEquals(
         on.calls.filter((c) => c.table === 'telegram_bot_settings').length,
         off.calls.filter((c) => c.table === 'telegram_bot_settings').length,
         'no extra settings query'
      );
      // Two items with files: two DeepSeek reads (2 files, then 1), each with SCAN_NOTE.
      assertEquals(on.deepseek.map((d) => d.files).sort(), [1, 2]);
      for (const d of on.deepseek) assert(d.system.endsWith(SCAN_NOTE));
      const s = saves(on.rpcs);
      assertEquals(s.length, 2);
      for (const { args } of s) {
         assertEquals(args.p_origin, 'proof_request');
         assertEquals(args.p_user_id, USER);
         assertEquals(args.p_pre_screening_id, null);
         assertEquals(args.p_slot, REQ);
         assertEquals((args.p_extracted as Extracted).id_numbers, []);
      }
      assertEquals(s.map((x) => (x.args.p_paths as string[]).join(',')).sort(), [
         `${USER}/bank-1.jpg,${USER}/bank-2.jpg`,
         `${USER}/slip.jpg`
      ]);
      assertEquals(s.map((x) => (x.args.p_file_hashes as string[]).length).sort(), [1, 2]);
   }
});

Deno.test({
   name: 'proof link, setting on: a failing copy read or save never changes the team read',
   ...opts,
   fn: async () => {
      const off = await run('off');
      for (const o of [{ deepseekFails: true }, { saveFails: true }]) {
         const on = await run('on', o);
         assertEquals(on.result, off.result);
         assertEquals(on.gemini, off.gemini);
         assertEquals(on.other, off.other);
         if (o.deepseekFails) assertEquals(saves(on.rpcs), []);
      }
   }
});

Deno.test('copyProofFiles: the copy read carries its own usage label; no key = no read', async () => {
   const seen: Array<{ files: number; feature: string; scan: boolean }> = [];
   const read = ((_k: string, files: unknown[], o: { feature: string; scan: boolean }) => {
      seen.push({ files: files.length, feature: o.feature, scan: o.scan });
      return Promise.resolve({ read: {} as never, doc: null });
   }) as never;
   const svc = { from: () => ({}), rpc: () => Promise.resolve({ data: null, error: null }) };
   const f = (item: string, n: number) => ({
      item,
      path: `${USER}/${item}-${n}.jpg`,
      name: `${n}.jpg`,
      mime: 'image/jpeg',
      bytes: JPG(n) as Uint8Array<ArrayBuffer>
   });
   await withEnv({ DEEPSEEK_API_KEY: 'ds-test' }, () =>
      Promise.all(copyProofFiles(svc as never, { id: REQ, user_id: USER }, [f('a', 1), f('b', 2), f('a', 3)], false, read))
   );
   assertEquals(
      seen.sort((x, y) => x.files - y.files),
      [
         { files: 1, feature: GEMINI_COPY_FEATURE, scan: true },
         { files: 2, feature: GEMINI_COPY_FEATURE, scan: true }
      ]
   );
   await withEnv({ DEEPSEEK_API_KEY: null }, () =>
      Promise.resolve(assertEquals(copyProofFiles(svc as never, { id: REQ, user_id: USER }, [f('a', 1)], false, read), [null]))
   );
});
