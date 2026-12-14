import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { countedPay, docMonthlyPhp } from './incomeLadder.ts';
import { frequencyOf, payMonth, type Slip } from './payslipMonth.ts';

// Made-up payslips; no real data.
const slip = (o: Partial<Slip>): Slip => ({
   period_start: null,
   period_end: null,
   gross_pay: 12_000,
   net_pay: 10_000,
   employer: 'ABC Corp',
   frequency: null,
   ...o
});
const h1 = slip({ period_start: '2026-11-01', period_end: '2026-11-15' });
const h2 = slip({ period_start: '2026-11-16', period_end: '2026-11-30', gross_pay: 11_000, net_pay: 9_000 });

Deno.test('one half is part, both halves are a month (either order, sent twice counts once)', () => {
   assertEquals(payMonth([h1]).status, 'part');
   for (const set of [
      [h1, h2],
      [h2, h1],
      [h1, h2, { ...h1 }]
   ])
      assertEquals(payMonth(set), { status: 'full', gross: 23_000, net: 19_000, months: 1, count: 2 });
});
Deno.test('a month on one payslip is full; the printed frequency helps when only a pay date is printed', () => {
   assertEquals(payMonth([slip({ period_start: '2026-11-01', period_end: '2026-11-30' })]).status, 'full');
   assertEquals(payMonth([slip({ period_end: '2026-11-30', frequency: 'monthly' })]).status, 'full');
   assertEquals(payMonth([slip({ period_end: '2026-11-15', frequency: 'semi_monthly' })]).status, 'part');
});
Deno.test('only a pay date: not known alone, two 12-18 days apart are the two halves', () => {
   const a = slip({ period_start: '2026-11-19', period_end: '2026-11-19' });
   const b = slip({ period_end: '2026-11-04' });
   assertEquals(payMonth([a]).status, 'unknown');
   assertEquals(payMonth([a, b]), { status: 'full', gross: 24_000, net: 20_000, months: 1, count: 2 });
   assertEquals(payMonth([a, slip({ period_end: '2026-10-04' })]).status, 'unknown');
});
Deno.test('a gap, an overlap or another employer is not added up', () => {
   assertEquals(payMonth([h2, slip({ period_start: '2026-10-01', period_end: '2026-10-15' })]).status, 'part');
   assertEquals(payMonth([h2, slip({ period_start: '2026-11-16', period_end: '2026-11-30', net_pay: 9_001 })]).status, 'part');
   assertEquals(payMonth([h2, slip({ ...h1, employer: 'Other Store' })]).status, 'part');
});
Deno.test('two-week and weekly pay: added until a month is covered', () => {
   const two = [slip({ period_end: '2026-11-28', frequency: 'biweekly' }), slip({ period_end: '2026-11-14', frequency: 'biweekly' })];
   assertEquals([payMonth(two).status, payMonth(two).months], ['full', 0.92]);
   const weeks = ['2026-11-28', '2026-11-21', '2026-11-14', '2026-11-07'].map((d) => slip({ period_end: d, frequency: 'weekly' }));
   assertEquals(payMonth(weeks.slice(0, 2)).status, 'part');
   assertEquals(payMonth(weeks).status, 'full');
});
Deno.test('four halves: only the newest month is counted', () => {
   const oct = [
      slip({ period_start: '2026-10-16', period_end: '2026-10-31' }),
      slip({ period_start: '2026-10-01', period_end: '2026-10-15' })
   ];
   assertEquals(payMonth([...oct, h1, h2]).gross, 23_000);
});
Deno.test('printed frequency', () => {
   assertEquals(['Semi-monthly', 'semi_monthly', 'Every Two Weeks', 'Weekly', 'Monthly', '21'].map(frequencyOf), [
      'semi_monthly',
      'semi_monthly',
      'biweekly',
      'weekly',
      'monthly',
      null
   ]);
});
Deno.test('counted pay: gross with normal deductions, less when heavy, never below net', () => {
   assertEquals(countedPay(24_000, 20_000), 24_000);
   assertEquals(countedPay(25_000, 13_000), 18_000);
   assertEquals(countedPay(37_000, 5_500), 12_900);
   assertEquals(countedPay(null, 9_000), 9_000);
   assertEquals(countedPay(9_000, null), 9_000);
   assertEquals(countedPay(70_000, 160_000), 160_000);
   assertEquals(countedPay(null, null), null);
   assertEquals(docMonthlyPhp({ doc_type: 'payslip', gross_pay: 12_500, net_pay: 6_500, months_covered: 0.5 }), 18_000);
   assertEquals(docMonthlyPhp({ doc_type: 'payslip', net_pay: 9_000, months_covered: 0.5 }), 18_000);
});

Deno.test('a half-month send, then the other half: the second one carries the whole month', async () => {
   const { monthOfPay, withPayMonth, otherHalfQuestion, normalizeExtracted, computeMetrics } = await import('./incomeDocs.ts');
   const read = (start: string, end: string, gross: number, net: number) =>
      normalizeExtracted({
         readable: true,
         doc_type: 'payslip',
         currency: 'PHP',
         period_start: start,
         period_end: end,
         payslip: { employer: 'ABC Corp', gross_pay: gross, total_deductions: gross - net, net_pay: net }
      });
   const first = read('2026-11-16', '2026-11-30', 12_000, 10_000);
   const second = read('2026-11-01', '2026-11-15', 12_000, 9_000);
   assertEquals(monthOfPay(first, [])?.status, 'part');
   const m = withPayMonth(computeMetrics(second), monthOfPay(second, [first]));
   assertEquals([m.gross_pay, m.net_pay, m.months_covered, m.pay_month?.count], [24_000, 19_000, 1, 2]);
   const both = normalizeExtracted({
      doc_type: 'payslip',
      currency: 'PHP',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      payslip: { employer: 'ABC Corp', gross_pay: 12_000, net_pay: 10_000 },
      payslips: [
         { period_start: '2026-11-01', period_end: '2026-11-15', gross_pay: 12_000, net_pay: 9_000, employer: 'ABC Corp', frequency: null },
         { period_start: '2026-11-16', period_end: '2026-11-30', gross_pay: 12_000, net_pay: 10_000, employer: 'ABC Corp', frequency: null }
      ]
   });
   assertEquals(withPayMonth(computeMetrics(both), monthOfPay(both, [])).net_pay, 19_000);
   assertEquals(monthOfPay(normalizeExtracted({ doc_type: 'bank_statement' }), []), null);
   assertEquals(otherHalfQuestion('Philippines').kind, 'file');
});
