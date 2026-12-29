// deno test --no-check --node-modules-dir=none -A supabase/functions/_shared/incomeDocSales.test.ts
// A seller's own sales record (a notebook, a list of orders) waits for the team instead of "send again" in a loop
// (2026-12-16). Nothing approves it by itself; a selfie or a cartoon is sent back as before. Made-up people and amounts.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { analyseIncomeDocument, type Extracted, INVOICE_ALONE_NOTE, invoicePatch, normalizeExtracted, SALES_NOTE, salesRecordPatch, verdictOf } from './incomeDocs.ts';
import { setMainAi } from './mainAi.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

const USER = '00000000-0000-4000-8000-0000000000e1';
const line = (date: string, amount: number) => ({
   date,
   description: 'sold 12 pcs',
   amount,
   balance: null,
   page: 1,
   source_text: String(amount)
});
const notebook = { readable: true, doc_type: 'other', transactions: [line('2026-12-01', 850), line('2026-12-02', 1240)] };
const notProof = { readable: false, doc_type: 'other', unreadable_reason: 'A handwritten notebook page', transactions: [] };
const selfie = { readable: false, doc_type: 'other', unreadable_reason: 'A selfie, no document', transactions: [] };
const doc = (raw: Record<string, unknown>): Extracted => normalizeExtracted(raw);

Deno.test('a readable sales record from someone who sells waits for the team; nothing to score, approve or set a limit from', () => {
   const out = salesRecordPatch(doc(notebook), true);
   assert(out);
   assertEquals(
      [out.status, out.verdict, out.doc_type, out.score, out.risk, out.questions],
      ['done', 'needs_review', 'other', null, null, null]
   );
   assert(!('decision' in out) && !('resend_reason' in out));
   const m = out.metrics as Record<string, unknown>;
   assertEquals([m.income_in, m.total_in, m.monthly_in, m.net_pay], [null, 0, 0, null]);
   assertStringIncludes(String(out.memo), '2 lines with an amount, PHP 2,090');
});

Deno.test('not a seller, not readable, no amounts, or only money out: as before', () => {
   assertEquals(salesRecordPatch(doc(notebook), false), null);
   assertEquals(salesRecordPatch(doc(selfie), true), null);
   assertEquals(salesRecordPatch(doc({ ...notebook, transactions: [] }), true), null);
   assertEquals(salesRecordPatch(doc({ ...notebook, transactions: [line('2026-12-01', -300)] }), true), null);
   assertEquals(salesRecordPatch(doc({ ...notebook, doc_type: 'gcash_history' }), true), null);
   assertEquals(verdictOf([], 'other'), { verdict: 'resend', reason: 'not_financial' });
});

/** The whole check with a fake database and a fake AI that answers `reads` in turn. Every automatic approval is ON. */
const run = async (reads: unknown[], sells: boolean | null, over: { note?: string; sameFile?: number } = {}) => {
   const saved: Array<Record<string, unknown>> = [];
   const prompts: string[] = [];
   const rows: Record<string, unknown> = {
      income_documents: {
         id: 'd1',
         user_id: USER,
         files: [{ path: `${USER}/a.png`, name: 'a.png', mime: 'image/png' }],
         note: over.note ?? null,
         status: 'pending',
         requested_amount: 20,
         requested_repay: 22
      },
      users: { username: 'maria', display_name: 'Maria Test', loan_access_status: 'approved', account_status: 'active' }
   };
   const chain = (table: string, data: unknown): unknown =>
      new Proxy(() => undefined, {
         get: (_t, k) => {
            if (k === 'then') return (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok);
            // Only the send itself is read as one row by id; every other look at income_documents finds nothing.
            if (k === 'maybeSingle' || k === 'single') return () => chain(table, data);
            if (k === 'update')
               return (patch: Record<string, unknown>) => {
                  if (table === 'income_documents') saved.push(patch);
                  return chain(table, null);
               };
            // The same file on other accounts: only that look (by file_hashes) finds them.
            if (k === 'overlaps')
               return (column: string) => {
                  const found =
                     column === 'file_hashes' && over.sameFile
                        ? Array.from({ length: over.sameFile }, (_, i) => ({ user_id: `other-${i}` }))
                        : null;
                  return { neq: () => chain(table, found) };
               };
            if (k === 'contains' || k === 'neq' || k === 'delete' || k === 'insert') return () => chain(table, null);
            if (k === 'limit' || k === 'in') return () => chain(table, Array.isArray(data) ? data : null);
            return () => chain(table, data);
         }
      });
   const svc = {
      from: (t: string) => chain(t, rows[t] ?? null),
      rpc: (fn: string) =>
         Promise.resolve(
            fn === 'papers_sells'
               ? sells === null
                  ? { data: null, error: { message: 'no such function' } }
                  : { data: sells, error: null }
               : { data: null, error: null }
         ),
      storage: {
         from: () => ({
            download: () => Promise.resolve({ data: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), error: null }),
            createSignedUrl: () => Promise.resolve({ data: null })
         })
      },
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) }
   };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string | URL, init?: RequestInit) => {
      if (!String(url).includes('deepseek')) return Promise.resolve(new Response('{}', { status: 500 }));
      prompts.push(String(init?.body ?? ''));
      const next = reads.shift();
      return Promise.resolve(
         next === undefined
            ? new Response('busy', { status: 500 })
            : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(next) }, finish_reason: 'stop' }], usage: {} }))
      );
   }) as typeof fetch;
   try {
      await analyseIncomeDocument(svc as never, 'd1', 'k');
   } finally {
      globalThis.fetch = real;
   }
   return { last: saved.filter((p) => 'verdict' in p).at(-1), saved, prompts };
};
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });
const salesPrompt = (prompts: string[]) => prompts.filter((p) => p.includes('SELLS OR WORKS FOR THEMSELVES')).length;

test('end to end, a seller: the notebook the reader can read waits for the team, not approved', async () => {
   const { last, saved } = await run([notebook], true);
   assertEquals([last?.verdict, last?.status, last?.resend_reason], ['needs_review', 'done', undefined]);
   assert(saved.every((p) => !('decision' in p)));
});

test('end to end, a seller: the same notebook on another account is a fraud sign for the team, never a plain sales record', async () => {
   for (const reads of [[notebook], [notProof, notebook]]) {
      const { last, saved } = await run([...reads], true, { sameFile: 2 });
      assertEquals([last?.verdict, last?.risk, last?.score], ['needs_review', 'red', null]);
      assertEquals(
         (last?.flags as Array<{ code: string }>).map((f) => f.code),
         ['same_file_other_account']
      );
      assert(String(last?.memo).startsWith('🚨 Fraud signs: The exact same file was sent by 2 other account(s).'));
      assertEquals((last?.checks as Array<{ key: string; status: string }>).find((c) => c.key === 'unique')?.status, 'fail');
      assert(saved.every((p) => !('decision' in p)));
   }
});

test('end to end, a seller: called "not proof" at first, read once more as a sales record, waits for the team', async () => {
   const { last, saved, prompts } = await run([notProof, { ...notebook, doc_type: 'seller_payout' }], true);
   assertEquals([last?.verdict, last?.doc_type], ['needs_review', 'other']);
   assertEquals(salesPrompt(prompts), 1);
   assert(saved.every((p) => !('decision' in p)));
});

test('end to end: a selfie from a seller is sent back; so is the notebook of someone with a job, or without the new database', async () => {
   for (const [reads, sells, again] of [
      [[selfie, selfie], true, 1],
      [[selfie], true, 1], // the second read failed
      [[notProof, notebook], false, 0],
      [[notProof, notebook], null, 0]
   ] as Array<[unknown[], boolean | null, number]>) {
      const { last, prompts } = await run([...reads], sells);
      assertEquals([last?.verdict, last?.resend_reason], ['resend', 'not_financial']);
      assertEquals(salesPrompt(prompts), again);
   }
});

Deno.test('the words for a sales record still refuse a selfie, a cartoon and a receipt for something bought', () => {
   for (const w of ['selfie', 'cartoon', 'receipt or bill for something they bought', 'Never guess']) assertStringIncludes(SALES_NOTE, w);
});

// ---- An invoice from someone with no payslip (2026-12-26) ----
const field = (label: string, value: string) => ({ key: label.toLowerCase().replace(/\W+/g, '_'), label, value, page: 1, source_text: `${label} ${value}` });
const invoice = {
   readable: false,
   doc_type: 'other',
   currency: 'PHP',
   unreadable_reason: 'Service invoice receipt, not proof of income',
   transactions: [],
   fields: [field('No.', '901'), field('Date', 'Nov 1, 2026'), field('TOTAL AMOUNT DUE', '12,500.00')]
};

Deno.test('an invoice with an amount waits for the team; nothing scored, approved or counted as income', () => {
   const out = invoicePatch(doc(invoice));
   assert(out);
   assertEquals([out.status, out.verdict, out.doc_type, out.score, out.risk, out.questions], ['done', 'needs_review', 'other', null, null, null]);
   assert(!('decision' in out) && !('resend_reason' in out));
   assertEquals((out.extracted as Extracted).readable, true);
   assertEquals((out.metrics as Record<string, unknown>).income_in, null);
   assertStringIncludes(String(out.memo), INVOICE_ALONE_NOTE);
   assertStringIncludes(String(out.memo), 'PHP 12,500 as written');
   assertEquals(invoicePatch(doc(invoice), 1)?.risk, 'red');
});

Deno.test('no amount, no invoice, or a real history: as before', () => {
   assertEquals(invoicePatch(doc({ ...invoice, fields: [field('No.', '901')] })), null);
   assertEquals(invoicePatch(doc({ ...invoice, unreadable_reason: 'A store receipt' })), null);
   assertEquals(invoicePatch(doc(selfie)), null);
   assertEquals(invoicePatch(doc({ ...invoice, doc_type: 'gcash_history' })), null);
});

test('end to end, someone with a job: the invoice waits for the team, is not sent back and not approved', async () => {
   const { last, saved } = await run([invoice], false);
   assertEquals([last?.verdict, last?.status, last?.resend_reason], ['needs_review', 'done', undefined]);
   assert(saved.every((p) => !('decision' in p)));
   const copied = await run([invoice], false, { sameFile: 1 });
   assertEquals([copied.last?.verdict, copied.last?.risk], ['needs_review', 'red']);
});
