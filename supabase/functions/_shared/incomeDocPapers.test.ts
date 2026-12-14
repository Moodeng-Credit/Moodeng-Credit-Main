import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { combineCoeReads, SHOWN_PAPER_KINDS, toCoeRead } from './coeSalary.ts';
import { docMonthlyPhp } from './incomeLadder.ts';
import {
   alonePaperPages,
   hasUsablePaper,
   MIN_PAPERS_BUDGET_MS,
   paperCandidatePages,
   paperMonthly,
   PAPERS_BUDGET_MS,
   papersBudgetMs,
   paperSummary,
   paperTeamLine,
   type PayPaper,
   payPapersFor,
   payPapersInSend,
   readPayPapers,
   RUN_LIMIT_MS,
   usablePaper
} from './incomeDocPapers.ts';
import {
   computeMetrics,
   type Extracted,
   historyOnFile,
   historyQuestion,
   incomeBasis,
   isPaperAloneRow,
   leanLendAutoApproves,
   type Metrics,
   monthlyIncomeUsd,
   needsPayPaper,
   paperAlonePatch,
   payPicture,
   riskOf,
   runChecks,
   scoreParts,
   verdictOf,
   withoutPayPapers
} from './incomeDocs.ts';

// All people, employers and figures here are made up.
const img = (n: number) => Array.from({ length: n }, () => ({ mime: 'image/jpeg', bytes: new Uint8Array([n]) }));
const row = (page: number) => ({
   date: '2026-11-15',
   description: 'Received from Sample Office',
   amount: 9000,
   balance: null,
   page,
   source_text: 'x'
});
const history = (pages: number[], over: Partial<Extracted> = {}): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: 'Rosa Lim Tan',
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-10-01',
   period_end: '2026-11-30',
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions: pages.map(row),
   visual_anomalies: [],
   ...over
});

const paper = (over: Partial<PayPaper> = {}): PayPaper => ({
   page: 1,
   kind: 'salary_notice',
   agreed: true,
   name_matches: true,
   employer: 'Municipal Office of Sampleton',
   amount: 23456,
   currency: 'PHP',
   per: 'month',
   basis: 'basic',
   issued_on: '2026-11-03',
   effective_on: '2026-01-01',
   warnings: [],
   ...over
});

// ── paperCandidatePages ──────────────────────────────────────────────────────────────────────────────────────
Deno.test('candidates: the unused pages of an all-image history send, at most 3', () => {
   assertEquals(paperCandidatePages(img(4), history([3, 4])), [1, 2]);
   assertEquals(paperCandidatePages(img(6), history([6])), [1, 2, 3]);
});

Deno.test('candidates: a normal all-history send (every page has rows) gives none', () => {
   assertEquals(paperCandidatePages(img(4), history([1, 2, 3, 4])), []);
   assertEquals(paperCandidatePages(img(3), history([1, 2, 3])), []);
});

Deno.test('candidates: a field on a page makes it used', () => {
   const doc = history([3, 4], { fields: [{ key: 'notice', label: 'Notice', value: 'x', page: 1, source_text: 'x' }] });
   assertEquals(paperCandidatePages(img(4), doc), [2]);
});

Deno.test('candidates: none for one file, a PDF in the send, a non-history read, or no read', () => {
   assertEquals(paperCandidatePages(img(1), history([])), []);
   assertEquals(paperCandidatePages([{ mime: 'image/jpeg' }, { mime: 'application/pdf' }], history([1])), []);
   assertEquals(paperCandidatePages(img(3), history([3], { doc_type: 'payslip' })), []);
   assertEquals(paperCandidatePages(img(3), history([3], { doc_type: 'other' })), []);
   assertEquals(paperCandidatePages([], history([])), []);
   assertEquals(paperCandidatePages(img(3), null), []);
   for (const t of ['maya_history', 'bank_statement'] as const)
      assertEquals(paperCandidatePages(img(2), history([2], { doc_type: t })), [1]);
});

// ── usablePaper / paperMonthly (src/test/payPapers.test.ts tests the same cases on the client copy) ─────────────
Deno.test('usablePaper: agreed, theirs, pay + period + currency printed, a paper kind', () => {
   assert(usablePaper(paper()));
   assert(usablePaper(paper({ kind: 'coe' })));
   assert(!usablePaper(paper({ agreed: false })));
   assert(!usablePaper(paper({ name_matches: false })));
   assert(!usablePaper(paper({ amount: null })));
   assert(!usablePaper(paper({ per: null })));
   assert(!usablePaper(paper({ currency: null })));
   assert(!usablePaper({ ...paper(), kind: 'other' as PayPaper['kind'] }));
   assert(!usablePaper(null));
});

Deno.test('paperMonthly: month as printed, half ×2, year ÷13, day/hour none (no ×0.85)', () => {
   assertEquals(paperMonthly(paper({ amount: 23456, per: 'month' })), 23456);
   assertEquals(paperMonthly(paper({ amount: 11000, per: 'half_month' })), 22000);
   assertEquals(paperMonthly(paper({ amount: 260000, per: 'year' })), 20000);
   assertEquals(paperMonthly(paper({ amount: 650, per: 'day' })), null);
   assertEquals(paperMonthly(paper({ amount: 80, per: 'hour' })), null);
   assertEquals(paperMonthly(paper({ amount: null })), null);
   assertEquals(paperMonthly(null), null);
});

// ── paperSummary / readPayPapers ─────────────────────────────────────────────────────────────────────────────
const coeRaw = (over: Record<string, unknown> = {}, salary: Record<string, unknown> = {}) => ({
   kind: 'salary_notice',
   readable: true,
   name_matches: true,
   employer: 'Municipal Office of Sampleton',
   issued_on: '2026-11-03',
   effective_on: '2026-01-01',
   salary: { amount: 23456, currency: 'PHP', per: 'month', basis: 'basic', ...salary },
   warnings: [],
   ...over
});
const combined = (over: Record<string, unknown> = {}) =>
   combineCoeReads([toCoeRead(coeRaw(over)), toCoeRead(coeRaw(over)), toCoeRead(coeRaw(over))]);

Deno.test('paperSummary: keeps a paper without the holder name; drops other and unreadable', () => {
   const s = paperSummary(2, combined());
   assertEquals(s?.page, 2);
   assertEquals(s?.kind, 'salary_notice');
   assertEquals(s?.agreed, true);
   assertEquals(s?.amount, 23456);
   assert(s && !('holder_name' in s) && !('name' in s));
   assertEquals(Object.keys(s ?? {}).sort(), [
      'agreed',
      'amount',
      'basis',
      'currency',
      'effective_on',
      'employer',
      'issued_on',
      'kind',
      'name_matches',
      'page',
      'per',
      'warnings'
   ]);
   assertEquals(paperSummary(1, combined({ kind: 'other' })), null);
   assertEquals(paperSummary(1, combined({ readable: false })), null);
   assertEquals(paperSummary(1, null), null);
});

Deno.test('readPayPapers: reads each candidate page with the name, keeps papers only', async () => {
   const seen: Array<{ name: string; byte: number; definitions: boolean }> = [];
   const files = [1, 2, 3, 4].map((b) => ({ mime: 'image/png', bytes: new Uint8Array([b]) }));
   const out = await readPayPapers('k', 'Rosa Lim Tan', files, [1, 2], true, {
      reader: (_k, name, file, definitions) => {
         seen.push({ name, byte: file.bytes[0], definitions });
         return Promise.resolve(file.bytes[0] === 1 ? combined() : combined({ kind: 'other' }));
      }
   });
   assertEquals(seen.map((s) => s.byte).sort(), [1, 2]);
   assert(seen.every((s) => s.name === 'Rosa Lim Tan' && s.definitions));
   assertEquals(out.length, 1);
   assertEquals(out[0].page, 1);
});

Deno.test('readPayPapers: a failing read is skipped; out of time keeps nothing; no pages or key runs nothing', async () => {
   const files = img(3);
   const failing = await readPayPapers('k', 'x', files, [1, 2], false, {
      reader: () => Promise.reject(new Error('gemini 500'))
   });
   assertEquals(failing, []);
   const slow = await readPayPapers('k', 'x', files, [1], false, {
      budgetMs: 20,
      reader: () => new Promise((resolve) => setTimeout(() => resolve(combined()), 200))
   });
   assertEquals(slow, []);
   let calls = 0;
   const reader = () => {
      calls++;
      return Promise.resolve(combined());
   };
   assertEquals(await readPayPapers('k', 'x', files, [], false, { reader }), []);
   assertEquals(await readPayPapers('', 'x', files, [1], false, { reader }), []);
   assertEquals(calls, 0);
   // Let the slow fake's timer finish so the test leaves nothing running.
   await new Promise((r) => setTimeout(r, 220));
});

// ── The hard rule: nothing that scores or decides reads pay_papers ───────────────────────────────────────────
Deno.test('score, checks, verdict, risk and the opinion figures are the same with or without pay_papers', () => {
   const doc = history([3, 4]);
   const m = computeMetrics(doc);
   const withPapers: Metrics = { ...m, pay_papers: [paper()] };
   const ctx = {
      pdfs: [],
      duplicateOf: [],
      kycName: 'ROSA L. TAN',
      statedMonthlyIncome: 20000,
      loan: { amount: 30, total_repayment: 33, due_date: '2026-12-31' },
      now: Date.parse('2026-12-14')
   };
   const flagsA = runChecks(doc, m, ctx);
   const flagsB = runChecks(doc, withPapers, ctx);
   assertEquals(flagsB, flagsA);
   assertEquals(scoreParts(doc, withPapers, flagsB), scoreParts(doc, m, flagsA));
   assertEquals(verdictOf(flagsB, doc.doc_type), verdictOf(flagsA, doc.doc_type));
   assertEquals(riskOf(flagsB), riskOf(flagsA));
   assertEquals(monthlyIncomeUsd(doc, withPapers), monthlyIncomeUsd(doc, m));
   assertEquals(incomeBasis(doc, withPapers), incomeBasis(doc, m));
   assertEquals(payPicture(doc, withPapers, null), payPicture(doc, m, null));
   assertEquals(withoutPayPapers(withPapers), m);
   assertEquals(withoutPayPapers(m), m);
   assertEquals(withoutPayPapers(null), null);
});

// ── payPapersFor (admin action) with a fake database ─────────────────────────────────────────────────────────
type Update = { table: string; patch: Record<string, unknown>; id: unknown };
const fakeSvc = (r: Record<string, unknown> | null, updates: Update[]) => {
   const chain = (table: string) => {
      const q: Record<string, unknown> = {};
      let patch: Record<string, unknown> | null = null;
      const self = {
         select: () => self,
         eq: (_c: string, v: unknown) => {
            if (patch) {
               updates.push({ table, patch, id: v });
               return Promise.resolve({ error: null });
            }
            q.id = v;
            return self;
         },
         not: () => self,
         order: () => self,
         limit: () => self,
         update: (p: Record<string, unknown>) => {
            patch = p;
            return self;
         },
         maybeSingle: () =>
            Promise.resolve({
               data: table === 'income_documents' ? r : table === 'kyc_identities' ? { full_name: 'Rosa Lim Tan' } : null,
               error: null
            })
      };
      return self;
   };
   return {
      from: chain,
      rpc: () => Promise.resolve({ data: 'fake-key', error: null }),
      storage: {
         from: () => ({
            download: (path: string) =>
               Promise.resolve({ data: new Blob([new Uint8Array([Number(path.slice(-5, -4))])], { type: 'image/jpeg' }), error: null })
         })
      }
   } as unknown as Parameters<typeof payPapersFor>[0];
};
const savedRow = () => ({
   id: '00000000-0000-4000-8000-000000000001',
   user_id: 'u1',
   status: 'done',
   files: [1, 2, 3, 4].map((n) => ({ path: `u1/messenger-${n}.jpg`, mime: 'image/jpeg' })),
   extracted: history([3, 4]),
   metrics: { months_covered: 1, total_in: 18000, monthly_in: 18000, pay: null }
});

Deno.test('admin action: dry by default reads the unused pages and writes nothing', async () => {
   const updates: Update[] = [];
   const out = await payPapersFor(fakeSvc(savedRow(), updates), savedRow().id, {
      reader: () => Promise.resolve(combined()),
      definitions: false
   });
   assertEquals(out.dry, true);
   assertEquals(out.pages, [1, 2]);
   assertEquals(out.papers?.length, 2);
   assertEquals(updates, []);
});

Deno.test('admin action: dry false writes ONLY metrics.pay_papers, the rest of metrics kept', async () => {
   const updates: Update[] = [];
   const r = savedRow();
   const out = await payPapersFor(fakeSvc(r, updates), r.id, {
      dry: false,
      definitions: false,
      reader: (_k, _n, file) => Promise.resolve(file.bytes[0] === 1 ? combined() : combined({ kind: 'other' }))
   });
   assertEquals(out.saved, true);
   assertEquals(updates.length, 1);
   assertEquals(Object.keys(updates[0].patch), ['metrics']);
   const m = updates[0].patch.metrics as Record<string, unknown>;
   assertEquals({ ...m, pay_papers: undefined }, { ...r.metrics, pay_papers: undefined });
   assertEquals(
      (m.pay_papers as PayPaper[]).map((p) => p.page),
      [1]
   );
});

Deno.test('admin action: an all-history send or an unfinished row reads and writes nothing', async () => {
   const updates: Update[] = [];
   let calls = 0;
   const reader = () => {
      calls++;
      return Promise.resolve(combined());
   };
   const all = { ...savedRow(), extracted: history([1, 2, 3, 4]) };
   assertEquals((await payPapersFor(fakeSvc(all, updates), all.id, { dry: false, reader, definitions: false })).papers, []);
   const pending = { ...savedRow(), status: 'pending' };
   assert((await payPapersFor(fakeSvc(pending, updates), pending.id, { dry: false, reader, definitions: false })).skipped);
   assertEquals(calls, 0);
   assertEquals(updates, []);
});

// ── payPapersInSend (the pipeline's step) ────────────────────────────────────────────────────────────────────
Deno.test('pipeline step: key, name and reads under one budget; no name or a big file reads nothing', async () => {
   const seen: string[] = [];
   const reader = (_k: string, name: string) => {
      seen.push(name);
      return Promise.resolve(combined());
   };
   const svc = fakeSvc(savedRow(), []);
   const files = img(3);
   const args = { userId: 'u1', kycName: 'Rosa Lim Tan', files, pages: [1], definitions: false };
   assertEquals(
      (await payPapersInSend(svc, args, { reader, on: true })).map((p) => p.page),
      [1]
   );
   assertEquals(seen, ['Rosa Lim Tan']);
   // No ID name and no pre-screening name: nothing to hold the paper against, so nothing is read.
   assertEquals(await payPapersInSend(svc, { ...args, kycName: null }, { reader, on: true }), []);
   const big = [{ mime: 'image/jpeg', bytes: new Uint8Array(14 * 1024 * 1024 + 1) }, ...img(1)];
   assertEquals(await payPapersInSend(svc, { ...args, files: big }, { reader, on: true }), []);
   assertEquals(seen.length, 1);
   // The budget covers the whole step.
   const slow = () => new Promise<ReturnType<typeof combined>>((resolve) => setTimeout(() => resolve(combined()), 200));
   assertEquals(await payPapersInSend(svc, args, { reader: slow, budgetMs: 20 }), []);
   await new Promise((r) => setTimeout(r, 220));
   // The switch (telegram_bot_settings.income_doc_papers) is off unless it says 'on': nothing is read.
   assertEquals(await payPapersInSend(svc, args, { reader }), []);
});

// ── A pay paper sent ALONE (a COE, salary notice or contract by itself read as "not proof") ─────────────────────
/** What the income reader gives for a COE sent alone: not proof, doc_type other. */
const notProof = (over: Partial<Extracted> = {}): Extracted =>
   history([], {
      readable: false,
      unreadable_reason: 'Certificate of employment, no list of money received',
      doc_type: 'other',
      institution: null,
      period_start: null,
      period_end: null,
      ...over
   });
/** The pipeline's step for one send, with a fake reader: candidates → reads under a budget → the row (or null = resend). */
const aloneStep = async (
   doc: Extracted,
   files: Array<{ mime: string; bytes: Uint8Array }>,
   reader: Parameters<typeof payPapersInSend>[2] extends infer O ? (O extends { reader?: infer R } ? R : never) : never,
   budgetMs = papersBudgetMs(0)
) => {
   const pages = alonePaperPages(files, doc);
   if (!pages.length || !budgetMs) return null;
   const papers = await payPapersInSend(
      fakeSvc(savedRow(), []),
      { userId: 'u1', kycName: 'Rosa Lim Tan', files, pages, definitions: false },
      { reader, on: true, budgetMs }
   );
   return paperAlonePatch(doc, papers);
};

Deno.test('alone candidates: images and PDFs of a not-proof send, at most 3; a locked PDF is left out; other reads give none', () => {
   const pdf = { mime: 'application/pdf', bytes: new Uint8Array([9]), name: 'coe.pdf' };
   assertEquals(alonePaperPages(img(1), notProof()), [1]);
   assertEquals(alonePaperPages([pdf], notProof()), [1]);
   assertEquals(alonePaperPages(img(5), notProof()), [1, 2, 3]);
   // Readable but still "other" (verdictOf: not_financial) is tried too.
   assertEquals(alonePaperPages(img(2), notProof({ readable: true })), [1, 2]);
   assertEquals(
      alonePaperPages([pdf, ...img(1)], notProof(), (f) => 'name' in f && f.name === 'coe.pdf'),
      [2]
   );
   assertEquals(alonePaperPages([{ mime: 'image/heic', bytes: new Uint8Array([1]) }], notProof()), []);
   assertEquals(alonePaperPages(img(2), history([1, 2])), []);
   assertEquals(alonePaperPages(img(1), history([], { doc_type: 'payslip' })), []);
   assertEquals(alonePaperPages(img(1), null), []);
   assertEquals(alonePaperPages([], notProof()), []);
});

Deno.test('COE alone, found and usable: no resend, the row waits for the team with no score and no income figure', async () => {
   const doc = notProof();
   const out = await aloneStep(doc, img(1), () => Promise.resolve(combined({ kind: 'coe' })));
   assert(out);
   assertEquals(out.status, 'done');
   assertEquals(out.verdict, 'needs_review');
   assertEquals(out.doc_type, 'other');
   assertEquals(out.score, null);
   assertEquals(out.risk, null);
   assertEquals(out.flags, []);
   assert(!('decision' in out) && !('questions' in out) && !('resend_reason' in out));
   // Counted by public.evidence_dashboard_cards() pay_paper: done, saved readable, a usable metrics.pay_papers entry.
   assertEquals(out.extracted.readable, true);
   assertEquals(out.metrics.pay_papers?.map((p) => [p.kind, p.page, p.amount]), [['coe', 1, 23456]]);
   assert(hasUsablePaper(out.metrics));
   // No income figure anywhere: approving it by hand sets no limit from it, and nothing scores it.
   assertEquals(out.metrics.income_in, null);
   assertEquals([out.metrics.total_in, out.metrics.monthly_in, out.metrics.net_pay, out.metrics.pay], [0, 0, null, null]);
   assertEquals(docMonthlyPhp({ currency: 'PHP', doc_type: 'other', ...out.metrics }), null);
   // Only the read itself is a pass; every other check is "not checked".
   assertEquals(
      out.checks.map((c) => c.status),
      ['pass', ...out.checks.slice(1).map(() => 'skip')]
   );
   assert(out.memo.includes('certificate of employment from Municipal Office of Sampleton: PHP 23,456 a month (basic pay), file 1'));
   assert(!out.memo.includes('Rosa'));
   // The read as the reader gave it is otherwise kept.
   assertEquals(out.extracted.unreadable_reason, doc.unreadable_reason);
});

Deno.test('a contract alone counts as a pay paper here (shown only), never for the ladder reads', async () => {
   const three = (kinds?: typeof SHOWN_PAPER_KINDS) => {
      const r = toCoeRead(coeRaw({ kind: 'contract' }));
      return combineCoeReads([r, r, r], 3, kinds);
   };
   assertEquals(three().agreed, false);
   assertEquals(three(SHOWN_PAPER_KINDS).agreed, true);
   assertEquals(three(SHOWN_PAPER_KINDS).kind, 'contract');
   const out = await aloneStep(notProof(), img(1), () => Promise.resolve(three(SHOWN_PAPER_KINDS)));
   assertEquals(out?.metrics.pay_papers?.[0].kind, 'contract');
   // A payslip or an "other" page never agrees, whatever the kinds.
   assertEquals(combineCoeReads([toCoeRead(coeRaw({ kind: 'other' }))], 1, SHOWN_PAPER_KINDS).agreed, false);
});

Deno.test('COE alone, not usable: asked to send again as today', async () => {
   const doc = notProof();
   // Someone else's name, the reads not agreeing, no pay printed, no period printed.
   for (const over of [{ name_matches: false }, { salary: { amount: null, currency: 'PHP', per: 'month', basis: 'basic' } }, { salary: { amount: 23456, currency: 'PHP', per: null, basis: 'basic' } }]) {
      assertEquals(await aloneStep(doc, img(1), () => Promise.resolve(combined({ kind: 'coe', ...over }))), null);
   }
   assertEquals(paperAlonePatch(doc, [paper({ kind: 'coe', agreed: false })]), null);
   // The reader failing is not the borrower's pass either.
   assertEquals(await aloneStep(doc, img(1), () => Promise.reject(new Error('gemini 500'))), null);
   assertEquals(verdictOf([], doc.doc_type), { verdict: 'resend', reason: 'not_financial' });
});

Deno.test('a real non-financial photo (a selfie, a home screen): nothing found, asked to send again as today', async () => {
   const doc = notProof({ unreadable_reason: 'Selfie, no document' });
   let calls = 0;
   const out = await aloneStep(doc, img(2), () => {
      calls++;
      return Promise.resolve(combined({ kind: 'other', readable: true, name_matches: null, salary: {} }));
   });
   assertEquals(out, null);
   assertEquals(calls, 2);
   assertEquals(paperAlonePatch(doc, []), null);
   assertEquals(verdictOf([], doc.doc_type), { verdict: 'resend', reason: 'not_financial' });
   // A read that IS proof (a history, a payslip) never takes this path, even with a paper in hand.
   assertEquals(paperAlonePatch(history([1]), [paper()]), null);
});

Deno.test('alone: the time budget is kept (out of time = send again as today; too little time left = not started)', async () => {
   assertEquals(papersBudgetMs(0), PAPERS_BUDGET_MS);
   assertEquals(papersBudgetMs(RUN_LIMIT_MS - PAPERS_BUDGET_MS - 1), PAPERS_BUDGET_MS);
   assertEquals(papersBudgetMs(RUN_LIMIT_MS - 20_000), 20_000);
   assertEquals(papersBudgetMs(RUN_LIMIT_MS - MIN_PAPERS_BUDGET_MS + 1), 0);
   assertEquals(papersBudgetMs(RUN_LIMIT_MS + 5_000), 0);
   assertEquals(papersBudgetMs(-10), PAPERS_BUDGET_MS);
   const slow = () => new Promise<ReturnType<typeof combined>>((resolve) => setTimeout(() => resolve(combined({ kind: 'coe' })), 200));
   const started = Date.now();
   assertEquals(await aloneStep(notProof(), img(1), slow, 20), null);
   assert(Date.now() - started < 150);
   // No time left: the reader is never called.
   let calls = 0;
   const counted = () => {
      calls++;
      return Promise.resolve(combined({ kind: 'coe' }));
   };
   assertEquals(await aloneStep(notProof(), img(1), counted, papersBudgetMs(RUN_LIMIT_MS)), null);
   assertEquals(calls, 0);
   await new Promise((r) => setTimeout(r, 220));
});

Deno.test('a usable pay paper on file: a later history send is not asked for one again', () => {
   const d = (doc_type: Extracted['doc_type']) => ({ doc_type });
   assert(needsPayPaper(d('bank_statement'), [d('other')]));
   assert(!needsPayPaper(d('bank_statement'), [d('other')], true));
   assert(hasUsablePaper({ pay_papers: [paper({ kind: 'coe' })] }));
   assert(!hasUsablePaper({ pay_papers: [paper({ agreed: false })] }));
   for (const odd of [null, undefined, 'x', {}, { pay_papers: 'x' }, { pay_papers: [null, 3] }]) assert(!hasUsablePaper(odd));
});

Deno.test('paperTeamLine: kind, employer, pay as printed, its basis, the file', () => {
   assertEquals(paperTeamLine(paper()), 'salary notice from Municipal Office of Sampleton: PHP 23,456 a month (basic pay), file 1');
   assertEquals(paperTeamLine(paper({ kind: 'contract', employer: null, per: 'hour', amount: 250, basis: 'unknown', page: 2 })), 'contract: PHP 250 an hour, file 2');
   assertEquals(paperTeamLine(paper({ amount: null, basis: 'net' })), 'salary notice from Municipal Office of Sampleton, file 1');
});

// ── The history ask when a pay paper comes alone (p5) ───────────────────────────────────────────────────────────
Deno.test('p5: a file question that asks for the money history, in their language, short and plain', () => {
   const ph = historyQuestion('Philippines');
   assertEquals([ph.id, ph.kind], ['p5', 'file']);
   assert(/GCash, Maya or bank history/.test(ph.en));
   assert(ph.local?.includes('GCash, Maya o bank history'));
   assert(historyQuestion('Indonesia').local?.includes('riwayat transaksi'));
   assert(ph.en.length <= 140);
   // It is not a pay-paper ask and never names the paper they just sent as missing.
   assert(!/payslip|certificate|contract/i.test(ph.en));
});

Deno.test('p5 is asked only when no month of money history is on file (28 days, the raise\'s bar)', () => {
   const d = (doc_type: string, verdict: string | null = 'needs_review', decision: string | null = null, period: [string | null, string | null] = ['2026-11-01', '2026-11-28']) => ({
      doc_type,
      verdict,
      decision,
      period_start: period[0],
      period_end: period[1],
      created_at: '2026-12-01T03:00:00Z'
   });
   // Nothing, other kinds, or a history that was sent back or declined: not on file → asked.
   assert(!historyOnFile([], []));
   assert(!historyOnFile(null, null));
   assert(!historyOnFile([d('payslip'), d('other'), d('business_permit')], []));
   assert(!historyOnFile([d('gcash_history', 'resend'), d('bank_statement', 'needs_review', 'declined')], [{ days_covered: 27 }, { days_covered: null }]));
   // A month of read history (any of the three kinds), or a statement of 28+ days: on file → not asked.
   for (const kind of ['gcash_history', 'maya_history', 'bank_statement']) assert(historyOnFile([d(kind)], []));
   assert(historyOnFile([d('gcash_history', 'looks_good', 'approved')], []));
   assert(historyOnFile([], [{ days_covered: 28 }]));
   // 27 days no, 28 yes; no start date read = not a month; no end date = up to the day it was sent.
   assert(!historyOnFile([d('gcash_history', 'needs_review', null, ['2026-11-01', '2026-11-27'])], []));
   assert(historyOnFile([d('gcash_history', 'needs_review', null, ['2026-11-01', '2026-11-28'])], []));
   assert(!historyOnFile([d('gcash_history', 'needs_review', null, [null, '2026-11-28'])], []));
   assert(!historyOnFile([d('gcash_history', 'needs_review', null, ['not a date', '2026-11-28'])], []));
   assert(historyOnFile([d('gcash_history', 'needs_review', null, ['2026-11-04', null])], []));
   assert(!historyOnFile([d('gcash_history', 'needs_review', null, ['2026-11-05', null])], []));
   // The old 14-day bar no longer counts.
   assert(!historyOnFile([d('bank_statement', 'needs_review', null, ['2026-11-01', '2026-11-14'])], [{ days_covered: 14 }]));
});

Deno.test('a pay paper sent alone never approves by itself when its question is answered', async () => {
   const out = await aloneStep(notProof(), img(1), () => Promise.resolve(combined({ kind: 'coe' })));
   assert(out);
   // The saved row is recognised, so reviewWithAnswers writes no AI opinion for it (no opinion = no auto approval).
   assert(isPaperAloneRow(out.extracted, out.metrics));
   // Without that guard the rule itself would let it through: this is why the guard exists.
   assert(leanLendAutoApproves('on', { direction: 'LEND', risk: 'green', verdict: out.verdict }));
   // Any other row keeps its opinion and its rules.
   assert(!isPaperAloneRow(history([1]), { pay_papers: [paper()] }));
   assert(!isPaperAloneRow(notProof(), { pay_papers: [paper({ agreed: false })] }));
   assert(!isPaperAloneRow(notProof(), null));
   assert(!isPaperAloneRow(null, out.metrics));
});
