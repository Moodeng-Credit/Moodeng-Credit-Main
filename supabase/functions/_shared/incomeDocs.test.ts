import { docMonthlyPhp } from './incomeLadder.ts';
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { withoutRowCodes, scoreParts, payslipAddsUp, PAYSLIP_RECHECK_NOTE, pickRecheckedPayslip, reconcilePayslip, aiAutoApproves, leanLendAutoApproves, decisionMessage, beforeRequestOf, stillNeededMessage, payNotShown, PHOTO_NOT_PROOF_REPLY, parseAiAutoRule, quietNotProof, unaskedNotProof, isMessengerPhotoNote, buildMemo, buildSections, combineOpinions, jobStability, mergeExtracted, readsInOrder, oldestRowFirst, betterRows, rowsBroken, payPicture, storyMismatchSeverity, opinionText, parseSteps, pdfJpegs, stepFor, verdictOf, computeMetrics, type Extracted, layoutLines, namesMatch, nameRecheck, balanceBreakRefs, hasRegularPay, notIncomeRows, incomeBasis, signsFromBalance, scoreLine, statementNumber, readUnreliable, readIncomplete, normalizeExtracted, parseStatedIncome, readPdfInfo, riskOf, runChecks, scoreOf, monthlyIncome, monthlyIncomeUsd, type Metrics, gamblingFlag, gamblingCheck, GAMBLING_FLAG, opinionSystem, canAskForLoan, canAskUnlessUnread, incomeNotifyPlan, notifyIncomeDecision, dropInterestTable, needsPayPaper, asksForPayPaper, payPaperQuestion, payPaperAskOn, seenAnomalies } from './incomeDocs.ts';
import { GAMBLING_SEED } from './intakeInterviewSignals.ts';
import { gamblingMerchantsFrom, gamblingName } from './statementGambling.ts';

const tx = (date: string, amount: number, balance: number | null, description = 'x') => ({ date, description, amount, balance, page: 1, source_text: `${date} ${amount}` });

const NOW = Date.parse('2026-10-20');

const base = (overrides: Partial<Extracted> = {}): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: 'Maria Santos Cruz',
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-08-01',
   period_end: '2026-10-15',
   opening_balance: 1000,
   closing_balance: 13500,
   payslip: null,
   fields: [],
   transactions: [
      tx('2026-08-15', 12000, 13000, 'Salary ACME'),
      tx('2026-08-20', -2000, 11000),
      tx('2026-09-15', 12500, 23500, 'Salary ACME'),
      tx('2026-09-25', -10000, 13500)
   ],
   visual_anomalies: [],
   ...overrides
});

// $80 loan, repay $90 on the 16th; ~PHP 12,000 ≈ $210/month in → 43% of income.
const ctx = { pdfs: [], duplicateOf: [], kycName: 'MARIA S. CRUZ', statedMonthlyIncome: 15000, loan: { amount: 80, total_repayment: 90, due_date: '2026-11-16' }, now: NOW };
const smallLoan = { ...ctx, loan: { amount: 30, total_repayment: 35, due_date: '2026-11-16' } };

Deno.test('regular deposits, payday and monthly money in', () => {
   const m = computeMetrics(base());
   assertEquals(m.transaction_count, 4);
   assertEquals(m.total_in, 24500);
   assertEquals(m.regular_deposits.length, 1);
   assertEquals(m.regular_deposits[0].refs, ['T1', 'T3']);
   assertEquals(m.regular_deposits[0].payday, 15);
});

Deno.test('clean document with an affordable loan scores high', () => {
   const doc = base();
   const m = computeMetrics(doc);
   const flags = runChecks(doc, m, smallLoan);
   assertEquals(riskOf(flags), 'green');
   assertEquals(scoreOf(doc, m, flags), 80); // regular pay lands, 2 months shown, fits, balance covers: no paper says the pay
   assert(buildMemo(doc, m, flags).includes('[T1, T3]'));
});

Deno.test('repayment too big for income is flagged', () => {
   const doc = base();
   const flags = runChecks(doc, computeMetrics(doc), ctx);
   const f = flags.find((x) => x.code === 'repayment_vs_income');
   assertEquals(f?.severity, 'orange');
   const big = runChecks(doc, computeMetrics(doc), { ...ctx, loan: { amount: 120, total_repayment: 140, due_date: null } });
   assertEquals(big.find((x) => x.code === 'repayment_vs_income')?.severity, 'red');
});

Deno.test('due date far from payday suggests a better one', () => {
   const doc = base();
   const flags = runChecks(doc, computeMetrics(doc), { ...smallLoan, loan: { amount: 30, total_repayment: 35, due_date: '2026-11-05' } });
   const f = flags.find((x) => x.code === 'due_far_from_payday');
   assert(f?.detail.includes('16th'));
});

Deno.test('short history and no regular income', () => {
   const doc = base({ period_start: '2026-10-01', period_end: '2026-10-15', transactions: [tx('2026-10-02', 3000, 4000), tx('2026-10-09', -500, 3500)], opening_balance: null, closing_balance: null });
   const codes = runChecks(doc, computeMetrics(doc), smallLoan).map((f) => f.code);
   assert(codes.includes('short_history'));
   assert(codes.includes('no_regular_income'));
});

Deno.test('edited balance is caught', () => {
   const doc = base({ closing_balance: 53500 });
   const flags = runChecks(doc, computeMetrics(doc), smallLoan);
   assert(flags.some((f) => f.code === 'balance_math'));
   assertEquals(riskOf(flags), 'red');
   assert(scoreOf(doc, computeMetrics(doc), flags) < 60);
});

Deno.test('payslip math, name and duplicate file', () => {
   const doc = base({ transactions: [], opening_balance: null, closing_balance: null, payslip: { employer: 'ACME', gross_pay: 20000, total_deductions: 2000, net_pay: 19000 }, holder_name: 'Juan Dela Paz' });
   const codes = runChecks(doc, computeMetrics(doc), { ...ctx, duplicateOf: [{ user_id: 'u2' }] }).map((f) => f.code);
   assert(codes.includes('payslip_math'));
   assert(codes.includes('name_mismatch'));
   assert(codes.includes('same_file_other_account'));
});

Deno.test('names and stated income parsing', () => {
   assert(namesMatch('Maria Santos Cruz', 'MARIA S. CRUZ'));
   assert(!namesMatch('Juan Dela Paz', 'Maria Cruz'));
   assertEquals(parseStatedIncome('₱15,000'), 15000);
   assertEquals(parseStatedIncome('8k a month'), 8000);
   assertEquals(parseStatedIncome('depends'), null);
});

Deno.test('pdf info reads editor and encryption', () => {
   const info = readPdfInfo(new TextEncoder().encode('/Producer (Canva) /CreationDate (D:20260901) /ModDate (D:20261001) /Encrypt 5 0 R'));
   assertEquals(info.producer, 'Canva');
   assert(info.encrypted);
});

Deno.test('loose JSON from the model is normalized', () => {
   const doc = normalizeExtracted({
      doc_type: 'GCash',
      currency: 'PHP',
      opening_balance: '1,000.50',
      transactions: [{ date: '2026-08-15', amount: '12,000', balance: null, page: '1' }, { date: '2026-08-16', amount: 'n/a' }],
      visual_anomalies: null
   });
   assertEquals(doc.doc_type, 'other');
   assertEquals(doc.opening_balance, 1000.5);
   assertEquals(doc.transactions.length, 1);
   assertEquals(doc.transactions[0].amount, 12000);
   assertEquals(doc.visual_anomalies, []);
   assert(doc.readable);
});

Deno.test('verdict: clean looks good, fixable resends, fake signs always go to the team', () => {
   const doc = base();
   const clean = runChecks(doc, computeMetrics(doc), smallLoan);
   assertEquals(verdictOf(clean, doc.doc_type).verdict, 'looks_good');

   const old = base({ period_end: '2026-06-01' });
   assertEquals(verdictOf(runChecks(old, computeMetrics(old), smallLoan), old.doc_type), { verdict: 'resend', reason: 'old_document' });
   assertEquals(verdictOf([], 'other'), { verdict: 'resend', reason: 'not_financial' });

   // Old AND edited: the fake sign wins, and the borrower is never told why.
   const oldEdited = base({ period_end: '2026-06-01', closing_balance: 99999 });
   assertEquals(verdictOf(runChecks(oldEdited, computeMetrics(oldEdited), smallLoan), oldEdited.doc_type).verdict, 'needs_review');

   // Can't afford it: not fixable by resending, so the team decides.
   assertEquals(verdictOf(runChecks(doc, computeMetrics(doc), ctx), doc.doc_type).verdict, 'needs_review');
});

Deno.test('named checks pass, warn and fail', () => {
   const sections = buildSections(
      [
         { code: 'name_mismatch', severity: 'red', detail: 'x' },
         { code: 'short_history', severity: 'orange', detail: 'y' }
      ],
      { ok: true }
   );
   const by = Object.fromEntries(sections.map((c) => [c.key, c.status]));
   assertEquals(by.readable, 'pass');
   assertEquals(by.identity, 'fail');
   assertEquals(by.recent, 'warn');
   assertEquals(by.not_ai, 'pass');
});

Deno.test('not a financial document goes back to the borrower even with AI tags', () => {
   assertEquals(verdictOf([{ code: 'ai_label', severity: 'red', detail: 'x' }], 'other'), { verdict: 'resend', reason: 'not_financial' });
   // An AI-tagged GCash history is still the team's call.
   assertEquals(verdictOf([{ code: 'ai_label', severity: 'red', detail: 'x' }], 'gcash_history').verdict, 'needs_review');
});

Deno.test('unread documents show content checks as not checked', () => {
   const by = Object.fromEntries(buildSections([{ code: 'ai_label', severity: 'red', detail: 'x' }], { ok: false }).map((c) => [c.key, c.status]));
   assertEquals(by.readable, 'fail');
   assertEquals(by.not_ai, 'fail');
   assertEquals(by.afford, 'skip');
   assertEquals(by.identity, 'skip');
});

const STEPS = parseSteps([
   { min: 40, months: 0, fresh: false, autoApprove: true, maxShare: null, balance: false, liveCall: false },
   { min: 60, months: 2, fresh: false, autoApprove: false, maxShare: 0.5, balance: false, liveCall: false },
   { min: 100, months: 2, fresh: true, autoApprove: false, maxShare: 0.3, balance: true, liveCall: false },
   { min: 140, months: 2, fresh: true, autoApprove: false, maxShare: 0.3, balance: true, liveCall: true }
]);

Deno.test('steps: $40 takes one screenshot, $60 needs 2 months', () => {
   const week = base({ period_start: '2026-10-08', period_end: '2026-10-15', transactions: [tx('2026-10-09', 3000, 4000), tx('2026-10-10', -500, 3500)], opening_balance: null, closing_balance: null });
   const at40 = runChecks(week, computeMetrics(week), { ...smallLoan, step: stepFor(40, STEPS) });
   assert(!at40.some((f) => f.code === 'short_history'));
   const at60 = runChecks(week, computeMetrics(week), { ...smallLoan, step: stepFor(60, STEPS) });
   assert(at60.some((f) => f.code === 'short_history'));
   // Short history is the team's call now, never an automatic resend.
   assertEquals(verdictOf(at60, week.doc_type), { verdict: 'needs_review', reason: null });
});

Deno.test('no amount asked: a short history is a note, not a resend', () => {
   const month = base({ period_start: '2026-09-20', period_end: '2026-10-16', transactions: [tx('2026-09-21', 3000, 4000), tx('2026-10-10', -500, 3500)], opening_balance: null, closing_balance: null });
   const flags = runChecks(month, computeMetrics(month), { ...ctx, loan: null, step: null });
   assertEquals(flags.find((f) => f.code === 'short_history')?.severity, 'info');
   assert(verdictOf(flags, month.doc_type).reason !== 'short_history');
});

Deno.test('decision message: in Messenger say "reply here", elsewhere "message us on Facebook"', () => {
   const reason = 'This doesn’t look like proof of income.';
   assert(decisionMessage('resend', reason).body.includes('Message us on Facebook'));
   assert(decisionMessage('resend', reason, false, true).body.endsWith('Questions? Just reply here.'));
   assert(!decisionMessage('declined', null, false, true).body.includes('Facebook'));
   assert(!PHOTO_NOT_PROOF_REPLY.en.includes('proof of income'));
});

Deno.test('steps: repayment share and balance get stricter at $100', () => {
   const doc = base();
   // $90 repay on ~$210/month = 43%: fine at the $60 step (50%), flagged at $100 (30%).
   const loan = { amount: 80, total_repayment: 90, due_date: null };
   const at60 = runChecks(doc, computeMetrics(doc), { ...ctx, loan, step: stepFor(60, STEPS) });
   assert(!at60.some((f) => f.code === 'repayment_vs_income'));
   const at100 = runChecks(doc, computeMetrics(doc), { ...ctx, loan, step: stepFor(100, STEPS) });
   assertEquals(at100.find((f) => f.code === 'repayment_vs_income')?.severity, 'orange');
   // Average balance (~PHP 15k ≈ $265) vs a $300 repayment: a note below $100, a flag from $100.
   const big = { amount: 140, total_repayment: 300, due_date: null };
   assertEquals(runChecks(doc, computeMetrics(doc), { ...ctx, loan: big, step: stepFor(60, STEPS) }).find((f) => f.code === 'balance_below_repayment')?.severity, 'info');
   assertEquals(runChecks(doc, computeMetrics(doc), { ...ctx, loan: big, step: stepFor(140, STEPS) }).find((f) => f.code === 'balance_below_repayment')?.severity, 'orange');
   assert(runChecks(doc, computeMetrics(doc), { ...ctx, loan: big, step: stepFor(140, STEPS) }).some((f) => f.code === 'live_call'));
});

Deno.test('scanned PDF: page photos come out as JPEGs, logos are skipped', () => {
   const enc = new TextEncoder();
   const page = new Uint8Array(60_000);
   page.set([0xff, 0xd8, 0xff, 0xe0]);
   const logo = new Uint8Array(2_000);
   logo.set([0xff, 0xd8]);
   const chunks = [
      enc.encode('%PDF-1.4\r11 0 obj\r<</Filter/DCTDecode/Height 4002/Length 60000/Subtype/Image/Type/XObject/Width 2740>>stream\r\n'),
      page,
      enc.encode('\r\nendstream\rendobj\r12 0 obj\r<</Subtype/Image/Filter /DCTDecode/Length 2000>>stream\n'),
      logo,
      enc.encode('\nendstream\rendobj\r%%EOF')
   ];
   const pdf = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
   let at = 0;
   for (const c of chunks) {
      pdf.set(c, at);
      at += c.length;
   }
   const jpegs = pdfJpegs(pdf);
   assertEquals(jpegs.length, 1);
   assertEquals(jpegs[0].length, 60_000);
   assertEquals(pdfJpegs(enc.encode('%PDF-1.4 no images')).length, 0);
});

Deno.test('a re-saved phone scan is a note, a re-saved bank export is a warning', () => {
   const doc = base();
   const scan = { encrypted: false, producer: 'iOS Version 27.0.1 (Build 24A446)', creator: null, created: 'D:20261027080711Z', modified: "D:20261027153843+07'00'" };
   const exported = { ...scan, producer: 'iText 5.5' };
   assertEquals(runChecks(doc, computeMetrics(doc), { ...smallLoan, pdfs: [scan] }).find((f) => f.code === 'edited_after_creation')?.severity, 'info');
   assertEquals(runChecks(doc, computeMetrics(doc), { ...smallLoan, pdfs: [exported] }).find((f) => f.code === 'edited_after_creation')?.severity, 'orange');
});

Deno.test('mergeExtracted: batches of one long history become one document, overlapping rows once', () => {
   const a = base({ period_start: '2026-08-10', period_end: '2026-09-15', opening_balance: 500, closing_balance: 23500, transactions: [tx('2026-08-15', 12000, 13000, 'Salary ACME'), tx('2026-09-15', 12500, 23500, 'Salary ACME')] });
   const b = base({ holder_name: null, period_start: '2026-09-15', period_end: '2026-11-11', opening_balance: 23500, closing_balance: 9000, transactions: [tx('2026-09-15', 12500, 23500, 'Received from ACME'), tx('2026-10-15', 12500, 9000, 'Salary ACME')], visual_anomalies: ['x'] });
   const unreadable = base({ readable: false, doc_type: 'other', transactions: [] });
   const m = mergeExtracted([b, unreadable, a].sort(() => 0));
   assertEquals(m.transactions.map((t) => t.date), ['2026-08-15', '2026-09-15', '2026-10-15']);
   assertEquals([m.period_start, m.period_end], ['2026-08-10', '2026-11-11']);
   assertEquals([m.opening_balance, m.closing_balance], [1000, 9000]);
   assertEquals(m.holder_name, 'Maria Santos Cruz');
   assertEquals(m.doc_type, 'gcash_history');
   assertEquals(m.visual_anomalies, ['x']);
   assert(m.readable);
});

Deno.test('withoutRowCodes: the words stay, the row numbers go', () => {
   assertEquals(withoutRowCodes('Looks like pay: ~₱9,000 a month ("ACME") [T2, T7].\n🟠 One deposit [T3] stands out [T1, T4…]'), 'Looks like pay: ~₱9,000 a month ("ACME").\n🟠 One deposit stands out');
   assertEquals(withoutRowCodes('Paid [Total] on [T-shirt] line'), 'Paid [Total] on [T-shirt] line');
});

Deno.test('combineOpinions: several reads become one direction', () => {
   const o = (verdict: 'lend' | 'maybe' | 'decline', note = verdict, ask: string[] = []) => ({ verdict, note, ask });
   const lean = combineOpinions([o('lend', 'covers it', ['When is payday?']), o('maybe'), o('lend', 'covers it too')])!;
   assertEquals(lean.direction, 'LEAN LEND');
   assertEquals(lean.votes, ['lend', 'maybe', 'lend']);
   assertEquals(lean.note, 'covers it');
   assertEquals(lean.ask, ['When is payday?']);
   assertEquals(combineOpinions([o('maybe'), o('decline'), o('maybe')])!.direction, 'LEAN DECLINE');
   assertEquals(combineOpinions([o('lend'), o('decline')])!.direction, 'MAYBE');
   assertEquals(combineOpinions([o('decline'), o('decline'), o('decline')])!.direction, 'DECLINE');
   assertEquals(combineOpinions([]), null);
   assertEquals(
      opinionText(lean),
      '🧠 AI opinion: LEAN LEND (AI reads differ: lend, maybe, lend · with their history)\ncovers it\n❓ When is payday?'
   );
   assert(opinionText(combineOpinions([o('lend'), o('lend'), o('lend')])!).includes('(3 AI reads agree: lend · '));
   assert(opinionText(combineOpinions([o('lend')])!).includes('(1 AI read: lend · '));
});

Deno.test('mergeExtracted: a misread copy of an overlap row is dropped; balances from rows skip balance_math', () => {
   const a = base({ transactions: [tx('2026-09-05', -100, 1160.55, 'Transfer to C'), tx('2026-09-06', -55, 1105.55, 'Apple')] });
   // The next batch re-read the overlap with a wrong amount (-1100 → 160.55).
   const b = base({ transactions: [tx('2026-09-05', -1100, 160.55, 'Transfer to C'), tx('2026-09-07', 1000, 2105.55, 'Salary')] });
   const m = mergeExtracted([a, b]);
   assertEquals(m.transactions.map((t) => t.amount), [-100, -55, 1000]);
   const flags = runChecks(m, computeMetrics(m), ctx);
   assert(!flags.some((f) => f.code === 'balance_math' || f.code === 'running_balance'));
});

// 2026-12-27, made-up rows: three screenshots of a bank app, newest sent first, overlapping by a row.
const DAYS = [
   tx('2026-10-01', 700, 700.5, 'Transfer'), tx('2026-10-01', -700, 0.5, 'Transfer'), tx('2026-10-04', 300, 300.5, 'Transfer'),
   tx('2026-10-04', 2500, 2800.5, 'Transfer'), tx('2026-10-04', -2800, 0.5, 'Transfer'), tx('2026-10-10', 8000, 8000.5, 'Transfer'),
   tx('2026-10-10', 15000, 23000.5, 'Payroll'), tx('2026-10-10', -23000, 0.5, 'Transfer'), tx('2026-10-15', 900, 900.5, 'Transfer')
];
const shots = (cuts: Array<[number, number]>, newestOnTop: boolean) =>
   cuts.map(([a, b], i) => {
      const rows = DAYS.slice(a, b).map((t) => ({ ...t, page: i + 1 }));
      return base({ doc_type: 'bank_statement', opening_balance: null, closing_balance: null, transactions: newestOnTop ? rows.reverse() : rows });
   });
Deno.test('mergeExtracted: screenshots sent newest first keep every row, whichever way each one lists them', () => {
   for (const newestOnTop of [false, true])
      for (const cuts of [[[7, 9], [4, 8], [0, 5]], [[0, 5], [4, 8], [7, 9]], [[7, 9], [3, 7], [0, 3]], [[4, 8], [7, 9], [0, 5]]] as Array<Array<[number, number]>>) {
         const m = mergeExtracted(shots(cuts, newestOnTop));
         assertEquals(m.transactions.map((t) => [t.amount, t.balance]), DAYS.map((t) => [t.amount, t.balance]));
         assertEquals(balanceBreakRefs(m.transactions), []);
         assertEquals([m.opening_balance, m.closing_balance], [0.5, 900.5]);
      }
});

Deno.test('readsInOrder: photos of one and the same day go by their balances; unknown ones stay as sent', () => {
   const day = [100, 100, 100, 100, 100, 100].map((n, i) => tx('2026-10-20', n, (i + 1) * 100));
   assertEquals(readsInOrder([day.slice(4), day.slice(2, 4), day.slice(0, 2)]).flat(), day);
   const bare = [[tx('2026-10-20', 5, null)], [tx('2026-10-20', 6, null)]];
   assertEquals(readsInOrder(bare), bare);
   // The rows of a day that only has out-of-order lines are not turned round.
   const wallet = [tx('2026-10-20', -300, 50), tx('2026-10-21', 300, 350)];
   assertEquals(oldestRowFirst(wallet), wallet);
});

Deno.test('mergeExtracted: a row no other photo has is never dropped as a copy', () => {
   const a = base({ transactions: [tx('2026-10-20', 100, 100, 'A'), tx('2026-10-20', -40, 900, 'Only here')] });
   const b = base({ transactions: [tx('2026-10-21', 50, 150, 'B')] });
   assertEquals(mergeExtracted([a, b]).transactions.length, 3);
});

Deno.test('betterRows: the second look is kept only when it adds up better and lost no row', () => {
   const good = base({ transactions: [500, 500, 500, 500].map((n, i) => tx('2026-10-20', -n, 2000 - 500 * (i + 1))) });
   const skipped = { ...good, transactions: good.transactions.filter((_, i) => i !== 1) };
   assertEquals([rowsBroken(good), rowsBroken(skipped)], [0, 1]);
   assertEquals(betterRows(skipped, good), good);
   assertEquals(betterRows(good, skipped), good);
   const shorter = { ...good, transactions: good.transactions.slice(0, 1) };
   assertEquals(betterRows(skipped, shorter), skipped);
});

Deno.test('LEAN LEND auto-approve: LEAN LEND or LEND, on unless switched off, never on red or resend', () => {
   const ok = { direction: 'LEAN LEND' as const, risk: 'orange' as const, verdict: 'needs_review' as const };
   assert(leanLendAutoApproves(null, ok));
   assert(leanLendAutoApproves('on', ok));
   assert(leanLendAutoApproves(null, { ...ok, direction: 'LEND', risk: 'green', verdict: 'looks_good' }));
   assert(!leanLendAutoApproves('off', ok));
   assert(!leanLendAutoApproves(' OFF ', ok));
   assert(!leanLendAutoApproves(null, { ...ok, direction: 'MAYBE' }));
   assert(!leanLendAutoApproves(null, { ...ok, direction: 'LEAN DECLINE' }));
   assert(!leanLendAutoApproves(null, { ...ok, direction: null }));
   assert(!leanLendAutoApproves(null, { ...ok, risk: 'red' }));
   assert(!leanLendAutoApproves(null, { ...ok, verdict: 'resend' }));
});

Deno.test('AI auto-approve: off by default, strict when on', () => {
   assertEquals(parseAiAutoRule(null), null);
   assertEquals(parseAiAutoRule('nonsense'), null);
   assertEquals(parseAiAutoRule('{"maxUsd":60}'), null);
   const rule = parseAiAutoRule('{"maxUsd":60,"minScore":80}');
   assertEquals(rule, { maxUsd: 60, minScore: 80 });
   const ok = { verdict: 'looks_good' as const, votes: ['lend', 'lend', 'lend'], score: 85, askedAmount: 60 };
   assert(aiAutoApproves(rule, ok));
   assert(!aiAutoApproves(null, ok));
   assert(!aiAutoApproves(rule, { ...ok, verdict: 'needs_review' }));
   assert(!aiAutoApproves(rule, { ...ok, votes: ['lend', 'maybe', 'lend'] }));
   assert(!aiAutoApproves(rule, { ...ok, votes: ['lend'] }));
   assert(!aiAutoApproves(rule, { ...ok, votes: null }));
   assert(!aiAutoApproves(rule, { ...ok, score: 79 }));
   assert(!aiAutoApproves(rule, { ...ok, askedAmount: 61 }));
   assert(!aiAutoApproves(rule, { ...ok, askedAmount: null }));
});

Deno.test('proof of the work itself: earnings screens and SSS contributions are read as income documents', () => {
   assertEquals(normalizeExtracted({ doc_type: 'gig_earnings' }).doc_type, 'gig_earnings');
   assertEquals(normalizeExtracted({ doc_type: 'seller_payout' }).doc_type, 'seller_payout');
   assertEquals(normalizeExtracted({ doc_type: 'freelance_earnings' }).doc_type, 'freelance_earnings');

   // An SSS contributions list has no money coming in: it goes on without "we couldn't see money coming in".
   const sss = base({ doc_type: 'sss_contributions', institution: 'SSS', transactions: [], opening_balance: null, closing_balance: null });
   const flags = runChecks(sss, computeMetrics(sss), smallLoan);
   assert(!flags.some((f) => f.code === 'no_income_rows'));
   assert(verdictOf(flags, sss.doc_type).reason !== 'no_income');

   // A rider's weekly earnings: rows of money in, no balance.
   const rider = base({
      doc_type: 'gig_earnings',
      institution: 'Grab',
      opening_balance: null,
      closing_balance: null,
      transactions: [tx('2026-09-28', 5480, null, 'Week'), tx('2026-10-05', 5120, null, 'Week'), tx('2026-10-12', 5760, null, 'Week')]
   });
   assert(verdictOf(runChecks(rider, computeMetrics(rider), smallLoan), rider.doc_type).verdict !== 'resend');
});

Deno.test('layoutLines keeps money in / out columns apart', () => {
   const it = (str: string, x: number, y: number) => ({ str, x, y, width: str.length * 4 });
   const text = layoutLines([
      it('Outgoing', 400, 700),
      it('Date', 40, 700),
      it('Incoming', 300, 700),
      it('03 SEP', 40, 680),
      it('Transfer', 100, 680),
      it('240.00', 300, 680.5),
      it('04 SEP', 40, 660),
      it('Card Fee', 100, 660),
      it('49.00', 400, 660)
   ]);
   const [head, inRow, outRow] = text.split('\n');
   assertEquals(head.indexOf('Incoming'), inRow.indexOf('240.00'));
   assertEquals(head.indexOf('Outgoing'), outRow.indexOf('49.00'));
   assert(head.startsWith('          Date'));
});

// ---- Leftover pay + job stability (2026-11-30) ----
const govPayslip = (overrides: Partial<Extracted> = {}): Extracted =>
   base({
      doc_type: 'payslip',
      institution: 'Department of Education',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      opening_balance: null,
      closing_balance: null,
      transactions: [],
      payslip: { employer: 'DEPARTMENT OF EDUCATION', gross_pay: 37000, total_deductions: 31400, net_pay: 5600 },
      fields: [
         { key: 'position', label: 'Position', value: 'TEACHER II', page: 1, source_text: 'Position: TEACHER II' },
         { key: 'pera', label: 'P.E.R.A.', value: '2,000.00', page: 1, source_text: 'P.E.R.A.: 2,000.00' }
      ],
      ...overrides
   });

Deno.test('government payslip: leftover, deduction share and job stability', () => {
   const doc = govPayslip();
   const pay = payPicture(doc, computeMetrics(doc), null);
   assertEquals(pay.job.kind, 'government');
   assertEquals(pay.position, 'TEACHER II');
   assertEquals(pay.deduction_share, 0.85);
   assertEquals(pay.leftover_monthly, 5600);
   // No loan asked yet: judged against a first loan (repay $22) out of ~$98 leftover.
   assertEquals(pay.repay_share_of_leftover, 0.22);
   assert(pay.repay_judged.startsWith('a first loan'));
   const memo = buildMemo(doc, computeMetrics(doc), []);
   assert(memo.includes('Deductions take 85% of gross'));
   assert(memo.includes('🏛️ Government job'));
});

Deno.test('government pay items count even when the employer name is unclear', () => {
   const doc = govPayslip({ payslip: { employer: 'Region VI', gross_pay: 30000, total_deductions: 9000, net_pay: 21000 } });
   assertEquals(jobStability(doc, computeMetrics(doc)).kind, 'government');
});

Deno.test('private payslip is regular payroll; SSS/Pag-IBIG deductions are not government', () => {
   const doc = govPayslip({
      institution: 'Acme Retail Inc.',
      payslip: { employer: 'ACME RETAIL INC.', gross_pay: 15000, total_deductions: 1500, net_pay: 13500 },
      fields: [{ key: 'sss', label: 'SSS', value: '600', page: 1, source_text: 'SSS 600 Pag-IBIG 200 PhilHealth 375' }]
   });
   const m = computeMetrics(doc);
   assertEquals(jobStability(doc, m).kind, 'regular_payroll');
   assert(!buildMemo(doc, m, []).includes('Deductions take'));
});

Deno.test('GCash with no payroll is "other" and gets no job line', () => {
   const doc = base({ transactions: [tx('2026-08-15', 3000, 4000, 'Received from J'), tx('2026-09-02', 2500, 6500, 'Received from K')] });
   const m = computeMetrics(doc);
   assertEquals(jobStability(doc, m).kind, 'other');
   assert(!/Government job|Regular payroll/.test(buildMemo(doc, m, [])));
});

Deno.test('stated income near the gross pay is not "income below stated"', () => {
   const doc = govPayslip();
   const m = computeMetrics(doc);
   const near = runChecks(doc, m, { ...ctx, loan: null, statedMonthlyIncome: 33000 });
   assert(!near.some((f) => f.code === 'income_below_stated'));
   const far = runChecks(doc, m, { ...ctx, loan: null, statedMonthlyIncome: 60000 });
   assert(far.some((f) => f.code === 'income_below_stated'));
});

Deno.test('a 2-week document is made monthly (x2), a few days never more than x2', () => {
   const twoWeeks = base({ doc_type: 'remittance', period_start: '2026-11-04', period_end: '2026-11-18', transactions: [tx('2026-11-05', 7500, null), tx('2026-11-17', 7500, null)], opening_balance: null, closing_balance: null });
   assertEquals(computeMetrics(twoWeeks).monthly_in, 30000);
   const fewDays = base({ period_start: '2026-11-10', period_end: '2026-11-12', transactions: [tx('2026-11-11', 9000, null)], opening_balance: null, closing_balance: null });
   assertEquals(computeMetrics(fewDays).monthly_in, 18000);
   // A full month or more is unchanged.
   assertEquals(computeMetrics(base()).monthly_in < 12000, true);
});

Deno.test('story mismatch: only-the-amount is info, anything else stays orange', () => {
   assertEquals(storyMismatchSeverity(['Says 30,000/month income, payslip net pay is 6,200.50']), 'info');
   assertEquals(storyMismatchSeverity(['Says ₱20k salary, remittance shows ₱15k']), 'info');
   assertEquals(storyMismatchSeverity(['Says teacher, but GCash shows only sari-sari sales']), 'orange');
   assertEquals(storyMismatchSeverity(['Payslip name differs from ID name']), 'orange');
   assertEquals(storyMismatchSeverity(['Says 20k a month', 'Employer on payslip is not the one they named']), 'orange');
});

Deno.test('quietNotProof: only a Messenger photo that is not a financial document, with no fake signs', () => {
   const base = { fromMessenger: true, readable: false, docType: 'other' as const, fileWarnings: false };
   assertEquals(quietNotProof(base), true);
   assertEquals(quietNotProof({ ...base, fromMessenger: false }), false); // /documents upload keeps its resend card
   assertEquals(quietNotProof({ ...base, fileWarnings: true }), false); // AI-made tags still go to the team
   assertEquals(quietNotProof({ ...base, docType: 'payslip' }), false); // a blurry payslip is still proof
   assertEquals(quietNotProof({ ...base, readable: true }), false);
});

Deno.test('unaskedNotProof: a receipt or a non-financial photo nobody asked for is dropped, real proof kept', () => {
   const base = { docType: 'gcash_history' as const, rows: 1, fileWarnings: false };
   assertEquals(unaskedNotProof(base), true); // one GCash payment / repayment receipt
   assertEquals(unaskedNotProof({ ...base, rows: 2 }), true);
   assertEquals(unaskedNotProof({ ...base, rows: 3 }), false); // a few rows of history = proof
   assertEquals(unaskedNotProof({ ...base, docType: 'bank_statement', rows: 0 }), true);
   assertEquals(unaskedNotProof({ ...base, docType: 'payslip', rows: 0 }), false);
   assertEquals(unaskedNotProof({ ...base, docType: 'sss_contributions', rows: 0 }), false); // no rows by design
   assertEquals(unaskedNotProof({ ...base, docType: 'business_permit', rows: 0 }), false);
   assertEquals(unaskedNotProof({ ...base, docType: 'other', rows: 5 }), true);
   assertEquals(unaskedNotProof({ ...base, fileWarnings: true }), false); // fake signs always go to the team
});

Deno.test('isMessengerPhotoNote: asked and unasked Messenger sends, nothing else', () => {
   assertEquals(isMessengerPhotoNote('Sent on Messenger'), true);
   assertEquals(isMessengerPhotoNote('Sent on Messenger · unasked'), true);
   assertEquals(isMessengerPhotoNote(null), false);
   assertEquals(isMessengerPhotoNote('my payslip'), false);
});

// A payslip with two deductions blocks (government + other) read with only the first subtotal used to be
// flagged "pay doesn't add up".
Deno.test('payslip: every deductions block counts, recheck only keeps the same net pay', () => {
   const base = { employer: 'ACME Corp', gross_pay: 12000, total_deductions: 1800, net_pay: 9200 };
   assertEquals(payslipAddsUp(base), false);
   // Sections listed → total becomes their sum.
   const fixed = reconcilePayslip({ ...base, deduction_sections: [{ label: 'Government Deductions', amount: 1800 }, { label: 'Other Deductions', amount: 1000 }] });
   assertEquals(fixed.total_deductions, 2800);
   assertEquals(payslipAddsUp(fixed), true);
   // Sections that still don't add up change nothing.
   assertEquals(reconcilePayslip({ ...base, deduction_sections: [{ label: 'Government', amount: 1800 }] }).total_deductions, 1800);
   // Recheck that adds up with the same net pay wins.
   const again = pickRecheckedPayslip(base, { ...base, total_deductions: 2800 });
   assertEquals(again.total_deductions, 2800);
   assertEquals(again.rechecked, true);
   // Recheck with a different net pay (a changed payslip) never clears the flag.
   const moved = pickRecheckedPayslip(base, { ...base, total_deductions: 1800, net_pay: 10200 });
   assertEquals(moved.net_pay, 9200);
   assertEquals(payslipAddsUp(moved), false);
   // Failed recheck → first read stays, flag says it was read twice.
   const doc = { readable: true, unreadable_reason: null, doc_type: 'payslip' as const, holder_name: null, institution: null, currency: 'PHP', period_start: null, period_end: null, opening_balance: null, closing_balance: null, payslip: pickRecheckedPayslip(base, null), fields: [], transactions: [], visual_anomalies: [] };
   const flag = runChecks(doc, computeMetrics(doc), { pdfs: [], step: null, files: [], rowMatches: [], duplicateOf: [], idMatches: 0, otherDocs: [], kycName: null, statedMonthlyIncome: null, loan: null } as unknown as Parameters<typeof runChecks>[2]).find((f) => f.code === 'payslip_math');
   assert(flag?.detail.includes('read twice'));
   // normalizeExtracted reads the sections and reconciles.
   const n = normalizeExtracted({ doc_type: 'payslip', payslip: { ...base, deduction_sections: [{ label: 'Gov', amount: '1800' }, { label: 'Other', amount: 1000 }] } });
   assertEquals(n.payslip?.total_deductions, 2800);
});

// A "Gross to net" pay advice prints the tax outside TOTAL DEDUCTIONS (2026-12-15). Made-up amounts.
Deno.test('payslip: tax printed outside total deductions is counted, a tax refund is added back', () => {
   const read = (payslip: Record<string, unknown>) => normalizeExtracted({ doc_type: 'payslip', payslip: { employer: 'ACME Corp', ...payslip } }).payslip!;
   const blocks = (tax: number | string, label = 'TAXES') => [{ label: 'DEDUCTIONS BEFORE TAX', amount: 3000 }, { label: 'DEDUCTIONS AFTER TAX', amount: 1000 }, { label, amount: tax }];
   // 50,000 − 12,000 − 4,500 tax = 33,500 (the blocks themselves don't sum to the printed total).
   const taxed = read({ gross_pay: 50000, total_deductions: 12000, net_pay: 33500, deduction_sections: blocks(4500) });
   assertEquals(taxed.total_deductions, 16500);
   assertEquals(payslipAddsUp(taxed), true);
   // 50,000 − 12,000 + 2,500 refund = 40,500, whether the minus was read or lost.
   for (const tax of [-2500, '-2,500.00', 2500]) {
      const refund = read({ gross_pay: 50000, total_deductions: 12000, net_pay: 40500, deduction_sections: blocks(tax, 'Withholding Tax') });
      assertEquals(refund.total_deductions, 9500);
      assertEquals(payslipAddsUp(refund), true);
   }
   // Off by anything but the printed tax: still doesn't add up, the printed total stays.
   const edited = read({ gross_pay: 50000, total_deductions: 12000, net_pay: 39500, deduction_sections: blocks(4500) });
   assertEquals(edited.total_deductions, 12000);
   assertEquals(payslipAddsUp(edited), false);
   // "After tax" deductions are not the tax: a gap of that size clears nothing.
   assertEquals(payslipAddsUp(read({ gross_pay: 50000, total_deductions: 12000, net_pay: 37000, deduction_sections: blocks(4500) })), false);
});

// The second read is told about a separate tax heading; the same-net-pay guard is unchanged (made-up amounts).
Deno.test('payslip: a second read that finds the separate tax block clears it, a changed net pay still does not', () => {
   assert(/TAXES/.test(PAYSLIP_RECHECK_NOTE) && /never change a number to make it add up/.test(PAYSLIP_RECHECK_NOTE));
   const read = (net_pay: number, deduction_sections: Array<{ label: string; amount: number }>) =>
      normalizeExtracted({ doc_type: 'payslip', payslip: { employer: 'ACME Corp', gross_pay: 50000, total_deductions: 12000, net_pay, deduction_sections } }).payslip!;
   // First read: the tax was put under "before tax", so nothing explains the gap.
   const first = read(33500, [{ label: 'BEFORE TAX', amount: 4500 }, { label: 'AFTER TAX', amount: 7500 }]);
   assertEquals(payslipAddsUp(first), false);
   const blocks = [{ label: 'BEFORE TAX', amount: 3000 }, { label: 'AFTER TAX', amount: 9000 }, { label: 'TAXES', amount: 4500 }];
   assertEquals(payslipAddsUp(pickRecheckedPayslip(first, read(33500, blocks))), true);
   // A first read with another net pay (one digit off) keeps its flag: the second read may not swap the net pay.
   const off = read(33400, [{ label: 'BEFORE TAX', amount: 4500 }, { label: 'AFTER TAX', amount: 7500 }]);
   assertEquals(payslipAddsUp(pickRecheckedPayslip(off, read(33500, blocks))), false);
});

// ---- Monthly income: when a regular deposit stands in for pay (2026-12-01) ------------------------
// A ~29-day GCash history (Oct 31 → Nov 28) touches two calendar months, so a ₱1,000 transfer seen twice
// was "regular" and became a store owner's income (~$17/month against ~₱40k/month in). Synthetic rows only.
const storeRows = () => {
   const rows = [tx('2026-10-31', 1000, 1500, 'Transfer from J. Reyes'), tx('2026-11-28', 1000, 2500, 'Transfer from J. Reyes')];
   // ~150 store sales over the 29 days (₱120–₱600, many alike) and some stock buys out.
   for (let i = 0; i < 150; i++) {
      const day = 1 + (i % 28);
      rows.push(tx(`2026-11-${String(day).padStart(2, '0')}`, 120 + ((i * 37) % 480), null, 'Received GCash'));
   }
   for (let i = 0; i < 9; i++) rows.push(tx(`2026-11-${String(3 + i * 3).padStart(2, '0')}`, -3500, null, 'Supplier'));
   // Sales on Oct 31 too, so sales of the same size land in two months (bulk orders of ₱2–5k included).
   for (const amount of [300, 450, 2500, 4800]) rows.push(tx('2026-10-31', amount, null, 'Received GCash'));
   for (const [day, amount] of [[7, 2600], [14, 4700], [21, 2450], [27, 4900]] as const) rows.push(tx(`2026-11-${String(day).padStart(2, '0')}`, amount, null, 'Received GCash'));
   return rows;
};
const store = (overrides: Partial<Extracted> = {}) =>
   base({ period_start: '2026-10-31', period_end: '2026-11-28', opening_balance: 500, closing_balance: 2000, transactions: storeRows(), ...overrides });

Deno.test('monthly income: a small repeated transfer on a one-month history is not pay', () => {
   for (const doc of [store(), store({ period_start: null, period_end: null })]) {
      const m = computeMetrics(doc);
      assertEquals(m.transaction_count, 169);
      // The ₱1,000 transfer is still a regular deposit (memo), but not their pay.
      assert(m.regular_deposits.some((r) => r.amount === 1000));
      assertEquals(m.pay, null);
      assertEquals(monthlyIncome(m), m.monthly_in);
      assert(m.monthly_in > 20000);
      assert((monthlyIncomeUsd(doc, m) ?? 0) > 300);
      // The bio figure fits what the history shows: no "income below stated".
      // No payday is guessed from the transfer either (it lands on the 28th–31st; due the 16th would be "far").
      const flags = runChecks(doc, m, { ...ctx, statedMonthlyIncome: 30000, kycName: null });
      assert(!flags.some((f) => f.code === 'income_below_stated'));
      assert(!flags.some((f) => f.code === 'due_far_from_payday'));
   }
});

Deno.test('monthly income: a twice-monthly salary counts both paydays', () => {
   const doc = base({
      period_start: '2026-09-01',
      period_end: '2026-10-31',
      transactions: [
         tx('2026-09-15', 9000, 9500, 'PAYROLL ACME CORP'),
         tx('2026-09-20', 2000, 11500, 'From family'),
         tx('2026-09-30', 9000, 14000, 'PAYROLL ACME CORP'),
         tx('2026-10-05', -6000, 8000),
         tx('2026-10-15', 9100, 17100, 'PAYROLL ACME CORP'),
         tx('2026-10-22', 3500, 20600, 'From family'),
         tx('2026-10-30', 9000, 29600, 'PAYROLL ACME CORP')
      ]
   });
   const m = computeMetrics(doc);
   assertEquals(m.pay?.monthly, 18000);
   assertEquals(m.pay?.refs, ['T1', 'T3', 'T5', 'T7']);
   assertEquals(monthlyIncome(m), 18000);
   assertEquals(monthlyIncomeUsd(doc, m), Math.round((18000 / 57) * 100) / 100);
   // Family transfers are money in, not pay.
   assert(m.monthly_in > 20000);
});

Deno.test('monthly income: a tiny "payroll" line on a busy statement is not the income', () => {
   // 2026-12-03: a small transfer read as payroll on a statement with a lot more coming in, most of it two
   // payday transfers, became the whole income. Synthetic rows only.
   const doc = base({
      period_start: '2026-11-01',
      period_end: '2026-12-01',
      transactions: [
         tx('2026-11-02', 5000, 5500, 'Transfer from K. Santos'),
         tx('2026-11-06', 1260, 6760, 'Payroll transfer'),
         tx('2026-11-14', 17200, 23960, 'Transfer from own bank'),
         tx('2026-11-19', 3000, 26960, 'Transfer from J. Cruz'),
         tx('2026-11-20', -20000, 6960),
         tx('2026-11-30', 9300, 16260, 'Transfer from own bank'),
         tx('2026-12-01', 1260, 17520, 'Payroll transfer')
      ]
   });
   const m = computeMetrics(doc);
   assertEquals(m.pay, null);
   assertEquals(monthlyIncome(m), m.monthly_in);
   assert(m.monthly_in > 30000);
   // The same payroll line is still pay when it is a real part of the money in (10%+).
   const rows = doc.transactions.filter((t) => !/own bank/.test(t.description));
   const m2 = computeMetrics({ ...doc, transactions: rows });
   assertEquals(m2.pay?.monthly, 1260);
});

Deno.test('monthly income: a salary without a payroll label still counts when it is most of the money in', () => {
   // Last working day of the month, 28 days apart: Oct 31 → Nov 28.
   const doc = base({
      period_start: '2026-10-31',
      period_end: '2026-11-28',
      transactions: [tx('2026-10-31', 20000, 20500, 'Transfer from ACME'), tx('2026-11-10', 1500, 2000, 'From family'), tx('2026-11-28', 20000, 21000, 'Transfer from ACME')]
   });
   const m = computeMetrics(doc);
   assertEquals(m.pay?.monthly, 20000);
   assertEquals(monthlyIncome(m), 20000);
});

Deno.test('monthly income: payslip net pay comes first; rows saved before `pay` keep the old rule', () => {
   const slip = base({
      doc_type: 'payslip',
      period_start: '2026-11-01',
      period_end: '2026-11-15',
      payslip: { employer: 'ACME Corp', gross_pay: 15000, total_deductions: 2500, net_pay: 12500 },
      transactions: []
   });
   const m = computeMetrics(slip);
   assertEquals(m.pay, null);
   assertEquals(monthlyIncome(m), 12500);
   assertEquals(monthlyIncomeUsd(slip, m), Math.round((12500 / 57) * 100) / 100);
   // A payslip whose rows also show a salary: net pay still wins.
   assertEquals(monthlyIncome({ ...computeMetrics(base()), net_pay: 11000 }), 11000);
   // Saved before 2026-12-01: no `pay` key → first regular deposit.
   const { pay: _pay, ...legacy } = computeMetrics(store());
   assertEquals(monthlyIncome(legacy as Metrics), legacy.regular_deposits[0].amount);
   assert(monthlyIncome(legacy as Metrics) < legacy.monthly_in / 4);
});

// ---- 2026-12-12: three rules that graded a real, clean statement and a business permit wrongly (made-up rows) ----

Deno.test('running balance: rows listed out of order (a payment before the cash-in that funded it) are not an edit', () => {
   // GCash lists the payment first, the bank cash-in a minute later. Two such pairs used to be 3 breaks = red.
   const rows = [
      tx('2026-10-10', -200, 50, 'Transfer'),
      tx('2026-10-11', -480, 50, 'Payment to courier'),
      tx('2026-10-11', 480, 530, 'Received from bank'),
      tx('2026-10-11', -760, 53, 'Payment to courier'),
      tx('2026-10-11', 763, 813, 'Received from bank'),
      tx('2026-10-11', 1100, 1153, 'Received from bank'),
      tx('2026-10-11', -1110, 43, 'Sent to bank')
   ];
   assertEquals(balanceBreakRefs(rows), []);
   const doc = base({
      transactions: rows,
      opening_balance: 250,
      closing_balance: 43,
      period_start: '2026-10-10',
      period_end: '2026-10-11'
   });
   const flags = runChecks(doc, computeMetrics(doc), ctx);
   assert(!flags.some((f) => f.code === 'running_balance' || f.code === 'balance_math'));
   assert(buildSections(flags, { ok: true }).find((c) => c.key === 'authentic')!.status === 'pass');
   // The same swap in a newest-first export, and as the very first two rows.
   assertEquals(balanceBreakRefs([...rows].reverse()), []);
   assertEquals(
      balanceBreakRefs([
         tx('2026-10-11', -480, 50, 'Payment'),
         tx('2026-10-11', 480, 530, 'Received from bank'),
         tx('2026-10-11', -30, 20, 'Payment')
      ]),
      []
   );
});

Deno.test('running balance: a changed amount is still a break, however the rows are ordered', () => {
   const rows = [
      tx('2026-10-10', 1000, 1500, 'Received'),
      tx('2026-10-11', -480, 1020, 'Payment'),
      tx('2026-10-11', 9480, 1700, 'Received'), // the amount was changed; the balance follows from nothing
      tx('2026-10-11', -300, 1400, 'Payment'),
      tx('2026-10-12', -200, 1200, 'Payment')
   ];
   assertEquals(balanceBreakRefs(rows), ['T3']);
   // Rows days apart are never treated as "listed out of order".
   const apart = [
      tx('2026-10-01', 0, 50, 'a'),
      tx('2026-10-05', -480, 50, 'b'),
      tx('2026-10-09', 480, 530, 'c'),
      tx('2026-10-09', -30, 20, 'd')
   ];
   assert(balanceBreakRefs(apart).length > 0);
});

Deno.test("business permit: the business's name is the team's question, not \"someone else's document\"", () => {
   const permit = base({
      doc_type: 'business_permit',
      holder_name: 'Sunrise Wellness Corporation',
      institution: 'City Permits Office',
      transactions: [],
      period_start: '2026-01-05',
      period_end: '2026-12-31'
   });
   const flags = runChecks(permit, computeMetrics(permit), ctx);
   const codes = flags.map((f) => f.code);
   assert(!codes.includes('name_mismatch'));
   assertEquals(flags.find((f) => f.code === 'business_name_only')?.severity, 'orange');
   assertEquals(riskOf(flags), 'orange');
   assertEquals(verdictOf(flags, 'business_permit').verdict, 'needs_review'); // never an automatic resend or approval
   assertEquals(scoreParts(permit, computeMetrics(permit), flags).cap, null); // no fake-sign cap
   assertEquals(buildSections(flags, { ok: true }).find((c) => c.key === 'identity')!.status, 'warn');
   // Any other document in a different person's name is still red.
   const other = base({ holder_name: 'Pedro Reyes Lim' });
   assertEquals(runChecks(other, computeMetrics(other), ctx).find((f) => f.code === 'name_mismatch')?.severity, 'red');
   // The check after Didit says the same.
   const late = nameRecheck(
      {
         flags: [{ code: 'name_not_checked', severity: 'info', detail: 'x' }],
         checks: [],
         extracted: { holder_name: 'Sunrise Wellness Corporation', doc_type: 'business_permit' }
      },
      'Maria Santos Cruz'
   );
   assertEquals(late?.flags.at(-1)?.code, 'business_name_only');
});

Deno.test('no name printed: "Name matches ID" is not checked, not passed', () => {
   const doc = base({ holder_name: null });
   const flags = runChecks(doc, computeMetrics(doc), ctx);
   assert(flags.some((f) => f.code === 'name_not_on_document' && f.severity === 'info'));
   assertEquals(buildSections(flags, { ok: true }).find((c) => c.key === 'identity')!.status, 'skip');
   assertEquals(riskOf(flags), riskOf(flags.filter((f) => f.code !== 'name_not_on_document'))); // a note only
});

Deno.test('regular income: an amount seen in two months is not pay unless it looks like pay', () => {
   // A seller: many senders, plus ₱1,500 top-ups from their own bank in two calendar months (two weeks apart).
   const seller = base({
      period_start: '2026-09-20',
      period_end: '2026-10-18',
      transactions: [
         tx('2026-09-22', 9600, null, 'Transfer from 0917'),
         tx('2026-09-28', 1500, null, 'Received from own bank'),
         tx('2026-10-02', 11500, null, 'Transfer from 0908'),
         tx('2026-10-09', 23500, null, 'Received from remittance'),
         tx('2026-10-12', 1500, null, 'Received from own bank'),
         tx('2026-10-15', 14000, null, 'Transfer from 0910')
      ]
   });
   const m = computeMetrics(seller);
   assert(m.regular_deposits.length > 0 && !m.pay);
   assertEquals(hasRegularPay(seller, m), false);
   const flags = runChecks(seller, m, smallLoan);
   assert(flags.some((f) => f.code === 'no_regular_income'));
   assert(!buildMemo(seller, m, flags).includes('Regular deposit'));
   // A salary about a month apart still is.
   const m2 = computeMetrics(base());
   assertEquals(hasRegularPay(base(), m2), !!m2.pay);
   // Rows saved before `pay` existed keep the old rule.
   const { pay: _p, ...oldRow } = m;
   assertEquals(hasRegularPay(seller, oldRow as Metrics), true);
});

// ---- 2026-12-12: a read that can't be trusted is not an edited document (made-up rows) ----

// A statement that adds up, as a photo reader returns it: signs flipped, a digit dropped, a row skipped.
const cleanRows = () => {
   let bal = 500;
   const amounts = [-40, 100, -220, 248, -70, 90, -100, 98, -102, -44, 300, -47, 400, -305, -40, 120, -60, 75];
   return amounts.map((a, i) => tx(`2026-10-${String(1 + Math.floor(i / 2)).padStart(2, '0')}`, a, (bal = Math.round((bal + a) * 100) / 100), a < 0 ? 'Transfer from 09171234567 to 09180000001' : 'Transfer from 09180000002 to 09171234567'));
};

Deno.test('signsFromBalance: the printed balance decides the sign; an amount that does not fit is left alone', () => {
   const rows = cleanRows();
   const misread = rows.map((r, i) => (i % 3 === 1 ? { ...r, amount: -r.amount } : r));
   const fixed = signsFromBalance(misread);
   assertEquals(fixed.flipped, 6);
   assertEquals(fixed.transactions.map((t) => t.amount), rows.map((t) => t.amount));
   assertEquals(signsFromBalance(rows).flipped, 0);
   // Newest first too.
   assertEquals(signsFromBalance([...misread].reverse()).transactions.map((t) => t.amount), [...rows].reverse().map((t) => t.amount));
   // A wrong amount is not a sign problem.
   const wrong = rows.map((r, i) => (i === 4 ? { ...r, amount: -700 } : r));
   assertEquals(signsFromBalance(wrong).transactions[4].amount, -700);
   // No balances printed: nothing to go by.
   assertEquals(signsFromBalance(rows.map((r) => ({ ...r, balance: null }))).flipped, 0);
});

Deno.test('a photo read that does not add up: read not trusted, never "edited"; the same rows from a PDF still count against the document', () => {
   const rows = cleanRows().map((r, i) => ([3, 7, 11, 14].includes(i) ? { ...r, amount: Math.round(r.amount / 10) } : r)); // dropped digits
   const doc = base({ transactions: rows, period_start: '2026-10-01', period_end: '2026-10-09' });
   const m = computeMetrics(doc);
   const photo = runChecks(doc, m, { ...ctx, loan: null, photoRead: true });
   assert(readUnreliable(photo));
   assert(!photo.some((f) => f.severity === 'red'));
   assert(!photo.some((f) => f.code === 'running_balance' || f.code === 'balance_math'));
   assertEquals(riskOf(photo), 'orange');
   assertEquals(verdictOf(photo, doc.doc_type).verdict, 'needs_review'); // a person looks; nobody is told "resend" or "fraud"
   const sections = buildSections(photo, { ok: true });
   assertEquals(sections.find((c) => c.key === 'readable')!.status, 'fail');
   assertEquals(sections.find((c) => c.key === 'authentic')!.status, 'pass');
   assert(scoreLine(doc, m, photo).startsWith('No score'));
   assert(buildMemo(doc, m, photo).includes('No score'));
   // From a PDF (exact text) the same rows are still a red running balance.
   const pdf = runChecks(doc, m, { ...ctx, loan: null });
   assertEquals(pdf.find((f) => f.code === 'running_balance')?.severity, 'red');
   assert(!readUnreliable(pdf));
});

Deno.test('a photo read with one slip is a small minus, not a fake sign; rows that do not reach the closing balance are named as missing rows', () => {
   const rows = cleanRows().map((r, i) => (i === 5 ? { ...r, amount: 9 } : r));
   const doc = base({ transactions: rows, opening_balance: null, closing_balance: null, period_start: '2026-10-01', period_end: '2026-10-09' });
   const flags = runChecks(doc, computeMetrics(doc), { ...ctx, photoRead: true });
   assertEquals(flags.find((f) => f.code === 'read_slips')?.severity, 'orange');
   assertEquals(buildSections(flags, { ok: true }).find((c) => c.key === 'authentic')!.status, 'pass');
   assert(!readUnreliable(flags));
   // Rows chain, but the header's closing balance is far from where they end: some rows are not in the photos.
   const part = base({ transactions: cleanRows().slice(0, 8), opening_balance: 500, closing_balance: 5000, period_start: '2026-10-01', period_end: '2026-10-09' });
   const partFlags = runChecks(part, computeMetrics(part), { ...ctx, photoRead: true });
   assertEquals(partFlags.find((f) => f.code === 'rows_incomplete')?.severity, 'orange');
   assert(!partFlags.some((f) => f.code === 'balance_math'));
   assert(readIncomplete(partFlags)); // so nothing approves itself on it
   assert(!readIncomplete(flags)); // one slip alone is still a whole picture
   assertEquals(buildSections(partFlags, { ok: true }).find((c) => c.key === 'readable')!.status, 'warn');
   assertEquals(runChecks(part, computeMetrics(part), ctx).find((f) => f.code === 'balance_math')?.severity, 'red'); // a PDF
});

Deno.test('a history with no name on it is tied to them by its phone number', () => {
   const rows = cleanRows();
   assertEquals(statementNumber(rows), '9171234567');
   assertEquals(statementNumber(rows.slice(0, 2)), null); // too few rows to tell
   const doc = base({ holder_name: null, transactions: rows, period_start: '2026-10-01', period_end: '2026-10-09' });
   const mine = runChecks(doc, computeMetrics(doc), { ...ctx, phones: ['+63 917 123 4567'] });
   assert(mine.some((f) => f.code === 'number_matches_account'));
   assert(!mine.some((f) => f.code === 'name_not_on_document'));
   assertEquals(buildSections(mine, { ok: true }).find((c) => c.key === 'identity')!.status, 'pass');
   const notMine = runChecks(doc, computeMetrics(doc), { ...ctx, phones: ['09990001111'] });
   assert(notMine.some((f) => f.code === 'name_not_on_document')); // not checked, and no accusation
   assertEquals(riskOf(notMine), riskOf(mine));
});

Deno.test('the memo says why the score is what it is', () => {
   const doc = base();
   const m = computeMetrics(doc);
   const flags = runChecks(doc, m, smallLoan);
   const line = scoreLine(doc, m, flags);
   assert(line.startsWith(`Score ${scoreOf(doc, m, flags)} = 20 a money paper we could read`));
   assert(buildMemo(doc, m, flags).endsWith(line));
   const red = [...flags, { code: 'same_file_other_account', severity: 'red' as const, detail: 'x' }];
   assert(scoreLine(doc, m, red).includes('held at 30'));
});

// ---- 2026-12-12: turnover is not income (made-up rows) ----

Deno.test('money in that is not income: own accounts, loans, reversals, in-and-out the same day', () => {
   const rows = [
      tx('2026-10-01', 9000, 9100, 'Transfer from 09180000002 to 09171234567'), // from someone else: stays
      tx('2026-10-02', 2000, 11100, 'Received GCash from Example Bank with account ending in 4321 and invno:1'),
      tx('2026-10-03', -5000, 6100, 'Sent GCash to Example Bank with account ending in 4321'), // same account both ways: theirs
      tx('2026-10-04', 3000, 9100, 'GLoan disbursement'),
      tx('2026-10-05', 700, 9800, 'Reversal transaction'),
      tx('2026-10-06', 14000, 23800, 'Send Money'),
      tx('2026-10-06', -14010, 9790, 'Sent GCash to Other Bank with account ending in 9999'), // the 14,000 passing through
      tx('2026-10-08', 400, 10190, 'Send Money'),
      tx('2026-10-08', -400, 9790, 'Buy Load'), // small: everyday spending, not pass-through
      tx('2026-10-20', 6000, 15790, 'Transfer from own bank') // their pay moved over from their bank, nothing sent back: stays
   ];
   const out = notIncomeRows(rows);
   const by = Object.fromEntries(out.map((x) => [x.kind, x]));
   assertEquals(by.own_account, { kind: 'own_account', total: 2000, refs: ['T2'] });
   assertEquals(by.loan.total, 3000);
   assertEquals(by.reversal.total, 700);
   assertEquals(by.in_and_out, { kind: 'in_and_out', total: 14000, refs: ['T6'] });
   const doc = base({ transactions: rows, period_start: '2026-10-01', period_end: '2026-10-30', opening_balance: null, closing_balance: null });
   const m = computeMetrics(doc);
   assertEquals(m.total_in, 35100);
   assertEquals(m.income_in, Math.round((15400 / (30 / 30.4)) * 100) / 100); // 9,000 + 400 + 6,000
   assertEquals(monthlyIncome(m), m.income_in);
   assert(incomeBasis(doc, m).includes('NO pay pattern'));
   const memo = buildMemo(doc, m, []);
   assert(memo.includes('Not counted as income'));
   assert(memo.includes('No pay pattern'));
});

Deno.test('the income figure: pay first; old rows keep all money in; an untrusted read gives none', () => {
   const doc = base();
   const m = computeMetrics(doc);
   assert(m.pay);
   assertEquals(monthlyIncome(m), m.pay!.monthly); // a pay deposit still wins
   assertEquals(incomeBasis(doc, m), 'a deposit that looks like pay');
   const noPay = { ...m, pay: null };
   const { income_in: _i, not_income: _n, ...old } = noPay; // saved before 2026-12-12
   assertEquals(monthlyIncome(old), m.monthly_in);
   assertEquals(monthlyIncome({ ...noPay, income_in: null }), 0);
   assertEquals(docMonthlyPhp({ currency: 'PHP', doc_type: 'gcash_history', pay: null, monthly_in: 104000, income_in: 30000 }), 30000);
   assertEquals(docMonthlyPhp({ currency: 'PHP', doc_type: 'gcash_history', pay: null, monthly_in: 104000 }), 104000);
   assertEquals(docMonthlyPhp({ currency: 'PHP', doc_type: 'gcash_history', pay: null, monthly_in: 104000, income_in: null }), null);
});

Deno.test('pure pass-through: no income left is a flag, not a pass on "can afford"; payroll cashed out the same day is still pay', () => {
   const rows = [
      tx('2026-10-06', 14000, 14100, 'Send Money'),
      tx('2026-10-06', -14010, 90, 'Sent GCash to Other Bank with account ending in 9999'),
      tx('2026-10-12', 5000, 5090, 'Send Money'),
      tx('2026-10-13', -5000, 90, 'Sent GCash to Other Bank with account ending in 9999')
   ];
   const doc = base({ transactions: rows, period_start: '2026-10-01', period_end: '2026-10-30', opening_balance: null, closing_balance: null });
   const m = computeMetrics(doc);
   assertEquals(m.income_in, 0);
   const flags = runChecks(doc, m, smallLoan);
   assertEquals(flags.find((f) => f.code === 'no_income_left')?.severity, 'orange');
   assertEquals(buildSections(flags, { ok: true }).find((c) => c.key === 'income')!.status, 'warn');
   assert(!scoreLine(doc, m, flags).includes('no repayment too big'));
   // A payroll deposit withdrawn in full on payday is not money passing through.
   const paid = [tx('2026-10-15', 15000, 15100, 'ACME PAYROLL'), tx('2026-10-15', -15000, 100, 'ATM withdrawal')];
   assertEquals(notIncomeRows(paid), []);
   const paidDoc = base({ transactions: paid, period_start: '2026-10-01', period_end: '2026-10-30', opening_balance: null, closing_balance: null });
   assert(!runChecks(paidDoc, computeMetrics(paidDoc), smallLoan).some((f) => f.code === 'no_income_left'));
});

// ---- 2026-12-12: the score is earned from the four parts of income proof (made-up documents) ----

Deno.test('score: a payslip alone says the pay (60); seen landing in their history it is proof (85+)', () => {
   const slip = base({ doc_type: 'payslip', transactions: [], period_start: '2026-10-01', period_end: '2026-10-15', payslip: { gross_pay: 12000, net_pay: 10000, deductions: 2000 } as Extracted['payslip'] });
   const m = computeMetrics(slip);
   assertEquals(scoreOf(slip, m, []), 60); // 20 + 30 says + 10 fits: passes onboarding, not evidence for a higher limit
   const landed = [{ code: 'salary_landed', severity: 'info' as const, detail: 'x' }];
   assertEquals(scoreOf(slip, m, landed), 85);
   assert(scoreLine(slip, m, landed).includes('+25 the payslip’s pay is seen landing'));
   // A flag the team only sees (George 2026-11-20) still never moves it.
   assertEquals(scoreOf(slip, m, [{ code: 'story_mismatch', severity: 'orange', detail: 'x' }, { code: 'salary_not_landed', severity: 'orange', detail: 'x' }]), 60);
});

Deno.test('score: nothing is given for free: a paper with no pay figure, a permit, and "no flag" with no income', () => {
   const empty = base({ doc_type: 'payslip', transactions: [], payslip: null });
   const none = [{ code: 'no_income_rows', severity: 'orange' as const, detail: 'x' }];
   assertEquals(scoreOf(empty, computeMetrics(empty), none), 20); // was 55 to 65: 50 to start, +15 for "no repayment flag"
   const permit = base({ doc_type: 'business_permit', transactions: [], period_start: '2026-01-05', period_end: '2026-12-31' });
   assertEquals(scoreOf(permit, computeMetrics(permit), []), 40); // a record of the business; its validity is not history
});

Deno.test('score: a history earns by what lands and for how long; a missing part is not charged twice', () => {
   const doc = base();
   const m = computeMetrics(doc);
   const pay = { ...m, months_covered: 3.1 };
   assertEquals(scoreOf(doc, pay, []), 85); // 20 + 35 regular pay + 15 three months + 10 fits + 5 balance
   assertEquals(scoreOf(doc, { ...pay, months_covered: 0.4 }, []), 70);
   // Money in, nothing regular: 20 + 20 + 10 + 5, and the "no regular income" flag takes nothing more.
   const loose = { ...m, months_covered: 0.4, pay: null, regular_deposits: [] };
   assertEquals(scoreOf(doc, loose, [{ code: 'no_regular_income', severity: 'orange', detail: 'x' }]), 55);
   // Nothing left once pass-through money is taken out: no income to hold the repayment against.
   assertEquals(scoreOf(doc, { ...loose, income_in: 0 }, [{ code: 'no_income_left', severity: 'orange', detail: 'x' }]), 25);
});

Deno.test('score: each kind of warning counts once (a repeat takes 5 more); a red still holds it at 30', () => {
   const doc = base();
   const m = { ...computeMetrics(doc), months_covered: 3.1 };
   const odd = { code: 'visual_anomaly', severity: 'orange' as const, detail: 'x' };
   assertEquals(scoreOf(doc, m, [odd]), 75);
   assertEquals(scoreOf(doc, m, [odd, odd, odd, odd, odd]), 70); // was 10 each: 50 off for one picture
   assert(scoreLine(doc, m, [odd, odd]).includes('−15 🟠 visual anomaly ×2'));
   const red = { code: 'balance_math', severity: 'red' as const, detail: 'x' };
   assertEquals(scoreParts(doc, m, [red, red]), { ...scoreParts(doc, m, [red]) });
   assertEquals(scoreOf(doc, m, [red]), 30);
   assertEquals(scoreOf(doc, m, [{ code: 'repayment_vs_income', severity: 'red', detail: 'x' }]), 60); // 85 − 10 not earned − 15: not held at 30
});

// ── Gambling lines in a proof of income (2026-12-13). Everyone and every amount here is made up. ─────────────────
const gamblingHistory = () =>
   base({
      transactions: [
         ...base().transactions,
         tx('2026-09-02', -500, null, 'Payment to Play Zone'),
         tx('2026-09-03', 800, null, 'Received GCash from Playmate Leisure Solutions Corp PT Gaming'),
         tx('2026-09-09', -1200, null, 'Payment to Play Zone'),
         tx('2026-09-10', 450, null, 'Received GCash from Playmate Leisure Solutions Corp PT Gaming'),
         tx('2026-09-21', -300, null, 'Payment to Play Zone')
      ]
   });

Deno.test('gambling: casino lines in the history are one red flag with counts and totals', () => {
   const f = gamblingFlag(gamblingHistory(), GAMBLING_SEED, ['Maria Santos Cruz']);
   assertEquals(f?.code, GAMBLING_FLAG);
   assertEquals(f?.severity, 'red');
   // "Playmate Leisure" is earlier in the list than "PT Gaming", so that line is counted under it.
   assertEquals(f?.detail, '🎰 Gambling in the history: 5 lines (Play Zone 3, Playmate Leisure 2). PHP 2,000 out, PHP 1,250 in.');
   assertEquals(gamblingCheck(f), { key: 'gambling', label: 'No gambling', status: 'fail', notes: [f!.detail] });
});

Deno.test('gambling: an empty description falls back to the printed line; no account numbers in the detail', () => {
   const doc = base({
      transactions: [{ date: '2026-09-02', description: '', amount: -750, balance: null, page: 1, source_text: '2026-09-02 Payment to PLAYZONE 1234567890123 750.00' }]
   });
   const f = gamblingFlag(doc, GAMBLING_SEED);
   assertEquals(f?.detail, '🎰 Gambling in the history: 1 line (Play Zone 1). PHP 750 out.');
   assert(!/\d{7,}/.test(f!.detail));
});

Deno.test('gambling: a clean history has no flag, and its check passes', () => {
   assertEquals(gamblingFlag(base(), GAMBLING_SEED, ['Maria Santos Cruz']), null);
   assertEquals(gamblingCheck(null).status, 'pass');
});

Deno.test('gambling: the borrower\'s own surname is not a casino', () => {
   const doc = base({
      holder_name: 'Ana Reyes Casino',
      transactions: [tx('2026-09-02', 1500, null, 'Received GCash from ANA CASINO'), tx('2026-09-05', 900, null, 'Cash in by ANA REYES CASINO via store')]
   });
   assertEquals(gamblingFlag(doc, GAMBLING_SEED, [doc.holder_name]), null);
   // Without their name the second line would count: the generic word is only let off for their own name.
   assertEquals(gamblingFlag(doc, GAMBLING_SEED)?.detail, '🎰 Gambling in the history: 1 line (casino 1). PHP 900 in.');
});

Deno.test("gambling: every name on George's list of 2026-12-13 matches, short or spaced", () => {
   const lines: Array<[string, string]> = [
      ['Payment to NUSTAR', 'NuStar'],
      ['Cash In via NuStar Online', 'Nustar Online'],
      ['Payment to ArionPlay', 'ArionPlay'],
      ['Payment to Solaire Online', 'Solaire Online'],
      ['Payment to Game Zone', 'GameZone'],
      ['Cash In via Bingo Plus', 'BingoPlus'],
      ['Payment to OK Bet', 'OKBet'],
      ['Received GCash from GAMEMASTER', 'Gamemaster'],
      ['Received GCash from Gamemaster Integrated Inc', 'Gamemaster Integrated'],
      ['Payment to PlayZone', 'Play Zone'],
      ['Cash in from PT GAMING', 'PT Gaming'],
      ['Payment to Playtime', 'PlayTime'],
      ['Received GCash from PLAYMATE', 'Playmate'],
      ['Received GCash from Playmate Leisure Inc', 'Playmate Leisure'],
      // Known side effect of matching whatever the spacing: two words that join into a name count too.
      ['Payment to Game Master Hobby Shop', 'Gamemaster']
   ];
   for (const [line, name] of lines) assertEquals(gamblingName(line, GAMBLING_SEED), name, line);
   // Look-alikes stay clean.
   // Pinduoduo is a shopping app (George took it off the list the same day).
   for (const line of ['Payment to PINDUODUO', 'Payment to Nu Skin', 'Payment to Star Appliance', 'Payment to Games Mastery Cafe', 'Transfer to Arion Reyes']) {
      assertEquals(gamblingName(line, GAMBLING_SEED), null, line);
   }
});

Deno.test('gambling: the three new names match, a look-alike does not, and an old team list still gets them', () => {
   assertEquals(gamblingName('Payment to Play Zone', GAMBLING_SEED), 'Play Zone');
   assertEquals(gamblingName('Payment to PLAYZONE', GAMBLING_SEED), 'Play Zone');
   assertEquals(gamblingName('Received GCash from Playzone Leisure Solutions Corp PT Gaming', GAMBLING_SEED), 'Play Zone');
   assertEquals(gamblingName('Cash in from PT GAMING', GAMBLING_SEED), 'PT Gaming');
   assertEquals(gamblingName('Payment to DEPT GAMING STORE', GAMBLING_SEED), null);
   assertEquals(gamblingName('Payment to Display Zone', GAMBLING_SEED), null);
   for (const n of ['Play Zone', 'PlayZone', 'PT Gaming']) assert(GAMBLING_SEED.includes(n), n);
   const oldList = gamblingMerchantsFrom(JSON.stringify(['BingoPlus', 'Casino Plus']));
   assertEquals(gamblingName('Payment to Play Zone', oldList), 'Play Zone');
});

Deno.test('gambling: red stops every automatic approval, scores like any red and shows in the memo', () => {
   const doc = gamblingHistory();
   const m = computeMetrics(doc);
   const clean = runChecks(doc, m, smallLoan);
   const flags = [...clean, gamblingFlag(doc, GAMBLING_SEED, [doc.holder_name])!];
   assertEquals(riskOf(flags), 'red');
   const { verdict } = verdictOf(flags, doc.doc_type);
   // Step auto needs looks_good.
   assertEquals(verdict, 'needs_review');
   // Strict AI auto: needs looks_good too, even with every vote lend and a high score.
   assertEquals(aiAutoApproves({ maxUsd: 150, minScore: 10 }, { verdict, votes: ['lend', 'lend', 'lend'], score: 99, askedAmount: 30 }), false);
   // LEAN LEND / LEND auto (first read and with their answers): never on red.
   assertEquals(leanLendAutoApproves(null, { direction: 'LEND', risk: riskOf(flags), verdict }), false);
   const parts = scoreParts(doc, m, flags);
   assert(parts.parts.some((p) => p.label === '🔴 gambling' && p.points === -35));
   assertEquals(parts.cap, 30);
   assert(parts.score <= 30);
   assert(buildMemo(doc, m, flags).includes('🔴 🎰 Gambling in the history: 5 lines'));
   // The opinion is told what the check means.
   assert(opinionSystem(false).includes('"gambling" check'));
});

// ── Borrowers who can't post a loan request (2026-12-13). Made-up ids only. ─────────────────────────────────────
Deno.test('canAskForLoan: rejected, blocked, banned, request-blocked or blocked for good cannot; none/pending/approved can', () => {
   const ok = { loan_access_status: 'approved', account_status: 'active', loan_requests_blocked: false, blocked_for_good_at: null };
   assertEquals(canAskForLoan(ok), true);
   assertEquals(canAskForLoan({ ...ok, loan_access_status: 'none' }), true);
   assertEquals(canAskForLoan({ ...ok, loan_access_status: 'pending' }), true);
   assertEquals(canAskForLoan({ loan_access_status: 'pending' }), true); // columns left out = defaults
   assertEquals(canAskForLoan({ ...ok, loan_access_status: 'rejected' }), false);
   assertEquals(canAskForLoan({ ...ok, account_status: 'blocked' }), false);
   assertEquals(canAskForLoan({ ...ok, account_status: 'banned' }), false);
   assertEquals(canAskForLoan({ ...ok, loan_requests_blocked: true }), false);
   assertEquals(canAskForLoan({ ...ok, blocked_for_good_at: '2026-12-01T00:00:00Z' }), false);
   assertEquals(canAskForLoan(null), false);
   assertEquals(canAskForLoan(undefined), false);
});

Deno.test('canAskUnlessUnread: a failed user read is unknown (as before), a missing row is not', () => {
   assertEquals(canAskUnlessUnread(null, { message: 'column does not exist' }), true);
   assertEquals(canAskUnlessUnread(null, null), false);
   assertEquals(canAskUnlessUnread({ loan_access_status: 'rejected' }, null), false);
   assertEquals(canAskUnlessUnread({ loan_access_status: 'approved' }, undefined), true);
});

Deno.test('incomeNotifyPlan: "send your request" only for someone who can ask; nothing at all for someone who cannot', () => {
   const can = { kind: 'approved' as const, canAsk: true, hasLoan: false, idTrack: false, openRequests: 0 };
   assertEquals(incomeNotifyPlan(can), { notify: true, toSend: true });
   assertEquals(incomeNotifyPlan({ ...can, openRequests: 1 }), { notify: true, toSend: false });
   assertEquals(incomeNotifyPlan({ ...can, openRequests: null }), { notify: true, toSend: false });
   assertEquals(incomeNotifyPlan({ ...can, hasLoan: true }), { notify: true, toSend: false });
   assertEquals(incomeNotifyPlan({ ...can, idTrack: true }), { notify: true, toSend: false });
   assertEquals(incomeNotifyPlan({ ...can, kind: 'declined' }), { notify: true, toSend: false });
   for (const kind of ['approved', 'declined', 'resend'] as const) {
      assertEquals(incomeNotifyPlan({ ...can, kind, canAsk: false }), { notify: false, toSend: false }, kind);
   }
});

Deno.test('stillNeededMessage: names what is missing and whose move it is, never "send your request"', () => {
   const lands = { label: 'Where your pay arrives', code: 'wrong_paper', tone: 'theirs' };
   const bill = { label: 'Your electric bill', tone: 'ours' };
   const look = beforeRequestOf({ go: true, rows: [bill, lands] })!;
   assertEquals([look.theirs.length, look.ours.length], [1, 1]);
   assertEquals(
      stillNeededMessage(look).body,
      'Before you can send your loan request, we still need:\n• Where your pay arrives (what you sent was a different paper)\nWe’re still checking:\n• Your electric bill\nTap below to add what is missing.'
   );
   const waiting = stillNeededMessage(beforeRequestOf({ go: true, rows: [bill, { label: 'The bill', tone: 'reading' }] })!).body;
   assertEquals(waiting, 'We’re still checking:\n• Your electric bill\n• The bill\nYou don’t need to send it again. Once it is checked, you can send your loan request.');
   for (const bad of [null, {}, { go: true }, { rows: [] }, 'x']) assertEquals(beforeRequestOf(bad), null);
});

Deno.test('payNotShown: a history with no regular pay and no pay paper never approves itself', () => {
   const none = [{ code: 'no_regular_income' }];
   assert(payNotShown(none, needsPayPaper({ doc_type: 'bank_statement' }, [])));
   // A payslip on file, a COE on file, a payslip itself, or regular pay in the history: as before.
   assert(!payNotShown(none, needsPayPaper({ doc_type: 'bank_statement' }, [{ doc_type: 'payslip' }])));
   assert(!payNotShown(none, needsPayPaper({ doc_type: 'gcash_history' }, [], true)));
   assert(!payNotShown([{ code: 'no_income_rows' }], needsPayPaper({ doc_type: 'payslip' }, [])));
   assert(!payNotShown([], needsPayPaper({ doc_type: 'bank_statement' }, [])));
   assert(!payNotShown(null, true));
});

Deno.test('decisionMessage is unchanged for people who can ask', () => {
   assertEquals(decisionMessage('approved', null, true), {
      title: 'Proof of income approved ✅',
      body: 'One more step: your loan request is not sent yet. Tap below to send it.'
   });
   assertEquals(decisionMessage('approved', null, false), {
      title: 'Proof of income approved ✅',
      body: 'Thanks! Your document is verified. It helps your loan requests get funded.'
   });
});

// A stand-in database: answers the two reads notifyIncomeDecision makes first and records every table touched.
const notifySvc = (user: Record<string, unknown> | null, decision: 'approved' | 'declined' | null, verdict: string | null = 'looks_good') => {
   const touched: string[] = [];
   const svc = {
      from: (table: string) => {
         const c = {
            select: () => c,
            eq: () => c,
            update: () => {
               touched.push(`${table}.update`);
               return c;
            },
            maybeSingle: () => {
               touched.push(table);
               if (table === 'income_documents') {
                  return Promise.resolve({
                     data: { id: 'doc-1', user_id: 'user-1', decision, decision_reason: null, verdict, resend_reason: verdict === 'resend' ? 'unreadable' : null, loan_id: null },
                     error: null
                  });
               }
               if (table === 'users') return Promise.resolve({ data: user, error: null });
               throw new Error(`unexpected read of ${table}`);
            }
         };
         return c;
      }
   };
   return { svc, touched };
};

Deno.test('notifyIncomeDecision: a rejected or blocked borrower is not messaged and not marked told', async () => {
   const rejected = { id: 'user-1', chat_id: '111', notif_account_activity: true, messenger_psid: 'psid-x', email: 'someone@example.com', loan_access_status: 'rejected', account_status: 'active', loan_requests_blocked: false, blocked_for_good_at: null };
   for (const [user, decision, verdict] of [
      [rejected, 'approved', 'looks_good'],
      [rejected, 'declined', 'needs_review'],
      [rejected, null, 'resend'],
      [{ ...rejected, loan_access_status: 'approved', account_status: 'blocked' }, 'approved', 'looks_good'],
      [{ ...rejected, loan_access_status: 'none', blocked_for_good_at: '2026-12-01T00:00:00Z' }, 'approved', 'looks_good']
   ] as const) {
      const { svc, touched } = notifySvc(user, decision, verdict);
      const res = await notifyIncomeDecision(svc as never, 'doc-1');
      assertEquals(res, { ok: true, sent: [], skipped: 'cannot_request' });
      // Only the two reads: no loans count, no push / Indonesia-track lookups, no notified_at.
      assertEquals(touched, ['income_documents', 'users']);
   }
});


// ---- 2026-12-13: a bank statement that added up was marked red (made-up rows below) -----------------------------
Deno.test('mergeExtracted: the same row twice on ONE page is two real rows; on another page or read it is a copy', () => {
   const page = (rows: ReturnType<typeof tx>[]) => base({ doc_type: 'bank_statement', opening_balance: 0.08, closing_balance: 0.61, transactions: rows });
   const topUp = () => tx('2026-11-26', -99.5, null, 'Data top-up 99');
   const a = page([tx('2026-11-26', 5000, null, 'Ana Reyes Transfer'), topUp(), tx('2026-11-26', -600, null, 'Jun Cruz Transfer'), topUp()]);
   const b = page([tx('2026-11-27', -29.7, null, 'Data top-up 30')]);
   assertEquals(mergeExtracted([a, b]).transactions.filter((t) => t.amount === -99.5).length, 2);
   // An overlap: the second read repeats one of them, and it is still two, not three.
   const overlap = page([topUp(), tx('2026-11-27', -29.7, null, 'Data top-up 30')]);
   const m = mergeExtracted([a, overlap]);
   assertEquals(m.transactions.filter((t) => t.amount === -99.5).length, 2);
   assertEquals(m.transactions.length, 5);
   // One read of two overlapping screenshots: the row at the bottom of page 1 is again at the top of page 2.
   const onPage = (n: number, row: ReturnType<typeof tx>) => ({ ...row, page: n });
   const twoShots = page([onPage(1, tx('2026-11-25', -40, null, 'Pay via QR')), onPage(1, topUp()), onPage(2, topUp()), onPage(2, tx('2026-11-27', 200, null, 'Send Money'))]);
   assertEquals(mergeExtracted([twoShots]).transactions.length, 3);
});

Deno.test('dropInterestTable: daily interest lines with a balance, on a list that prints none, are not rows', () => {
   const rows = [
      tx('2026-11-01', 1.55, null, 'Interest'),
      tx('2026-11-01', 300, null, 'Ana Reyes Transfer'),
      tx('2026-11-01', -300, null, 'Jun Cruz Transfer'),
      tx('2026-11-18', 0.01, 40.1, 'Interest (gross 0.01, withholding tax 0.00)'),
      tx('2026-11-19', 0.01, 40.11, 'Interest (gross 0.01, withholding tax 0.00)'),
      tx('2026-11-27', 0.22, 2500.33, 'Interest (gross 0.28, withholding tax -0.06)'),
      tx('2026-11-28', 0, 0.61, 'Interest (gross 0.00, withholding tax 0.00)')
   ];
   const doc = base({ doc_type: 'bank_statement', opening_balance: 0.08, closing_balance: 1.63, transactions: rows });
   const out = dropInterestTable(doc);
   assertEquals(out.transactions.map((t) => t.amount), [1.55, 300, -300]);
   // With the table gone the statement adds up: no red flag, no running-balance flag.
   const flags = runChecks(out, computeMetrics(out), smallLoan);
   assertEquals(flags.filter((f) => f.code === 'balance_math' || f.code === 'running_balance'), []);   const before = runChecks(doc, computeMetrics(doc), smallLoan);
   assert(before.some((f) => f.code === 'running_balance'));
});

Deno.test('dropInterestTable: leaves alone a wallet that posts daily interest as real rows, and everything else', () => {
   const maya = base({ transactions: [tx('2026-08-15', 0.12, 1000.12, 'Interest'), tx('2026-08-16', 0.12, 1000.24, 'Interest'), tx('2026-08-17', 0.12, 1000.36, 'Interest'), tx('2026-08-18', -500, 500.36)] });
   assertEquals(dropInterestTable(maya), maya);
   const mixed = base({ transactions: [tx('2026-08-15', 12000, 13000, 'Salary ACME'), tx('2026-08-16', 0.1, 13000.1, 'Interest'), tx('2026-08-17', 0.1, 13000.2, 'Interest'), tx('2026-08-18', -20, null, 'Fee')] });
   assertEquals(dropInterestTable(mixed), mixed);
   const two = base({ transactions: [tx('2026-08-15', 0.1, 10, 'Interest'), tx('2026-08-16', 0.1, 10.1, 'Interest'), tx('2026-08-18', -20, null, 'Fee')] });
   assertEquals(dropInterestTable(two), two);
});

Deno.test('pay paper ask: a history with no paper that says the pay gets the one fixed question', () => {
   const d = (doc_type: Extracted['doc_type']) => ({ doc_type });
   assert(needsPayPaper(d('bank_statement'), []));
   assert(needsPayPaper(d('gcash_history'), [d('maya_history'), d('other')]));
   assert(!needsPayPaper(d('bank_statement'), [d('payslip')]));
   assert(!needsPayPaper(d('maya_history'), [d('business_permit')]));
   assert(!needsPayPaper(d('payslip'), []));
   const q = payPaperQuestion('Philippines');
   assertEquals([q.id, q.kind], ['p4', 'file']);
   assert(q.en.includes('payslip') && q.local?.includes('payslip'));
   assert(payPaperQuestion('Indonesia').local?.includes('slip gaji'));
   // The AI's own version of the ask is dropped; its other questions stay.
   assert(asksForPayPaper({ en: 'Can you show a payslip or client contract?', team: '' }));
   assert(!asksForPayPaper({ en: 'Who is Ana, who sends you money most weeks?', team: 'Who is the main sender?' }));
   assert(payPaperAskOn(null) && payPaperAskOn('on') && !payPaperAskOn(' OFF '));
});

// 2026-12-13: an honest bank history (newest first, a charge reversed several times) was called "edited"
// because the reader wrote its own sums into visual_anomalies. Only what it SAW counts.
Deno.test('seenAnomalies: the reader\'s arithmetic and a bad screenshot are not "looks edited"', () => {
   const sums = "Page 3's rows are not in date order and balances do not run continuously between rows (repeated balances of PHP 350.25 and PHP 200.25, dates 11/09/26 and 11/08/26 interleaved), so amounts cannot be reconciled to the running balance";
   const dates = "GCash history: date column shows 2026-11-08/2026-11-09 while the descriptions' timestamps read 2026-11-09 07:20 AM; running balance does not reconcile with the printed rows";
   const overlay = "Bottom table partly obscured by an 'Open in app' overlay covering amounts and references";
   const cut = 'Rows in bottom table are cut off mid-page with balances wrapping to next line';
   assertEquals(seenAnomalies([sums, dates, overlay, cut]), []);
});

Deno.test('seenAnomalies: what the reader saw stays, also next to a sum', () => {
   const seen = [
      'Mixed fonts in the amount column',
      'The 11/21 credit is pasted over a lighter background',
      'Digits in the net pay line are misaligned',
      'Closing balance is in a different font and does not add up',
      'Amount covered by a white rectangle',
      'Employer name looks typed over',
      'Digits in the Balance column are a different size and darker than the rest',
      'The 7,480.50 credit looks typed over; the balance after it was changed',
      'The pay date printed is 31 November'
   ];
   assertEquals(seenAnomalies(seen), seen);
});

Deno.test('normalizeExtracted drops the reader\'s balance opinion, keeps the fonts', () => {
   const doc = normalizeExtracted({ doc_type: 'bank_statement', visual_anomalies: ['balances do not run continuously between rows', 'mixed fonts in the Credit column'] });
   assertEquals(doc.visual_anomalies, ['mixed fonts in the Credit column']);
});

Deno.test('balanceBreakRefs: a charge reversed three times (same two balances repeating) adds up', () => {
   const rows = [tx('2026-11-11', 600, 700.25), tx('2026-11-11', -130, 570.25), tx('2026-11-11', -220, 350.25), tx('2026-11-11', -150, 200.25), tx('2026-11-11', 150, 350.25), tx('2026-11-11', -150, 200.25), tx('2026-11-11', 150, 350.25)];
   assertEquals(balanceBreakRefs(rows), []);
});

Deno.test('"Outgoing transfer for request ID" printed without a minus is money in, and a loan next to ACSLIV repayments', () => {
   const tx = (amount: number, source_text: string, date = '2026-11-27') => ({ date, description: source_text.split(' PHP')[0], amount, source_text });
   const read = (...transactions: unknown[]) => normalizeExtracted({ doc_type: 'bank_statement', readable: true, transactions }).transactions;
   const loan = 'Outgoing transfer for request ID 0000001 PHP 800.00';
   const back = tx(-864, 'Xendit - ACSLIV00000000000001 - PHP 864.00', '2026-12-11');
   assertEquals(read(tx(-800, loan))[0].amount, 800);
   assertEquals(read(tx(-800, 'Outgoing transfer or request ID 0000001 PHP 800.00'))[0].amount, 800);
   // Read right already, a printed minus, no amount in the line, or another outgoing transfer: as read.
   assertEquals(read(tx(800, loan))[0].amount, 800);
   for (const line of ['Outgoing transfer for request ID 1 - PHP 800.00', 'Outgoing transfer for request ID 1 PHP -800.00', 'Outgoing transfer for request ID 1', 'Outgoing transfer to savings PHP 800.00'])
      assertEquals(read(tx(-800, line))[0].amount, -800, line);
   assertEquals(notIncomeRows(read(tx(-800, loan), back)).map((r) => [r.kind, r.total]), [['loan', 800]]);
   // Nothing paid back to ACSLIV on these papers: could be any payout, so it is not called a loan.
   assertEquals(notIncomeRows(read(tx(-800, loan))), []);
});

// ---- 2026-12-27: a loan is never their pay (made-up rows) ----

/** The same money in twice, a month apart (T1 and T3), and nothing else coming in. */
const twice = (line: string, others: ReturnType<typeof tx>[] = []) =>
   base({
      doc_type: 'bank_statement',
      period_start: '2026-09-20',
      period_end: '2026-10-18',
      opening_balance: null,
      closing_balance: null,
      transactions: [tx('2026-09-20', 4000, 4100, line), tx('2026-09-24', -2500, 1600, 'Buy Load'), tx('2026-10-18', 4000, 5600, line), ...others]
   });
const acsliv = tx('2026-10-10', -4300, 100, 'Xendit - ACSLIV00000000000001');

for (const [name, doc] of [
   ['a request-ID loan next to an ACSLIV repayment', twice('Outgoing transfer for request ID 0000001', [acsliv])],
   ['a GLoan', twice('GLoan disbursement')],
   ['money from Maya Credit', twice('Received money from Maya Credit')],
   ['a MoreTyme cash loan', twice('Credit: MoreTyme cash request')],
   ['their own payment coming back', twice('Refund for card payment')]
] as const) {
   Deno.test(`never pay: ${name}, twice, a month apart`, () => {
      const m = computeMetrics(doc);
      assertEquals(m.not_income?.map((x) => x.refs), [['T1', 'T3']]);
      assertEquals([m.pay, m.regular_deposits, m.income_in], [null, [], 0]);
      assertEquals(monthlyIncome(m), 0);
      assertEquals(docMonthlyPhp({ currency: 'PHP', doc_type: doc.doc_type, ...m }), null);
      // So it earns no points for pay, says so on the card, and can't approve itself without a pay paper.
      const flags = runChecks(doc, m, smallLoan);
      assertEquals(['no_regular_income', 'no_income_left'].filter((code) => !flags.some((f) => f.code === code)), []);
      assert(!scoreParts(doc, m, flags).parts.some((p) => p.label === 'regular pay lands'));
      assert(payNotShown(flags, needsPayPaper(doc, [])));
      const memo = buildMemo(doc, m, flags);
      assert(memo.includes('Not counted as income') && !memo.includes('Looks like pay') && !memo.includes('Same amount again'));
   });
}

Deno.test('never pay: the salary on the same paper is still the pay, also next to a loan of about the same amount', () => {
   const doc = twice('GLoan disbursement', [tx('2026-09-30', 4200, null, 'Transfer from ACME'), tx('2026-10-30', 4200, null, 'Transfer from ACME')]);
   const m = computeMetrics({ ...doc, period_end: '2026-10-30' });
   assertEquals([m.pay?.monthly, m.pay?.refs], [4200, ['T4', 'T5']]);
   assertEquals(m.regular_deposits.map((r) => r.refs), [['T4', 'T5']]);
});

Deno.test('pay cashed out the same day is "in and out", and still their pay', () => {
   const doc = base({
      transactions: [
         tx('2026-08-15', 12000, null, 'Transfer from ACME'),
         tx('2026-08-15', -12000, null, 'ATM withdrawal'),
         tx('2026-09-15', 12000, null, 'Transfer from ACME'),
         tx('2026-09-15', -12000, null, 'ATM withdrawal')
      ]
   });
   const m = computeMetrics(doc);
   assertEquals(m.not_income?.map((x) => x.kind), ['in_and_out']);
   assertEquals([m.pay?.monthly, m.pay?.refs], [12000, ['T1', 'T3']]);
});

Deno.test('running balance: honest rows in another order are explained and changed numbers are not, on many made-up lists', () => {
   let seed = 11;
   const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
   const pick = <T,>(list: T[]): T => list[Math.floor(next() * list.length)];
   const cents = (n: number) => Math.round(n * 100) / 100;
   let missed = 0;
   for (let n = 0; n < 120; n++) {
      let balance = 900.26;
      let rows = Array.from({ length: 80 }, (_, i) => {
         let amount = pick([20, 50, 100, 135, 152, 250, 500, 18]) * (next() < 0.45 ? 1 : -1) + (next() < 0.3 ? 0.35 : 0);
         if (balance + amount < 0) amount = Math.abs(amount) + 500;
         balance = cents(balance + amount);
         return tx(`2026-11-${String(1 + Math.floor(i / 6)).padStart(2, '0')}`, cents(amount), balance);
      });
      // One pair in seven the other way round, one amount in seven with the wrong sign.
      for (let i = 0; i < rows.length - 1; i++) if (next() < 0.14 && rows[i].date === rows[i + 1].date) rows.splice(i, 2, rows[i + 1], rows[i++]);
      rows = rows.map((r) => (next() < 0.14 ? { ...r, amount: -r.amount } : r));
      if (n % 2) rows.reverse();
      assertEquals(balanceBreakRefs(signsFromBalance(rows).transactions), [], `list ${n}`);
      const at = 5 + Math.floor(next() * 70);
      const edited = rows.map((r, i) => (i === at ? { ...r, balance: cents((r.balance as number) + pick([1000, 3000, 777])) } : r));
      if (!balanceBreakRefs(signsFromBalance(edited).transactions).length) missed++;
   }
   assertEquals(missed, 0);
});
