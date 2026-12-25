// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/ownAccounts.test.ts
// A paper that is also on the borrower's OWN second account is not somebody else's paper (George, 2026-12-25). Made-up people.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { analyseIncomeDocument } from './incomeDocs.ts';
import { setMainAi } from './mainAi.ts';
import { notTheirOwn, OWN_ACCOUNT_FLAG } from './ownAccounts.ts';

setMainAi({ gemini: false, key: null });

const USER = '00000000-0000-4000-8000-0000000000e1';
// deno-lint-ignore no-explicit-any
type Any = any;
const says = (own: unknown, error: unknown = null) => {
   const asked: Any[] = [];
   return { asked, rpc: (fn: string, args: Any) => (asked.push([fn, args]), Promise.resolve({ data: own, error })) };
};
const left = async (svc: unknown, others: string[]) => [...(await notTheirOwn(svc, USER, others))].sort();

Deno.test('their own account goes, everybody else stays', async () => {
   const db = says(['mine']);
   assertEquals(await left(db, ['mine', 'other', 'other', USER]), ['other']);
   assertEquals(db.asked, [['own_other_accounts', { p_user: USER, p_others: ['mine', 'other'] }]]);
});

Deno.test('nobody else has it: nothing is asked', async () => {
   const db = says(['mine']);
   assertEquals([await left(db, []), await left(db, [USER]), db.asked.length], [[], [], 0]);
});

Deno.test('no answer never hides a warning', async () => {
   assertEquals(await left(says(null), ['a']), ['a']);
   assertEquals(await left(says(['a'], { message: 'no such function' }), ['a']), ['a']);
   assertEquals(await left({ rpc: () => Promise.reject(new Error('down')) }, ['a']), ['a']);
   assertEquals(await left({}, ['a']), ['a']);
});

// ── the whole paper check ──
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const tx = Array.from({ length: 12 }, (_, i) => ({ date: day(40 - i * 3), description: `Transfer from A. TEST ${i}`, amount: 500 + i, balance: null, page: 1, source_text: String(500 + i) }));
const history = { readable: true, doc_type: 'bank_statement', institution: 'Test Bank', holder_name: 'MARIA TEST', currency: 'PHP', period_start: day(40), period_end: day(2), transactions: tx };

/** `on` = the other accounts with the same file; `own` = those the database says are theirs. */
const check = async (on: string[], own: string[]) => {
   const saved: Any[] = [];
   const rows: Any = {
      income_documents: { id: 'd1', user_id: USER, files: [{ path: `${USER}/a.png`, name: 'a.png', mime: 'image/png' }], status: 'pending', created_at: new Date().toISOString(), requested_amount: 20, requested_repay: 22 },
      users: { username: 'maria', display_name: 'Maria Test', loan_access_status: 'approved', account_status: 'active' }
   };
   const chain = (table: string, data: unknown): Any =>
      new Proxy(() => undefined, {
         get: (_t, k) => {
            if (k === 'then') return (ok: Any) => Promise.resolve({ data, error: null }).then(ok);
            if (k === 'maybeSingle' || k === 'single') return () => chain(table, data);
            if (k === 'update') return (patch: Any) => (table === 'income_documents' && saved.push(patch), chain(table, null));
            if (k === 'overlaps') return (column: string) => ({ neq: () => chain(table, column === 'file_hashes' ? on.map((user_id) => ({ user_id })) : null) });
            if (k === 'contains' || k === 'neq' || k === 'delete' || k === 'insert') return () => chain(table, null);
            if (k === 'limit' || k === 'in') return () => chain(table, Array.isArray(data) ? data : null);
            return () => chain(table, data);
         }
      });
   const svc = {
      from: (t: string) => chain(t, rows[t] ?? null),
      rpc: (fn: string) => Promise.resolve({ data: fn === 'own_other_accounts' ? own : null, error: null }),
      storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), error: null }), createSignedUrl: () => Promise.resolve({ data: null }) }) },
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) }
   };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string | URL) =>
      Promise.resolve(
         String(url).includes('deepseek')
            ? new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(history) }, finish_reason: 'stop' }], usage: {} }))
            : new Response('{}', { status: 500 })
      )) as typeof fetch;
   try {
      await analyseIncomeDocument(svc as never, 'd1', 'k');
   } finally {
      globalThis.fetch = real;
   }
   const last = saved.filter((p) => 'flags' in p).at(-1);
   const flags = (last?.flags ?? []) as Array<{ code: string; severity: string }>;
   return {
      reuse: flags.filter((f) => ['same_file_other_account', OWN_ACCOUNT_FLAG].includes(f.code)).map((f) => `${f.code}:${f.severity}`),
      held: ((last?.doc_checks?.hold ?? []) as string[]).includes('reused'),
      red: last?.risk === 'red',
      unique: last?.checks?.find((c: Any) => c.key === 'unique')?.status
   };
};
const e2e = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

e2e('a statement also sent on their own second account: said, not a fraud sign', async () => {
   assertEquals(await check(['mine'], ['mine']), { reuse: ['sent_on_own_account:info'], held: false, red: false, unique: 'pass' });
});
e2e('the same statement on a stranger’s account: a fraud sign as before', async () => {
   assertEquals(await check(['other'], []), { reuse: ['same_file_other_account:red'], held: true, red: true, unique: 'fail' });
});
e2e('on their own and on a stranger’s account: still a fraud sign', async () => {
   assertEquals(await check(['mine', 'other'], ['mine']), { reuse: ['same_file_other_account:red', 'sent_on_own_account:info'], held: true, red: true, unique: 'fail' });
});
