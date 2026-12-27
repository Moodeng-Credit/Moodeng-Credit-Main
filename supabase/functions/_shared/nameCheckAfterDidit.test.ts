import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import {
   buildSections,
   computeMetrics,
   type Extracted,
   nameRecheck,
   recheckChatDates,
   recheckIncomeNamesAfterId,
   riskOf,
   runChecks,
   scoreOf,
   verdictOf
} from './incomeDocs.ts';

// Made-up people; no real borrower data.
const doc = (holder: string | null): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'payslip',
   holder_name: holder,
   institution: 'Sample Staffing Inc.',
   currency: 'PHP',
   period_start: '2026-10-16',
   period_end: '2026-10-31',
   opening_balance: null,
   closing_balance: null,
   payslip: { employer: 'Sample Staffing Inc.', gross_pay: 8500, total_deductions: 500, net_pay: 8000 },
   fields: [],
   transactions: [],
   visual_anomalies: []
});
const ctx = (kycName: string | null) => ({ pdfs: [], duplicateOf: [], kycName, statedMonthlyIncome: null, loan: null, now: Date.parse('2026-11-05') });

Deno.test('before Didit: name shows as not checked (not ✅), and changes nothing else', () => {
   const d = doc('Juan Dela Cruz');
   const flags = runChecks(d, computeMetrics(d), ctx(null));
   assert(flags.some((f) => f.code === 'name_not_checked'));
   assertEquals(buildSections(flags, { ok: true }).find((c) => c.key === 'identity')?.status, 'skip');
   const plain = runChecks(d, computeMetrics(d), ctx('Juan Dela Cruz'));
   assertEquals(riskOf(flags), riskOf(plain));
   assertEquals(scoreOf(d, computeMetrics(d), flags), scoreOf(d, computeMetrics(d), plain));
   assertEquals(verdictOf(flags, 'payslip'), verdictOf(plain, 'payslip'));
});

Deno.test('with a Didit name: compared at once as before (pass or red)', () => {
   const d = doc('Juan Dela Cruz');
   const ok = runChecks(d, computeMetrics(d), ctx('JUAN P. DELA CRUZ'));
   assertEquals(buildSections(ok, { ok: true }).find((c) => c.key === 'identity')?.status, 'pass');
   const bad = runChecks(d, computeMetrics(d), ctx('Maria Santos'));
   assertEquals(buildSections(bad, { ok: true }).find((c) => c.key === 'identity')?.status, 'fail');
});

Deno.test('after Didit: a not-checked send is compared; match passes, mismatch is a team-only red flag', () => {
   const d = doc('Juan Dela Cruz');
   const flags = runChecks(d, computeMetrics(d), ctx(null));
   const stored = { flags, checks: buildSections(flags, { ok: true }), extracted: d };
   const match = nameRecheck(stored, 'Juan P. Dela Cruz')!;
   assert(match.matched);
   assertEquals(match.checks.find((c) => c.key === 'identity')?.status, 'pass');
   assert(!match.flags.some((f) => f.code === 'name_not_checked'));
   const miss = nameRecheck(stored, 'Maria Santos')!;
   assert(!miss.matched);
   assertEquals(miss.checks.find((c) => c.key === 'identity')?.status, 'fail');
   // Found this late it only flags the team: risk/score/verdict ignore it.
   assertEquals(riskOf(miss.flags), riskOf(flags));
   assertEquals(verdictOf(miss.flags, 'payslip'), verdictOf(flags, 'payslip'));
});

Deno.test('one word that is not theirs: never a match, a person looks', () => {
   const d = doc('Lunaria');
   const flags = runChecks(d, computeMetrics(d), ctx(null));
   const got = nameRecheck({ flags, checks: buildSections(flags, { ok: true }), extracted: d }, 'Maria Santos')!;
   assertEquals([got.matched, got.unsure, got.tell], [false, true, true]);
   assert(got.flags.some((f) => f.code === 'name_unsure') && !got.flags.some((f) => f.code === 'name_matched_after_id'));
   assertEquals(got.checks.find((c) => c.key === 'identity')?.status, 'warn');
   // A business permit in a one-word business name keeps the permit's own note.
   const permit = nameRecheck({ flags, checks: [], extracted: { ...d, doc_type: 'business_permit' } }, 'Maria Santos')!;
   assertEquals([permit.matched, permit.flags.some((f) => f.code === 'business_name_only')], [false, true]);
   // One word that IS theirs still passes.
   assert(nameRecheck({ flags, checks: [], extracted: doc('Maria') }, 'Maria Santos')!.matched);
});

Deno.test('only a form label where the name should be: no match, and nobody has to look', () => {
   const d = doc('Customer Name');
   const flags = runChecks(d, computeMetrics(d), ctx(null));
   const got = nameRecheck({ flags, checks: buildSections(flags, { ok: true }), extracted: d }, 'Maria Santos')!;
   assertEquals([got.matched, got.tell], [false, false]);
   assertEquals(got.checks.find((c) => c.key === 'identity')?.status, 'skip');
});

Deno.test('ID already done and one word on the paper: no tick for a name that was never compared, and no other effect', () => {
   const d = doc('Lunaria');
   const flags = runChecks(d, computeMetrics(d), ctx('Maria Santos'));
   assertEquals(buildSections(flags, { ok: true }).find((c) => c.key === 'identity')?.status, 'skip');
   const own = doc('Maria Santos');
   const plain = runChecks(own, computeMetrics(own), ctx('Maria Santos'));
   assertEquals([riskOf(flags), verdictOf(flags, 'payslip')], [riskOf(plain), verdictOf(plain, 'payslip')]);
});

Deno.test('nothing to recheck: already checked, or no name on the document', () => {
   const d = doc('Juan Dela Cruz');
   const checked = runChecks(d, computeMetrics(d), ctx('Juan Dela Cruz'));
   assertEquals(nameRecheck({ flags: checked, checks: buildSections(checked, { ok: true }), extracted: d }, 'Maria Santos'), null);
   const noName = doc(null);
   const f2 = runChecks(noName, computeMetrics(noName), ctx(null));
   assert(!f2.some((f) => f.code === 'name_not_checked'));
   assertEquals(nameRecheck({ flags: f2, checks: [], extracted: noName }, 'Maria Santos'), null);
});

// ── the saving itself, through the real supabase-js: the test above never saw that nothing was saved ──
/** A database that refuses a filter on a jsonb column that is not JSON, as Postgres does. */
const fakeDb = (rows: unknown[]) => {
   const seen = { patches: [] as Array<Record<string, unknown>>, refused: 0, filters: [] as string[] };
   const fetcher = (input: Request | URL | string, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const filter = url.searchParams.get('flags');
      const reply = (body: unknown, status = 200) =>
         Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
      if (filter) {
         seen.filters.push(filter);
         try {
            JSON.parse(filter.replace(/^cs\./, ''));
         } catch {
            seen.refused++;
            return reply({ code: '22P02', message: 'invalid input syntax for type json' }, 400);
         }
      }
      if (init?.method === 'PATCH') {
         seen.patches.push(JSON.parse(String(init.body)));
         return reply([{ id: 'doc-1' }]);
      }
      return reply(url.pathname.endsWith('/income_documents') ? rows : []);
   };
   const svc = createClient('http://db.test', 'key', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetcher as typeof fetch } });
   return { svc: svc as never, seen };
};
const storedDoc = () => {
   const d = doc('Juan Dela Cruz');
   const flags = runChecks(d, computeMetrics(d), ctx(null));
   return { id: 'doc-1', flags, checks: buildSections(flags, { ok: true }), extracted: d };
};

Deno.test('after Didit: the compared name is really saved, and the mark goes', async () => {
   const { svc, seen } = fakeDb([storedDoc()]);
   assertEquals(await recheckIncomeNamesAfterId(svc, 'user-1', 'Juan P. Dela Cruz'), { updated: 1, mismatches: 0, failed: 0 });
   assertEquals(seen.refused, 0);
   assertEquals(seen.patches.length, 1);
   const codes = (seen.patches[0].flags as Array<{ code: string }>).map((f) => f.code);
   assert(codes.includes('name_matched_after_id') && !codes.includes('name_not_checked'));
});

Deno.test('a dry look counts and saves nothing, also when the name differs', async () => {
   const { svc, seen } = fakeDb([storedDoc()]);
   assertEquals(await recheckIncomeNamesAfterId(svc, 'user-1', 'Maria Santos', { dry: true }), { updated: 1, mismatches: 1, failed: 0 });
   const word = { ...storedDoc(), extracted: doc('Lunaria') };
   assertEquals(await recheckIncomeNamesAfterId(fakeDb([word]).svc, 'user-1', 'Maria Santos', { dry: true }), { updated: 1, mismatches: 1, failed: 0 });
   assertEquals(seen.patches.length, 0);
});

Deno.test('a payslip mark from a chat screenshot: the search for it is one the database takes', async () => {
   const { svc, seen } = fakeDb([]);
   await recheckChatDates(svc, 'user-1', { dry: true });
   assertEquals([seen.filters.length, seen.refused], [1, 0]);
});

Deno.test('no search on a jsonb column goes out as a plain list of objects (supabase-js breaks it)', async () => {
   const bad: string[] = [];
   for (const dir of ['.', '../kyc-cross-check']) {
      for await (const e of Deno.readDir(new URL(`${dir}/`, import.meta.url))) {
         if (!e.isFile || !e.name.endsWith('.ts') || e.name.endsWith('.test.ts')) continue;
         const text = await Deno.readTextFile(new URL(`${dir}/${e.name}`, import.meta.url));
         if (/\.(contains|containedBy)\(\s*'[^']+',\s*\[\s*\{/.test(text)) bad.push(e.name);
      }
   }
   assertEquals(bad, []);
});
