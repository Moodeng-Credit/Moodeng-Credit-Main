import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { keepDocumentScan } from './documentScans.ts';
import type { Extracted } from './incomeDocs.ts';
import { holdWords } from './paperChecks.ts';
import { unreadChecks, withNameSettled } from './paperChecksRun.ts';

// Everyone here is made up.
// deno-lint-ignore no-explicit-any
type Any = any;
const U = '00000000-0000-4000-8000-000000000001';
const SCAN = '00000000-0000-4000-8000-00000000000a';
const slip = (holder_name: string): Extracted =>
   ({ readable: true, doc_type: 'payslip', holder_name, period_end: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10), transactions: [], payslip: { net_pay: 12000 } }) as unknown as Extracted;

/** A database where `others` = another account sent the same file. Every filter is recorded. */
const fake = (others: boolean) => {
   const rpcs: Any[] = [];
   const filters: string[] = [];
   const svc = {
      from: (table: string) => {
         const res = { data: table === 'kyc_identities' ? { full_name: 'Lina Santos Villar' } : others && table === 'document_scans' ? [{ user_id: 'x' }] : [], error: null };
         const c: Any = { then: (ok: Any, no: Any) => Promise.resolve(res).then(ok, no), maybeSingle: () => Promise.resolve(res) };
         for (const m of ['select', 'eq', 'not', 'order', 'limit', 'neq', 'overlaps']) c[m] = (...a: Any[]) => (filters.push(`${table}.${m}:${a[0]}`), c);
         return c;
      },
      rpc: (fn: string, args: Any) => (rpcs.push({ fn, args }), Promise.resolve({ data: fn === 'document_scan_save' ? SCAN : null, error: null }))
   };
   return { svc: svc as Any, rpcs, filters };
};
const keep = async (svc: Any, doc: Extracted, ocr: string | null) => {
   const real = globalThis.fetch;
   const was = Deno.env.get('DEEPSEEK_API_KEY');
   Deno.env.set('DEEPSEEK_API_KEY', 'test');
   const sent: string[] = [];
   globalThis.fetch = ((url: string | URL | Request) => {
      sent.push(String(url));
      return Promise.resolve(ocr == null ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ object: 'ocr', text: ocr, lines: ocr.split('\n').map((text) => ({ text })), pages: [{ text: ocr }] })));
   }) as typeof fetch;
   try {
      await keepDocumentScan(svc, { userId: U, origin: 'proof_request', slot: 's', paths: ['a/1.png'], doc, bytes: [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2])], holderName: null } as Any);
   } finally {
      globalThis.fetch = real;
      was == null ? Deno.env.delete('DEEPSEEK_API_KEY') : Deno.env.set('DEEPSEEK_API_KEY', was);
   }
   return sent;
};
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: 'a copy of a paper gets its checks: their own name, nothing read twice', ...opts, fn: async () => {
   const f = fake(false);
   const sent = await keep(f.svc, slip('LINA S VILLAR'), null);
   const saved = f.rpcs.find((r) => r.fn === 'document_scan_checked');
   assertEquals([saved.args.p_id, saved.args.p_checks.hold, saved.args.p_holder, saved.args.p_read], [SCAN, [], null, null]);
   assertEquals(sent.filter((u) => /ocr/.test(u)).length, 0);
   assertEquals(f.filters.includes('document_scans.neq:user_id') && f.filters.includes('income_documents.overlaps:file_hashes'), true);
   // And each file its three answers for the viewer. The shared reader did not look at it (no switch here): no answer on the name.
   const { p_rows, p_by } = f.rpcs.find((r) => r.fn === 'save_file_checks').args;
   assertEquals([p_rows, p_by], [[{ path: 'a/1.png', ai: { state: 'ok' }, dates: { state: 'ok' } }], 'code']);
} });

Deno.test({ name: 'a PDF with a password on it: never "no AI stamp"', ...opts, fn: async () => {
   const f = fake(false);
   const bytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj <</Encrypt 5 0 R>>');
   await keepDocumentScan(f.svc, { userId: U, origin: 'statement', slot: 's', paths: ['a/1.pdf'], doc: slip('LINA S VILLAR'), bytes: [bytes], holderName: null } as Any);
   assertEquals(f.rpcs.find((r) => r.fn === 'save_file_checks').args.p_rows[0].ai.state, 'cannot');
} });

Deno.test({ name: 'a paper our reader could not use gets them too', ...opts, fn: async () => {
   const f = fake(false);
   await keep(f.svc, { ...slip('LINA S VILLAR'), readable: false }, null);
   assertEquals(f.rpcs.find((r) => r.fn === 'save_file_checks').args.p_rows.map((r: Any) => [r.path, r.ai.state, r.dates.state]), [['a/1.png', 'ok', 'cannot']]);
} });

Deno.test({ name: 'the same file from another account, and a name the second reader cannot settle: both wait for a person', ...opts, fn: async () => {
   const f = fake(true);
   await keep(f.svc, slip('LIMA S VELLAR'), null);
   const { p_checks, p_read, p_holder } = f.rpcs.find((r) => r.fn === 'document_scan_checked').args;
   assertEquals([p_checks.hold, p_read.says, p_holder], [['name_unsure', 'reused'], 'unsure', null]);
} });

Deno.test('an older proof of income: the name put right takes the wrong warning and the question with it', () => {
   const row = {
      id: 'd', user_id: U, doc_type: 'payslip', created_at: '', extracted: null, metrics: null, files: null, memo: 'x', answers: [],
      flags: [{ code: 'name_mismatch', severity: 'red', detail: 'x' }, { code: 'one_big_deposit', severity: 'orange', detail: 'y' }],
      checks: [{ key: 'identity', label: 'Name matches ID', status: 'fail', notes: ['x'] }],
      questions: [{ id: 'n1' }, { id: 'p1' }]
   } as Any;
   const right = { ...slip('LINA S VILLAR'), name_read: { first: 'LIMA S VELLAR', second: 'LINA S VILLAR', says: 'theirs' as const } };
   const next = withNameSettled(row, right, 'Lina Santos Villar') as Any;
   assertEquals([next.flags.map((f: Any) => f.code), next.checks[0].status, next.questions, next.risk], [['one_big_deposit', 'name_read_again'], 'pass', [{ id: 'p1' }], 'orange']);
   const other = { ...slip('CARLO TORRES'), name_read: { first: 'CARLO TORRES', second: 'CARLO TORRES', says: 'other' as const } };
   assertEquals(Object.keys(withNameSettled(row, other, 'Lina Santos Villar')), ['extracted']);
});

/** An unreadable picture on a link, with what the shared reader copies off it → the checks saved on its copy. */
const unreadableOnLink = async (copied: Any) => {
   const f = fake(false);
   const from = f.svc.from;
   f.svc.from = (t: string) => {
      const c = from(t);
      if (t === 'telegram_bot_settings') c.maybeSingle = () => Promise.resolve({ data: { value: 'observe' }, error: null });
      if (t === 'users') c.maybeSingle = () => Promise.resolve({ data: null, error: null });
      if (t === 'linked_account_alerts') c.maybeSingle = () => Promise.resolve({ data: null, error: null });
      return c;
   };
   f.svc.rpc = ((was: Any) => (fn: string, args: Any) => (/gemini/i.test(fn) ? Promise.resolve({ data: 'k', error: null }) : was(fn, args)))(f.svc.rpc);
   Deno.env.set('GEMINI_API_KEY', 'k');
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(copied) }] } }] }))) as typeof fetch;
   try {
      await keepDocumentScan(f.svc, { userId: U, origin: 'proof_request', slot: 's', paths: ['a/1.jpg'], doc: { readable: false, doc_type: 'other', transactions: [] }, bytes: [new Uint8Array([0xff, 0xd8, 1, 2])], holderName: null } as Any);
   } finally {
      globalThis.fetch = real;
   }
   return f.rpcs.find((r) => r.fn === 'document_scan_checked')?.args.p_checks;
};
Deno.test({ name: 'an unreadable paper that says itself it is a sample still gets its label', ...opts, fn: async () => {
   const saved = await unreadableOnLink({ lines: ['SAMPLE PAYSLIP • NOT AN OFFICIAL PAYROLL DOCUMENT'] });
   assertEquals([saved?.hold, saved?.sample.length], [['sample'], 1]);
} });

Deno.test({ name: 'an unreadable picture with only an example address on it: held on its saved copy, with the address', ...opts, fn: async () => {
   const saved = await unreadableOnLink({ lines: [], addresses: ['123 Business Avenue, New York, NY'], company: null, paid: null });
   assertEquals([saved?.hold, saved?.made_up.length, saved?.made_up[0].includes('“123 Business Avenue, New York, NY”, and no company name')], [['made_up'], 1, true]);
   assertEquals(await unreadableOnLink({ lines: [], addresses: ['12 Mabini St, Cebu'], company: null, paid: null }), undefined);
} });

Deno.test('an unreadable paper with an AI stamp: saved and held; a page of a money history is told, not held', () => {
   const stamped = [new TextEncoder().encode('PNG trainedAlgorithmicMedia Created by Google Generative AI')];
   assertEquals(unreadChecks('proof_request', stamped, null)?.hold, ['edited']);
   const page = unreadChecks('statement', stamped, null);
   assertEquals([page?.hold, /AI-made/.test(page?.made_with ?? '')], [[], true]);
   assertEquals(unreadChecks('proof_request', [new Uint8Array([1, 2])], null), null);
   // "Sample" on the paper itself still goes first.
   assertEquals(unreadChecks('proof_request', stamped, { sample: { level: 'fake', words: ['SAMPLE'] }, printed: [] })?.hold.includes('sample'), true);
});

Deno.test('an unreadable paper with an example address or a PAID date to come: held on a link, only told on a page of a money history', () => {
   const print = { sample: null, printed: [{ addresses: ['123 Business Avenue, New York'], company: null, paid: { words: 'PAID', date: '2026-11-30', printed: 'Nov 30, 2026' } }] };
   const at = Date.parse('2026-11-27T04:00:00Z');
   const c = unreadChecks('proof_request', [], print, at);
   assertEquals([c?.hold, c?.made_up?.length], [['made_up'], 2]);
   assertEquals(holdWords(c)[0].startsWith('the paper says it was already paid (“PAID”) on 30 Nov'), true);
   const page = unreadChecks('statement', [], print, at);
   assertEquals([page?.hold, page?.made_up?.length], [[], 2]);
   assertEquals(unreadChecks('intake_card', [], { sample: null, printed: [{ addresses: ['12 Mabini St'], company: null }] }, at), null);
});
