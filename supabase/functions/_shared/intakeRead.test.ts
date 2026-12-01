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
import { bettingOf, intakeMonthlyPhp, sendersOf, toIntakeRead } from './intakeRead.ts';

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

Deno.test('payslip: doubled only for 13–16 days; unknown period counted as is', () => {
   assertEquals(intakeMonthlyPhp(read({ period_start: '2026-11-01', period_end: '2026-11-15' }), null), 18000);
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
