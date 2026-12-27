import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import type { Extracted, IncomeProofRead } from './incomeDocs.ts';
import type { IntakeAnswers } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import {
   intakeBlocksAutoGood,
   intakeCardLines,
   intakeProfile,
   mismatchLine,
   PROOF_ASK_START,
   proofAskQuestion,
   serverReads,
   tier1Line
} from './intakePlacement.ts';
import { bettingOf, intakeMonthlyPhp, payInput, payslipCard, sendersOf, toIntakeRead } from './intakeRead.ts';

// Made-up rows only.
const tx = (date: string, description: string, amount: number) => ({
   date,
   description,
   amount,
   balance: null,
   page: 1,
   source_text: description
});
const doc = (transactions: Extracted['transactions'], extra: Partial<Extracted> = {}): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: 'Test Person',
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-09-01',
   period_end: '2026-11-15',
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions,
   visual_anomalies: [],
   ...extra
});
const read = (over: Partial<IncomeProofRead> = {}): IncomeProofRead => ({
   readable: true,
   problem: null,
   doc_type: 'payslip',
   holder_name: null,
   institution: null,
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   months_covered: 1,
   transactions: 0,
   monthly_in: null,
   monthly_income_usd: null,
   net_pay: 9000,
   warnings: [],
   ...over
});

Deno.test('betting rows going out are counted per month; money in from them is not', () => {
   const d = doc([
      tx('2026-10-02', 'Payment to BingoPlus', -1500),
      tx('2026-10-09', 'Sent to OKBet', -500),
      tx('2026-10-10', 'Received from BingoPlus', 3000),
      tx('2026-10-12', 'Sent to Mama', -800)
   ]);
   assertEquals(bettingOf(d, 2), { total_php: 1000, count: 2 });
   assertEquals(bettingOf(doc([tx('2026-10-12', 'Sent to Mama', -800)]), 1), null);
});

Deno.test('senders: one sender in 2+ months is regular', () => {
   const d = doc([
      tx('2026-09-15', 'Received from Juan D.', 5000),
      tx('2026-10-15', 'Received from Juan D.', 5000),
      tx('2026-11-14', 'Received from Juan D.', 5000),
      tx('2026-10-20', 'Cash in', 200)
   ]);
   const out = sendersOf(d);
   assertEquals(out.regular, true);
   assertEquals(out.senders[0], { label: 'juan d.', months: 3 });
   assertEquals(sendersOf(doc([tx('2026-10-15', 'Received from A', 5000), tx('2026-11-02', 'Received from B', 4000)])).regular, false);
});

Deno.test('payslip: counted as it shows, a half month is never doubled', () => {
   // One half-month payslip is half a month: never doubled (2026-12-03), the card asks for the other half.
   assertEquals(intakeMonthlyPhp(read({ period_start: '2026-11-01', period_end: '2026-11-15' }), null), 9000);
   assertEquals(intakeMonthlyPhp(read({ period_start: '2026-11-01', period_end: '2026-11-07' }), null), 9000);
   assertEquals(intakeMonthlyPhp(read({ period_start: null, period_end: null }), null), 9000);
   assertEquals(intakeMonthlyPhp(read({ currency: 'USD' }), null), null);
   assertEquals(intakeMonthlyPhp(read({ doc_type: 'gcash_history', net_pay: null, monthly_in: 12000 }), [{ amount: 11000 }]), 11000);
});

Deno.test('a bill read gives amount due, due date and months late', () => {
   const d = doc([], {
      doc_type: 'other',
      fields: [
         { key: 'amount_due', label: 'Amount due', value: '1,234.50', page: 1, source_text: '' },
         { key: 'due_date', label: 'Due', value: '2026-12-05', page: 1, source_text: '' },
         { key: 'months_late', label: 'Arrears', value: '3', page: 1, source_text: '' }
      ]
   });
   const r = toIntakeRead('bill', 't/intake-bill-1.jpg', read({ doc_type: 'other' }), d);
   assertEquals([r.amount_due, r.due_date, r.months_late, r.monthly_php], [1234.5, '2026-12-05', 3, null]);
});

Deno.test('a statement read saves the pay on each payday and where its own figure came from (2026-12-04)', () => {
   // Pay lands as a different amount each payday; money in also has friends' transfers.
   const d = doc(
      [
         tx('2026-11-02', 'Transfer from K. Santos', 5000),
         tx('2026-11-06', 'Payroll transfer', 1260),
         tx('2026-11-14', 'Transfer from own bank', 17200),
         tx('2026-11-19', 'Transfer from J. Cruz', 3000),
         tx('2026-11-30', 'Transfer from own bank', 9300),
         tx('2026-12-01', 'Payroll transfer', 1260)
      ],
      { doc_type: 'bank_statement', period_start: '2026-11-01', period_end: '2026-12-01' }
   );
   const r = toIntakeRead('gcash', 't/intake-gcash-1.pdf', read({ doc_type: 'bank_statement', net_pay: null, monthly_in: 37020, period_start: '2026-11-01', period_end: '2026-12-01' }), d);
   assertEquals(r.payday_php, { d1530: 26500, end: 9300 });
   // The tiny "payroll" line is no longer pay (#2073): the figure is the money in.
   assertEquals(r.pay_source, 'money_in');
   // A payslip has neither.
   const slip = toIntakeRead('proof', 't/intake-proof-1.jpg', read(), doc([], { doc_type: 'payslip' }));
   assertEquals([slip.payday_php, slip.pay_source], [undefined, undefined]);
});

Deno.test('an unreadable proof keeps its path and says so', () => {
   const r = toIntakeRead('proof', 't/intake-proof-1.jpg', read({ readable: false }), null);
   assertEquals([r.status, r.readable, r.monthly_php, r.path], ['unreadable', false, null, 't/intake-proof-1.jpg']);
});

const answers: IntakeAnswers = {
   work: 'job',
   payday: 'end',
   worktime: { type: 'part', days: 4 },
   band: 'b10',
   side: { has: 'yes', from: ['sell', 'ride'], amount: 2000 },
   proof: { files: [{ path: 't/intake-proof-1.jpg', name: 'a', mime: 'image/jpeg', size: 1 }] },
   rent: { mode: 'pay', amount: 3000 },
   bills: { none: false, amount: 1000 },
   late: { v: 'no', amount: null },
   debts: { has: 'yes', who: ['family'], monthly: 1500, late: 'no' },
   bill: { files: [{ path: 't/intake-bill-1.jpg', name: 'b', mime: 'image/jpeg', size: 1 }] },
   purpose: { v: 'food' },
   payback: 'payday',
   backup: 'wait'
};

Deno.test('the grader read fills a missing live proof read; the profile answers that fit are written', () => {
   const reads = serverReads(answers, {}, read({ net_pay: 12000 }));
   assertEquals(reads.proof?.monthly_php, 12000);
   const result = evaluateIntake(answers, reads);
   assertEquals([result.outcome, result.group, result.leftOverPhp], ['result', 'g2', 12000 - 3000 - 1000 - 1500]);
   assertEquals(intakeProfile(answers, result), {
      monthly_income: '10_14k',
      income_type: 'part-time',
      payday_type: 'end-of-month',
      payday_start: 25,
      payday_end: 30,
      other_income: 'Selling things, Delivery or rides, about ₱2,000 a month',
      monthly_expenses: '50_150'
   });
   const lines = intakeCardLines(result);
   assertEquals(lines[0], '💰 Income questions: said ₱10–14k · proof ₱12,000 · counts as ₱10–14k → Tier 2 · STARTER (first loan $10)');
   assertEquals(lines.join('\n').length < 1500, true);
});

Deno.test('family money (tier 1, the harsh check) is written as under_10k with income type none', () => {
   const fam: IntakeAnswers = { work: 'family', famwho: 'children', famoften: 'month', famwhen: 'end', band: 'b14' };
   assertEquals(intakeProfile(fam, evaluateIntake(fam, {})).monthly_income, 'under_10k');
   assertEquals(intakeProfile(fam, evaluateIntake(fam, {})).income_type, 'none');
   assertEquals(intakeProfile({ work: 'student' }, evaluateIntake({ work: 'student' }, {})), {});
});

Deno.test('auto ✅ is blocked unless the income questions ended with a clean result', () => {
   const clean = evaluateIntake(answers, serverReads(answers, {}, read({ net_pay: 12000 })));
   assertEquals(intakeBlocksAutoGood({ flow: false, result: null }), false);
   assertEquals(intakeBlocksAutoGood({ flow: true, result: clean }), false);
   assertEquals(intakeBlocksAutoGood({ flow: true, result: null }), true);
   assertEquals(intakeBlocksAutoGood({ flow: true, result: { ...clean, outcome: 'held' } }), true);
   assertEquals(intakeBlocksAutoGood({ flow: true, result: { ...clean, outcome: 'not_yet' } }), true);
});

Deno.test('tier 1 (under ₱10,000 proven): never automatic, and the team line carries the harsh check with the AI bar of 85', () => {
   const poor: IntakeAnswers = {
      ...answers,
      band: 'u10',
      side: { has: 'no', from: [], amount: null },
      debts: { has: 'no', who: [], monthly: null, late: null },
      gcash: { files: [{ path: 't/intake-gcash-1.jpg', name: 'g', mime: 'image/jpeg', size: 1 }] },
      people: 'me'
   };
   const ok = (path: string, monthly: number | null) => ({
      path,
      status: 'read' as const,
      readable: true,
      doc_type: 'payslip',
      monthly_php: monthly,
      period_days: 30,
      currency: 'PHP',
      warnings: []
   });
   const reads = { proof: ok('t/intake-proof-1.jpg', 8000), bill: ok('t/intake-bill-1.jpg', null), gcash: ok('t/intake-gcash-1.jpg', 6000) };
   const pass = evaluateIntake(poor, reads);
   assertEquals([pass.outcome, pass.group, pass.start, pass.tier1], ['held', 'g2', 10, { pass: true, reasons: [] }]);
   // A pass is still held: auto ✅ is blocked whatever the score.
   assertEquals(intakeBlocksAutoGood({ flow: true, result: pass }), true);
   assertEquals(tier1Line(pass, 90)!.includes('PASS') && tier1Line(pass, 90)!.includes('A person confirms'), true);
   assertEquals(tier1Line(pass, 84), '🧪 Tier 1 harsh check: NOT NOW — AI score 84/100 is under the tier 1 bar of 85');
   assertEquals(tier1Line(pass, 85)!.includes('PASS'), true);
   // Any missing proof: not now, and the profile is written as under_10k (the ladder then keeps them tier 1 unless a person passes them).
   const fail = evaluateIntake(poor, { proof: reads.proof, gcash: reads.gcash });
   assertEquals([fail.outcome, fail.group, fail.start], ['held', 'g1', null]);
   assertEquals(tier1Line(fail, 95), '🧪 Tier 1 harsh check: NOT NOW — No bill was read');
   assertEquals(intakeProfile(poor, fail).monthly_income, 'under_10k');
   assertEquals(intakeCardLines(pass)[0].includes('Tier 2 · STARTER (first loan $10)'), true);
   assertEquals(intakeCardLines(fail)[0].includes('Tier 1 · NO LOAN'), true);
   // Everyone else: no such line.
   assertEquals(tier1Line(evaluateIntake(answers, serverReads(answers, {}, read({ net_pay: 12000 }))), 50), null);
});

Deno.test('spec 3.8: the worked case gets ONE specific Messenger request, and the team line says said / shown / answer', () => {
   const a: IntakeAnswers = {
      work: 'sell',
      sales: 40_000,
      band: 'b25',
      proof: { files: [{ path: 't/intake-proof-1.jpg', name: 'a', mime: 'image/jpeg', size: 1 }] },
      mismatch: { v: 'cash' },
      debts: { has: 'no', who: [], monthly: null, late: null },
      purpose: { v: 'stock' },
      payback: 'payday'
   };
   const reads = {
      proof: {
         path: 't/intake-proof-1.jpg',
         status: 'read' as const,
         readable: true,
         doc_type: 'bank_statement',
         monthly_php: 11_773,
         period_days: 30,
         currency: 'PHP',
         warnings: []
      }
   };
   const result = evaluateIntake(a, reads);
   assertEquals(result.holds.includes('unproven'), true);
   const ask = proofAskQuestion(result)!;
   assertEquals(
      ask.en,
      'You told us ₱25,000 but your proof shows ₱11,773. Please send screenshots of the other account or app where the rest arrives, for the whole last month (scroll down and send every screen, not just 1 or 2).'
   );
   assertEquals(
      ask.local,
      'Sinabi mo na ₱25,000, pero ₱11,773 ang nasa proof mo. Paki-send ang screenshots ng ibang account o app kung saan pumapasok ang iba, para sa buong nakaraang buwan (i-scroll pababa at i-send lahat ng screen, hindi lang 1 o 2).'
   );
   assertEquals(ask.en.startsWith(PROOF_ASK_START), true);
   assertEquals(mismatchLine(result.mismatch!), '💬 Said ₱25,000+ · proof ₱11,773 · answer "I get the rest in cash"');
   assertEquals(
      intakeCardLines(result).some((l) => l.startsWith('💬 Said')),
      true
   );
   // "The proof is right": nothing to ask.
   assertEquals(proofAskQuestion(evaluateIntake({ ...a, mismatch: { v: 'proof_right' } }, reads)), null);
});

// ---- The payslip card: which half came, which half is next (made-up payslips only) ----
const slip = (period_start: string | null, period_end: string | null, gross_pay: number, net_pay: number, frequency: null | 'monthly' | 'semi_monthly' = null) => ({
   period_start,
   period_end,
   gross_pay,
   net_pay,
   employer: 'ABC Corp',
   frequency
});
const payslipRead = (over: Record<string, unknown> = {}) =>
   ({ path: 'p', status: 'read', readable: true, doc_type: 'payslip', monthly_php: 9000, period_days: 15, currency: 'PHP', warnings: [], ...over }) as never;
const slipsDoc = (slips: ReturnType<typeof slip>[]) => ({ doc_type: 'payslip', period_start: null, period_end: null, payslip: null, slips }) as never;
const TODAY_CARD = '2026-12-03';

Deno.test('payslip card: one half → "got Nov 1–15", still need Nov 16–30, counted as it shows', () => {
   const r = payslipCard(payslipRead(), slipsDoc([slip('2026-11-01', '2026-11-15', 10000, 9000)]), TODAY_CARD);
   assertEquals(r.pay_halves, { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' });
   assertEquals(r.monthly_php, 9000);
});

Deno.test('payslip card: the second half of the month → still need the first', () => {
   const r = payslipCard(payslipRead(), slipsDoc([slip('2026-11-16', '2026-11-30', 10000, 9000)]), TODAY_CARD);
   assertEquals(r.pay_halves, { got: ['Nov 16–30'], full: false, need: 'Nov 1–15' });
});

Deno.test('payslip card: both halves → a whole month, gross and net added up, deductions over 20% off once', () => {
   // Gov't deductions on the first cut-off, a salary loan on the second: month gross 24,000, net 17,000.
   // countedPay: 17,000 + min(7,000, 20% of 24,000 = 4,800) = 21,800.
   const r = payslipCard(
      payslipRead({ monthly_php: 8000, period_start: '2026-11-16', period_end: '2026-11-30' }),
      slipsDoc([slip('2026-11-16', '2026-11-30', 12000, 8000), slip('2026-11-01', '2026-11-15', 12000, 9000)]),
      TODAY_CARD
   );
   assertEquals(r.pay_halves, { got: ['Nov 1–15', 'Nov 16–30'], full: true });
   assertEquals(r.monthly_php, 21800);
   assertEquals([r.period_start, r.period_end, r.period_days], ['2026-11-01', '2026-11-30', 30]);
});

Deno.test('payslip card: two halves of different months are not a month → need the newest one\'s other half', () => {
   const r = payslipCard(payslipRead(), slipsDoc([slip('2026-10-16', '2026-10-31', 10000, 9000), slip('2026-11-16', '2026-11-30', 10000, 9000)]), TODAY_CARD);
   assertEquals(r.pay_halves, { got: ['Oct 16–31', 'Nov 16–30'], full: false, need: 'Nov 1–15' });
});

Deno.test('payslip card: no printed period but semi-monthly → asked without dates; monthly → nothing asked', () => {
   assertEquals(payslipCard(payslipRead(), slipsDoc([slip(null, '2026-11-15', 10000, 9000, 'semi_monthly')]), TODAY_CARD).pay_halves, {
      got: ['Nov 15'],
      full: false,
      need: ''
   });
   assertEquals(payslipCard(payslipRead(), slipsDoc([slip('2026-11-01', '2026-11-30', 20000, 18000)]), TODAY_CARD).pay_halves, { got: ['Nov 1–30'], full: true });
   assertEquals(payslipCard(payslipRead(), slipsDoc([slip(null, '2026-11-30', 20000, 18000)]), TODAY_CARD).pay_halves, { got: ['Nov 30'], full: false });
});

Deno.test('payslip card: an old half (over 45 days) asks nothing here; a history is left alone', () => {
   assertEquals(payslipCard(payslipRead(), slipsDoc([slip('2026-09-01', '2026-09-15', 10000, 9000)]), TODAY_CARD).pay_halves, { got: ['Sep 1–15'], full: false });
   const history = payslipRead({ doc_type: 'gcash_history' });
   assertEquals(payslipCard(history, slipsDoc([slip('2026-11-01', '2026-11-15', 10000, 9000)]), TODAY_CARD), history);
});

Deno.test('payslip card: an older read with no list uses the one payslip', () => {
   const doc = { doc_type: 'payslip', period_start: '2026-11-01', period_end: '2026-11-15', payslip: { gross_pay: 10000, net_pay: 9000, employer: 'ABC' } } as never;
   assertEquals(payslipCard(payslipRead(), doc, TODAY_CARD).pay_halves, { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' });
});

// ── 2026-12-24: pay read too low (a clerk on ₱25k placed at ₱12k) ─────────────────────────────────────
Deno.test('pay: deposits before the last 35 days still count, a payday nobody photographed is not "no pay"', () => {
   const rows = [
      tx('2026-10-15', 'PAYROLL ACME FOODS', 12000),
      tx('2026-10-30', 'PAYROLL ACME FOODS', 12000),
      tx('2026-11-13', 'PAYROLL ACME FOODS', 12000)
   ];
   // The statement step hands the reader the last 35 days (one payday), with the first date of every file.
   const d = doc(rows.slice(2), { period_start: '2026-10-01', period_end: '2026-11-15' });
   const r = read({ doc_type: 'gcash_history', net_pay: null, period_start: '2026-10-01', period_end: '2026-11-15' });
   const got = toIntakeRead('gcash', 'p', r, d, {
      today: '2026-11-16',
      pay: { rows, seen: [{ from: '2026-10-10', to: '2026-10-31' }, { from: '2026-11-08', to: '2026-11-15' }] }
   });
   assertEquals(got.payday_php, { d1530: 24000, end: 24000 });
   assertEquals(got.pay_rows, [
      { d: '2026-10-15', php: 12000, n: 1 },
      { d: '2026-10-30', php: 12000, n: 1 },
      { d: '2026-11-13', php: 12000, n: 1 }
   ]);
   assertEquals(got.pay_seen, [{ from: '2026-10-10', to: '2026-10-31' }, { from: '2026-11-08', to: '2026-11-15' }]);
});
// ── 2026-12-27: a loan that landed near a payday was read as pay (same rule as the proof of income, neverPayRefs) ──
Deno.test('pay: a loan on a payday is not pay, and is not kept as a deposit to look paydays up in', () => {
   const small = [tx('2026-10-20', 'Received from Ana R.', 1200), tx('2026-11-05', 'Received from Ana R.', 1300)];
   const loans = [tx('2026-10-15', 'GLoan Disbursement', 6000), tx('2026-11-14', 'GLoan Disbursement', 6000)];
   const r = read({ doc_type: 'gcash_history', net_pay: null, period_start: '2026-10-10', period_end: '2026-11-16' });
   const of = (rows: Extracted['transactions']) => toIntakeRead('proof', 'p', r, doc(rows, { period_start: '2026-10-10', period_end: '2026-11-16' }), { today: '2026-11-17' });
   const got = of([...small, ...loans]);
   assertEquals(got.payday_php, {});
   assertEquals(got.pay_rows, [{ d: '2026-10-20', php: 1200 }, { d: '2026-11-05', php: 1300 }]);
   assertEquals([got.payday_php, got.pay_rows], [of(small).payday_php, of(small).pay_rows]);
});
Deno.test('pay: a loan bigger than the pay beside it does not take its place', () => {
   const pay = [tx('2026-10-15', 'Received from ACME Foods', 7000), tx('2026-10-30', 'Received from ACME Foods', 7000), tx('2026-11-14', 'Received from ACME Foods', 7000)];
   const range = { period_start: '2026-10-10', period_end: '2026-11-16' };
   const of = (rows: Extracted['transactions']) => toIntakeRead('gcash', 'p', read({ doc_type: 'gcash_history', net_pay: null, ...range }), doc(rows, range), { today: '2026-11-17' }).payday_php;
   assertEquals(of(pay), { d1530: 14000, end: 7000 });
   assertEquals(of([...pay, tx('2026-10-16', 'Salary loan proceeds', 20000), tx('2026-10-31', 'Cash advance', 9000)]), { d1530: 14000, end: 7000 });
});
Deno.test('pay: a loan known only by the payment back to the lender, also when that payment is older than the 120 days', () => {
   const loan = tx('2026-11-14', 'Outgoing transfer for request ID 100000001', 8000);
   const back = tx('2026-07-01', 'Xendit - ACSLIV00000000000001', -3000);
   const rows = (list: Extracted['transactions']) => payInput(doc(list), '2026-07-01', '2026-11-15', '2026-11-16').rows.map((x) => x.amount);
   assertEquals(rows([back, loan]), []);
   // Without that payment it could be any payout: it stays.
   assertEquals(rows([loan]), [8000]);
});
// With no pay on the paper all the money coming in stood in for it, loans too (rule of 2026-12-13).
Deno.test('no pay found: only the loans are taken out, all their other money still counts, and nothing is taken off twice', () => {
   const range = { period_start: '2026-10-18', period_end: '2026-11-16' };
   const small = [tx('2026-10-20', 'Received from Ana R.', 4000), tx('2026-11-05', 'Received from Ben S.', 5000), tx('2026-11-08', 'Refund for card payment', 1000)];
   const loans = [tx('2026-11-14', 'GLoan Disbursement', 6000), tx('2026-11-03', 'Received money from Maya Credit', 3000), tx('2026-11-04', 'Credit: MoreTyme cash request', 1000)];
   const of = (rows: Extracted['transactions'], over: Partial<IncomeProofRead> = {}) =>
      toIntakeRead('proof', 'p', read({ doc_type: 'gcash_history', net_pay: null, ...range, monthly_in: rows.reduce((n, x) => n + x.amount, 0), ...over }), doc(rows, range), { today: '2026-11-17' });
   const got = of([...small, ...loans]);
   assertEquals([got.payday_php, got.monthly_php, got.clean_php], [{}, 10000, 9000]);
   assertEquals([got.monthly_php, got.clean_php], [of(small).monthly_php, of(small).clean_php]);
   // The team still sees all the money that came in.
   assertEquals(got.monthly_in, 20000);
   // Only loans on it: no figure (a person looks), never the loan.
   assertEquals(of(loans).monthly_php, null);
});
// The Gemini grader's read (geminiPreScreen.toIncomeRead) has totals only, no loans_in: its money in stays as it is.
Deno.test('the monthly figure takes off the loans a read names; a read that names none keeps all its money in', () => {
   const history = read({ doc_type: 'gcash_history', net_pay: null, monthly_in: 20000 });
   assertEquals([intakeMonthlyPhp({ ...history, loans_in: 6000 }, null), intakeMonthlyPhp({ ...history, loans_in: 0 }, null), intakeMonthlyPhp(history, null)], [14000, 20000, 20000]);
});
Deno.test('pay: one paper on its own leaves out the days no photo shows, and an old one keeps its dates', () => {
   const d = doc([tx('2026-11-02', 'Received', 100), tx('2026-11-14', 'Received', 9000)], { unseen: [{ from: '2026-11-05', to: '2026-11-10' }] } as Partial<Extracted>);
   assertEquals(payInput(d, '2026-11-01', '2026-11-15', '2026-11-16').seen, [{ from: '2026-11-01', to: '2026-11-04' }, { from: '2026-11-11', to: '2026-11-15' }]);
   const old = payInput(doc([tx('2026-02-15', 'Salary', 9000)]), '2026-02-01', '2026-02-28', '2026-11-16');
   assertEquals([old.rows.length, old.seen], [1, [{ from: '2026-02-01', to: '2026-02-28' }]]);
});
