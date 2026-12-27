// deno test --no-check -A supabase/functions/_shared/nameAfterIdSave.test.ts
// The name on a proof of income, compared again once their ID is approved: who hears about it, and when nobody does. With the
// real client, and a small database behind it that reads the filter as Postgres does (the save itself: nameCheckAfterDidit.test.ts).
// Made-up people; no real borrower data.
import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.208.0/assert/mod.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_API_TOKEN: 't' })) Deno.env.set(k, v);
const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
const { ASK_NAME_DAYS, nameRecheck, recheckIncomeNamesAfterId } = await import('./incomeDocs.ts');

// deno-lint-ignore no-explicit-any
type Any = any;
const U = '00000000-0000-4000-8000-000000000001';
const ID_NAME = 'Maria Demo Santos';
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const paper = (id: string, holder: string, age = 1, over: Any = {}) => ({
   id, user_id: U, status: 'done', verdict: 'needs_review', decision: null, doc_type: 'payslip', created_at: daysAgo(age), questions: null, answers: null,
   flags: [{ code: 'name_not_checked', severity: 'info', detail: 'No ID check yet' }],
   checks: [{ key: 'identity', label: 'Name matches ID', status: 'skip', notes: ['No ID check yet'] }],
   extracted: { holder_name: holder, doc_type: 'payslip', currency: 'PHP' }, ...over
});

/** A small database behind the real client: it reads the filter as Postgres does. `patch` = what happens to one paper's save. */
const database = (docs: Any[], o: { patch?: Record<string, 'fails' | 'taken'>; list?: 'fails' } = {}) => {
   const asked: string[] = [];
   const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
   // maybeSingle asks for a list, so "no row was changed" is an empty one (postgrest-js 2.117).
   const none = () => reply(200, []);
   const fetch = ((u: Any, init: Any) => {
      const url = new URL(String(u?.url ?? u));
      const q = url.searchParams;
      const table = url.pathname.split('/').pop();
      if (table === 'users') return reply(200, [{ username: 'demo', display_name: 'Demo Person', market: 'PH' }]);
      if (table === 'telegram_bot_settings') return reply(200, [{ value: '-1' }]);
      if (table === 'kyc_identities') return reply(200, [{ full_name: ID_NAME }]);
      if (table !== 'income_documents') return reply(404, { message: `no ${table}` });
      const id = q.get('id')?.replace('eq.', '');
      if ((init?.method ?? 'GET') === 'GET') {
         if (!id && o.list === 'fails') return reply(500, { message: 'database is busy' });
         return reply(200, docs.filter((d) => !id || d.id === id));
      }
      const body = JSON.parse(init.body);
      const filter = q.get('flags');
      if (filter) {
         asked.push(filter);
         let want: Any[];
         try {
            want = JSON.parse(filter.replace(/^cs\./, ''));
         } catch {
            return reply(400, { code: '22P02', message: 'invalid input syntax for type json' });
         }
         if (o.patch?.[id!] === 'fails') return reply(500, { message: 'database is busy' });
         const d = docs.find((x) => x.id === id && want.every((w) => x.flags.some((f: Any) => f.code === w.code)));
         if (!d || o.patch?.[id!] === 'taken') return none();
         Object.assign(d, body);
         return reply(200, [{ id }]);
      }
      const d = docs.find((x) => x.id === id && !x.decision);
      if (!d) return none();
      Object.assign(d, body);
      return reply(200, [{ id }]);
   }) as typeof globalThis.fetch;
   return { asked, svc: createClient('http://localhost:1', 'x', { auth: { persistSession: false }, global: { fetch } }) as Any };
};

/** Runs it and gives back what went to the team on Telegram, and what was logged as an error. */
const go = async (docs: Any[], o: Parameters<typeof database>[1] = {}, times = 1) => {
   const db = database(docs, o);
   const real = globalThis.fetch;
   const log = console.error;
   const posts: string[] = [];
   const errors: string[] = [];
   globalThis.fetch = ((u: Any, i: Any) => {
      if (String(u?.url ?? u).includes('api.telegram.org')) posts.push(JSON.parse(String(i.body)).text);
      return Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }));
   }) as Any;
   console.error = (...a: unknown[]) => void errors.push(a.join(' '));
   try {
      const out = [];
      for (let i = 0; i < times; i++) out.push(await recheckIncomeNamesAfterId(db.svc, U, ID_NAME));
      return { out, posts, errors, asked: db.asked, docs };
   } finally {
      globalThis.fetch = real;
      console.error = log;
   }
};
const identity = (d: Any) => d.checks.find((c: Any) => c.key === 'identity').status;
const codes = (d: Any) => d.flags.map((f: Any) => f.code);
const questions = (d: Any) => (d.questions ?? []).map((q: Any) => q.id);
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

test('their own name: saved, and nobody hears about it', async () => {
   const r = await go([paper('a', 'SANTOS, MARIA D.')], {}, 2);
   assertEquals(r.asked, ['cs.[{"code":"name_not_checked"}]']);
   assertEquals(r.out, [{ updated: 1, mismatches: 0, failed: 0 }, { updated: 0, mismatches: 0, failed: 0 }]);
   assertEquals([codes(r.docs[0]), identity(r.docs[0]), questions(r.docs[0])], [['name_matched_after_id'], 'pass', []]);
   assertEquals([r.posts, r.errors], [[], []]);
});

test('another name on a recent paper: the team hears it once, the app asks whose it is', async () => {
   const r = await go([paper('a', 'Pedro Sample Reyes')], {}, 2);
   assertEquals(r.out.map((x) => x.mismatches), [1, 0]);
   assertEquals([codes(r.docs[0]), identity(r.docs[0]), questions(r.docs[0])], [['name_mismatch_after_id'], 'fail', ['n1']]);
   assertEquals(r.posts.length, 1);
   assert(r.posts[0].includes('Pedro Sample Reyes') && !r.posts[0].includes('not asked'));
   assertEquals(r.errors, []);
});

test('another name on an old paper: only the team hears it, because the question would reach them on Messenger', async () => {
   const r = await go([paper('a', 'Pedro Sample Reyes', ASK_NAME_DAYS + 1)]);
   assertEquals([r.out[0].mismatches, identity(r.docs[0]), questions(r.docs[0])], [1, 'fail', []]);
   assertEquals(r.posts.length, 1);
   assert(r.posts[0].includes(`They were not asked about it: the paper is more than ${ASK_NAME_DAYS} days old.`));
});

test('another run was first: no post, no question, and that is not an error', async () => {
   const r = await go([paper('a', 'Pedro Sample Reyes')], { patch: { a: 'taken' } });
   assertEquals([r.out[0], r.posts, r.errors, questions(r.docs[0])], [{ updated: 0, mismatches: 0, failed: 0 }, [], [], []]);
});

test('a save that fails is said, and never takes the post about another paper with it', async () => {
   const r = await go([paper('a', 'Pedro Sample Reyes'), paper('b', 'Ana Other Cruz')], { patch: { b: 'fails' } });
   assertEquals(r.out[0], { updated: 1, mismatches: 1, failed: 1 });
   assertEquals([r.posts.length, r.errors.length, questions(r.docs[1]), codes(r.docs[1])], [1, 1, [], ['name_not_checked']]);
   assert(r.errors[0].includes('not saved') && r.errors[0].includes('database is busy'));
});

test('papers that could not be read are an error, not "no papers"', async () => {
   await assertRejects(() => go([paper('a', 'Pedro Sample Reyes')], { list: 'fails' }), Error, 'papers not read');
});

test('one word that is not theirs: a person looks, the borrower is not asked', async () => {
   const r = await go([paper('a', 'Sampleshop')]);
   assertEquals([codes(r.docs[0]), identity(r.docs[0]), questions(r.docs[0]), r.posts.length], [['name_unsure'], 'warn', [], 1]);
   assert(r.posts[0].includes("We can't tell if that is their ID name") && r.posts[0].includes('They were not asked about it.'));
   // One word that is theirs, and a letter or two off, as before.
   assert(nameRecheck(paper('a', 'Maria'), ID_NAME)!.matched);
   const close = nameRecheck(paper('a', 'Mario Dema Santos'), ID_NAME)!;
   assertEquals([close.matched, close.tell, close.flags[0].code], [false, true, 'name_unsure']);
});
