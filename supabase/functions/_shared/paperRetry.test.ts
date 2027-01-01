// deno test --no-check -A supabase/functions/_shared/paperRetry.test.ts
// Papers our AI could not read wait and are read again by themselves. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { isOutage, MAX_READ_TRIES, settledError, waitAfter, waitingError } from './paperWait.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';
import { unreadPapers } from './unreadPapers.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't', SENDPULSE_API_KEY: 'sp' })) Deno.env.set(k, v);
const { analyseIncomeDocument } = await import('./incomeDocs.ts');
const { awake, lateRead, retryPapers, sortPapers } = await import('./paperRetry.ts');
const { setLineStore } = await import('./claudeLine.ts');

const U = '00000000-0000-4000-8000-000000000001';
const D1 = '00000000-0000-4000-8000-0000000000d1';
const D2 = '00000000-0000-4000-8000-0000000000d2';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const LOCKED = makeStatementPdf(['Union Test Bank', 'Payroll 20,000.00'], 'Zq7canary1990');
const OPEN = makeStatementPdf(['Union Test Bank', 'Payroll 20,000.00']);
const MIN = 60_000;
/** Noon in Manila, some day soon: later than anything made in the test. */
const noon = () => (Math.ceil(Date.now() / 86_400_000) + 1) * 86_400_000 + 4 * 3_600_000;
// deno-lint-ignore no-explicit-any
type Any = any;

const fake = (tables: Record<string, Any[]>, files: Record<string, Uint8Array>, geminiKey: string | null = null) => {
   const from = (table: string) => {
      const tests: Array<(r: Any) => boolean> = [];
      let patch: Any = null;
      let one = false;
      let sort: string | null = null;
      const run = () => {
         const hit = (tables[table] ??= []).filter((r) => tests.every((t) => t(r)));
         if (sort) hit.sort((a, b) => (a[sort!] < b[sort!] ? -1 : 1));
         if (patch) for (const r of hit) Object.assign(r, patch);
         return one ? (hit[0] ? { ...hit[0] } : null) : hit.map((r) => ({ ...r }));
      };
      const known: Any = {
         update: (p: Any) => (patch = p),
         eq: (k: string, v: unknown) => tests.push((r) => r[k] === v),
         neq: (k: string, v: unknown) => tests.push((r) => r[k] !== v),
         in: (k: string, v: unknown[]) => tests.push((r) => v.includes(r[k])),
         is: (k: string, v: unknown) => tests.push((r) => (r[k] ?? null) === v),
         lte: (k: string, v: string) => tests.push((r) => r[k] != null && r[k] <= v),
         contains: (k: string, v: string[]) => tests.push((r) => v.every((x) => (r[k] ?? []).includes(x))),
         order: (k: string) => (sort = k),
         maybeSingle: () => (one = true)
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
      from,
      rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? geminiKey : null, error: null }),
      auth: { admin: { getUserById: () => Promise.resolve({ data: { user: null } }) } },
      storage: {
         from: () => ({
            download: (p: string) => Promise.resolve(files[p] ? { data: new Blob([new Uint8Array(files[p])]), error: null } : { data: null, error: { message: 'none' } }),
            upload: () => Promise.resolve({ error: null }),
            createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://example.test/x' }, error: null })
         })
      }
   } as Any;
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
type Ai = 'up' | 'no credit' | 'garbage';
/** What went to the team (Telegram) and to the AI while `fn` ran. */
const withAi = async (ai: Ai, fn: () => Promise<unknown>, history: Any = HISTORY) => {
   const posts: string[] = [];
   const told: string[] = [];
   const reads: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((u: Any, i: Any) => {
      const url = String(typeof u === 'string' ? u : u.url ?? u);
      if (url.includes('generativelanguage')) {
         const reader = String(i.body).includes('You read proof-of-income documents');
         if (reader) reads.push(String(i.body));
         return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(reader ? history : { lines: [] }) }] } }] }));
      }
      if (url.includes('deepseek')) {
         const reader = String(i.body).includes('You read proof-of-income documents');
         if (reader) reads.push(String(i.body));
         if (ai === 'no credit') return Promise.resolve(new Response('{"error":{"message":"Insufficient Balance"}}', { status: 402 }));
         if (ai === 'garbage' && reader) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: 'nope' }, finish_reason: 'stop' }] })));
         return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reader ? history : { verdict: 'maybe', note: 'Money comes in.', ask: [], questions: [], repay_chance: 70, reasons: [], mismatches: [] }) }, finish_reason: 'stop' }] })));
      }
      if (/sendpulse|graph\.facebook/.test(url)) told.push(url);
      if (url.includes('api.telegram')) posts.push(`${url.split('/').pop()} ${typeof i?.body === 'string' ? i.body : 'files'}`);
      return Promise.resolve(new Response('{"success":true,"ok":true,"data":{"access_token":"x"},"result":{"message_id":1}}'));
   }) as Any;
   let out: unknown;
   try {
      out = await fn();
      await new Promise((r) => setTimeout(r, 200));
   } finally {
      globalThis.fetch = real;
   }
   return { posts, reads, told, out: out as Any };
};
const send = (id = D1, more: Any = {}) => ({
   id, user_id: U, status: 'pending', note: null, decision: null, read_tries: 0, read_retry_at: null, requested_amount: 60, requested_repay: 66, created_at: new Date().toISOString(),
   files: [{ path: `${U}/a.png`, name: 'a.png', mime: 'image/png' }], ...more
});
const setup = (o: { on?: boolean; docs?: Any[]; who?: Any; files?: Record<string, Uint8Array> } = {}) => {
   const tables: Record<string, Any[]> = {
      users: [{ id: U, username: 'ana', display_name: 'Ana Cruz', market: 'PH', loan_access_status: 'approved', account_status: 'active', ...o.who }],
      telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }, { key: 'paper_retry', value: o.on === false ? 'off' : 'on' }],
      income_documents: o.docs ?? [send()]
   };
   return { tables, doc: tables.income_documents[0], svc: fake(tables, o.files ?? { [`${U}/a.png`]: PNG }) };
};
const deps = (svc: Any, more: Any = {}) => {
   const calls = { again: 0 };
   return { calls, now: noon, up: () => Promise.resolve(true), read: (id: string, tries: number, teamOnly = false, closed = false) => analyseIncomeDocument(svc, id, 'key', { retry: tries, teamOnly, closed }), again: () => void calls.again++, ...more };
};
const t = (name: string, fn: () => Promise<void> | void) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn: async () => await fn() });

t('switch off: a failed read goes to the team exactly as before, and nothing is read again', async () => {
   const { svc, doc } = setup({ on: false });
   const { posts } = await withAi('no credit', () => analyseIncomeDocument(svc, D1, 'key'));
   assertEquals([doc.status, doc.read_retry_at, /^read failed: DeepSeek 402/.test(doc.error)], ['failed', null, true]);
   assert(posts.some((p) => /AI couldn’t read it/.test(p)));
   assertEquals(await retryPapers(svc, {}, deps(svc)), { off: true });
});

t('no credit: it waits, the team is told once, then the result comes without a second ping or the files again', async () => {
   const { svc, doc } = setup();
   const first = await withAi('no credit', () => analyseIncomeDocument(svc, D1, 'key'));
   assertEquals([doc.status, doc.verdict, doc.read_tries], ['failed', 'needs_review', 0]);
   assert(doc.read_retry_at && first.posts.some((p) => /Not read yet/.test(p)) && !first.posts.some((p) => /couldn’t read/.test(p)));
   // Still counted as unread everywhere that looks at the error.
   assertEquals(unreadPapers([], [doc]).length, 1);
   // Down again during the second read: silent, no try used up.
   const again = await withAi('no credit', () => retryPapers(svc, {}, deps(svc)));
   assertEquals([again.out.status, doc.read_tries, doc.status, again.posts.length], ['waits', 0, 'failed', 0]);
   doc.read_retry_at = new Date(0).toISOString();
   const ok = await withAi('up', () => retryPapers(svc, {}, deps(svc)));
   assertEquals([ok.out.status, doc.status, doc.read_retry_at], ['done', 'done', null]);
   assertEquals(ok.posts.filter((p) => /^send(Document|Photo|MediaGroup)/.test(p)).length, 0);
   // The result names the person in its first line (proofPost.ts), once: it stands alone, with no first post above it.
   assertEquals(ok.posts.filter((p) => /· Ana Cruz/.test(p.split('\n')[0])).length, 1);
   assertEquals(ok.posts.filter((p) => /Proof of income from/.test(p)).length, 0);
});

t('a paper that will not read: three more tries, then the team opens it', async () => {
   const { svc, doc } = setup();
   await withAi('garbage', () => analyseIncomeDocument(svc, D1, 'key'));
   const posts: string[] = [];
   for (let i = 1; i <= MAX_READ_TRIES; i++) {
      doc.read_retry_at = new Date(0).toISOString();
      posts.push(...(await withAi('garbage', () => retryPapers(svc, {}, deps(svc)))).posts);
      assertEquals(doc.read_tries, i);
   }
   assertEquals([doc.status, doc.read_retry_at, doc.error], ['failed', null, 'read failed: model returned no usable json']);
   assertEquals([posts.length, /open it by hand/.test(posts[0])], [1, true]);
});

t('our AI is still down, or it is night: nothing is touched', async () => {
   const { svc, doc } = setup({ docs: [send(D1, { status: 'failed', error: 'read failed: x', read_retry_at: new Date().toISOString() })] });
   const before = { ...doc };
   assertEquals((await retryPapers(svc, {}, deps(svc, { up: () => Promise.resolve(false) })) as Any).down, true);
   assertEquals(await retryPapers(svc, {}, deps(svc, { now: () => noon() + 12 * 3_600_000 })), { night: true });
   assertEquals((await retryPapers(svc, { dry: true }, deps(svc)) as Any).would_read, [D1.slice(0, 8)]);
   assertEquals({ ...doc }, before);
});

t('failed before the switch, decided by the team, turned down, same files sent again: never read', async () => {
   const at = new Date().toISOString();
   const never = () => Promise.reject(new Error('read'));
   const old = setup({ docs: [send(D1, { status: 'failed', error: 'read failed: DeepSeek 402' })] });
   assertEquals(await retryPapers(old.svc, {}, deps(old.svc, { read: never })), { waiting: 0 });
   const decided = setup({ docs: [send(D1, { status: 'failed', decision: 'approved', read_retry_at: at })] });
   assertEquals(await retryPapers(decided.svc, {}, deps(decided.svc, { read: never })), { waiting: 0 });
   const no = setup({ who: { loan_access_status: 'rejected' }, docs: [send(D1, { status: 'failed', read_retry_at: at })] });
   assertEquals([(await retryPapers(no.svc, {}, deps(no.svc, { read: never })) as Any).dropped, no.doc.read_retry_at], [[D1.slice(0, 8)], null]);
   const row = (id: string, day: number, h: string[]) => ({ id, user_id: U, status: 'failed', error: null, file_hashes: h, read_tries: 0, created_at: new Date(noon() - day * 86_400_000).toISOString() });
   const twice = [row(D1, 2, ['a']), row(D2, 1, ['a'])];
   const todo = sortPapers(twice, twice, new Set(), noon());
   assertEquals([todo.drop.map((p) => p.id), todo.read.map((p) => p.id)], [[D1], [D2]]);
   assertEquals(sortPapers([row(D1, 8, ['a'])], [], new Set(), noon()).giveUp.length, 1);
});

t('a read that was killed half-way is found and read again', async () => {
   const { svc, doc } = setup({ docs: [send(D1, { status: 'processing', read_retry_at: new Date().toISOString() })] });
   await withAi('up', () => retryPapers(svc, {}, deps(svc)));
   assertEquals([doc.status, doc.read_tries], ['done', 1]);
});

t('the team decides during the second read: their answer stays, nothing is posted', async () => {
   const { svc, doc } = setup({ docs: [send(D1, { status: 'failed', error: 'read failed: x', read_retry_at: new Date().toISOString() })] });
   const d = deps(svc);
   const { posts, out } = await withAi('up', () => retryPapers(svc, {}, { ...d, read: (id: string, n: number) => (Object.assign(doc, { decision: 'declined' }), d.read(id, n)) }));
   assertEquals([out.status, doc.decision, doc.read_retry_at, posts.length], ['decided', 'declined', null, 0]);
});

t('a PDF they typed the password for: the open copy is read, they are not asked again', async () => {
   const { svc, doc } = setup({
      docs: [send(D1, { status: 'failed', error: 'read failed: x', read_retry_at: new Date().toISOString(), files: [{ path: `${U}/b.pdf`, name: 'b.pdf', mime: 'application/pdf' }] })],
      files: { [`${U}/b.pdf`]: LOCKED, [`${U}/b.open.pdf`]: OPEN }
   });
   const { reads } = await withAi('up', () => retryPapers(svc, {}, deps(svc)));
   assertEquals([doc.status, doc.resend_reason ?? null], ['done', null]);
   assert(reads.join().includes('Payroll 20,000.00'));
});

t('they sent another paper since: the late read is for the team only', async () => {
   const at = new Date().toISOString();
   for (const [what, history] of [['fine', HISTORY], ['not income', { ...HISTORY, doc_type: 'other', transactions: [], unreadable_reason: 'a selfie' }], ['gambling', { ...HISTORY, transactions: [...HISTORY.transactions, ...[1, 2, 3, 4].map((d) => ({ date: `2026-12-0${d}`, description: 'Casino Plus', amount: -500, balance: null, page: 1, source_text: `Dec ${d} Casino Plus -500.00` }))] }]] as const) {
      const run = async (withNewer: boolean) => {
         const older = send(D1, { status: 'failed', error: 'read failed: x', read_retry_at: at, created_at: new Date(Date.now() - 60 * MIN).toISOString(), file_hashes: ['x'] });
         const s = setup({ who: { messenger_psid: 'psid', preferred_locale: 'en' }, docs: withNewer ? [older, send(D2, { status: 'done', verdict: 'looks_good', decision: 'approved', file_hashes: ['y'], files: [] })] : [older] });
         const got = await withAi('up', () => retryPapers(s.svc, {}, deps(s.svc)), history);
         return { ...got, doc: s.doc, user: s.tables.users[0] };
      };
      const late = await run(true);
      assertEquals([late.doc.status !== 'pending', late.doc.verdict === 'resend', late.doc.decision, late.doc.questions ?? null, late.told.length, late.user.loan_access_status], [true, false, null, null, 0, 'approved'], what);
      assert(late.posts.some((p) => /only for you/.test(p)), what);
      const only = await run(false);
      assert(!only.posts.some((p) => /only for you/.test(p)), what);
      // The same paper as their newest does what a first read does.
      if (what === 'not income') assertEquals(only.doc.verdict, 'resend');
   }
});

t('another paper waits too: it calls itself for it', async () => {
   const at = new Date().toISOString();
   const { svc } = setup({ docs: [send(D1, { status: 'failed', read_retry_at: at, file_hashes: ['x'] }), send(D2, { status: 'failed', read_retry_at: at, file_hashes: ['y'] })] });
   const d = deps(svc);
   await withAi('up', () => retryPapers(svc, {}, d));
   assertEquals(d.calls.again, 1);
});

// Claude reads the papers in batches (claudeLine.ts): the error a waiting paper carries.
const CLAUDE_WAIT = 'read failed, we will try again: photo reader: gemini 529: {"error":{"code":529,"message":"waits for Claude: it is read at the next batch"}}';

t('papers that wait for Claude: an AI that is down never holds them back, and it goes on to the next one', async () => {
   const at = new Date().toISOString();
   const outage = send(D1, { status: 'failed', error: 'read failed, we will try again: DeepSeek 402: no credit', read_retry_at: at, created_at: new Date(Date.now() - 60 * MIN).toISOString(), file_hashes: ['x'] });
   const claude = send(D2, { status: 'failed', error: CLAUDE_WAIT, read_retry_at: at, file_hashes: ['y'] });
   const { svc } = setup({ docs: [outage, claude] });
   const read: Array<[string, boolean]> = [];
   const d = deps(svc, { up: () => Promise.resolve(false), read: (id: string, _tries: number, teamOnly: boolean) => (read.push([id, teamOnly]), Promise.resolve()) });
   const out = (await retryPapers(svc, {}, d)) as Any;
   // The paper our AI failed on still waits for it; Claude's paper is read, in full: the older one is not a paper we answered.
   assertEquals([read, out.read, out.down ?? null, outage.read_tries, claude.read_tries, d.calls.again], [[[D2, false]], D2.slice(0, 8), null, 0, 1, 1]);
   // Only papers that wait for our own AI, and it is down: nothing is touched.
   const alone = setup({ docs: [send(D1, { status: 'failed', error: 'read failed, we will try again: DeepSeek 402: no credit', read_retry_at: at })] });
   assertEquals(((await retryPapers(alone.svc, {}, deps(alone.svc, { up: () => Promise.resolve(false) }))) as Any).down, true);
});

t('papers of one Claude batch are not late for each other; a newer paper we already answered makes the older read team-only', () => {
   const older = { id: D1, user_id: U, created_at: '2026-12-28T01:00:00Z', error: CLAUDE_WAIT };
   const newer = { id: D2, user_id: U, created_at: '2026-12-28T02:00:00Z' };
   assertEquals(lateRead(older, [older, { ...newer, error: CLAUDE_WAIT, read_retry_at: '2026-12-28T09:00:00Z' }]), false);
   assertEquals(lateRead(older, [older, { ...newer, error: null, read_retry_at: null }]), true);
   // Still marked from an earlier wait, but read since: it counts as answered.
   assertEquals(lateRead(older, [older, { ...newer, error: CLAUDE_WAIT, read_retry_at: null }]), true);
   // A paper our own AI failed on keeps the old rule: any newer paper makes it late.
   assertEquals(lateRead({ ...older, error: 'read failed, we will try again: DeepSeek 402' }, [{ ...newer, error: CLAUDE_WAIT, read_retry_at: '2026-12-28T09:00:00Z' }]), true);
   // Somebody else's paper, or an older one, never counts.
   assertEquals(lateRead(older, [{ ...newer, user_id: 'other' }, { ...newer, created_at: '2026-12-27T02:00:00Z' }]), false);
});

t('words and times', () => {
   for (const m of ['DeepSeek 402: {"error"', 'photo reader: Gemini 503 busy', 'DeepSeek 429: slow down']) assert(isOutage(`read failed: ${m}`), m);
   for (const m of ['model returned no usable json', 'no page could be read in time', 'Signal timed out']) assert(!isOutage(`read failed: ${m}`), m);
   assertEquals(settledError(waitingError('read failed: DeepSeek 402')), 'read failed: DeepSeek 402');
   const now = Date.now();
   assertEquals(waitAfter({ error: 'read failed: DeepSeek 402', tries: 9, createdAt: new Date(now - 8 * 1440 * MIN).toISOString(), now }), null);
   assertEquals([awake(Date.parse('2026-12-21T22:59:00Z')), awake(Date.parse('2026-12-21T23:00:00Z')), awake(Date.parse('2026-12-21T14:00:00Z'))], [false, true, false]);
});

// ---- The same with the real line (claudeLine.ts) kept in memory, and the photo reader on as on live ----
const lineSetup = (o: { who?: Any; note?: string | null; retry?: string; docs?: Any[] } = {}) => {
   const rows = new Map<string, Any>();
   setLineStore({
      on: () => Promise.resolve(true),
      find: (hash) => Promise.resolve(rows.get(hash) ?? null),
      add: (q) => (rows.set(q.hash, { status: 'waiting', answer: null, asked_at: new Date().toISOString() }), Promise.resolve())
   });
   const s = setup({ who: { messenger_psid: 'psid', preferred_locale: 'en', ...o.who }, docs: o.docs ?? [send(D1, { note: o.note ?? null })] });
   s.tables.telegram_bot_settings.push({ key: 'statement_photo_reader', value: 'gemini' });
   if (o.retry) s.tables.telegram_bot_settings.find((r: Any) => r.key === 'paper_retry').value = o.retry;
   const svc = fake(s.tables, { [`${U}/a.png`]: PNG }, 'k');
   /** The batch answers everything that waits. */
   // (more than a row or two: a photo nobody asked for with less is taken for a receipt)
   const long = { ...HISTORY, transactions: [...HISTORY.transactions, ...[8, 9, 10, 11].map((d) => ({ date: `2026-11-${String(d).padStart(2, '0')}`, description: 'Sent to Lola', amount: -100, balance: null, page: 1, source_text: `Nov ${d} -100.00` }))] };
   const answer = () => rows.forEach((r) => Object.assign(r, { status: 'answered', answer: long }));
   const due = () => s.tables.income_documents.forEach((d: Any) => d.read_retry_at && (d.read_retry_at = new Date(0).toISOString()));
   return { ...s, svc, rows, answer, due };
};
const lineTest = (name: string, fn: () => Promise<void>) => t(name, async () => {
   try {
      await fn();
   } finally {
      setLineStore(null);
   }
});
/** What a paper looks like while it waits: the app knows it by these (paper_states "wait": "claude", admin_claude_line). */
const waitsNow = (d: Any) => [d.status, Boolean(d.read_retry_at), /waits for Claude/.test(d.error ?? ''), /^read failed, our AI will try again by itself:/.test(d.error ?? ''), d.read_tries];

lineTest('waits for Claude: the loan form and Messenger, asked or not, all wait; read once the batch has answered', async () => {
   for (const note of [null, 'Sent on Messenger', 'Sent on Messenger · unasked']) {
      const s = lineSetup({ note });
      const first = await withAi('up', () => analyseIncomeDocument(s.svc, D1, 'key'));
      assertEquals([waitsNow(s.doc), first.reads.length, s.rows.size], [['failed', true, true, true, 0], 0, 1], String(note));
      // Nobody of the team has to do anything, and the person hears nothing yet.
      assertEquals([first.posts.some((p) => /couldn’t read|Not read yet/.test(p)), first.told.length], [false, 0], String(note));
      // Looked at again before the batch: it still waits, no try is used up.
      s.due();
      await withAi('up', () => retryPapers(s.svc, {}, deps(s.svc)));
      assertEquals(waitsNow(s.doc), ['failed', true, true, true, 0], String(note));
      s.answer();
      s.due();
      const then = await withAi('up', () => retryPapers(s.svc, {}, deps(s.svc)));
      assertEquals([s.doc.status, s.doc.model, s.doc.read_retry_at, then.reads.length], ['done', 'claude-batch', null, 0], String(note));
   }
});

lineTest('no batch for 20 hours: Gemini reads it', async () => {
   const s = lineSetup({ note: 'Sent on Messenger' });
   await withAi('up', () => analyseIncomeDocument(s.svc, D1, 'key'));
   for (const r of s.rows.values()) r.asked_at = new Date(Date.now() - 21 * 60 * MIN).toISOString();
   s.due();
   const { reads } = await withAi('up', () => retryPapers(s.svc, {}, deps(s.svc)));
   assertEquals([s.doc.status, s.doc.model, reads.length], ['done', 'gemini-3.8-flash', 1]);
});

lineTest('their account is closed while the paper waits: it is read for the team, and the person hears nothing', async () => {
   for (const who of [{ loan_access_status: 'rejected' }, { blocked_for_good_at: '2026-12-28T00:00:00Z' }])
      for (const [what, history] of [['fine', HISTORY], ['a selfie', { ...HISTORY, readable: false, doc_type: 'other', transactions: [], unreadable_reason: 'a selfie' }]] as const) {
         const s = lineSetup({ note: 'Sent on Messenger' });
         await withAi('up', () => analyseIncomeDocument(s.svc, D1, 'key'));
         Object.assign(s.tables.users[0], who);
         s.rows.forEach((r) => Object.assign(r, { status: 'answered', answer: history }));
         s.due();
         const { posts, told, out } = await withAi('up', () => retryPapers(s.svc, {}, deps(s.svc)));
         assertEquals([out.dropped, out.read, told.length], [[], D1.slice(0, 8), 0], what);
         assert(s.doc && !/waits for Claude/.test(s.doc.status === 'done' ? '' : (s.doc.error ?? '')), what);
         assertEquals([s.doc.read_retry_at, s.doc.decision, s.doc.verdict === 'resend'], [null, null, false], what);
         assert(posts.some((p) => /Rejected \/ blocked borrower/.test(p)) && !posts.some((p) => /They sent another paper/.test(p)), what);
      }
});

lineTest('papers can not wait (the switch paper_retry is off): straight to Gemini, never left as "waits for Claude"', async () => {
   const s = lineSetup({ retry: 'off' });
   const { reads } = await withAi('up', () => analyseIncomeDocument(s.svc, D1, 'key'));
   assertEquals([s.doc.status, s.doc.model, reads.length, s.rows.size], ['done', 'gemini-3.8-flash', 1, 0]);
});

t('the same files sent again: only a newer send that was read, or will be, takes the place of the older one', () => {
   const row = (id: string, day: number, more: Any = {}) => ({ id, user_id: U, status: 'failed', error: CLAUDE_WAIT, file_hashes: ['a'], read_tries: 0, created_at: new Date(noon() - day * 86_400_000).toISOString(), ...more });
   const kept = (newer: Any) => sortPapers([row(D1, 2)], [row(D1, 2), row(D2, 1, newer)], new Set(), noon()).read.length;
   assertEquals([kept({ status: 'done' }), kept({ status: 'pending' }), kept({ read_retry_at: new Date().toISOString() }), kept({ verdict: 'resend' })], [0, 0, 0, 0]);
   // Failed for good, or dropped: nobody reads those files, so this one is read.
   assertEquals(kept({ verdict: 'needs_review', read_retry_at: null }), 1);
   // A closed account: only what our own AI failed on is dropped.
   const both = [row(D1, 2, { file_hashes: ['x'] }), row(D2, 1, { file_hashes: ['y'], error: 'read failed: DeepSeek 402' })];
   const todo = sortPapers(both, both, new Set([U]), noon());
   assertEquals([todo.read.map((p) => p.id), todo.drop.map((p) => p.id)], [[D1], [D2]]);
});

// ---- A history with its amount columns cut off (paperCutOff.ts), with the photos read by Gemini as on live ----
const CUT = { ...HISTORY, money_cut_off: true, transactions: HISTORY.transactions.map((x) => ({ ...x, amount: null })) };
const cutSetup = (cutOff: string | null, docs?: Any[]) => {
   const s = setup({ docs });
   s.tables.telegram_bot_settings.push({ key: 'statement_photo_reader', value: 'gemini' }, ...(cutOff ? [{ key: 'paper_cut_off', value: cutOff }] : []));
   return { ...s, svc: fake(s.tables, { [`${U}/a.png`]: PNG }, 'k') };
};
t('cut off, switch on: a real answer about the paper, so it is asked for again and never waits for another read', async () => {
   const { svc, doc } = cutSetup('on');
   const { posts, reads } = await withAi('up', () => analyseIncomeDocument(svc, D1, 'key'), CUT);
   assertEquals([doc.status, doc.verdict, doc.resend_reason, doc.read_retry_at, doc.model], ['failed', 'resend', 'cut_off', null, 'gemini-3.8-flash']);
   assertEquals(reads.length, 1);
   assert(posts.some((p) => /amounts are cut off/.test(p)));
   assertEquals(await retryPapers(svc, {}, deps(svc)), { waiting: 0 });
});
t('cut off, switch on: a waiting paper read later gets the cut-off ask; an older one only tells the team', async () => {
   const waiting = () => send(D1, { status: 'failed', error: 'read failed: photo reader: gemini 503', read_retry_at: new Date(Date.now() - MIN).toISOString() });
   const { svc, doc } = cutSetup('on', [waiting()]);
   const { out } = await withAi('up', () => retryPapers(svc, {}, deps(svc)), CUT);
   assertEquals([out.read, doc.verdict, doc.resend_reason, doc.read_retry_at], [D1.slice(0, 8), 'resend', 'cut_off', null]);
   const late = cutSetup('on', [waiting(), send(D2, { status: 'done', created_at: new Date(Date.now() + MIN).toISOString() })]);
   await withAi('up', () => retryPapers(late.svc, {}, deps(late.svc)), CUT);
   assertEquals([late.doc.verdict, late.doc.resend_reason ?? null, late.doc.read_retry_at], ['needs_review', null, null]);
});
t('cut off, switch off or missing: the same outcome as a paper without the mark', async () => {
   const run = async (cutOff: string | null, history: Any) => {
      const { svc, doc } = cutSetup(cutOff, [send(D1, { created_at: '2026-12-16T04:00:00Z' })]);
      const { posts } = await withAi('up', () => analyseIncomeDocument(svc, D1, 'key'), history);
      const { extracted, analyzed_at: _a, notified_at, ...rest } = doc;
      const { money_cut_off: _m, ...read } = extracted;
      return { rest, told: !!notified_at, read, posts };
   };
   for (const amounts of [CUT.transactions, HISTORY.transactions]) {
      const today = await run(null, { ...HISTORY, transactions: amounts });
      for (const value of [null, 'off']) assertEquals(await run(value, { ...CUT, transactions: amounts }), today);
      assert(today.rest.resend_reason !== 'cut_off');
   }
});
