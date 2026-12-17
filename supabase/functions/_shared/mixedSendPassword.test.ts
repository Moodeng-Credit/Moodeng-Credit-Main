// deno test --no-check -A supabase/functions/_shared/mixedSendPassword.test.ts
// A locked PDF sent NEXT TO files we could read (2026-12-15): the read used to skip it and nobody was asked. Now the
// send waits for the password like a fully locked one, and once it opens every file is read together. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { makeStatementPdf } from './statementPdf.test-helper.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't', SENDPULSE_API_KEY: 'sp' })) Deno.env.set(k, v);
const { analyseIncomeDocument } = await import('./incomeDocs.ts');
const { incomeDocPasswordDeps, tryIncomeDocPassword } = await import('./incomeDocPassword.ts');
const { tryChatPassword } = await import('./lockedPdfChat.ts');

const PW = 'Zq7canary1990';
const U = '00000000-0000-4000-8000-000000000001';
const D1 = '00000000-0000-4000-8000-0000000000d1';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const LOCKED = makeStatementPdf(['Union Test Bank', 'Payroll 20,000.00'], PW);
// deno-lint-ignore no-explicit-any
type Any = any;
const opts = { sanitizeOps: false, sanitizeResources: false };
const wait = () => new Promise((r) => setTimeout(r, 300));

/** In memory, with real filters; anything else on the query is ignored. */
const fake = (tables: Record<string, Any[]>, files: Record<string, Uint8Array>) => {
   const log: string[] = [];
   const from = (table: string) => {
      const tests: Array<(r: Any) => boolean> = [];
      let patch: Any = null;
      let ins: Any = null;
      let one = false;
      const rows = () => (tables[table] ??= []);
      const run = () => {
         if (ins) {
            const there = table === 'locked_pdfs' && rows().some((r) => r.bucket === ins.bucket && r.path === ins.path);
            const made = { id: crypto.randomUUID(), status: 'pending', asked_at: null, opened_at: null, tries: 0, found_at: new Date().toISOString(), created_at: new Date().toISOString(), ...ins };
            if (!there) rows().push(made);
            log.push(`${table} ${JSON.stringify(ins)}`);
            return one ? made : [made];
         }
         const hit = rows().filter((r) => tests.every((t) => t(r)));
         if (patch) {
            log.push(`${table} ${JSON.stringify(patch)}`);
            for (const r of hit) Object.assign(r, patch);
         }
         return one ? (hit[0] ? { ...hit[0] } : null) : hit.map((r) => ({ ...r }));
      };
      const known: Any = {
         update: (p: Any) => (patch = p),
         upsert: (r: Any) => (ins = r),
         insert: (r: Any) => (ins = r),
         eq: (k: string, v: unknown) => tests.push((r) => r[k] === v),
         neq: (k: string, v: unknown) => tests.push((r) => r[k] !== v),
         in: (k: string, v: unknown[]) => tests.push((r) => v.includes(r[k])),
         is: (k: string, v: unknown) => tests.push((r) => (r[k] ?? null) === v),
         lt: (k: string, v: number) => tests.push((r) => r[k] < v),
         contains: (k: string, v: string[]) => tests.push((r) => v.every((x) => (r[k] ?? []).includes(x))),
         maybeSingle: () => (one = true),
         single: () => (one = true)
      };
      const b: Any = new Proxy({}, {
         get: (_t, prop: string) =>
            prop === 'then'
               ? (ok: Any, bad: Any) => Promise.resolve().then(() => ({ data: run(), error: null, count: 0 })).then(ok, bad)
               : (...args: Any[]) => (known[prop]?.(...args), b)
      });
      return b;
   };
   return {
      log,
      svc: {
         from,
         rpc: () => Promise.resolve({ data: null, error: null }),
         auth: { admin: { getUserById: () => Promise.resolve({ data: { user: null } }) } },
         storage: {
            from: () => ({
               download: (p: string) => Promise.resolve(files[p] ? { data: new Blob([new Uint8Array(files[p])]), error: null } : { data: null, error: { message: 'none' } }),
               upload: (p: string, bytes: Uint8Array) => ((files[p] = bytes), Promise.resolve({ error: null })),
               createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://example.test/x' }, error: null })
            })
         }
      } as Any
   };
};

const HISTORY = {
   readable: true, unreadable_reason: null, doc_type: 'gcash_history', holder_name: 'Ana Cruz', institution: 'GCash', currency: 'PHP',
   period_start: '2026-11-01', period_end: '2026-12-14', opening_balance: null, closing_balance: null, payslip: null, slips: [], fields: [],
   transactions: [
      { date: '2026-11-05', description: 'Received from Employer', amount: 9000, balance: null, page: 1, source_text: 'Nov 5 +9,000.00' },
      { date: '2026-12-05', description: 'Received from Employer', amount: 9000, balance: null, page: 1, source_text: 'Dec 5 +9,000.00' }
   ],
   visual_anomalies: [], id_numbers: []
};
const OPINION = { verdict: 'maybe', note: 'Money comes in.', ask: [], repay_chance: 70, reasons: [], mismatches: [] };

/** Everything that leaves the machine, recorded. */
const withFetch = async (fn: () => Promise<void>) => {
   const sent: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((u: Any, i: Any) => {
      const url = String(typeof u === 'string' ? u : u.url ?? u);
      sent.push(`${url} ${i?.body ?? ''}`);
      if (url.includes('deepseek')) {
         const reader = String(i.body).includes('You read proof-of-income documents');
         return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reader ? HISTORY : { ...OPINION, questions: [] }) }, finish_reason: 'stop' }] })));
      }
      return Promise.resolve(new Response('{"success":true,"ok":true,"data":{"access_token":"x"},"result":{"message_id":1}}'));
   }) as Any;
   try {
      await fn();
      await wait();
   } finally {
      globalThis.fetch = real;
   }
   return sent;
};
const person = { id: U, username: 'ana', display_name: 'Ana Cruz', messenger_psid: 'psid', preferred_locale: 'en', market: 'PH', loan_access_status: 'approved', account_status: 'active' };
const doc = (files: string[]) => ({
   id: D1, user_id: U, status: 'pending', note: null, decision: null, password_tries: 0, requested_amount: 60, requested_repay: 66, created_at: new Date().toISOString(),
   files: files.map((p) => ({ path: `${U}/${p}`, name: p, mime: /pdf$/.test(p) ? 'application/pdf' : 'image/png' }))
});
const setup = (names: string[], who: Any = person) => {
   const tables: Record<string, Any[]> = { users: [who], telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }], income_documents: [doc(names)] };
   return { tables, ...fake(tables, { [`${U}/bank.pdf`]: LOCKED, [`${U}/a.png`]: PNG }) };
};
const reads = (sent: string[]) => sent.filter((s) => s.includes('You read proof-of-income documents')).length;
const toBorrower = (sent: string[]) => sent.filter((s) => /sendpulse/i.test(s) && /locked with a password/.test(s)).length;

Deno.test({
   name: 'mixed send: nothing is scored yet, the borrower is asked for the password, the team sees why',
   ...opts,
   fn: async () => {
      const { svc, tables } = setup(['bank.pdf', 'a.png']);
      const sent = await withFetch(async () => void (await analyseIncomeDocument(svc, D1, 'key')));
      const d = tables.income_documents[0];
      assertEquals([d.verdict, d.resend_reason, d.score ?? null, d.decision], ['resend', 'password_protected', null, null]);
      assertEquals([reads(sent), toBorrower(sent)], [0, 1]);
      assert(sent.some((s) => /telegram/.test(s) && /the other files are read once it is opened/.test(s)));
   }
});

Deno.test({
   name: 'no locked file: read as before; a turned-down person is never messaged',
   ...opts,
   fn: async () => {
      const plain = setup(['a.png']);
      const sent = await withFetch(async () => void (await analyseIncomeDocument(plain.svc, D1, 'key')));
      assertEquals([plain.tables.income_documents[0].status, reads(sent) > 0, toBorrower(sent)], ['done', true, 0]);
      const no = setup(['bank.pdf', 'a.png'], { ...person, loan_access_status: 'rejected' });
      assertEquals(toBorrower(await withFetch(async () => void (await analyseIncomeDocument(no.svc, D1, 'key')))), 0);
   }
});

for (const how of ['website', 'chat'] as const) {
   Deno.test({
      name: `password by ${how}: every file is read together, in the same document, and the password goes nowhere`,
      ...opts,
      fn: async () => {
         Deno.env.set('DEEPSEEK_API_KEY', 'key');
         const { svc, tables, log } = setup(['bank.pdf', 'a.png']);
         await withFetch(async () => void (await analyseIncomeDocument(svc, D1, 'key')));
         const sent = await withFetch(async () => {
            if (how === 'website') {
               const deps = incomeDocPasswordDeps(svc, 'key');
               assertEquals(await tryIncomeDocPassword(deps, U, { doc_id: D1, password: 'wrong1234' }), { ok: true, opened: false, left: 4 });
               assertEquals(await tryIncomeDocPassword(deps, U, { doc_id: D1, password: PW }), { ok: true, opened: true });
            } else assertEquals((await tryChatPassword(svc, U, PW, { reread: () => Promise.resolve() })).done, 'opened');
            await new Promise((r) => setTimeout(r, 1500));
         });
         Deno.env.delete('DEEPSEEK_API_KEY');
         assertEquals(tables.income_documents.length, 1);
         assertEquals(tables.income_documents[0].status, 'done');
         const read = sent.filter((s) => s.includes('You read proof-of-income documents')).join();
         assert(read.includes('Payroll 20,000.00') && read.includes('image'), 'the PDF and the picture');
         assert(![...sent, ...log].join('\n').includes(PW));
      }
   });
}
