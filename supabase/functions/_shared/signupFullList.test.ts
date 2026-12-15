// SIGN-UP FULL LIST (switch signup_full_list): the payslip's net pay on the read, and the team line that names the
// left-over sum. Made-up payslips and answers only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import type { IncomeProofRead } from './incomeDocs.ts';
import type { IntakeAnswers, IntakeRead, IntakeReads } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { intakeCardLines, serverReads } from './intakePlacement.ts';
import { intakeNetMonthlyPhp, payslipCard, toIntakeRead } from './intakeRead.ts';

const read = (over: Partial<IncomeProofRead> = {}): IncomeProofRead => ({
   readable: true,
   problem: null,
   doc_type: 'payslip',
   holder_name: null,
   institution: null,
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-15',
   months_covered: 0.5,
   transactions: 0,
   monthly_in: null,
   monthly_income_usd: null,
   net_pay: 9000,
   gross_pay: 12000,
   warnings: [],
   ...over
});
const emptyDoc = { readable: true, doc_type: 'payslip', transactions: [], fields: [], visual_anomalies: [] } as never;

Deno.test('net pay: a payslip’s own net, as it shows (half a month is never doubled); the tier figure is unchanged', () => {
   const r = toIntakeRead('proof', 't/intake-proof-1.jpg', read(), emptyDoc);
   // countedPay(12,000, 9,000) = 9,000 + min(3,000, 20% of 12,000) = 11,400: the tier figure, as before.
   assertEquals(r.monthly_php, 11400);
   assertEquals(r.net_monthly_php, 9000);
});

Deno.test('net pay: not a payslip, no net printed, or not pesos → none', () => {
   assertEquals(intakeNetMonthlyPhp(read({ doc_type: 'bank_statement' })), null);
   assertEquals(intakeNetMonthlyPhp(read({ net_pay: null })), null);
   assertEquals(intakeNetMonthlyPhp(read({ net_pay: 0 })), null);
   assertEquals(intakeNetMonthlyPhp(read({ currency: 'USD' })), null);
   const r = toIntakeRead('proof', 't/intake-proof-1.jpg', read({ net_pay: null }), emptyDoc);
   assertEquals('net_monthly_php' in r, false);
});

const slip = (period_start: string, period_end: string, gross_pay: number, net_pay: number | null) => ({
   period_start,
   period_end,
   gross_pay,
   net_pay,
   employer: 'ABC Corp',
   frequency: null
});
const slipsDoc = (slips: ReturnType<typeof slip>[]) =>
   ({ doc_type: 'payslip', period_start: null, period_end: null, payslip: null, slips }) as never;
const cardRead = (over: Partial<IntakeRead> = {}): IntakeRead =>
   ({
      path: 'p',
      status: 'read',
      readable: true,
      doc_type: 'payslip',
      monthly_php: 8000,
      period_days: 15,
      currency: 'PHP',
      warnings: [],
      net_monthly_php: 8000,
      ...over
   }) as IntakeRead;

Deno.test('net pay: both halves of a month → the month’s net added up; monthly_php as before', () => {
   const r = payslipCard(
      cardRead(),
      slipsDoc([slip('2026-11-16', '2026-11-30', 12000, 8000), slip('2026-11-01', '2026-11-15', 12000, 9000)]),
      '2026-12-03'
   );
   assertEquals(r.monthly_php, 21800);
   assertEquals(r.net_monthly_php, 17000);
   // One half's net missing: the month's net is not known (never one half's net against a month's pay).
   const part = payslipCard(
      cardRead(),
      slipsDoc([slip('2026-11-16', '2026-11-30', 12000, null), slip('2026-11-01', '2026-11-15', 12000, 9000)]),
      '2026-12-03'
   );
   assertEquals(part.net_monthly_php, null);
   // One half alone: the read's own figures stay.
   const half = payslipCard(cardRead(), slipsDoc([slip('2026-11-01', '2026-11-15', 10000, 8000)]), '2026-12-03');
   assertEquals([half.monthly_php, half.net_monthly_php], [8000, 8000]);
});

const file = (name: string) => ({ files: [{ path: `${'a'.repeat(32)}/${name}`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const answers: IntakeAnswers = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6, hours: 8 },
   jobstart: 'gt12',
   band: 'b25',
   side: { has: 'no', from: [], amount: null },
   proof: file('intake-proof-1.jpg'),
   rent: { mode: 'pay', amount: 5000 },
   bills: { none: false, amount: 4000 },
   debts: { has: 'yes', who: ['family'], monthly: 3000, late: 'no' },
   apphist: { used: 'no', why: null, gscore: null },
   purpose: { v: 'food' },
   payback: 'payday',
   backup: 'wait'
};
const proof = (net: number | null): IntakeRead => ({
   path: `${'a'.repeat(32)}/intake-proof-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: 30000,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...(net != null ? { net_monthly_php: net } : {})
});

Deno.test('team card: the full list names the sum; nothing left = the costs hold even in the top band', () => {
   const reads: IntakeReads = { proof: proof(12000), rules: { full_list: true } };
   const r = evaluateIntake(answers, reads);
   assertEquals(r.holds.includes('costs'), true);
   const lines = intakeCardLines(r);
   assertEquals(lines.includes('🧮 Left over: net pay ₱12,000 − rent ₱5,000 − bills ₱4,000 − debts ₱3,000 = ₱0'), true);
   const noNet = intakeCardLines(evaluateIntake(answers, { proof: proof(null), rules: { full_list: true } }));
   assertEquals(noNet.includes('🧮 Left over: income ₱30,000 − rent ₱5,000 − bills ₱4,000 − debts ₱3,000 = ₱18,000'), true);
});

Deno.test('team card without the full list: the line is exactly as before', () => {
   const low: IntakeAnswers = { ...answers, band: 'u10', worktime: { type: 'full', days: 6 } };
   const r = evaluateIntake(low, { proof: { ...proof(5000), monthly_php: 9000 } });
   assertEquals(r.leftOverSum, undefined);
   assertEquals(
      intakeCardLines(r).filter((l) => l.startsWith('🧮')),
      [`🧮 Left over after rent, bills, debts: ₱${(9000 - 12000).toLocaleString('en-US')}`]
   );
});

Deno.test('the server path keeps the stamp: serverReads carries rules.full_list into the end check', () => {
   const saved: IntakeReads = { proof: proof(12000), rules: { full_list: true } };
   const reads = serverReads(answers, saved, null);
   assertEquals(reads.rules, { full_list: true });
   assertEquals(evaluateIntake(answers, reads).leftOverSum?.net, true);
   // No live proof read: the grade's read stands in, and the stamp stays.
   const fromGrade = serverReads(answers, { rules: { full_list: true } }, read({ period_end: '2026-11-30', months_covered: 1 }));
   assertEquals(fromGrade.rules, { full_list: true });
   assertEquals(evaluateIntake(answers, fromGrade).leftOverSum != null, true);
});
