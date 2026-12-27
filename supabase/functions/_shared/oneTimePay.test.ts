import { assert, assertEquals } from 'jsr:@std/assert@1';
import { buildMemo, computeMetrics, type Extracted, hasRegularPay, mergeExtracted, monthOfPay, normalizeExtracted, onePayslip, PAYSLIP_LIST_NOTE, readerSystem, withPayMonth } from './incomeDocs.ts';
import { countedPay, docMonthlyPhp } from './incomeLadder.ts';
import { isOneTimePay, normalPay } from './oneTimePay.ts';
import { perCutoffPhp } from './paydayGap.ts';
import { payslipAddsUp } from './payslipMath.ts';
import { payMonth, type Slip } from './payslipMonth.ts';
import { addPayslips } from './prescreenPayslip.ts';
import { scanFacts } from './scanFacts.ts';

// Made-up payslips: 10,000 for half a month, 1,000 taken, and in December 18,000 of 13th-month pay on top.
const BONUS = [{ label: '13th Month Pay', amount: 18_000 }];
const NOV2 = { period_start: '2026-11-16', period_end: '2026-11-30', gross_pay: 10_000, total_deductions: 1_000, net_pay: 9_000 };
const DEC1 = { period_start: '2026-12-01', period_end: '2026-12-15', gross_pay: 28_000, total_deductions: 1_000, net_pay: 27_000, one_time_pay: BONUS };
const read = (payslip: Record<string, unknown>, payslips: unknown[] = [payslip], over: Record<string, unknown> = {}): Extracted =>
   normalizeExtracted({ doc_type: 'payslip', currency: 'PHP', period_start: payslip.period_start, period_end: payslip.period_end, payslip: { employer: 'ABC Corp', ...payslip }, payslips, ...over });

Deno.test('which lines of the reader’s list do not come every payday', () => {
   // Spellings seen on real payslips first.
   for (const label of ['13 Mnth Pay Non Txble', '13thMo Sal NT', '13th Month NonTaxable', '13th Month 1st Half', '13TH MONTH PAY', '13th Mo.', '13th MonthPay', 'XIII Month', 'Thirteenth Month', '14th Month Pay', 'Year-End Performance Bonus', 'Christmas Bonus', 'Mid-Year Bonus', 'Holiday Bonus', 'Bonus', 'Cash Gift', 'Leave Conversion', 'SIL Encashment', 'Signing Bonus', 'Performance-Based Bonus', 'Productivity Enhancement Incentive', 'THR', 'Tunjangan Hari Raya', 'Gaji ke-13'])
      assert(isOneTimePay(label), label);
   for (const label of ['Basic Pay', 'Basic Salary (13 days)', 'Overtime', 'Special Holiday OT', 'Night Differential', 'Holiday Pay', 'Rice Allowance', 'Commission', 'Attendance Bonus', 'Perfect Attendance Bonus', 'Performance Bonus', 'Monthly Sales Bonus', 'Productivity Incentive', 'Sick Leave With Pay', 'De Minimis', 'Retro Pay', 'Total Earnings', ''])
      assert(!isOneTimePay(label), label);
   // A name nobody thought of: out, because the reader says so.
   assert(isOneTimePay('Special One-Off Payout'));
});

Deno.test('normalPay: out of gross and take-home; nothing to take out = the printed numbers', () => {
   assertEquals(normalPay(DEC1), { gross: 10_000, net: 9_000, one_time: 18_000 });
   assertEquals(normalPay(NOV2), { gross: 10_000, net: 9_000, one_time: 0 });
   assertEquals(normalPay({ ...NOV2, one_time_pay: [{ label: 'Attendance Bonus', amount: 500 }] }), { gross: 10_000, net: 9_000, one_time: 0 });
   assertEquals(normalPay({ gross_pay: null, net_pay: 27_000, one_time_pay: BONUS }), { gross: null, net: 9_000, one_time: 18_000 });
});

Deno.test('normalPay: a 13th month printed apart from the gross comes out of the take-home pay only', () => {
   assertEquals(normalPay({ gross_pay: 10_000, total_deductions: 1_000, net_pay: 27_000, one_time_pay: BONUS }), { gross: 10_000, net: 9_000, one_time: 18_000 });
   // Take-home still under the gross: the sum shows that the small bonus is apart.
   assertEquals(normalPay({ gross_pay: 10_000, total_deductions: 3_000, net_pay: 9_000, one_time_pay: [{ label: 'Cash Gift', amount: 2_000 }] }), { gross: 10_000, net: 7_000, one_time: 2_000 });
});

Deno.test('normalPay: more than the pay itself is a misread; a payslip for the 13th month alone has no normal pay', () => {
   assertEquals(normalPay({ ...NOV2, one_time_pay: BONUS }), { gross: 10_000, net: 9_000, one_time: 0 });
   assertEquals(normalPay({ gross_pay: 18_000, net_pay: 18_000, total_deductions: 0, one_time_pay: BONUS }), { gross: null, net: null, one_time: 18_000 });
});

Deno.test('normalPay: loans took all of the normal pay, so the whole gross never counts', () => {
   const p = normalPay({ gross_pay: 28_000, total_deductions: 12_000, net_pay: 16_000, one_time_pay: BONUS });
   assertEquals(p, { gross: 10_000, net: 1, one_time: 18_000 });
   assertEquals(countedPay(p.gross, p.net), 2_001);
});

Deno.test('the reader is asked for the one-time lines, and told to leave the pay as printed', () => {
   const system = readerSystem();
   assert(system.includes('one_time_pay: the pay lines on that payslip that do not come every payday'));
   assert(system.includes('never take them out yourself'));
   assert(PAYSLIP_LIST_NOTE.includes('"one_time_pay": []'), 'also in the example of the list');
});

Deno.test('the read keeps the printed numbers and the sum still adds up; without a bonus the shape is the old one', () => {
   const doc = read(DEC1);
   assertEquals([doc.payslip?.gross_pay, doc.payslip?.net_pay, doc.payslip?.one_time_pay], [28_000, 27_000, BONUS]);
   assertEquals(payslipAddsUp(doc.payslip), true);
   assertEquals(doc.slips?.[0].one_time_pay, BONUS);
   for (const lines of [undefined, [], null, [{ label: 'Overtime', amount: 900 }]]) {
      const plain = read({ ...NOV2, one_time_pay: lines });
      assert(!('one_time_pay' in (plain.payslip ?? {})) && !('one_time_pay' in (plain.slips?.[0] ?? {})));
      assert(!('one_time_pay' in computeMetrics(plain)));
   }
});

Deno.test('the monthly figure: half a month with a 13th month is that half, not three times it', () => {
   const doc = read(DEC1);
   const m = withPayMonth(computeMetrics(doc), monthOfPay(doc, []));
   assertEquals([m.gross_pay, m.net_pay, m.one_time_pay, m.pay_month?.status], [10_000, 9_000, 18_000, 'part']);
   const said = buildMemo(doc, m, []);
   assert(said.includes('"13th Month Pay"') && said.includes('not counted: a normal payday is PHP 9,000'), said);
   assert(!buildMemo(read(NOV2), computeMetrics(read(NOV2)), []).includes('🎁'));
   const php = docMonthlyPhp({ doc_type: 'payslip', currency: 'PHP', gross_pay: m.gross_pay, net_pay: m.net_pay, months_covered: m.months_covered });
   assertEquals(php, docMonthlyPhp({ doc_type: 'payslip', currency: 'PHP', gross_pay: 10_000, net_pay: 9_000, months_covered: m.months_covered }));
});

Deno.test('two halves, one with a 13th month: a normal month', () => {
   const doc = read(DEC1, [DEC1, NOV2]);
   const month = monthOfPay(doc, []);
   assertEquals(month, { status: 'full', gross: 20_000, net: 18_000, months: 1, count: 2, one_time: 18_000 });
   const m = withPayMonth(computeMetrics(doc), month);
   assertEquals([m.gross_pay, m.net_pay, m.one_time_pay], [20_000, 18_000, 18_000]);
});

Deno.test('a 13th-month payslip next to a normal one: only the normal one is a payday', () => {
   const only = { period_start: '2026-12-01', period_end: '2026-12-20', gross_pay: 18_000, total_deductions: 0, net_pay: 18_000, one_time_pay: BONUS };
   const doc = read(only, [only, NOV2]);
   const m = withPayMonth(computeMetrics(doc), monthOfPay(doc, []));
   assertEquals([m.gross_pay, m.net_pay, m.pay_month], [10_000, 9_000, { status: 'part', count: 1 }]);
   const alone = read(only);
   const none = withPayMonth(computeMetrics(alone), monthOfPay(alone, []));
   assertEquals([none.gross_pay, none.net_pay, hasRegularPay(alone, none)], [null, null, false]);
   assertEquals(perCutoffPhp({ extracted: alone, metrics: none }), null);
});

Deno.test('the same payslip read twice, the bonus seen in one read only: counted once, without the bonus', () => {
   const { one_time_pay: _lines, ...unseen } = DEC1;
   const slip = (p: Record<string, unknown>) => ({ employer: null, frequency: null, ...p }) as unknown as Slip;
   for (const set of [[unseen, DEC1], [DEC1, unseen]]) assertEquals(payMonth(set.map(slip)).net, 9_000);
   assertEquals(mergeExtracted([read(unseen), read(DEC1)]).slips?.map((s) => s.one_time_pay), [BONUS]);
});

Deno.test('the newest payslip taken from the list brings its own bonus, never another payslip’s', () => {
   const mixed = read({ ...DEC1, gross_pay: 38_000, net_pay: 36_000 }, [NOV2, { ...NOV2, period_start: '2026-11-01', period_end: '2026-11-15', net_pay: 8_500 }]);
   assert(!('one_time_pay' in (onePayslip(mixed).payslip ?? {})));
   assertEquals(onePayslip(read({ ...NOV2, net_pay: 1 }, [NOV2, DEC1])).payslip?.one_time_pay, BONUS);
});

Deno.test('pre-screening: the saved month has no bonus in it, and still fits a grader who read the printed pay', () => {
   const slips = read(DEC1, [DEC1, NOV2]).slips as Slip[];
   for (const graded of [{ net_pay: 27_000 }, { net_pay: 36_000 }, { net_pay: 18_000 }, { net_pay: 9_000 }, { net_pay: null, gross_pay: 38_000 }]) {
      const month = addPayslips(null, slips, graded, '2026-12-20T00:00:00Z');
      assertEquals([month.agreed, month.status, month.gross, month.net], [true, 'full', 20_000, 18_000]);
   }
   assertEquals(addPayslips(null, slips, { net_pay: 50_000 }, '2026-12-20T00:00:00Z').agreed, false);
});

Deno.test('the photo’s facts keep the printed pay and name the bonus, for the admin page', () => {
   const facts = scanFacts(read(DEC1)).payslip;
   assertEquals([facts?.net_pay, facts?.one_time_pay], [27_000, BONUS]);
   assert(!('one_time_pay' in (scanFacts(read(NOV2)).payslip ?? {})));
});
