// deno test --no-lock supabase/functions/_shared/statementRead.test.ts
// The statement read (check-loan-input kind statement_read) with invented statements: no DeepSeek, no
// database. Locked PDFs are made in the test and opened by the real pdf library (unpdf / pdf.js).
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { toPhp } from './foreignPay.ts';
import type { Extracted, IncomeProofRead } from './incomeDocs.ts';
import { readIncomeDoc } from './incomeDocs.ts';
import { addDays, manilaToday } from './statementCoverage.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';
import { betterRead, classifyRead, docKindOf, docWordOf, type FileOut, openPdfWithUnpdf, undatedList, readStatementFiles, type StatementDeps, statementDeps, type StatementRowLite } from './statementRead.ts';
import { setMainAi } from './mainAi.ts';

// Another test file may have set SUPABASE_URL: the switch is never looked up here.
setMainAi({ gemini: false, key: null });

const UID = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const SID = '10000000-0000-4000-8000-000000000001';
const TOKEN = 'a'.repeat(32);
const TODAY = '2026-11-30';

type Tx = Extracted['transactions'][number];
const tx = (date: string, amount: number, description: string): Tx => ({ date, amount, description, balance: null, page: 1, source_text: `${date} ${description} ${amount}` });
const days = (from: number, to: number, f: (d: string) => Tx[]) => {
   const out: Tx[] = [];
   for (let d = from; d <= to; d++) out.push(...f(`2026-11-${String(d).padStart(2, '0')}`));
   return out;
};
const doc = (over: Partial<Extracted>): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: 'Juan Dela Cruz',
   institution: 'GCash',
   currency: 'PHP',
   period_start: null,
   period_end: null,
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions: [],
   visual_anomalies: [],
   ...over
});
const readOf = (d: Extracted): { read: IncomeProofRead; doc: Extracted } => ({
   read: {
      readable: d.readable,
      problem: d.readable ? null : d.unreadable_reason,
      doc_type: d.doc_type,
      holder_name: d.holder_name,
      institution: d.institution,
      currency: d.currency,
      period_start: d.period_start,
      period_end: d.period_end,
      months_covered: 1,
      transactions: d.transactions.length,
      monthly_in: null,
      monthly_income_usd: null,
      net_pay: d.payslip?.net_pay ?? null,
      warnings: []
   },
   doc: d
});

/** In-memory deps. `files` maps a path to its bytes; `reads` maps a file's text marker to what the "AI" reads. */
const world = (opts: {
   files: Record<string, Uint8Array<ArrayBuffer>>;
   reads: Record<string, Extracted>;
   row?: Partial<StatementRowLite>;
   names?: string[];
   phones?: string[];
   birthdate?: string | null;
   /** EVIDENCE: the asksOn dep (absent = the dep is absent, as before this change). */
   asksOn?: StatementDeps['asksOn'];
   /** EVIDENCE: intake_save_read refuses a read that carries asks (as if it were too long). */
   refuseAsks?: boolean;
   /** The photo's betting read (absent = the dep is absent, as before 2026-12-16). */
   photoGambling?: StatementDeps['photoGambling'];
}) => {
   const state = {
      row: { id: SID, user_id: UID, status: 'open', context: 'loan_request', pre_screening_id: null, source_app: null, files: [], ...(opts.row ?? {}) } as StatementRowLite,
      draft: [] as Tx[],
      saved: [] as Array<{ files: unknown; summary: Record<string, unknown> }>,
      intake: [] as Array<{ id: string; read: unknown }>,
      /** EVIDENCE: follow-up answers by row key; a 'gcash' read saved clears the gcash ones (as intake_save_read does). */
      answers: {} as Record<string, string>,
      passwordsSeen: [] as Array<string | null>
   };
   const textOf = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
   const deps: StatementDeps = {
      today: () => TODAY,
      loadStatement: async (id) => (id === state.row.id ? state.row : null),
      openPreScreening: async (u) => (u === UID ? { id: 'ps-1', token: TOKEN } : null),
      download: async (_b, path) => (opts.files[path] ? { mime: path.endsWith('.pdf') ? 'application/pdf' : 'image/png', bytes: opts.files[path] } : null),
      openPdf: openPdfWithUnpdf,
      read: async (file, password) => {
         state.passwordsSeen.push(password);
         // A locked PDF reaches the "AI" only opened: prove it by reading its text with the password.
         let marker = textOf(file.bytes);
         if (file.mime === 'application/pdf') {
            const { getDocumentProxy } = await import('npm:unpdf@1.8.1');
            const pdf = await getDocumentProxy(new Uint8Array(file.bytes), password ? { password } : undefined);
            const t = await (await pdf.getPage(1)).getTextContent();
            marker = (t.items as Array<{ str?: string }>).map((i) => i.str ?? '').join(' ');
         }
         const key = Object.keys(opts.reads).find((k) => marker.includes(k));
         if (!key) throw new Error('unknown file');
         return readOf(opts.reads[key]);
      },
      account: async () => ({ names: opts.names ?? ['Juan Dela Cruz'], phones: opts.phones ?? ['+63 917 123 4567'], birthdate: opts.birthdate ?? null }),
      lists: async () => ({ merchants: ['BingoPlus', 'Casino Plus'], lenders: ['Tala', 'JuanHand'] }),
      minDays: async () => 28,
      loadDraft: async () => state.draft,
      saveDraft: async (_id, rows) => {
         state.draft = rows;
      },
      saveRead: async (_id, files, summary) => {
         state.saved.push({ files, summary });
         state.row = { ...state.row, files: [...state.row.files, ...files] };
         return true;
      },
      saveIntakeRead: async (id, read) => {
         if (opts.refuseAsks && read && typeof read === 'object' && 'asks' in read) return false;
         state.intake.push({ id, read });
         state.answers = Object.fromEntries(Object.entries(state.answers).filter(([k]) => !/^(income:sender|income:cash_in|debts:deduction):gcash:|^debts:deduction_lump:gcash$/.test(k)));
         return true;
      },
      ...(opts.asksOn ? { asksOn: opts.asksOn } : {}),
      ...(opts.photoGambling ? { photoGambling: opts.photoGambling } : {})
   };
   return { deps, state };
};
const img = (marker: string) => new TextEncoder().encode(`PNG ${marker}`) as Uint8Array<ArrayBuffer>;
const P = (n: string) => `${UID}/statement-${n}`;

Deno.test('a 2-file statement with a gap: what she sees and what is still missing; a third file completes it', async () => {
   const { deps, state } = world({
      files: { [P('1.png')]: img('LATE'), [P('2.png')]: img('EARLY'), [P('3.png')]: img('MIDDLE') },
      reads: {
         LATE: doc({ transactions: days(12, 28, (d) => [tx(d, 400, 'Received from employer')]) }),
         EARLY: doc({ transactions: days(1, 5, (d) => [tx(d, 300, 'Received from employer')]) }),
         MIDDLE: doc({ transactions: [...days(6, 11, (d) => [tx(d, 100, 'Cash in')]), ...days(29, 30, (d) => [tx(d, 100, 'Cash in')])] })
      }
   });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png'), P('2.png')] });
   assert(r.ok);
   assertEquals(r.coverage.seen, [
      { from: '2026-11-01', to: '2026-11-05' },
      { from: '2026-11-12', to: '2026-11-28' }
   ]);
   assertEquals(r.coverage.need, [
      // Nothing after the 28th: the month ends there (quietUntil).
      { from: '2026-10-30', to: '2026-10-31' },
      { from: '2026-11-06', to: '2026-11-11' }
   ]);
   assert((state.saved[0].files as Array<{ on?: string }>).every((f) => f.on === '2026-11-30') && !JSON.stringify(r).includes('"on"'));
   assertEquals(r.coverage.days, 22);
   assertEquals(r.coverage.complete, false);
   assertEquals(r.problem, null);
   assertEquals(state.saved[0].summary.days_covered, 22);
   assertEquals(state.saved[0].summary.income_in_php, 17 * 400 + 5 * 300);
   const r2 = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('3.png')] });
   assert(r2.ok);
   assertEquals(r2.coverage.complete, true);
   assertEquals(r2.coverage.all, true);
   assertEquals(r2.coverage.need, []);
   assertEquals(state.saved[1].summary.days_covered, 30);
   assertEquals(state.saved[1].summary.income_in_php, 17 * 400 + 5 * 300 + 8 * 100);
});

// Two histories of one bank that can't both be true (paperClash.ts). All made up.
const POOR = doc({ doc_type: 'bank_statement', institution: 'SunnyBank', period_start: '2026-11-01', period_end: '2026-11-30', opening_balance: 60.5, closing_balance: 7.25, transactions: [{ ...tx('2026-11-03', -50, 'Fee'), balance: 10.5 }, { ...tx('2026-11-05', -3.25, 'Fee'), balance: 7.25 }] });
const RICH = doc({ doc_type: 'bank_statement', institution: 'SunnyBank', holder_name: null, period_start: '2026-11-01', period_end: '2026-11-30', closing_balance: 120000, transactions: [{ ...tx('2026-11-10', -8000, 'Sent'), balance: 40000 }, { ...tx('2026-11-12', 20000, 'Received'), balance: 60000 }, { ...tx('2026-11-28', 60000, 'Salary Credit'), balance: 120000 }] });
const clashIn = (files: unknown) => (files as Array<{ clash?: string }>).filter((f) => f.clash);

Deno.test('two histories of one bank that contradict each other: the money in is not counted, the team gets both numbers, the phone hears nothing', async () => {
   const { deps, state } = world({ files: { [P('a.png')]: img('POOR'), [P('b.png')]: img('RICH') }, reads: { POOR, RICH } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('a.png'), P('b.png')] });
   assert(r.ok);
   assertEquals(state.saved[0].summary.income_in_php, 0);
   const [one, ...more] = clashIn(state.saved[0].files);
   assertEquals(more, []);
   assertStringIncludes(one.clash!, 'money in ₱0 on one, ₱80,000 on the other; ₱7.25 left on one, ₱120,000 on the other');
   assertEquals(/clash|both be true|not counted/.test(JSON.stringify(r)), false);
   assertEquals(r.problem, null);
   // A later file that fits: still not counted while the other two are there.
   const later = world({ files: { [P('c.png')]: img('MORE') }, reads: { MORE: doc({ transactions: [tx('2026-11-29', 500, 'Cash in')] }) }, row: { files: state.row.files } });
   const r2 = await readStatementFiles(later.deps, UID, { statement_id: SID, paths: [P('c.png')] });
   assert(r2.ok);
   assertEquals([later.state.saved[0].summary.income_in_php, clashIn(later.state.saved[0].files).length], [0, 0]);
});

Deno.test('the other history came on another day or another way: the same; when it can not be loaded the read goes on', async () => {
   const { historySeen } = await import('./paperFindings.ts');
   const run = async (earlier: StatementDeps['earlier']) => {
      const { deps, state } = world({ files: { [P('b.png')]: img('RICH') }, reads: { RICH } });
      const r = await readStatementFiles({ ...deps, earlier }, UID, { statement_id: SID, paths: [P('b.png')] });
      assert(r.ok);
      return [state.saved[0].summary.income_in_php, clashIn(state.saved[0].files).length];
   };
   assertEquals(await run(() => Promise.resolve([historySeen('bank_statement', POOR)!])), [0, 1]);
   // Its own copy, saved a moment before.
   assertEquals(await run(() => Promise.resolve([historySeen('bank_statement', RICH)!])), [80000, 0]);
   assertEquals(await run(() => Promise.reject(new Error('down'))), [80000, 0]);
   assertEquals(await run(undefined), [80000, 0]);
});

Deno.test('a payment on a day still to come: on the row for the team, the money in stays, the phone hears nothing', async () => {
   const late = { ...tx('2026-12-20', 700, 'Cash in'), source_text: '20 Dec 2026 Cash in 700.00' };
   const { deps, state } = world({ files: { [P('a.png')]: img('LATE') }, reads: { LATE: doc({ transactions: [tx('2026-11-12', 500, 'Cash in'), late] }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('a.png')] });
   assert(r.ok);
   assertStringIncludes((state.saved[0].files as Array<{ made_up?: string }>)[0].made_up ?? '', 'A payment on it is dated 20 Dec 2026');
   assertEquals(/made_up|A payment on it/.test(JSON.stringify(r)), false);
   assert(Number(state.saved[0].summary.income_in_php) > 0);
});

Deno.test('an AI stamp in a file of the history, also one our reader could not use: on the row for the team, never in the reply', async () => {
   const stamped = img('trainedAlgorithmicMedia Created by Google Generative AI NOTREAD');
   const { deps, state } = world({ files: { [P('a.png')]: stamped, [P('b.png')]: img('RICH') }, reads: { NOTREAD: doc({ readable: false, transactions: [] }), RICH } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('a.png'), P('b.png')] });
   assert(r.ok);
   const files = state.saved[0].files as Array<{ ai_stamp?: true; problem?: string | null }>;
   assertEquals([files[0].ai_stamp, files[0].problem == null, files[1].ai_stamp], [true, false, undefined]);
   assertEquals(/ai_stamp|AI-made/.test(JSON.stringify(r)), false);
   assertEquals(state.saved[0].summary.income_in_php, 80000);
});

Deno.test('at sign-up such a history never stands in for the proof of income, and the flag does not say why', async () => {
   const [a, b] = [`${TOKEN}/intake-gcash-1.png`, `${TOKEN}/intake-gcash-2.png`];
   const { deps, state } = world({ files: { [a]: img('POOR'), [b]: img('RICH') }, reads: { POOR, RICH }, row: { context: 'registration', pre_screening_id: 'ps-1' } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [a, b] });
   assert(r.ok);
   assertEquals((state.intake[0].read as { thin?: { why: string } }).thin?.why, 'person');
});

Deno.test('registration: a photo from last year next to a new one is not a year of history', async () => {
   const [old, recent] = [`${TOKEN}/intake-gcash-1.png`, `${TOKEN}/intake-gcash-2.png`];
   const { deps, state } = world({
      files: { [old]: img('OLD'), [recent]: img('NEW') },
      reads: { OLD: doc({ transactions: [tx('2025-11-02', 100, 'Received'), tx('2025-11-04', 100, 'Received')] }), NEW: doc({ transactions: days(24, 30, (d) => [tx(d, 300, 'Received')]) }) },
      row: { context: 'registration', pre_screening_id: 'ps-1' }
   });
   assert((await readStatementFiles(deps, UID, { statement_id: SID, paths: [old, recent] })).ok);
   const read = state.intake[state.intake.length - 1].read as { shown_days?: number };
   assertEquals([state.saved[0].summary.days_covered, read.shown_days], [7, 7]);
});

Deno.test('page 1 prints the whole month but the last pages were not sent: counted to the last row, and the rest is asked for', async () => {
   const at = (date: string, amount: number, balance: number): Tx => ({ ...tx(date, amount, 'Transfer'), balance });
   const page1 = doc({ doc_type: 'bank_statement', period_start: '2026-11-01', period_end: '2026-11-30', opening_balance: 450, closing_balance: 3, transactions: [at('2026-11-01', 100, 550), at('2026-11-07', -50, 500)] });
   const page2 = doc({ doc_type: 'bank_statement', transactions: [at('2026-11-08', 300, 800), at('2026-11-14', -200, 600)] });
   const page3 = doc({ doc_type: 'bank_statement', transactions: [at('2026-11-15', -100, 500), at('2026-11-22', -497, 3)] });
   const { deps, state } = world({ files: { [P('1.png')]: img('ONE'), [P('2.png')]: img('TWO'), [P('3.png')]: img('THREE') }, reads: { ONE: page1, TWO: page2, THREE: page3 } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png'), P('2.png')] });
   assert(r.ok);
   assertEquals([r.coverage.days, r.coverage.complete, r.coverage.need], [14, false, [{ from: '2026-11-15', to: '2026-11-30' }]]);
   assertEquals([state.saved[0].summary.days_covered, state.saved[0].summary.date_to], [14, '2026-11-14']);
   assert(!JSON.stringify(r).includes('printed'));
   // The last page comes in a later send: it ends on the printed balance, so the quiet days after it count again.
   const all = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('3.png')] });
   assert(all.ok);
   assertEquals([all.coverage.days, all.coverage.complete], [30, true]);
});

Deno.test('a quiet account on one page, and rows without balances: the printed month still counts whole', async () => {
   const page = (balance: number | null, close: number) => doc({ doc_type: 'bank_statement', period_start: '2026-11-01', period_end: '2026-11-30', opening_balance: 450, closing_balance: close, transactions: [{ ...tx('2026-11-05', 100, 'Transfer'), balance }] });
   for (const d of [page(550, 550), page(null, 900)]) {
      const { deps } = world({ files: { [P('1.png')]: img('ONE') }, reads: { ONE: d } });
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png')] });
      assert(r.ok);
      assertEquals([r.coverage.days, r.coverage.complete], [30, true]);
   }
});

Deno.test('overlapping screenshots: the same rows are counted once', async () => {
   const rows = days(1, 30, (d) => [tx(d, 100, 'Received')]);
   const { deps, state } = world({ files: { [P('a.png')]: img('A'), [P('b.png')]: img('B') }, reads: { A: doc({ transactions: rows.slice(0, 20) }), B: doc({ transactions: rows.slice(10) }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('a.png'), P('b.png')] });
   assert(r.ok && r.coverage.all);
   assertEquals(state.saved[0].summary.income_in_php, 3000);
   assertEquals(state.draft.length, 30);
});

Deno.test('a payslip uploaded by mistake: wrong document, the word for it, no days counted', async () => {
   const { deps, state } = world({ files: { [P('p.png')]: img('SLIP') }, reads: { SLIP: doc({ doc_type: 'payslip', transactions: [], payslip: { employer: 'Acme', gross_pay: 9000, total_deductions: 500, net_pay: 8500 } }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('p.png')] });
   assert(r.ok);
   assertEquals(r.problem, 'wrong_doc');
   assertEquals(r.doc_word, 'payslip');
   assertEquals(r.doc_kind, 'payslip');
   assertEquals(r.files[0].doc_kind, 'payslip');
   assertEquals(r.coverage.days, 0);
   assertEquals(state.saved[0].summary.problems, ['wrong_doc']);
});

Deno.test('a statement in someone else\'s name: counted, flagged other_name, holder match false', async () => {
   const { deps, state } = world({ files: { [P('x.png')]: img('X') }, reads: { X: doc({ holder_name: 'Maria Santos', transactions: days(1, 30, (d) => [tx(d, 200, 'Received')]) }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('x.png')] });
   assert(r.ok);
   assertEquals(r.problem, 'other_name');
   assertEquals(r.coverage.complete, true);
   assertEquals(state.saved[0].summary.holder_match, false);
});

Deno.test('betting on 9 days: total, days, names, hold; other lenders repaid', async () => {
   const rows = [
      ...days(1, 30, (d) => [tx(d, 500, 'Received from employer')]),
      ...days(3, 11, (d) => [tx(d, -150, 'Payment to BingoPlus')]),
      tx('2026-11-15', -1200, 'Payment to Tala loan')
   ];
   const { deps, state } = world({ files: { [P('b.png')]: img('BET') }, reads: { BET: doc({ transactions: rows }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('b.png')] });
   assert(r.ok);
   const s = state.saved[0].summary;
   assertEquals(s.bet_days, 9);
   assertEquals(s.bet_total_php, 1350);
   assertEquals(s.bet_names, ['BingoPlus']);
   assertEquals(s.bet_hold, true);
   assertEquals(s.lender_out_php, 1200);
   assertEquals(s.lender_names, ['Tala']);
});

const LOCKED_LINES = ['GCash Transaction History', ...Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')} Received from employer 400.00`)];

Deno.test('a locked PDF opens with the password worked out from the account (GCash rule) and is read; the password is never kept', async () => {
   const pw = 'delacruz4567';
   const pdf = makeStatementPdf(LOCKED_LINES, pw);
   assertEquals((await openPdfWithUnpdf(pdf)).ok, false);
   const logs: string[] = [];
   const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
   for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...a: unknown[]) => void logs.push(a.map(String).join(' '));
   try {
      const { deps, state } = world({ files: { [P('s.pdf')]: pdf }, reads: { 'GCash Transaction History': doc({ transactions: days(1, 30, (d) => [tx(d, 400, 'Received from employer')]) }) }, row: { source_app: 'gcash' } });
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')] });
      assert(r.ok);
      assertEquals(r.problem, null);
      assertEquals(r.coverage.complete, true);
      assertEquals(state.passwordsSeen, [pw]);
      assertEquals(state.saved[0].summary.unlock, 'standard');
      assertEquals(state.saved[0].summary.unlock_surname_match, true);
      const everything = JSON.stringify({ r, saved: state.saved, draft: state.draft, row: state.row, logs });
      assert(!everything.includes(pw), 'the password shows up somewhere it must not');
      assert(!everything.includes('4567'), 'part of the password shows up somewhere');
   } finally {
      Object.assign(console, orig);
   }
});

Deno.test('a locked PDF in another surname falls to the ask; the typed password opens it once (surname differs)', async () => {
   const pw = 'reyes4567';
   const pdf = makeStatementPdf(LOCKED_LINES, pw);
   const { deps, state } = world({ files: { [P('s.pdf')]: pdf }, reads: { 'GCash Transaction History': doc({ holder_name: 'Juan Dela Cruz', transactions: days(1, 30, (d) => [tx(d, 400, 'Received')]) }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')] });
   assert(r.ok);
   assertEquals(r.problem, 'locked');
   assertEquals(r.locked_path, P('s.pdf'));
   assertEquals(state.passwordsSeen, []);
   assertEquals(state.saved[0].summary.unlock, 'failed');
   const wrong = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')], password: 'nope' });
   assert(wrong.ok && wrong.problem === 'locked');
   const ok = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')], password: pw });
   assert(ok.ok);
   assertEquals(ok.problem, null);
   assertEquals(state.saved[2].summary.unlock, 'typed');
   assertEquals(state.saved[2].summary.unlock_surname_match, false);
   assert(!JSON.stringify(state.saved).includes(pw));
});

Deno.test('a GCash PDF under another number: the number they type opens it (their surname + its last 4 digits); neither is kept', async () => {
   const pw = 'delacruz0134';
   const pdf = makeStatementPdf(LOCKED_LINES, pw);
   const logs: string[] = [];
   const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
   for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...a: unknown[]) => void logs.push(a.map(String).join(' '));
   try {
      const { deps, state } = world({ files: { [P('s.pdf')]: pdf }, reads: { 'GCash Transaction History': doc({ transactions: days(1, 30, (d) => [tx(d, 400, 'Received')]) }) }, row: { source_app: 'gcash' } });
      const noted: Array<{ password: string | null; typed: boolean }> = [];
      deps.locked = (n: { password: string | null; typed: boolean }) => void noted.push({ password: n.password, typed: n.typed });
      const first = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')] });
      assert(first.ok && first.problem === 'locked', 'our own numbers do not open it');
      const wrong = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')], password: '0917 555 9999' });
      assert(wrong.ok && wrong.problem === 'locked');
      const ok = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')], password: '+63 917 555 0134' });
      assert(ok.ok);
      assertEquals(ok.problem, null);
      assertEquals(state.passwordsSeen, [pw]);
      assertEquals(state.saved[2].summary.unlock, 'typed');
      assertEquals(state.saved[2].summary.unlock_surname_match, true);
      assertEquals(noted[2], { password: pw, typed: true });
      const everything = JSON.stringify({ ok, saved: state.saved, draft: state.draft, row: state.row, logs });
      for (const secret of [pw, '0134', '5550134']) assert(!everything.includes(secret), 'the number or the password shows up somewhere it must not');
   } finally {
      Object.assign(console, orig);
   }
});

Deno.test('the real reader opens a locked PDF with the password and sends only its text to the AI (fetch stubbed)', async () => {
   const pw = 'delacruz4567';
   const pdf = makeStatementPdf(LOCKED_LINES, pw);
   const sent: string[] = [];
   const realFetch = globalThis.fetch;
   globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      sent.push(String(init?.body ?? ''));
      const out = { readable: true, doc_type: 'gcash_history', holder_name: 'Juan Dela Cruz', institution: 'GCash', currency: 'PHP', transactions: [{ date: '2026-11-01', description: 'Received from employer', amount: 400, page: 1, source_text: '2026-11-01 Received from employer 400.00' }] };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }], usage: {} }), { status: 200 });
   }) as typeof fetch;
   try {
      const locked = await readIncomeDoc('test-key', [{ name: 'file-1.pdf', mime: 'application/pdf', bytes: pdf }]);
      assertEquals(locked.read.readable, false, 'without the password it is still refused as before');
      assertEquals(sent.length, 0);
      const opened = await readIncomeDoc('test-key', [{ name: 'file-1.pdf', mime: 'application/pdf', bytes: pdf }], { passwords: { 'file-1.pdf': pw }, maxPages: 12 });
      assertEquals(opened.read.readable, true);
      assertEquals(opened.doc?.transactions.length, 1);
      assertEquals(sent.length, 1);
      assert(sent[0].includes('2026-11-30 Received from employer 400.00'), 'the AI got the opened text');
      assert(!sent[0].includes(pw), 'the password never reaches the AI');
   } finally {
      globalThis.fetch = realFetch;
   }
});

Deno.test('only the caller\'s own open statement, own folders, at most 6 files a call', async () => {
   const { deps, state } = world({ files: {}, reads: {} });
   assertEquals(await readStatementFiles(deps, OTHER, { statement_id: SID, paths: [`${OTHER}/statement-1.png`] }), { ok: false, error: 'not_found' });
   assertEquals(await readStatementFiles(deps, UID, { statement_id: SID, paths: [`${OTHER}/statement-1.png`] }), { ok: false, error: 'bad_path' });
   assertEquals(await readStatementFiles(deps, UID, { statement_id: SID, paths: [`${UID}/../x/statement-1.png`] }), { ok: false, error: 'bad_path' });
   assertEquals(await readStatementFiles(deps, UID, { statement_id: SID, paths: [`${'b'.repeat(32)}/intake-gcash-1.png`] }), { ok: false, error: 'bad_path' });
   assertEquals(await readStatementFiles(deps, UID, { statement_id: SID, paths: Array.from({ length: 7 }, (_, i) => P(`${i}.png`)) }), { ok: false, error: 'bad_request' });
   assertEquals(await readStatementFiles(deps, UID, { statement_id: 'nope', paths: [P('1.png')] }), { ok: false, error: 'bad_request' });
   state.row = { ...state.row, status: 'complete' };
   assertEquals(await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png')] }), { ok: false, error: 'not_found' });
});

Deno.test('a missing upload and a blurry photo are problems, never a crash', async () => {
   const { deps } = world({ files: { [P('blur.png')]: img('BLUR') }, reads: { BLUR: doc({ readable: false, unreadable_reason: 'too blurry to read', transactions: [] }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('gone.png'), P('blur.png')] });
   assert(r.ok);
   assertEquals(r.files.map((f) => f.problem), ['upload_failed', 'unreadable']);
   assertEquals(r.problem, 'upload_failed');
});

Deno.test('our reader broke (no AI credit): the check failed, never "wrong document", and nothing is saved', async () => {
   const { deps, state } = world({ files: { [P('1.png')]: img('A'), [P('2.png')]: img('B') }, reads: { A: doc({}), B: doc({}) } });
   const read = deps.read;
   let n = 0;
   deps.read = async (file, password, opts) =>
      ++n === 1
         ? await read(file, password, opts)
         : { read: { ...(await read(file, password, opts)).read, readable: false, problem: 'DeepSeek 402: Insufficient Balance' }, doc: null, failed: true };
   assertEquals(await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png'), P('2.png')] }), { ok: false, error: 'read_failed' });
   assertEquals(state.saved.length, 0);
});

Deno.test('the month before last only: marked old (the card says what is still needed)', async () => {
   const rows: Tx[] = [];
   for (let d = 1; d <= 30; d++) rows.push(tx(`2026-09-${String(d).padStart(2, '0')}`, 100, 'Received'));
   const { deps } = world({ files: { [P('sep.pdf')]: makeStatementPdf(['September statement']) }, reads: { 'September statement': doc({ period_start: '2026-09-01', period_end: '2026-09-30', transactions: rows }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('sep.pdf')] });
   assert(r.ok);
   assertEquals(r.problem, 'old');
   assertEquals([r.coverage.days, r.coverage.complete, r.coverage.month], [0, false, undefined]);
   assertEquals(r.coverage.seen, []);
   assertEquals(r.coverage.need, [{ from: '2026-11-01', to: '2026-11-30' }]);
});

Deno.test('last month\'s full statement alone: enough, money in and betting from its first day', async () => {
   const rows: Tx[] = [tx('2026-11-02', 500, 'Received'), tx('2026-11-03', -300, 'Payment to BingoPlus'), tx('2026-11-28', 700, 'Received')];
   const extra = [tx('2026-12-05', 900, 'Received')];
   const { deps, state } = world({
      files: { [P('nov.pdf')]: makeStatementPdf(['November statement']), [P('dec.png')]: img('december page') },
      reads: { 'November statement': doc({ period_start: '2026-11-01', period_end: '2026-11-30', transactions: rows }), 'december page': doc({ transactions: extra }) }
   });
   deps.today = () => '2026-12-31';
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('nov.pdf')] });
   assert(r.ok);
   assertEquals(r.problem, null);
   assertEquals([r.coverage.days, r.coverage.complete, r.coverage.month], [30, true, { from: '2026-11-01', to: '2026-11-30' }]);
   assertEquals(state.saved[0].summary.income_in_php, 1200);
   assertEquals(state.saved[0].summary.bet_total_php, 300);
   // A page of December added later: still enough, and its money is not added to November's.
   const r2 = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('dec.png')] });
   assert(r2.ok);
   assertEquals(r2.coverage.complete, true);
   assertEquals(state.saved[1].summary.income_in_php, 1200);
});

Deno.test('registration: files in the pre-screening folder, the read saved as the income questions\' GCash history', async () => {
   const path = `${TOKEN}/intake-gcash-1.png`;
   const { deps, state } = world({ files: { [path]: img('REG') }, reads: { REG: doc({ transactions: days(1, 30, (d) => [tx(d, 300, 'Received from employer')]) }) }, row: { context: 'registration', pre_screening_id: 'ps-1' } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [path] });
   assert(r.ok && r.coverage.complete);
   assertEquals(state.intake.length, 1);
   assertEquals(state.intake[0].id, 'ps-1');
   const read = state.intake[0].read as { status: string; history?: { money_in: number } };
   assertEquals(read.status, 'read');
   assertEquals(read.history?.money_in, 9000);
   assert(r.intake_read);
});

Deno.test('other proof (passbook photo) is attached without a read', async () => {
   const { deps, state } = world({ files: {}, reads: {} });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('passbook.jpg')], mode: 'attach' });
   assert(r.ok);
   assertEquals(state.passwordsSeen, []);
   assertEquals((state.saved[0].files as Array<{ path: string }>)[0].path, P('passbook.jpg'));
});

Deno.test('classifyRead / docWordOf: bills, IDs and home screens are the wrong document; blur is unreadable', () => {
   assertEquals(docWordOf('other', 'Meralco electricity bill'), 'bill');
   assertEquals(docWordOf('other', 'A photo of a UMID ID card'), 'ID');
   const home = classifyRead(readOf(doc({ readable: false, doc_type: 'other', unreadable_reason: 'GCash home screen, ₱0 balance, no history', transactions: [] })), { accountNames: [] });
   assertEquals(home.problem, 'wrong_doc');
   assertEquals(home.docWord, 'photo');
   const blur = classifyRead(readOf(doc({ readable: false, doc_type: 'other', unreadable_reason: 'The image is blurry and cannot be read', transactions: [] })), { accountNames: [] });
   assertEquals(blur.problem, 'unreadable');
});

// Fix round 2026-11-30: the bank rules from the ID check's birthdate (BDO credit card Jan081985, Security Bank
// 08JAN1985) open a locked file with no ask; a birthdate we do not have tries nothing of the kind.
for (const [app, pw] of [['bdo', 'Jan081985'], ['security_bank', '08JAN1985'], [null, '08Jan1985']] as const) {
   Deno.test(`a locked ${app ?? 'unknown-provider'} PDF opens with the birthdate shape ${pw.replace(/\d/g, '#')}; never kept or logged`, async () => {
      const pdf = makeStatementPdf(LOCKED_LINES, pw);
      const logs: string[] = [];
      const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
      for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...a: unknown[]) => void logs.push(a.map(String).join(' '));
      try {
         const { deps, state } = world({
            files: { [P('s.pdf')]: pdf },
            reads: { 'GCash Transaction History': doc({ transactions: days(1, 30, (d) => [tx(d, 400, 'Received from employer')]) }) },
            row: { source_app: app },
            birthdate: '1985-01-08'
         });
         const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')] });
         assert(r.ok);
         assertEquals(r.problem, null);
         assertEquals(state.passwordsSeen, [pw]);
         assertEquals(state.saved[0].summary.unlock, 'standard');
         const everything = JSON.stringify({ r, saved: state.saved, draft: state.draft, row: state.row, logs });
         assert(!everything.includes(pw) && !everything.includes('1985'), 'the password shows up somewhere it must not');
      } finally {
         Object.assign(console, orig);
      }
   });
}
Deno.test('a bank PDF locked with a birthdate we do not have: no birthdate tries, straight to the ask', async () => {
   const pdf = makeStatementPdf(LOCKED_LINES, 'Jan081985');
   const { deps, state } = world({ files: { [P('s.pdf')]: pdf }, reads: {}, row: { source_app: 'bdo' }, birthdate: null });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')] });
   assert(r.ok);
   assertEquals(r.problem, 'locked');
   assertEquals(state.passwordsSeen, []);
});

Deno.test('doc_kind: what a wrong document was, from the reader\'s lead word or its words', () => {
   assertEquals(docKindOf('other', 'HOME: GCash home screen, ₱120 balance, no history'), 'home');
   assertEquals(docKindOf('other', 'RECEIPT: one Express Send'), 'receipt');
   assertEquals(docKindOf('other', 'QR: a GCash QR code'), 'qr');
   assertEquals(docKindOf('other', 'ID: a driver\'s license'), 'id');
   assertEquals(docKindOf('other', 'GCrypto home screen, ₱0 balance'), 'home');
   assertEquals(docKindOf('other', 'a single Sent transfer of ₱500'), 'receipt');
   assertEquals(docKindOf('other', 'a selfie'), 'id');
   assertEquals(docKindOf('payslip', null), 'payslip');
   assertEquals(docKindOf('remittance', ''), 'receipt');
   assertEquals(docKindOf('other', 'a picture of a cat'), 'other');
   assertEquals(docKindOf(null, null), 'other');
});

Deno.test('classifyRead: a GCash home screen is wrong_doc with doc_kind home (the reader\'s HOME lead)', () => {
   const read = { readable: false, problem: 'HOME: GCash home screen with the balance, no list', doc_type: 'other' } as unknown as IncomeProofRead;
   const c = classifyRead({ read, doc: null }, { accountNames: [] });
   assertEquals(c.problem, 'wrong_doc');
   assertEquals(c.docKind, 'home');
   const blurry = classifyRead({ read: { readable: false, problem: 'too blurry to read', doc_type: null } as unknown as IncomeProofRead, doc: null }, { accountNames: [] });
   assertEquals(blurry.problem, 'unreadable');
   assertEquals(blurry.docKind, undefined);
});

Deno.test('document_scans off: no scan option to the reader and nothing kept; on: each file read once with scan, its full read kept', async () => {
   const reads = { A: doc({ transactions: days(1, 15, (d) => [tx(d, 400, 'Received from ACME Trading')]) }), B: doc({ transactions: days(16, 30, (d) => [tx(d, 400, 'Received from ACME Trading')]) }) };
   const files = { [P('a.png')]: img('A'), [P('b.png')]: img('B') };
   const run = async (scans: boolean | undefined) => {
      const { deps, state } = world({ files, reads });
      const optsSeen: unknown[] = [];
      const kept: Array<{ origin: string; paths: string[]; doc: Extracted; preScreeningId: string | null; holderName?: string | null }> = [];
      const inner = deps.read;
      deps.read = (file, password, opts) => {
         optsSeen.push(opts);
         return inner(file, password);
      };
      if (scans !== undefined) {
         deps.scansOn = async () => scans;
         deps.saveScan = (s) => kept.push(s);
      }
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('a.png'), P('b.png')] });
      return { r, optsSeen, kept, state };
   };
   const missing = await run(undefined);
   const off = await run(false);
   const on = await run(true);
   assertEquals(missing.optsSeen, [undefined, undefined]);
   assertEquals(off.optsSeen, [undefined, undefined]);
   assertEquals(off.kept, []);
   // Off = the same reply and saves as without the setting at all.
   assertEquals(JSON.stringify(off.r), JSON.stringify(missing.r));
   assertEquals(JSON.stringify(off.state.saved), JSON.stringify(missing.state.saved));
   assertEquals(on.optsSeen, [{ scan: true }, { scan: true }]);
   assertEquals(on.kept.map((k) => [k.origin, k.paths, k.doc.transactions.length, k.holderName]), [
      ['statement', [P('a.png')], 15, 'Juan Dela Cruz'],
      ['statement', [P('b.png')], 15, 'Juan Dela Cruz']
   ]);
   // On changes nothing the borrower or the statement sees.
   assertEquals(JSON.stringify(on.r), JSON.stringify(missing.r));
   assertEquals(JSON.stringify(on.state.saved), JSON.stringify(missing.state.saved));
});

Deno.test('document_scans on: a save that throws never fails the read', async () => {
   const { deps } = world({ files: { [P('a.png')]: img('A') }, reads: { A: doc({ transactions: days(1, 30, (d) => [tx(d, 100, 'Received')]) }) } });
   deps.scansOn = async () => true;
   deps.saveScan = () => {
      throw new Error('boom');
   };
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('a.png')] });
   assert(r.ok && r.coverage.all);
});

// ── EVIDENCE read-then-ask: the GCash card's questions on a history sent at the statement step ────────────────────
Deno.test('registration: a statement of a few days, or one that ended weeks ago, is stamped too thin to be the proof', async () => {
   const path = `${TOKEN}/intake-gcash-1.png`;
   const reg = { context: 'registration', pre_screening_id: 'ps-1' } as const;
   const stampOf = async (transactions: Tx[]) => {
      const { deps, state } = world({ files: { [path]: img('REG') }, reads: { REG: doc({ transactions }) }, row: reg });
      await readStatementFiles(deps, UID, { statement_id: SID, paths: [path] });
      return (state.intake[0]?.read as { thin?: { why: string; days: number } } | undefined)?.thin ?? null;
   };
   // Two days of money in, right up to today: short.
   assertEquals(await stampOf(days(29, 30, (d) => [tx(d, 9000, 'Cash in')])), { why: 'short', days: 2 });
   // Three weeks of history that stop 16 days before today (TODAY = Nov 30): old.
   assertEquals((await stampOf(days(1, 14, (d) => [tx(d, 300, 'Received')])))?.why, 'old');
   // A full month up to today: no stamp.
   assertEquals(await stampOf(days(1, 30, (d) => [tx(d, 300, 'Received')])), null);
});

// Made-up Maria Santos's registration statement, in her pre-screening folder. Senders and cash-ins of ₱1,000 or more
// are asked about (intakeFollowups.ts asksOf), from the merged rows of every file sent so far.
type AskRead = { asks?: { list: Array<{ id: string; kind: string; php: number; date: string | null; text: string | null }>; employer: string | null }; statement?: boolean };
const REG = { context: 'registration', pre_screening_id: 'ps-1' } as const;
const G = (n: number) => `${TOKEN}/intake-gcash-${n}.png`;
const filler = days(1, 30, (d) => [tx(d, 300, 'Received from employer')]);
const lastIntake = (state: { intake: Array<{ read: unknown }> }) => state.intake[state.intake.length - 1].read as AskRead;
const on = async () => true;

Deno.test('statement step, switch on: one batch → the GCash card\'s questions on the saved read (gcash ids)', async () => {
   const seen: Array<[string, string]> = [];
   const { deps, state } = world({
      files: { [G(1)]: img('ONE') },
      reads: { ONE: doc({ holder_name: 'Maria Santos', transactions: [...filler, tx('2026-11-10', 6500, 'Received from Rosa Lim'), tx('2026-11-12', 3000, 'Cash in via 7-Eleven')] }) },
      row: REG,
      names: ['Maria Santos'],
      asksOn: async (u, ps) => (seen.push([u, ps]), true)
   });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [G(1)] });
   assert(r.ok);
   assertEquals(seen, [[UID, 'ps-1']]);
   const read = lastIntake(state);
   assertEquals(read.statement, true);
   assertEquals(read.asks?.list.map((a) => [a.id, a.kind, a.php, a.date, a.text]), [
      ['gcash:s0', 'sender', 6500, '2026-11-10', 'Rosa Lim'],
      ['gcash:c0', 'cash_in', 3000, '2026-11-12', null]
   ]);
   // The phone gets the same read that was saved.
   assertEquals(r.intake_read, read);
});

Deno.test('statement step, switch on: three batches → ONE list from the merged rows, replaced each time, never added to', async () => {
   const { deps, state } = world({
      files: { [G(1)]: img('B1'), [G(2)]: img('B2'), [G(3)]: img('B3') },
      reads: {
         B1: doc({ holder_name: 'Maria Santos', transactions: [...days(1, 10, (d) => [tx(d, 300, 'Received from employer')]), tx('2026-11-04', 2500, 'Received from Ben Torres')] }),
         B2: doc({ holder_name: 'Maria Santos', transactions: [...days(11, 20, (d) => [tx(d, 300, 'Received from employer')]), tx('2026-11-15', 7000, 'Received from Rosa Lim')] }),
         // B3 repeats Ben Torres's row (overlapping screenshots count once) and adds a cash in.
         B3: doc({ holder_name: 'Maria Santos', transactions: [...days(21, 30, (d) => [tx(d, 300, 'Received from employer')]), tx('2026-11-04', 2500, 'Received from Ben Torres'), tx('2026-11-25', 4000, 'Cash in via 7-Eleven')] })
      },
      row: REG,
      names: ['Maria Santos'],
      asksOn: on
   });
   for (const n of [1, 2, 3]) assert((await readStatementFiles(deps, UID, { statement_id: SID, paths: [G(n)] })).ok);
   assertEquals(state.intake.length, 3);
   assertEquals((state.intake[0].read as AskRead).asks?.list.map((a) => a.id), ['gcash:s0']);
   assertEquals((state.intake[1].read as AskRead).asks?.list.map((a) => [a.id, a.text]), [['gcash:s0', 'Rosa Lim'], ['gcash:s1', 'Ben Torres']]);
   // The last save: every batch's lines, biggest first, at most 3, each id once.
   const list = lastIntake(state).asks?.list ?? [];
   assertEquals(list.map((a) => [a.id, a.php, a.text]), [
      ['gcash:s0', 7000, 'Rosa Lim'],
      ['gcash:c0', 4000, null],
      ['gcash:s1', 2500, 'Ben Torres']
   ]);
   assertEquals(new Set(list.map((a) => a.id)).size, list.length);
});

Deno.test('statement step, switch on: sent again with other files → a new list, the old answers cleared', async () => {
   const first = world({
      files: { [G(1)]: img('OLD') },
      reads: { OLD: doc({ holder_name: 'Maria Santos', transactions: [...filler, tx('2026-11-10', 6500, 'Received from Rosa Lim')] }) },
      row: REG,
      names: ['Maria Santos'],
      asksOn: on
   });
   assert((await readStatementFiles(first.deps, UID, { statement_id: SID, paths: [G(1)] })).ok);
   assertEquals(lastIntake(first.state).asks?.list.map((a) => a.text), ['Rosa Lim']);
   // She answered "Not sure" about Rosa Lim (and something about her proof).
   first.state.answers = { 'income:sender:gcash:0': 'unsure', 'income:sender:proof:0': 'family' };
   // A new statement with other files (a fresh draft): the list is rebuilt from them alone; the gcash answer is gone.
   const SID2 = '10000000-0000-4000-8000-000000000002';
   const again = world({
      files: { [G(5)]: img('NEW') },
      reads: { NEW: doc({ holder_name: 'Maria Santos', transactions: [...filler, tx('2026-11-20', 9100, 'Received from Ben Torres')] }) },
      row: { ...REG, id: SID2 },
      names: ['Maria Santos'],
      asksOn: on
   });
   again.state.answers = first.state.answers;
   assert((await readStatementFiles(again.deps, UID, { statement_id: SID2, paths: [G(5)] })).ok);
   assertEquals(lastIntake(again.state).asks?.list.map((a) => [a.id, a.php, a.text]), [['gcash:s0', 9100, 'Ben Torres']]);
   assertEquals(again.state.answers, { 'income:sender:proof:0': 'family' });
});

Deno.test('statement step: switch off (or no dep) → no asks, the saved read exactly as before', async () => {
   const mk = (asksOn?: StatementDeps['asksOn']) =>
      world({
         files: { [G(1)]: img('ONE') },
         reads: { ONE: doc({ holder_name: 'Maria Santos', transactions: [...filler, tx('2026-11-10', 6500, 'Received from Rosa Lim')] }) },
         row: REG,
         names: ['Maria Santos'],
         asksOn
      });
   const none = mk();
   const off = mk(async () => false);
   const r1 = await readStatementFiles(none.deps, UID, { statement_id: SID, paths: [G(1)] });
   const r2 = await readStatementFiles(off.deps, UID, { statement_id: SID, paths: [G(1)] });
   assert(r1.ok && r2.ok);
   assertEquals('asks' in (lastIntake(none.state) as object), false);
   assertEquals(JSON.stringify(lastIntake(off.state)), JSON.stringify(lastIntake(none.state)));
   assertEquals(r2.intake_read, r1.intake_read);
});

Deno.test('statement step: no questions outside sign-up, and a save refused with them is saved again without', async () => {
   let asked = 0;
   const count = async () => (asked++, true);
   // The Documents page (loan request): no intake read at all, never asked.
   const loan = world({ files: { [P('1.png')]: img('L') }, reads: { L: doc({ transactions: [...filler, tx('2026-11-10', 6500, 'Received from Rosa Lim')] }) }, asksOn: count });
   assert((await readStatementFiles(loan.deps, UID, { statement_id: SID, paths: [P('1.png')] })).ok);
   assertEquals([asked, loan.state.intake.length], [0, 0]);
   // Too long with the asks: saved without them, and the phone gets what was saved.
   const big = world({
      files: { [G(1)]: img('ONE') },
      reads: { ONE: doc({ holder_name: 'Maria Santos', transactions: [...filler, tx('2026-11-10', 6500, 'Received from Rosa Lim')] }) },
      row: REG,
      asksOn: on,
      refuseAsks: true
   });
   const r = await readStatementFiles(big.deps, UID, { statement_id: SID, paths: [G(1)] });
   assert(r.ok);
   assertEquals(big.state.intake.length, 1);
   assertEquals('asks' in (lastIntake(big.state) as object), false);
   assertEquals(r.intake_read, lastIntake(big.state));
});

// The real asksOn (statementDeps): a stand-in database that records every query.
const fakeDb = (data: { settings: Record<string, string>; market: string | null; ps: Array<{ id: string; user_id: string; status: string; intake_flow: boolean }> }) => {
   const queries: string[] = [];
   const from = (table: string) => {
      const filters: Array<[string, unknown]> = [];
      let inKeys: string[] | null = null;
      const rows = () => {
         if (table === 'telegram_bot_settings') return Object.entries(data.settings).filter(([k]) => !inKeys || inKeys.includes(k)).map(([key, value]) => ({ key, value }));
         if (table === 'users') return [{ id: UID, market: data.market }];
         return data.ps as Array<Record<string, unknown>>;
      };
      const pick = () => rows().filter((r) => filters.every(([c, v]) => (r as Record<string, unknown>)[c] === v));
      const b = {
         select: () => b,
         eq: (c: string, v: unknown) => (filters.push([c, v]), b),
         in: (_c: string, keys: string[]) => ((inKeys = keys), b),
         maybeSingle: () => Promise.resolve({ data: pick()[0] ?? null, error: null }),
         then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve({ data: pick(), error: null }).then(ok, bad)
      };
      queries.push(table);
      return b;
   };
   return { svc: { from } as unknown as Parameters<typeof statementDeps>[0], queries };
};

Deno.test('statementDeps.asksOn: off asks the database nothing more; Indonesia, no open pre-screening → no; otherwise yes', async () => {
   const open = [{ id: 'ps-1', user_id: UID, status: 'open', intake_flow: true }];
   const off = fakeDb({ settings: {}, market: null, ps: open });
   const d0 = statementDeps(off.svc, undefined);
   await d0.lists();
   assertEquals(await d0.asksOn!(UID, 'ps-1'), false);
   assertEquals(off.queries, ['telegram_bot_settings']);

   const ph = fakeDb({ settings: { evidence_signup: 'on' }, market: null, ps: open });
   const d1 = statementDeps(ph.svc, undefined);
   await d1.lists();
   assertEquals(await d1.asksOn!(UID, 'ps-1'), true);
   assertEquals(ph.queries.filter((q) => q === 'telegram_bot_settings').length, 1);

   assertEquals(await statementDeps(fakeDb({ settings: { evidence_signup: 'on' }, market: 'ID', ps: open }).svc, undefined).asksOn!(UID, 'ps-1'), false);
   const sent = [{ id: 'ps-1', user_id: UID, status: 'sent', intake_flow: true }];
   assertEquals(await statementDeps(fakeDb({ settings: { evidence_signup: 'on' }, market: null, ps: sent }).svc, undefined).asksOn!(UID, 'ps-1'), false);
   assertEquals(await statementDeps(fakeDb({ settings: { evidence_signup: 'on' }, market: null, ps: [] }).svc, undefined).asksOn!(UID, 'ps-1'), false);
   assertEquals(await statementDeps(fakeDb({ settings: { evidence_signup: 'test', evidence_signup_test_user_ids: OTHER }, market: null, ps: open }).svc, undefined).asksOn!(UID, 'ps-1'), false);
   assertEquals(await statementDeps(fakeDb({ settings: { evidence_signup: 'test', evidence_signup_test_user_ids: UID }, market: null, ps: open }).svc, undefined).asksOn!(UID, 'ps-1'), true);
});

Deno.test('statementDeps.openPreScreening: not sent yet, or sent and not decided (the interview asks for the history then too); else none', async () => {
   const find = (rows: Array<Record<string, unknown>>) => {
      const b = { select: () => b, eq: () => b, order: () => b, limit: () => Promise.resolve({ data: rows, error: null }) };
      return statementDeps({ from: () => b } as unknown as Parameters<typeof statementDeps>[0], undefined).openPreScreening(UID);
   };
   const row = (id: string, status: string, team_decision: string | null = null) => ({ id, token: id.repeat(8), status, team_decision });
   assertEquals(await find([row('a', 'open')]), { id: 'a', token: 'aaaaaaaa' });
   assertEquals(await find([row('b', 'sent')]), { id: 'b', token: 'bbbbbbbb' });
   assertEquals(await find([row('c', 'graded')]), { id: 'c', token: 'cccccccc' });
   assertEquals(await find([row('d', 'graded', 'good')]), null);
   assertEquals(await find([row('e', 'failed')]), null);
   assertEquals(await find([]), null);
});

Deno.test('statement step, Indonesia / no open pre-screening: asksOn says no → no asks', async () => {
   const { deps, state } = world({
      files: { [G(1)]: img('ONE') },
      reads: { ONE: doc({ holder_name: 'Siti Rahma', transactions: [...filler, tx('2026-11-10', 6500, 'Received from Budi Santoso')] }) },
      row: REG,
      asksOn: async () => false
   });
   assert((await readStatementFiles(deps, UID, { statement_id: SID, paths: [G(1)] })).ok);
   assertEquals('asks' in (lastIntake(state) as object), false);
});

// ── EVIDENCE: the phone's mounted test uses what this handler really returns (src/test/fixtures/statementIntakeReads.json)
// Made-up Maria Santos, a job paid on the 15th and 30th. "pay": her pay lands on those days (the history then is the
// income proof too). "low": only ₱1,000 on each payday beside much more money in (the figure doesn't add up, so the
// proof card is still asked: cards.ts statementLooksOff). Run with
// WRITE_FIXTURE=1 to write the file again; otherwise the file must equal what the handler returns today.
Deno.test('statement step, switch on: the reads the phone test uses are what this handler returns', async () => {
   const run = async (rows: Tx[]) => {
      const { deps } = world({ files: { [G(1)]: img('FX') }, reads: { FX: doc({ holder_name: 'Maria Santos', transactions: rows }) }, row: REG, names: ['Maria Santos'], asksOn: on });
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [G(1)] });
      assert(r.ok && r.intake_read);
      return r.intake_read;
   };
   const extra = [tx('2026-11-28', 6500, 'Received from Rosa Lim'), tx('2026-11-09', 3000, 'Cash in via 7-Eleven')];
   const got = {
      pay: await run([tx('2026-11-15', 9000, 'Received from Acme Foods payroll'), tx('2026-11-30', 9000, 'Received from Acme Foods payroll'), ...extra]),
      low: await run([tx('2026-11-15', 1000, 'Received from Acme Foods payroll'), tx('2026-11-30', 1000, 'Received from Acme Foods payroll'), tx('2026-11-05', 4000, 'Cash in via 7-Eleven'), tx('2026-11-20', 6500, 'Received from Rosa Lim'), tx('2026-11-09', 3000, 'Cash in via 7-Eleven'), tx('2026-11-01', 200, 'Received')])
   };
   const file = new URL('../../../src/test/fixtures/statementIntakeReads.json', import.meta.url);
   const json = JSON.stringify(got, null, 3) + '\n';
   if (Deno.env.get('WRITE_FIXTURE')) await Deno.writeTextFile(file, json);
   assertEquals(JSON.parse(await Deno.readTextFile(file)), JSON.parse(json));
});

// A plain text PDF with one line per page (synthetic). Enough for pdf.js to read each page's text.
const manyPagePdf = (pageLines: string[]): Uint8Array<ArrayBuffer> => {
   const objs: string[] = [];
   const add = (body: string) => objs.push(body);
   add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
   const contents = pageLines.map((line) => {
      const stream = `BT /F1 9 Tf 40 780 Td (${line}) Tj ET`;
      return add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
   });
   const pagesId = objs.length + pageLines.length + 1;
   const kids = contents.map((c) => add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 842] /Contents ${c} 0 R /Resources << /Font << /F1 1 0 R >> >> >>`));
   add(`<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`);
   const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
   let out = '%PDF-1.4\n';
   const offsets: number[] = [];
   objs.forEach((o, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
   });
   const xref = out.length;
   out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
   out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
   return new TextEncoder().encode(out) as Uint8Array<ArrayBuffer>;
};

Deno.test('a long PDF: a listed gambling name past the page limit is still found, and stays through later calls', async () => {
   const { gamblingInLines, pdfLines } = await import('./statementGambling.ts');
   // 104 pages: over the reader's limit of 100, and page 103 has a bet.
   const lines = Array.from({ length: 104 }, (_, i) => (i === 0 ? 'LONGPDF Received from employer 500.00' : i === 102 ? '21 Nov 2026 Purchased BingoPlus -50.00' : `Purchased Sari Store ${i} -20.00`));
   const clean = days(1, 30, (d) => [tx(d, 500, 'Received from employer')]);
   const { deps, state } = world({ files: { [P('long.pdf')]: manyPagePdf(lines), [P('c.png')]: img('CLEAN') }, reads: { LONGPDF: doc({ transactions: clean }), CLEAN: doc({ transactions: clean }) } });
   deps.gamblingNames = async (bytes, password, own) => {
      const all = await pdfLines(bytes, password);
      return all ? [...new Set(gamblingInLines(all, ['BingoPlus', 'Casino Plus'], own).map((h) => h.name))] : null;
   };
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('long.pdf')] });
   assert(r.ok);
   assertEquals(state.saved[0].summary.page_capped, true);
   assertEquals(state.saved[0].summary.bet_total_php, 0);
   assertEquals(state.saved[0].summary.bet_names, ['BingoPlus']);
   // A later clean screenshot on the same statement does not wipe the name (the row now carries it).
   state.row = { ...state.row, bet_names: ['BingoPlus'], page_capped: true };
   const again = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('c.png')] });
   assert(again.ok);
   assertEquals(state.saved[1].summary.bet_names, ['BingoPlus']);
});

Deno.test('a long PDF whose text cannot be searched: said on the row for the team, never in the reply', async () => {
   const clean = days(1, 30, (d) => [tx(d, 500, 'Received from employer')]);
   const lines = Array.from({ length: 104 }, (_, i) => (i === 0 ? 'LONGPDF Received from employer 500.00' : `Purchased Sari Store ${i} -20.00`));
   const { deps, state } = world({ files: { [P('long.pdf')]: manyPagePdf(lines) }, reads: { LONGPDF: doc({ transactions: clean }) } });
   for (const search of [async () => null, async () => Promise.reject(new Error('cannot open'))]) {
      deps.gamblingNames = search;
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('long.pdf')] });
      assert(r.ok);
      assertEquals(state.saved.at(-1)!.files.at(-1)!.names_unchecked, true);
      assertEquals('names_unchecked' in r.files[0], false);
   }
   deps.gamblingNames = async () => [];
   assert((await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('long.pdf')] })).ok);
   assertEquals(state.saved.at(-1)!.files.at(-1)!.names_unchecked, undefined);
});

Deno.test('a short PDF is not scanned a second time; no dep = as before', async () => {
   let calls = 0;
   const clean = days(1, 30, (d) => [tx(d, 500, 'Received from employer')]);
   const { deps, state } = world({ files: { [P('s.pdf')]: manyPagePdf(['SHORTPDF Received from employer 500.00', 'Purchased BingoPlus -50.00']) }, reads: { SHORTPDF: doc({ transactions: clean }) } });
   deps.gamblingNames = async () => {
      calls += 1;
      return ['BingoPlus'];
   };
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('s.pdf')] });
   assert(r.ok);
   assertEquals(calls, 0);
   assertEquals(state.saved[0].summary.bet_names, []);
});

Deno.test('a 40-page PDF is read whole: not marked long, no second scan', async () => {
   let calls = 0;
   const clean = days(1, 30, (d) => [tx(d, 500, 'Received from employer')]);
   const lines = Array.from({ length: 40 }, (_, i) => (i === 0 ? 'MIDPDF Received from employer 500.00' : `Purchased Sari Store ${i} -20.00`));
   const { deps, state } = world({ files: { [P('m.pdf')]: manyPagePdf(lines) }, reads: { MIDPDF: doc({ transactions: clean }) } });
   deps.gamblingNames = async () => {
      calls += 1;
      return [];
   };
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('m.pdf')] });
   assert(r.ok);
   assertEquals(calls, 0);
   assertEquals(state.saved[0].summary.page_capped, false);
});

Deno.test('pages the AI could not read in time: marked, and every page checked for gambling names', async () => {
   const clean = days(1, 30, (d) => [tx(d, 500, 'Received from employer')]);
   const { deps, state } = world({ files: { [P('f.pdf')]: manyPagePdf(['SLOWPDF Received from employer 500.00', 'Purchased BingoPlus -50.00']) }, reads: { SLOWPDF: doc({ transactions: clean }) } });
   const read = deps.read;
   deps.read = async (file, password, opts) => ({ ...(await read(file, password, opts)), failedPages: 2 });
   deps.gamblingNames = async () => ['BingoPlus'];
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('f.pdf')] });
   assert(r.ok);
   assertEquals(state.saved[0].summary.page_capped, true);
   assertEquals(state.saved[0].summary.bet_names, ['BingoPlus']);
});

Deno.test('pages the AI could not read: the days of the file come from its own text, not from the one row that was read', async () => {
   const lines = Array.from({ length: 9 }, (_, i) => (i === 8 ? 'LASTPAGE' : `Payment to Shop ${i} 10.00`));
   lines[0] = 'NINEPDF Transaction History';
   const go = async (gamblingNames: StatementDeps['gamblingNames']) => {
      const { deps, state } = world({ files: { [P('n.pdf')]: manyPagePdf(lines) }, reads: { NINEPDF: doc({ transactions: [tx('2026-11-30', -10, 'Payment to Shop A')] }) } });
      const read = deps.read;
      deps.read = async (file, password, opts) => ({ ...(await read(file, password, opts)), failedPages: 8 });
      deps.gamblingNames = gamblingNames;
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('n.pdf')] });
      assert(r.ok);
      assertEquals('pages_failed' in r.files[0], false); // for the team, never in the reply
      const [{ from, to, pages_failed, problem, printed }] = state.saved[0].files as FileOut[];
      return { file: { from, to, pages_failed, problem, printed }, days: state.saved[0].summary.days_covered, capped: state.saved[0].summary.page_capped };
   };
   const month = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
   assertEquals(await go(async () => ({ names: [], days: month })), { file: { from: '2026-11-01', to: '2026-11-30', pages_failed: 8, problem: null, printed: undefined }, days: 30, capped: true });
   // The text has no days (a scan), the older shape, or no answer: the days of the rows that were read, as before.
   const one = { file: { from: '2026-11-30', to: '2026-11-30', pages_failed: 8, problem: null, printed: undefined }, days: 1, capped: true };
   assertEquals(await go(async () => ({ names: [], days: [] })), one);
   assertEquals(await go(async () => []), one);
   assertEquals(await go(async () => null), one);
   // What was read stays in it when it reaches further than the text.
   assertEquals((await go(async () => ({ names: [], days: month.slice(4, 20) }))).file, { from: '2026-11-05', to: '2026-11-30', pages_failed: 8, problem: null, printed: undefined });
});

Deno.test('betterRead: fewer pages left out, then more rows, else the first; a read that broke never wins', () => {
   const of = (failedPages: number | undefined, rows: number | null) => ({ failedPages, doc: rows === null ? null : { transactions: Array.from({ length: rows }) } });
   const second = (a: ReturnType<typeof of>, b: ReturnType<typeof of>) => betterRead(a, b) === b;
   assertEquals(second(of(8, 1), of(undefined, 90)), true);
   assertEquals(second(of(2, 50), of(4, 60)), false);
   assertEquals(second(of(2, 50), of(2, 60)), true);
   assertEquals(second(of(2, 50), of(2, 50)), false);
   assertEquals(second(of(9, null), of(2, 1)), true);
   // Broke before it counted a page: "0 left out" is not a better read.
   assertEquals(second(of(8, 1), of(undefined, null)), false);
   assertEquals(second(of(9, null), of(9, null)), false);
});

Deno.test('statementDeps.read: pages left out are read once more, and the better read is kept', async () => {
   const bytes = manyPagePdf(Array.from({ length: 9 }, (_, i) => `2026-11-0${i + 1} Payment to Shop A 10.00`));
   const real = globalThis.fetch;
   /** `works(round, page)`: does the batch that starts at this page answer in this round? */
   const go = async (works: (round: number, page: number) => boolean) => {
      const asked = new Map<number, number>();
      globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
         const page = Number(/Read pages (\d+)/.exec(init.body)?.[1]);
         const round = (asked.get(page) ?? 0) + 1;
         asked.set(page, round);
         if (!works(round, page)) return new Response('busy', { status: 503 });
         const answer = doc({ transactions: [tx(`2026-11-0${page}`, -10, 'Payment to Shop A')] });
         return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }] }));
      }) as unknown as typeof fetch;
      try {
         const r = await statementDeps(fakeDb({ settings: {}, market: null, ps: [] }).svc, 'k').read({ name: 'file-1.pdf', mime: 'application/pdf', bytes }, null);
         return { rounds: Math.max(...asked.values()), failedPages: r.failedPages, broke: r.failed === true, read: Boolean(r.doc) };
      } finally {
         globalThis.fetch = real;
      }
   };
   assertEquals(await go(() => true), { rounds: 1, failedPages: undefined, broke: false, read: true });
   assertEquals(await go((round, page) => round > 1 || page === 9), { rounds: 2, failedPages: undefined, broke: false, read: true });
   // Not one page the first time.
   assertEquals(await go((round) => round > 1), { rounds: 2, failedPages: undefined, broke: false, read: true });
   // The second try is worse: the first stays.
   assertEquals(await go((round, page) => round === 1 && page === 9), { rounds: 2, failedPages: 8, broke: false, read: true });
   assertEquals(await go(() => false), { rounds: 2, failedPages: 9, broke: true, read: false });
});

Deno.test('statementDeps.gamblingNames: also the days the rows of every page print', async () => {
   const [a, b] = [addDays(manilaToday(), -20), addDays(manilaToday(), -1)];
   const bytes = manyPagePdf(['Date and Time Description Debit Credit Balance', `${a} 01:49 AM Payment to Shop A 0000123 10.00 7.00`, `${b} 02:10 PM Payment to Shop B 0000124 5.00 2.00`]);
   const found = await statementDeps(fakeDb({ settings: {}, market: null, ps: [] }).svc, undefined).gamblingNames!(bytes, null, []);
   assertEquals(found && !Array.isArray(found) ? [found.names, found.days] : null, [[], [a, b]]);
});

Deno.test('a long scanned PDF: every page photo is read for listed names; unread pages are asked for again', async () => {
   const clean = days(1, 30, (d) => [tx(d, 500, 'Received from employer')]);
   const lines = Array.from({ length: 9 }, (_, i) => (i === 0 ? 'SCANPDF Received from employer 500.00' : `Purchased Sari Store ${i} -20.00`));
   const make = () => world({ files: { [P('s.pdf')]: manyPagePdf(lines), [P('t.pdf')]: manyPagePdf(lines.slice(0, 5)) }, reads: { SCANPDF: doc({ transactions: clean }) } });
   // Past the reader's 6 page photos: a listed name on a later page stops being missed.
   let w = make();
   w.deps.scanNames = async () => ({ names: ['Casino Plus'], unread: false });
   assert((await readStatementFiles(w.deps, UID, { statement_id: SID, paths: [P('s.pdf')] })).ok);
   assertEquals(w.state.saved[0].summary.bet_names, ['Casino Plus']);
   assertEquals(w.state.saved[0].summary.page_capped, true);
   // Pages nobody could read: not passed quietly.
   w = make();
   w.deps.scanNames = async () => ({ names: [], unread: true });
   const r = await readStatementFiles(w.deps, UID, { statement_id: SID, paths: [P('s.pdf')] });
   assert(r.ok);
   assertEquals(r.files[0].problem, 'unreadable');
   assertEquals(w.state.saved[0].summary.page_capped, false);
   // Not a scan (null), or short enough for the reader: nothing changes.
   w = make();
   let calls = 0;
   w.deps.scanNames = async () => {
      calls += 1;
      return null;
   };
   assert((await readStatementFiles(w.deps, UID, { statement_id: SID, paths: [P('s.pdf')] })).ok);
   assertEquals(calls, 1);
   assertEquals(w.state.saved[0].summary.page_capped, false);
   assert((await readStatementFiles(w.deps, UID, { statement_id: SID, paths: [P('t.pdf')] })).ok);
   assertEquals(calls, 1);
   // Long, no scan, and its text can't be searched (a broken text layer): the photo check looks at it. When that one could
   // not read it all the team is told, and nobody is asked for the same file again.
   w = make();
   w.deps.scanNames = async () => null;
   w.deps.photoGambling = async () => ({ files: 1, ok: false, lines: 3, listed: [], ai: [], error: 'not every page of a scan was read' });
   const drawn = await readStatementFiles(w.deps, UID, { statement_id: SID, paths: [P('s.pdf')] });
   assert(drawn.ok);
   assertEquals(drawn.files[0].problem, null);
   assertEquals((w.state.saved[0].files as Array<{ gambling?: { ok: boolean } }>)[0].gambling?.ok, false);
   // A real long scan is read once, by its own check.
   w = make();
   w.deps.scanNames = async () => ({ names: [], unread: false });
   w.deps.photoGambling = () => Promise.reject(new Error('read twice'));
   assert((await readStatementFiles(w.deps, UID, { statement_id: SID, paths: [P('s.pdf')] })).ok);
   assertEquals((w.state.saved[0].files as Array<{ gambling?: { ok: boolean } }>)[0].gambling?.ok, true);
});

// Some bank apps: the app prints the date once above each day's rows; a screenshot that starts mid-day has no
// date on it and was called "a photo".
Deno.test('a list page with no date on it is not a wrong document: unreadable on its own, kept beside a dated page', async () => {
   const said = 'OTHER: Bank app transaction list showing amounts and descriptions with no dates, balance, or holder name — cannot be dated to the last 30 days';
   assert(undatedList(said) && undatedList('NODATE: rows of a bank app list, the date line is not on this page'));
   assert(!undatedList('HOME: GCash home screen, no history') && !undatedList('RECEIPT: one transfer, no date'));
   const noDate = doc({ readable: false, doc_type: 'other', unreadable_reason: said, holder_name: null });
   const c = classifyRead(readOf(noDate), { accountNames: [] });
   assertEquals([c.problem, c.undated, c.docWord], ['unreadable', true, null]);
   // The reader returned the rows with date "" (what the note now asks for).
   const blankDates = doc({ doc_type: 'bank_statement', holder_name: null, transactions: [tx('', -5000, 'InstaPay Transfer'), tx('', 1000, 'ELINK PAYMENT')] });
   assertEquals(classifyRead(readOf(blankDates), { accountNames: [] }).undated, true);
   // A home screen is still the wrong document.
   assertEquals(classifyRead(readOf(doc({ readable: false, doc_type: 'other', unreadable_reason: 'HOME: balance screen', transactions: [] })), { accountNames: [] }).problem, 'wrong_doc');

   const dated = doc({ doc_type: 'bank_statement', holder_name: null, transactions: [tx('2026-11-23', -10000, 'InstaPay Transfer'), tx('2026-11-25', -14000, 'InstaPay Transfer')] });
   const files = { [P('a.png')]: img('NODATE-PAGE'), [P('b.png')]: img('DATED-PAGE') };
   const reads = { 'NODATE-PAGE': noDate, 'DATED-PAGE': dated };
   // On its own: the "I can't read this one" card (it asks for the whole page, with the dates), not "a photo".
   const r1 = await readStatementFiles(world({ files, reads }).deps, UID, { statement_id: SID, paths: [P('a.png')] });
   assert(r1.ok && r1.problem === 'unreadable' && r1.doc_kind === null);
   // Beside a dated page: both kept, no problem, the days from the dated page only.
   const r2 = await readStatementFiles(world({ files, reads }).deps, UID, { statement_id: SID, paths: [P('a.png'), P('b.png')] });
   assert(r2.ok && r2.problem === null);
   assertEquals(r2.ok && r2.files.map((f) => [f.problem, f.from, f.to]), [[null, null, null], [null, '2026-11-23', '2026-11-25']]);
   // After a dated page was saved earlier: the page with no date is kept too.
   const later = world({ files, reads, row: { files: [{ path: P('b.png'), from: '2026-11-23', to: '2026-11-25', problem: null }] } });
   const r3 = await readStatementFiles(later.deps, UID, { statement_id: SID, paths: [P('a.png')] });
   assert(r3.ok && r3.problem === null);
});

// ── Photos are also read line by line for betting (2026-12-16) ─────────────────────────────────────────────────
type Check = NonNullable<Awaited<ReturnType<NonNullable<StatementDeps['photoGambling']>>>>;
const checked = (over: Partial<Check> = {}): Check => ({ files: 1, ok: true, lines: 20, listed: [], ai: [], error: null, ...over });
const FIRST = 'EARLY';
const markerOf = (f: { bytes: Uint8Array }) => new TextDecoder('latin1').decode(f.bytes);
const twoShots = (photoGambling: StatementDeps['photoGambling']) =>
   world({
      files: { [P('1.png')]: img('EARLY'), [P('2.png')]: img('LATE') },
      reads: {
         EARLY: doc({ transactions: days(1, 15, (d) => [tx(d, 300, 'Received from employer')]) }),
         LATE: doc({ transactions: days(16, 30, (d) => [tx(d, 300, 'Received from employer')]) })
      },
      photoGambling
   });
// deno-lint-ignore no-explicit-any
const marks = (saved: any) => saved.files.map((f: any) => f.gambling);

Deno.test('photo betting read, found: the listed name joins bet_names although the amount reader saw ₱0; the borrower is not told', async () => {
   const { deps, state } = twoShots(async (f) => (markerOf(f).includes(FIRST) ? checked({ listed: [{ name: 'ArionPlay', count: 8 }], ai: ['New Site'] }) : checked()));
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png'), P('2.png')] });
   assert(r.ok);
   assertEquals(state.saved[0].summary.bet_total_php, 0);
   assertEquals(state.saved[0].summary.bet_names, ['ArionPlay']);
   assertEquals(marks(state.saved[0]), [{ ok: true, names: ['ArionPlay'], ai: ['New Site'] }, { ok: true }]);
   assert(!/gambl|ArionPlay|New Site/i.test(JSON.stringify(r.files)));
});

Deno.test('photo betting read, clean: both photos are marked as checked', async () => {
   const { deps, state } = twoShots(async () => checked());
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png'), P('2.png')] });
   assert(r.ok);
   assertEquals([state.saved[0].summary.bet_names, marks(state.saved[0])], [[], [{ ok: true }, { ok: true }]]);
});

Deno.test('photo betting read, failed: the file is still read and fine for the borrower, and marked as not checked', async () => {
   for (const fail of [async () => checked({ ok: false, lines: 0, error: 'gemini 402' }), async () => checked({ lines: 0 }), () => Promise.reject(new Error('down'))]) {
      const { deps, state } = twoShots(fail as StatementDeps['photoGambling']);
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png'), P('2.png')] });
      assert(r.ok);
      assertEquals([r.problem, r.coverage.complete], [null, true]);
      assertEquals(marks(state.saved[0]), [{ ok: false }, { ok: false }]);
   }
});

Deno.test('photo betting read: a name found in the first upload is still there after a second, clean one', async () => {
   const { deps, state } = twoShots(async (f) => (markerOf(f).includes(FIRST) ? checked({ listed: [{ name: 'ArionPlay', count: 8 }] }) : checked()));
   await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png')] });
   await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('2.png')] });
   assertEquals(state.saved.map((x) => x.summary.bet_names), [['ArionPlay'], ['ArionPlay']]);
});

// A foreign wallet (2026-12-27). Made-up people and amounts; the rate comes from foreignPay.ts.
const AUD = (n: number) => Math.round((toPhp(n, 'AUD') as number) * 100) / 100;
const wise = (over: Partial<Extracted>) => doc({ doc_type: 'bank_statement', institution: 'Wise', currency: 'AUD', ...over });

Deno.test('a Wise history in Australian dollars: money in is in pesos, never the bare number', async () => {
   const { deps, state } = world({
      files: { [P('1.png')]: img('WISE') },
      reads: { WISE: wise({ transactions: [...days(1, 30, (d) => [tx(d, -10, 'Coffee')]), tx('2026-11-14', 1_000, 'Received money from ACME PTY'), tx('2026-11-28', 1_000, 'Received money from ACME PTY')] }) }
   });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png')] });
   assert(r.ok);
   assertEquals(state.saved[0].summary.income_in_php, 2 * AUD(1_000));
   assertEquals(r.seen?.money_in, Math.round(2 * AUD(1_000)));
   // Plenty of money, but it is where pay lands: the phone still asks for the account they spend from.
   assert((r.seen?.money_in ?? 0) > 5_000);
   assertEquals(r.seen?.foreign, true);
});

Deno.test('a foreign account sent in two goes stays foreign; once a peso account is in, the usual rule', async () => {
   const half = (from: number, to: number) => wise({ transactions: days(from, to, (d) => [tx(d, 100, 'Received money from ACME PTY')]) });
   const { deps } = world({
      files: { [P('1.png')]: img('WISE-A'), [P('2.png')]: img('WISE-B'), [P('3.png')]: img('BANK') },
      reads: { 'WISE-A': half(1, 15), 'WISE-B': half(16, 30), BANK: doc({ doc_type: 'bank_statement', institution: 'Sample Bank', transactions: days(1, 30, (d) => [tx(d, 50, 'Small deposits')]) }) }
   });
   const seen = [];
   for (const p of ['1.png', '2.png', '3.png']) {
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P(p)] });
      assert(r.ok);
      seen.push(r.seen);
   }
   assertEquals(seen.map((x) => x?.foreign), [true, true, undefined]);
   assertEquals(seen.map((x) => x?.rows), [15, 30, 60]);
   assertEquals('foreign' in (seen[2] ?? {}), false);
});

Deno.test('a payment that came back is not money in: not in the total, not as pay on a payday, not taken off twice', async () => {
   const path = `${TOKEN}/intake-gcash-1.png`;
   const rows = [...days(1, 30, (d) => [tx(d, 500, 'Received from Sari Store')]), tx('2026-11-15', -9_000, 'Instapay transfer Ref 000001'), tx('2026-11-15', 9_000, 'Reversal of 000001'), tx('2026-11-20', -300, 'Payment to BingoPlus')];
   const go = async (transactions: Tx[]) => {
      const { deps, state } = world({ files: { [path]: img('BANK') }, reads: { BANK: doc({ doc_type: 'bank_statement', institution: 'Sample Bank', transactions }) }, row: { context: 'registration', pre_screening_id: 'ps-1' } });
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [path] });
      assert(r.ok);
      const read = state.intake[0].read as { monthly_php: number; clean_php?: number; payday_php?: unknown; pay_rows?: unknown[]; history: { money_in: number; largest_in: Array<{ php: number }> } };
      return { sum: state.saved[0].summary, seen: r.seen, read };
   };
   const got = await go(rows);
   assertEquals([got.sum.income_in_php, got.seen?.money_in, got.read.history.money_in], [15_000, 15_000, 15_000]);
   assertEquals(got.read.history.largest_in.map((x) => x.php), [500, 500, 500]);
   assertEquals([got.read.pay_rows, got.read.monthly_php, got.read.clean_php ?? 15_000], [[], 15_000, 15_000]);
   // The same as if the transfer had never been tried; the bet counts as before.
   const never = await go(rows.filter((t) => Math.abs(t.amount) !== 9_000));
   assertEquals([got.sum.income_in_php, got.sum.bet_total_php, got.read.payday_php], [never.sum.income_in_php, never.sum.bet_total_php, never.read.payday_php]);
   assertEquals(got.sum.bet_total_php, 300);
});

Deno.test('sign-up: a loan that landed on a payday is not their pay, also when it came in another photo', async () => {
   const [one, two] = [`${TOKEN}/intake-gcash-1.png`, `${TOKEN}/intake-gcash-2.png`];
   const small = days(1, 30, (d) => [tx(d, 500, 'Received from Sari Store')]);
   const go = async (loans: Tx[]) => {
      const { deps, state } = world({ files: { [one]: img('ONE'), [two]: img('TWO') }, reads: { ONE: doc({ transactions: [...small.slice(0, 15), ...loans.slice(0, 1)] }), TWO: doc({ transactions: [...small.slice(15), ...loans.slice(1)] }) }, row: { context: 'registration', pre_screening_id: 'ps-1' } });
      assert((await readStatementFiles(deps, UID, { statement_id: SID, paths: [one] })).ok);
      assert((await readStatementFiles(deps, UID, { statement_id: SID, paths: [two] })).ok);
      return state.intake[1].read as { payday_php?: unknown; pay_rows?: unknown[] };
   };
   const got = await go([tx('2026-11-15', 6_000, 'GLoan Disbursement'), tx('2026-11-29', 6_000, 'GLoan Disbursement')]);
   assertEquals([got.payday_php, got.pay_rows], [{}, []]);
   const without = await go([]);
   assertEquals([got.payday_php, got.pay_rows], [without.payday_php, without.pay_rows]);
});

Deno.test('sign-up, no pay found: the loan is not in their income figure; what came in on the statement stays as printed', async () => {
   const path = `${TOKEN}/intake-gcash-1.png`;
   const small = days(1, 30, (d) => [tx(d, 500, 'Received from Sari Store')]);
   const go = async (transactions: Tx[]) => {
      const { deps, state } = world({ files: { [path]: img('ONE') }, reads: { ONE: doc({ transactions }) }, row: { context: 'registration', pre_screening_id: 'ps-1' } });
      assert((await readStatementFiles(deps, UID, { statement_id: SID, paths: [path] })).ok);
      return { inPhp: state.saved[0].summary.income_in_php, read: state.intake[0].read as { monthly_php: number | null; clean_php?: number; payday_php?: unknown; history: { money_in: number } } };
   };
   const got = await go([...small, tx('2026-11-15', 12_000, 'GLoan Disbursement')]);
   assertEquals([got.read.payday_php, got.read.monthly_php, got.read.clean_php], [{}, 15_000, undefined]);
   assertEquals([got.inPhp, got.read.history.money_in], [27_000, 27_000]);
   assertEquals((await go(small)).read.monthly_php, 15_000);
   // A loan known only by the payment back to the lender was out already: not taken off a second time.
   const request = await go([...small, tx('2026-11-15', 8_000, 'Outgoing transfer for request ID 100000001'), tx('2026-11-28', -3_000, 'Xendit - ACSLIV00000000000001')]);
   assertEquals([request.read.monthly_php, request.read.clean_php, request.inPhp], [15_000, undefined, 15_000]);
});

Deno.test('the same pay on Wise and on the peso bank it is sent to: one of the two, never the sum; bets on both count', async () => {
   const { deps, state } = world({
      files: { [P('1.png')]: img('WISE'), [P('2.png')]: img('BANK') },
      reads: {
         WISE: wise({ transactions: [tx('2026-11-14', 1_000, 'Received money from ACME PTY'), tx('2026-11-14', -1_000, 'Sent money to Juan Dela Cruz')] }),
         BANK: doc({ doc_type: 'bank_statement', institution: 'Sample Bank', transactions: [...days(1, 30, (d) => [tx(d, 50, 'Interest and small deposits')]), tx('2026-11-14', 36_000, 'Credit from Wise'), tx('2026-11-15', -900, 'Payment to BingoPlus')] })
      }
   });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png'), P('2.png')] });
   assert(r.ok);
   assertEquals(state.saved[0].summary.income_in_php, 36_000 + 30 * 50);
   assertEquals(state.saved[0].summary.bet_total_php, 900);
});

Deno.test('a currency we have no rate for: nothing is said about how much came in, and it is foreign all the same', async () => {
   const { deps, state } = world({ files: { [P('1.png')]: img('ODD') }, reads: { ODD: wise({ currency: 'XTS', transactions: days(1, 30, (d) => [tx(d, 40, 'Received money')]) }) } });
   const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('1.png')] });
   assert(r.ok);
   assertEquals(state.saved[0].summary.income_in_php, null);
   assertEquals(r.seen?.foreign, true);
});

Deno.test('a long PDF: not every row was read, so nothing is said, but a foreign one is still foreign', async () => {
   const lines = Array.from({ length: 104 }, (_, i) => (i === 0 ? 'LONGPDF Received 500.00' : `Coffee ${i} -20.00`));
   const go = async (over: Partial<Extracted>) => {
      const { deps } = world({ files: { [P('long.pdf')]: manyPagePdf(lines) }, reads: { LONGPDF: doc({ transactions: days(1, 30, (d) => [tx(d, 500, 'Received money')]), ...over }) } });
      const r = await readStatementFiles(deps, UID, { statement_id: SID, paths: [P('long.pdf')] });
      assert(r.ok);
      return r.seen?.foreign ?? r.seen;
   };
   assertEquals([await go({}), await go({ institution: 'Wise', currency: 'AUD' })], [undefined, true]);
});

Deno.test('the transactions list of Wise in their own name is a history; an earnings page or another name is not', () => {
   const rows = [tx('2026-11-14', 1_000, 'ACME PTY'), tx('2026-11-15', -400, 'Juan Dela Cruz')];
   const list = (over: Partial<Extracted>) => classifyRead(readOf(wise({ doc_type: 'freelance_earnings', transactions: rows, ...over })), { accountNames: ['Juan Dela Cruz'] });
   assertEquals([list({}).problem, list({}).rows.length], [null, 2]);
   assertEquals(list({ holder_name: null }).problem, 'wrong_doc');
   assertEquals(list({ holder_name: 'Pedro Santos' }).problem, 'wrong_doc');
   assertEquals(list({ transactions: rows.slice(0, 1) }).problem, 'wrong_doc');
});

Deno.test('sign-up: the saved read of a Wise history is in pesos', async () => {
   const path = `${TOKEN}/intake-gcash-1.png`;
   const { deps, state } = world({ files: { [path]: img('WISE') }, reads: { WISE: wise({ transactions: days(1, 30, (d) => [tx(d, 100, 'Received money from ACME PTY')]) }) }, row: { context: 'registration', pre_screening_id: 'ps-1' } });
   await readStatementFiles(deps, UID, { statement_id: SID, paths: [path] });
   const read = state.intake[0].read as { currency: string; history?: { money_in: number } };
   assertEquals([read.currency, Math.round(read.history?.money_in ?? 0)], ['PHP', Math.round(30 * AUD(100))]);
});
