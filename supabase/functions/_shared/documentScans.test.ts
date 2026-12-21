// deno test --no-lock supabase/functions/_shared/documentScans.test.ts
// The stored copy of a read (document_scans) and the reader's extra note: with the setting off the prompt and the
// parsed output are exactly as before; with it on, payslips also give their deduction lines, hire date and YTD.
// No DeepSeek, no database. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';

// documentScans.ts is imported BEFORE incomeDocs.ts on purpose: the two import each other (incomeDocs keeps the
// Documents page copy), and this order is the one statementRead.ts uses. If the cycle ever broke at load time,
// every test here would fail.
import {
   copyGeminiGraded,
   DOCUMENT_SCANS_KEY,
   GEMINI_COPY_FEATURE,
   keepDocumentScan,
   landingAfterScan,
   loadAccountHolderName,
   realHolderName,
   scanRow,
   scansFromRows,
   scansOnValue,
   SCAN_READER_VERSION
} from './documentScans.ts';
import { BILL_NOTE, type Extracted, normalizeExtracted, PAYSLIP_LIST_NOTE, PAYSLIP_RECHECK_NOTE, payslipAddsUp, pickRecheckedPayslip, readerNote, SCAN_NOTE } from './incomeDocs.ts';
import { STATEMENT_NOTE } from './statementRead.ts';

// What readIncomeDoc sent before document_scans existed: (opts.bill ? BILL_NOTE : '') + (opts.note ?? '').
const before = (o: { bill?: boolean; note?: string }) => (o.bill ? BILL_NOTE : '') + (o.note ?? '');
const CALLERS: Array<{ bill?: boolean; note?: string }> = [{}, { bill: true }, { bill: false, note: PAYSLIP_LIST_NOTE }, { note: STATEMENT_NOTE }, { bill: true, note: 'x' }];

Deno.test('setting off: the note sent to the reader is byte-identical to before', () => {
   for (const o of CALLERS) {
      assertEquals(readerNote(o), before(o));
      assertEquals(readerNote({ ...o, scan: false }), before(o));
      assertEquals(readerNote({ ...o, scan: undefined }), before(o));
   }
   assertEquals(readerNote(), '');
});

Deno.test('setting on: SCAN_NOTE is added once, last, after the caller notes', () => {
   for (const o of CALLERS) assertEquals(readerNote({ ...o, scan: true }), before(o) + SCAN_NOTE);
   assert(SCAN_NOTE.includes('"deduction_lines"') && SCAN_NOTE.includes('"hire_date"') && SCAN_NOTE.includes('"ytd_gross"'));
   assert(SCAN_NOTE.includes('never guess'));
   assert(SCAN_NOTE.startsWith('\n\n'));
});

const rawPayslip = {
   readable: true,
   doc_type: 'payslip',
   holder_name: 'Maria Santos',
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-15',
   payslip: {
      employer: 'ACME Trading',
      gross_pay: 12000,
      total_deductions: 3450,
      net_pay: 8550,
      deduction_sections: [{ label: 'Government Deductions', amount: 1450 }, { label: 'Loan Deductions', amount: 2000 }],
      deduction_lines: [{ label: 'SSS Contribution', amount: '450' }, { label: 'SSS Loan', amount: 1800 }, { label: 'bad', amount: 'x' }],
      hire_date: '2026-03-01',
      ytd_gross: '252,000'
   },
   fields: [],
   transactions: [],
   id_numbers: [{ type: 'SSS', value: '05-1234567-8' }]
};

Deno.test('setting off: normalizeExtracted keeps exactly today\'s payslip shape, even if the model sent extra keys', () => {
   const off = normalizeExtracted(rawPayslip);
   assertEquals(Object.keys(off.payslip ?? {}), ['employer', 'gross_pay', 'total_deductions', 'net_pay', 'deduction_sections']);
   assertEquals(JSON.stringify(normalizeExtracted(rawPayslip, { scan: false })), JSON.stringify(off));
});

Deno.test('setting on: the extra payslip keys are parsed; the arithmetic is untouched', () => {
   const on = normalizeExtracted(rawPayslip, { scan: true });
   assertEquals(on.payslip?.deduction_lines, [
      { label: 'SSS Contribution', amount: 450 },
      { label: 'SSS Loan', amount: 1800 }
   ]);
   assertEquals(on.payslip?.hire_date, '2026-03-01');
   assertEquals(on.payslip?.ytd_gross, 252000);
   assertEquals(on.payslip?.total_deductions, 3450);
   assertEquals(payslipAddsUp(on.payslip), true);
   // Keys the model left out stay absent; a garbled hire date is null.
   const bare = normalizeExtracted({ ...rawPayslip, payslip: { ...rawPayslip.payslip, deduction_lines: undefined, ytd_gross: undefined, hire_date: 'March 2026' } }, { scan: true });
   assertEquals(bare.payslip?.hire_date, null);
   assert(!('deduction_lines' in (bare.payslip ?? {})));
   // A payslip that doesn't add up still reconciles from its sections, extra keys or not.
   const off = normalizeExtracted({ ...rawPayslip, payslip: { ...rawPayslip.payslip, total_deductions: 1450 } }, { scan: true });
   assertEquals(off.payslip?.total_deductions, 3450);
   assertEquals(off.payslip?.deduction_lines?.length, 2);
});

Deno.test('the payslip re-check keeps the first read\'s extra keys when the second read has none', () => {
   const first = normalizeExtracted({ ...rawPayslip, payslip: { ...rawPayslip.payslip, total_deductions: 1000 } }, { scan: true }).payslip!;
   const again = normalizeExtracted({ ...rawPayslip, payslip: { employer: null, gross_pay: 12000, total_deductions: 3450, net_pay: 8550 } }).payslip!;
   const picked = pickRecheckedPayslip(first, again);
   assertEquals(picked.total_deductions, 3450);
   assertEquals(picked.employer, 'ACME Trading');
   assertEquals(picked.deduction_lines?.length, 2);
   assertEquals(picked.hire_date, '2026-03-01');
   assertEquals(picked.rechecked, true);
   // Setting off (no extra keys anywhere): exactly the old result.
   const plainFirst = normalizeExtracted({ ...rawPayslip, payslip: { ...rawPayslip.payslip, total_deductions: 1000 } }).payslip!;
   assertEquals(pickRecheckedPayslip(plainFirst, again), { ...again, employer: 'ACME Trading', rechecked: true });
   assert(PAYSLIP_RECHECK_NOTE.length > 0);
});

Deno.test('scansOnValue: exactly "on"', () => {
   assert(scansOnValue('on'));
   for (const v of ['off', 'ON', ' on', 'test', '', null, undefined, true]) assert(!scansOnValue(v), String(v));
});

Deno.test('scanRow: the whole read kept, government ID numbers emptied, facts worked out', () => {
   const doc = normalizeExtracted(rawPayslip, { scan: true });
   assertEquals(doc.id_numbers?.length, 1);
   const row = scanRow({ userId: 'u1', preScreeningId: 'p1', origin: 'intake_card', slot: 'proof', paths: ['tok/intake-proof-1.jpg'], doc }, ['abc']);
   assertEquals(row.p_extracted.id_numbers, []);
   assertEquals(row.p_extracted.payslip, doc.payslip);
   assertEquals(row.p_origin, 'intake_card');
   assertEquals(row.p_slot, 'proof');
   assertEquals(row.p_doc_type, 'payslip');
   assertEquals(row.p_readable, true);
   assertEquals(row.p_reader_version, SCAN_READER_VERSION);
   assertEquals(row.p_model, 'deepseek-flash');
   assertEquals(row.p_file_hashes, ['abc']);
   assertEquals(row.p_facts.payslip?.deductions.map((d) => d.kind), ['tax_contribution', 'loan_advance']);
   // The read the caller holds is not changed.
   assertEquals(doc.id_numbers?.length, 1);
   // A read without id_numbers stays without the key.
   const plain: Extracted = { ...doc };
   delete plain.id_numbers;
   assert(!('id_numbers' in scanRow({ userId: null, preScreeningId: null, origin: 'statement', paths: [], doc: plain }, null).p_extracted));
});

Deno.test('keepDocumentScan: saves through the RPC with file hashes; a failure never throws', async () => {
   const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const ok = { rpc: (fn: string, args: Record<string, unknown>) => (calls.push({ fn, args }), Promise.resolve({ data: 'id', error: null })) };
   const doc = normalizeExtracted(rawPayslip);
   await keepDocumentScan(ok as never, { userId: 'u1', preScreeningId: null, origin: 'statement', paths: ['a'], doc, bytes: [new TextEncoder().encode('abc')] });
   assertEquals(calls.length, 1);
   assertEquals(calls[0].fn, 'document_scan_save');
   assertEquals(calls[0].args.p_file_hashes, ['ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad']);
   const warn = console.warn;
   console.warn = () => undefined;
   try {
      const failing = { rpc: () => Promise.resolve({ data: null, error: { message: 'scan too large' } }) };
      await keepDocumentScan(failing as never, { userId: null, preScreeningId: null, origin: 'statement', paths: [], doc });
      const throwing = {
         rpc: () => {
            throw new Error('network down');
         }
      };
      await keepDocumentScan(throwing as never, { userId: null, preScreeningId: null, origin: 'statement', paths: [], doc });
   } finally {
      console.warn = warn;
   }
});

Deno.test('keepDocumentScan: a history or payslip read on a team proof link works "where your pay arrives" out again', async () => {
   const history = { readable: true, doc_type: 'bank_statement', period_start: '2026-11-01', period_end: '2026-12-10', transactions: [] } as unknown as Extracted;
   const svc = fakeSvc({ income_documents: [], document_scans: [], borrower_statements: [], pre_screenings: [], pay_landings: [] });
   await keepDocumentScan(svc as never, { userId: 'u1', preScreeningId: null, origin: 'proof_request', slot: 'link-1', paths: ['u1/proof/a.jpg'], doc: history });
   assert(svc.reads.length > 0, 'the landing inputs were loaded');
   assert(svc.writes.some((w) => w.table === 'pay_landings'), JSON.stringify(svc.writes));
   // Other origins, other papers, unreadable reads, no user: nothing more.
   for (const s of [
      { origin: 'statement' as const, doc: history, userId: 'u1' },
      { origin: 'proof_request' as const, doc: { ...history, doc_type: 'bill' } as Extracted, userId: 'u1' },
      { origin: 'proof_request' as const, doc: { ...history, readable: false } as Extracted, userId: 'u1' },
      { origin: 'proof_request' as const, doc: history, userId: null }
   ]) {
      const quiet = fakeSvc({});
      await keepDocumentScan(quiet as never, { preScreeningId: null, paths: [], ...s });
      assertEquals([quiet.reads.length, quiet.writes.length], [0, 0]);
      assertEquals(landingAfterScan(s), false);
   }
   // A client with no table access (rpc only): saved, never an error.
   await keepDocumentScan({ rpc: () => Promise.resolve({ data: 'id', error: null }) } as never, {
      userId: 'u1', preScreeningId: null, origin: 'proof_request', paths: [], doc: history
   });
});

// ── Gap: the files Gemini grades (pre-screening) ───────────────────────────────────────────────────────────────
const FILE = { name: 'payslip.png', mime: 'image/png', bytes: new Uint8Array([1, 2, 3]) };
const A_DOC = { readable: true, doc_type: 'payslip', holder_name: 'Rosa Villanueva' } as unknown as Extracted;

Deno.test('copyGeminiGraded: off, no key or no open files = no extra read at all', () => {
   let calls = 0;
   const read = () => {
      calls++;
      return Promise.resolve({ doc: A_DOC });
   };
   assertEquals(copyGeminiGraded({ scans: false, apiKey: 'k', files: [FILE] }, read, () => {}), null);
   assertEquals(copyGeminiGraded({ scans: true, apiKey: undefined, files: [FILE] }, read, () => {}), null);
   assertEquals(copyGeminiGraded({ scans: true, apiKey: '', files: [FILE] }, read, () => {}), null);
   assertEquals(copyGeminiGraded({ scans: true, apiKey: 'k', files: [] }, read, () => {}), null);
   assertEquals(calls, 0);
});

Deno.test('copyGeminiGraded: on = one read with the scan note and its own usage label, the copy kept', async () => {
   const seen: unknown[] = [];
   const kept: Extracted[] = [];
   const work = copyGeminiGraded(
      { scans: true, apiKey: 'k', files: [FILE] },
      (key, files, opts) => {
         seen.push({ key, files: files.length, opts });
         return Promise.resolve({ doc: A_DOC });
      },
      (doc) => kept.push(doc)
   );
   // Nothing has run yet: the caller (the grade) carries on first.
   assertEquals(seen, []);
   await work;
   assertEquals(seen, [{ key: 'k', files: 1, opts: { scan: true, feature: GEMINI_COPY_FEATURE } }]);
   assertEquals(kept, [A_DOC]);
   assert(GEMINI_COPY_FEATURE.length <= 40 && GEMINI_COPY_FEATURE !== 'income_read');
});

Deno.test('copyGeminiGraded: a failing, empty or never-ending read never throws and never blocks the caller', async () => {
   const kept: Extracted[] = [];
   const keep = (doc: Extracted) => kept.push(doc);
   await copyGeminiGraded({ scans: true, apiKey: 'k', files: [FILE] }, () => Promise.reject(new Error('DeepSeek 500')), keep);
   await copyGeminiGraded({ scans: true, apiKey: 'k', files: [FILE] }, () => { throw new Error('sync boom'); }, keep);
   await copyGeminiGraded({ scans: true, apiKey: 'k', files: [FILE] }, () => Promise.resolve({ doc: null }), keep);
   await copyGeminiGraded({ scans: true, apiKey: 'k', files: [FILE] }, () => Promise.resolve({ doc: A_DOC }), () => { throw new Error('save boom'); });
   assertEquals(kept, []);
   // A read that never answers: the call still returns at once (the grade is never awaited on it).
   const t0 = Date.now();
   const hanging = copyGeminiGraded({ scans: true, apiKey: 'k', files: [FILE] }, () => new Promise(() => {}), keep);
   assert(hanging instanceof Promise);
   assert(Date.now() - t0 < 50);
});

Deno.test('realHolderName: the ID check name, else a typed name of 2+ words, never a one-word name', () => {
   assertEquals(realHolderName('Rosa Villanueva', 'rosie'), 'Rosa Villanueva');
   assertEquals(realHolderName(null, 'Rosa  Villanueva'), 'Rosa  Villanueva');
   assertEquals(realHolderName(null, 'Rosa'), null);
   assertEquals(realHolderName('', '  '), null);
   assertEquals(realHolderName(undefined, undefined), null);
});

Deno.test('keepDocumentScan: a holder name still on its way is waited for in the background; a failed one = no name', async () => {
   const rows: Array<Record<string, unknown>> = [];
   const svc = { rpc: (_fn: string, args: Record<string, unknown>) => (rows.push(args), Promise.resolve({ data: 'id', error: null })) };
   const doc = {
      ...A_DOC,
      holder_name: null,
      doc_type: 'gcash_history',
      payslip: null,
      transactions: [{ date: '2026-11-05', amount: 2500, description: 'Received GCash from ROSA VILLANUEVA', balance: null, page: 1, source_text: '' }]
   } as unknown as Extracted;
   const base = { userId: null, preScreeningId: null, origin: 'intake_card' as const, paths: ['p'], doc };
   await keepDocumentScan(svc as never, { ...base, holderName: Promise.resolve('Rosa Villanueva') });
   await keepDocumentScan(svc as never, { ...base, holderName: Promise.reject(new Error('down')) });
   const cash = (r: Record<string, unknown>) => (r.p_facts as { cash_in: unknown[] }).cash_in.length;
   assertEquals(rows.map(cash), [1, 0]);
});

Deno.test('import order: incomeDocs works when documentScans.ts is loaded first', () => {
   assertEquals(typeof keepDocumentScan, 'function');
   assertEquals(readerNote({ scan: true }), SCAN_NOTE);
   assertEquals(scanRow({ userId: null, preScreeningId: null, origin: 'income_doc', paths: [], doc: A_DOC }, null).p_model, 'deepseek-flash');
});

Deno.test('scansFromRows: on only when the folded-in row says exactly "on"', () => {
   assert(scansFromRows([{ key: 'kyc_alert_chat_id', value: '-100' }, { key: DOCUMENT_SCANS_KEY, value: 'on' }]));
   for (const rows of [[{ key: DOCUMENT_SCANS_KEY, value: 'off' }], [{ key: DOCUMENT_SCANS_KEY, value: 'ON' }], [{ key: 'kyc_alert_chat_id', value: 'on' }], [], null, undefined, 'on', {}]) {
      assert(!scansFromRows(rows), JSON.stringify(rows));
   }
});

Deno.test('loadAccountHolderName: the ID name in hand = no query; else newest ID check, else a 2-word typed name; errors = null', async () => {
   const asked: string[] = [];
   const svc = (kyc: unknown, ps: unknown, fail = false) => ({
      from: (table: string) => {
         asked.push(table);
         if (fail) throw new Error('down');
         const data = table === 'kyc_identities' ? kyc : ps;
         const b: Record<string, unknown> = {};
         for (const m of ['select', 'eq', 'not', 'order', 'limit']) b[m] = () => b;
         b.maybeSingle = () => Promise.resolve({ data, error: null });
         return b;
      }
   });
   assertEquals(await loadAccountHolderName(svc(null, null) as never, 'u1', 'Lito Ramos'), 'Lito Ramos');
   assertEquals(asked, []);
   assertEquals(await loadAccountHolderName(svc({ full_name: 'Lito Ramos' }, { name: 'Lito R' }) as never, 'u1'), 'Lito Ramos');
   assertEquals(asked.sort(), ['kyc_identities', 'pre_screenings']);
   asked.length = 0;
   // The caller looked and there is no ID name (null): only the pre-screening is asked.
   assertEquals(await loadAccountHolderName(svc(null, { name: 'Lito Ramos' }) as never, 'u1', null), 'Lito Ramos');
   assertEquals(asked, ['pre_screenings']);
   assertEquals(await loadAccountHolderName(svc(null, { name: 'Lito' }) as never, 'u1'), null);
   assertEquals(await loadAccountHolderName(svc(null, null, true) as never, 'u1'), null);
});
