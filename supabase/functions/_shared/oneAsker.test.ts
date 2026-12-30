// deno test --no-check -A supabase/functions/_shared/oneAsker.test.ts
// One asker for a paper: what a real read of a payslip or a history leaves as questions, with and without the ONE list. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't' })) Deno.env.set(k, v);
const { analyseIncomeDocument } = await import('./incomeDocs.ts');

// deno-lint-ignore no-explicit-any
type Any = any;
const U = '00000000-0000-4000-8000-000000000001';
const D1 = '00000000-0000-4000-8000-0000000000d1';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const fake = (tables: Record<string, Any[]>, needed: Any, file: Uint8Array) => {
   const from = (table: string) => {
      const tests: Array<(r: Any) => boolean> = [];
      let patch: Any = null;
      let one = false;
      const run = () => {
         const hit = (tables[table] ??= []).filter((r) => tests.every((t) => t(r)));
         if (patch) for (const r of hit) Object.assign(r, patch);
         return one ? (hit[0] ? { ...hit[0] } : null) : hit.map((r) => ({ ...r }));
      };
      const known: Any = {
         update: (p: Any) => (patch = p),
         eq: (k: string, v: unknown) => tests.push((r) => r[k] === v),
         neq: (k: string, v: unknown) => tests.push((r) => r[k] !== v),
         in: (k: string, v: unknown[]) => tests.push((r) => v.includes(r[k])),
         is: (k: string, v: unknown) => tests.push((r) => (r[k] ?? null) === v),
         gte: (k: string, v: string) => tests.push((r) => r[k] == null || r[k] >= v),
         contains: (k: string, v: string[]) => tests.push((r) => Array.isArray(v) && v.every((x) => (r[k] ?? []).includes(x))),
         maybeSingle: () => (one = true)
      };
      const b: Any = new Proxy({}, {
         get: (_t, p: string) => (p === 'then' ? (ok: Any, bad: Any) => Promise.resolve().then(() => ({ data: run(), error: null, count: 0 })).then(ok, bad) : (...a: Any[]) => (known[p]?.(...a), b))
      });
      return b;
   };
   return {
      from,
      rpc: (fn: string) => Promise.resolve({ data: fn === 'still_needed_for' ? needed : null, error: null }),
      auth: { admin: { getUserById: () => Promise.resolve({ data: { user: null } }) } },
      storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob([new Uint8Array(file)]), error: null }), upload: () => Promise.resolve({ error: null }), createSignedUrl: () => Promise.resolve({ data: null, error: null }) }) }
   } as Any;
};

const base = { readable: true, unreadable_reason: null, holder_name: 'Ana Cruz', currency: 'PHP', opening_balance: null, closing_balance: null, fields: [], visual_anomalies: [], id_numbers: [], slips: [] };
const slip = { period_start: day(17), period_end: day(3), gross_pay: 9000, net_pay: 8000, employer: 'Sample Trading', frequency: 'semi_monthly', total_deductions: 1000, deduction_sections: [], one_time_pay: [] };
const PAYSLIP = { ...base, doc_type: 'payslip', institution: 'Sample Trading', period_start: slip.period_start, period_end: slip.period_end, payslip: slip, payslips: [slip], transactions: [] };
const HISTORY = { ...base, doc_type: 'gcash_history', institution: 'GCash', period_start: day(33), period_end: day(1), payslip: null, transactions: [30, 16, 2].map((n) => ({ date: day(n), description: 'Received from Ana', amount: 5000 + n, balance: null, page: 1, source_text: `${n}` })) };
const AI_ASKS = [
   { team: 'Ask for a payslip', en: 'Can you send a payslip showing your name?', local: 'Pwede mo bang i-send ang payslip mo?', kind: 'file' },
   { team: 'Who is Ana', en: 'Who is Ana to you?', local: null, kind: 'text' }
];
/** Reads one send. `list` = the rows of the ONE list, null = this person has none. */
const read = async (paper: Any, list: Array<string | { id: string; label: string }> | null, before: Any[] = [], file = PNG) => {
   const doc: Any = { id: D1, user_id: U, status: 'pending', note: null, decision: null, requested_amount: 60, requested_repay: 66, created_at: new Date().toISOString(), files: [{ path: `${U}/a.png`, name: 'a.png', mime: 'image/png' }] };
   const tables = {
      users: [{ id: U, username: 'ana', display_name: 'Ana Cruz', market: 'PH', loan_access_status: 'approved', account_status: 'active' }],
      telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }, { key: 'payslip_month', value: 'on' }],
      income_documents: [doc, ...before.map((b, i) => ({ id: `old-${i}`, user_id: U, status: 'done', doc_type: 'other', extracted: null, decision: null, created_at: new Date(Date.now() - 86_400_000).toISOString(), ...b }))]
   };
   const posts: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((u: Any, i: Any) => {
      const url = String(typeof u === 'string' ? u : u.url ?? u);
      const body = String(i?.body ?? '');
      if (url.includes('deepseek')) {
         const out = body.includes('You read proof-of-income documents')
            ? paper
            : body.includes('Rewrite each team question')
              ? { questions: AI_ASKS }
              : { verdict: 'maybe', note: 'Money comes in.', ask: ['Ask for a payslip', 'Who is Ana'], questions: [], repay_chance: 60, reasons: [], mismatches: [] };
         return Promise.resolve(Response.json({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }] }));
      }
      if (url.includes('api.telegram') && typeof i?.body === 'string') posts.push(i.body);
      return Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}'));
   }) as Any;
   try {
      await analyseIncomeDocument(fake(tables, list && { papers: list.map((x) => ({ ...(typeof x === 'string' ? { id: x, label: x } : x), done: false, state: 'missing', have: [], missing: [], asked: 0 })), asks: [] }, file), D1, 'key');
      await new Promise((r) => setTimeout(r, 50));
   } finally {
      globalThis.fetch = real;
   }
   assertEquals(doc.status, 'done', doc.error);
   const wanted = (doc.checks ?? []).find((c: Any) => c.key === 'paper_wanted')?.notes ?? null;
   return { doc, ids: ((doc.questions ?? []) as Any[]).map((q) => q.id), wanted, posts: posts.join('\n') };
};
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });
const ROWS = ['papers_history', 'papers_payslips', 'papers_pay_lands'];

t('half a month of payslips: the row asks for the other half and the history; the sentence is kept for the links', async () => {
   const on = await read(PAYSLIP, ROWS);
   assertEquals(on.ids, ['p1', 'p2', 'q2']);
   assert(/^We have your payslip for .* We still need the one for /.test(on.doc.metrics.pay_month.ask), on.doc.metrics.pay_month.ask);
   // Nobody has a list for them: asked here, as before.
   const off = await read(PAYSLIP, null);
   assertEquals([off.ids, off.doc.metrics.pay_month.ask ?? null], [['p0', 'p1', 'p2', 'p3', 'q2'], null]);
});

t('the AI’s ask for a paper: the team reads it, on the send and in the post, and no flag is added', async () => {
   for (const paper of [PAYSLIP, HISTORY]) {
      const r = await read(paper, ROWS);
      assert(!r.ids.includes('q1') && r.ids.includes('q2'));
      assertEquals(r.wanted, [AI_ASKS[0].en]);
      assert(r.posts.includes(AI_ASKS[0].en));
      assert(!JSON.stringify(r.doc.flags ?? []).includes('paper_wanted'));
   }
});

t('a history with no pay paper: the payslips’ row asks, or p4 when there is no list', async () => {
   assertEquals((await read(HISTORY, ROWS)).ids.includes('p4'), false);
   assertEquals((await read(HISTORY, null)).ids.includes('p4'), true);
});

const months = (n: number) => ({ ...HISTORY, doc_type: 'freelance_earnings', institution: 'Deel', period_start: day(n), period_end: day(1), transactions: [n - 1, 2].map((d) => ({ date: day(d), description: 'Payment', amount: 9000, balance: null, page: 1, source_text: `${d}` })) });
t('an earnings screen of half a month: the row asks for the rest, or p6 where no row does; the AI’s wish is for the team', async () => {
   const PAY = { id: 'papers_payslips', label: 'Payslips for the whole month' };
   const on = await read(months(12), [PAY]);
   assertEquals([on.ids, on.wanted], [['q2'], [AI_ASKS[0].en]]);
   // Somebody who sells: their row is done with one screen. And nobody has a list for them.
   for (const list of [[{ id: 'papers_payslips', label: 'Proof of what you earn' }], null]) assertEquals((await read(months(12), list)).ids, ['p6', 'q2']);
});

const STAMP = new Uint8Array([...PNG, ...new TextEncoder().encode('trainedAlgorithmicMedia Google Generative AI SynthId')]);
t('an AI stamp: the original is asked for; "I do not have it" about the same kind of paper is not asked again for a month', async () => {
   const first = await read(PAYSLIP, ROWS, [], STAMP);
   assert(first.doc.flags.some((f: Any) => f.code === 'ai_label'), JSON.stringify(first.doc.flags));
   assert(first.ids.includes('p8'), String(first.ids));
   const said = (more: Any = {}) => [{ extracted: { doc_type: 'payslip' }, questions: [{ id: 'p8' }], answers: [{ id: 'p8', a: 'I do not have the original, it was sent to me like this' }], ...more }];
   const again = await read(PAYSLIP, ROWS, said(), STAMP);
   assertEquals([again.ids.includes('p8'), again.doc.risk], [false, 'red']);
   for (const other of [{ extracted: { doc_type: 'bank_statement' } }, { answers: [] }, { created_at: new Date(Date.now() - 31 * 86_400_000).toISOString() }])
      assert((await read(PAYSLIP, ROWS, said(other), STAMP)).ids.includes('p8'), JSON.stringify(other));
});

t('the two payslip questions: not again after an answer or a skip on another send, still there when left open', async () => {
   const asked = (a: Any[]) => [{ questions: [{ id: 'p1' }, { id: 'p2' }], answers: a }];
   assertEquals((await read(PAYSLIP, ROWS, asked([{ id: 'p1', a: 'No' }, { id: 'p2', a: '[Not the borrower’s words: they skipped this question.]' }]))).ids, ['q2']);
   assertEquals((await read(PAYSLIP, ROWS, asked([{ id: 'p1', a: 'No' }]))).ids, ['p2', 'q2']);
   assertEquals((await read(PAYSLIP, ROWS, asked([]))).ids, ['p1', 'p2', 'q2']);
   // More than 30 days ago: asked again.
   const old = { ...asked([{ id: 'p1', a: 'No' }, { id: 'p2', a: 'x' }])[0], created_at: new Date(Date.now() - 31 * 86_400_000).toISOString() };
   assertEquals((await read(PAYSLIP, ROWS, [old])).ids, ['p1', 'p2', 'q2']);
});
