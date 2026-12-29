// A PDF with a password that we opened during sign-up is read from its copy by the grade too: never called locked, never
// asked about again, and its lines are checked for betting. One that nothing opened is still a hard stop.
// Everyone and everything here is made up. No AI is called: the answers below are written by hand.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { makeStatementPdf } from './statementPdf.test-helper.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't' })) Deno.env.set(k, v);
const { gradePreScreening } = await import('./preScreening.ts');
const { LOCKED_PDF_FLAG, plainRedFlags } = await import('./preScreeningAsk.ts');
type PreScreenGrade = import('./preScreening.ts').PreScreenGrade;

const ID = '00000000-0000-4000-8000-000000000001';
const PATH = 'tok/intake-gcash-a.pdf';
const COPY = 'tok/intake-gcash-a.open.pdf';
const LOCKED = makeStatementPdf(['Transaction History', '2026-12-01 Payment to Test Grocery 80.00'], 'Zq7canary1990');
const person = () => ({
   id: ID, token: 'tok', name: 'Test Person', user_id: null, status: 'sent', created_at: '2026-12-01T00:00:00Z', sent_at: '2026-12-01T00:10:00Z', graded_at: null, grade: null as PreScreenGrade | null, score: null,
   questions: [{ id: 'pay', text: 'What do you earn?', kind: 'text', good: '' }], answers: [{ q: 'pay', text: 'I earn 15,000 a month' }],
   team_decision: null, intake_flow: false, intake_reads: null, income_files: [{ path: PATH, name: 'history.pdf', mime: 'application/pdf', kind: 'gcash' }]
});

/** Grades that person once. `files` = what is in storage; back come the grade and the files Gemini was given. */
const graded = async (files: Record<string, Uint8Array>, how = 'typed') => {
   const row = person();
   const from = (table: string) => {
      let values: Record<string, unknown> | null = null;
      const rows = () => {
         if (values && table === 'pre_screenings') Object.assign(row, structuredClone(values));
         return table === 'pre_screenings' ? [structuredClone(row)] : table === 'locked_pdfs' ? [{ opened_how: how }] : [];
      };
      const q: Record<string, unknown> = {};
      for (const f of ['select', 'eq', 'neq', 'is', 'not', 'in', 'gte', 'lt', 'order', 'limit']) q[f] = () => q;
      for (const f of ['update', 'insert', 'upsert']) q[f] = (v: Record<string, unknown>) => ((values = v), q);
      q.maybeSingle = () => Promise.resolve({ data: rows()[0] ?? null, error: null });
      q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok, no);
      return q;
   };
   const folder = Object.keys(files).map((p) => ({ name: p.slice(4), created_at: '2026-12-01T00:00:00Z', metadata: { size: files[p].length, mimetype: 'application/pdf', eTag: p } }));
   const svc = {
      from,
      rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? 'key' : null, error: null }),
      storage: {
         from: () => ({
            list: () => Promise.resolve({ data: folder, error: null }),
            remove: () => Promise.resolve({ error: null }),
            download: (p: string) => Promise.resolve(files[p] ? { data: new Blob([new Uint8Array(files[p])], { type: 'application/pdf' }), error: null } : { data: null, error: { message: 'none' } })
         })
      }
   } as unknown as SupabaseClient;
   const given: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((url: unknown, init: RequestInit) => {
      if (!String(url).includes('generativelanguage')) return Promise.resolve(new Response('{}'));
      const parts = JSON.parse(String(init.body)).contents[0].parts as Array<{ inlineData?: { data: string } }>;
      given.push(...parts.flatMap((p) => (p.inlineData ? [atob(p.inlineData.data)] : [])));
      const read = { readable: true, problem: null, doc_type: 'gcash_history', holder_name: 'Test Person', currency: 'PHP', transactions: 1, monthly_in: 15000, warnings: [] };
      const text = JSON.stringify({
         answers: [{ q: 'pay', score: 8, note: '' }], income: given.length ? { score: 8, note: 'x', read } : null, medical: null, flags: [], summary: 'Fine.', repay_chance: 70, reasons: []
      });
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })));
   }) as typeof fetch;
   try {
      await gradePreScreening(svc, ID, undefined, { quiet: true });
   } finally {
      globalThis.fetch = real;
   }
   return { grade: row.grade as PreScreenGrade, given };
};
const openWith = (line: string) => ({ [PATH]: LOCKED, [COPY]: makeStatementPdf(['Transaction History', line]) });

Deno.test('opened during sign-up: read from the copy, not locked, nobody is asked for a password', async () => {
   const { grade, given } = await graded(openWith('2026-12-01 Payment to Test Grocery 80.00'));
   assertEquals([grade.pdf_locked, grade.pdf_unlock, grade.pdf_unlock_line], [undefined, 'typed', '🔒 password typed by borrower']);
   assert(given.length > 0 && given.every((f) => !f.includes('/Encrypt')), 'the AI gets the copy');
   assertEquals(grade.income?.read?.readable, true);
   assertEquals([grade.gambling?.checked.pdfs, grade.gambling?.checked.skipped], [1, 0]);
   assert(!plainRedFlags(grade).some((f) => f === LOCKED_PDF_FLAG || f.startsWith('🎰')), plainRedFlags(grade).join('\n'));
   // Our own copy in their folder is not a photo they left out.
   assertEquals(grade.left_out_photos ?? null, null);
});

Deno.test('betting in the opened PDF is found, and said once', async () => {
   const { grade } = await graded(openWith('2026-12-01 Payment to BingoPlus 2,000.00'));
   assertEquals(grade.gambling?.names.map((n) => n.name), ['BingoPlus']);
   assertEquals(plainRedFlags(grade).filter((f) => f.startsWith('🎰')).length, 1);
});

Deno.test('nothing opened it, or the copy is no good: still locked, still a person', async () => {
   for (const files of [{ [PATH]: LOCKED }, { [PATH]: LOCKED, [COPY]: LOCKED }, { [PATH]: LOCKED, [COPY]: new TextEncoder().encode('oops') }]) {
      const { grade, given } = await graded(files);
      assertEquals([grade.pdf_locked, grade.pdf_unlock, given.length], [true, 'failed', 0]);
      assert(plainRedFlags(grade).includes(LOCKED_PDF_FLAG));
      assertEquals(grade.gambling?.checked.skipped, 1);
   }
});
