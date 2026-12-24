import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { countedPay, docMonthlyPhp } from './incomeLadder.ts';
import { frequencyOf, halfAskOf, payMonth, type Slip } from './payslipMonth.ts';

// Made-up payslips; no real data.
const slip = (o: Partial<Slip>): Slip => ({ period_start: null, period_end: null, gross_pay: 12_000, net_pay: 10_000, employer: 'ABC Corp', frequency: null, ...o });
const h1 = slip({ period_start: '2026-11-01', period_end: '2026-11-15' });
const h2 = slip({ period_start: '2026-11-16', period_end: '2026-11-30', gross_pay: 11_000, net_pay: 9_000 });

Deno.test('one half is part, both halves are a month (either order, sent twice counts once)', () => {
   assertEquals(payMonth([h1]).status, 'part');
   for (const set of [[h1, h2], [h2, h1], [h1, h2, { ...h1 }]]) assertEquals(payMonth(set), { status: 'full', gross: 23_000, net: 19_000, months: 1, count: 2 });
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
   const oct = [slip({ period_start: '2026-10-16', period_end: '2026-10-31' }), slip({ period_start: '2026-10-01', period_end: '2026-10-15' })];
   assertEquals(payMonth([...oct, h1, h2]).gross, 23_000);
});
Deno.test('printed frequency', () => {
   assertEquals(['Semi-monthly', 'semi_monthly', 'Every Two Weeks', 'Weekly', 'Monthly', '21'].map(frequencyOf), ['semi_monthly', 'semi_monthly', 'biweekly', 'weekly', 'monthly', null]);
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
      normalizeExtracted({ readable: true, doc_type: 'payslip', currency: 'PHP', period_start: start, period_end: end, payslip: { employer: 'ABC Corp', gross_pay: gross, total_deductions: gross - net, net_pay: net } });
   const first = read('2026-11-16', '2026-11-30', 12_000, 10_000);
   const second = read('2026-11-01', '2026-11-15', 12_000, 9_000);
   assertEquals(monthOfPay(first, [])?.status, 'part');
   const m = withPayMonth(computeMetrics(second), monthOfPay(second, [first]));
   assertEquals([m.gross_pay, m.net_pay, m.months_covered, m.pay_month?.count], [24_000, 19_000, 1, 2]);
   const both = normalizeExtracted({
      doc_type: 'payslip', currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-30',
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

// The missing half, by its dates (2026-12-24: somebody sent the same two payslips four times).
const cut = (period_start: string, period_end: string, o: Partial<Slip> = {}) => slip({ period_start, period_end, ...o });
const oct26 = cut('2026-10-26', '2026-11-10', { net_pay: 9_500 });
const nov26 = cut('2026-11-26', '2026-12-10');
const need = (own: Slip[], onFile: Slip[] = [], today = '2026-12-24') => {
   const n = halfAskOf(own, onFile, today).need;
   return n && `${n.from}..${n.to}`;
};

Deno.test('the same half of two months: the hole between them is asked for, and it does make a month', () => {
   const ask = halfAskOf([oct26], [nov26], '2026-12-24');
   assertEquals(ask, { got: [{ from: '2026-10-26', to: '2026-11-10' }, { from: '2026-11-26', to: '2026-12-10' }], need: { from: '2026-11-11', to: '2026-11-25' }, again: false });
   assertEquals(payMonth([oct26, nov26, cut(ask.need!.from, ask.need!.to)]).status, 'full');
   // Still the same days later on, not a payslip that is not out yet.
   assertEquals(need([oct26, nov26], [], '2027-01-04'), '2026-11-11..2026-11-25');
});
Deno.test('payslips we have already: said, whatever photos they came in', () => {
   assertEquals(halfAskOf([oct26, nov26], [nov26, oct26], '2026-12-24').again, true);
   assertEquals(halfAskOf([{ ...nov26, net_pay: 10_001 }], [nov26], '2026-12-24').again, true);
   assertEquals(halfAskOf([oct26, nov26], [nov26], '2026-12-24').again, false);
   assertEquals(halfAskOf([slip({ period_end: '2026-12-10' })], [slip({ period_end: '2026-12-10' })], '2026-12-24').again, false);
});
Deno.test('one payslip: the newer half when it is out by now, else the one before', () => {
   assertEquals(need([nov26]), '2026-11-11..2026-11-25');
   assertEquals(need([oct26]), '2026-11-11..2026-11-25');
   assertEquals(need([cut('2026-12-01', '2026-12-15')]), '2026-11-16..2026-11-30');
   assertEquals(need([cut('2026-11-01', '2026-11-15')]), '2026-11-16..2026-11-30');
   assertEquals(need([cut('2026-11-16', '2026-11-30')]), '2026-11-01..2026-11-15');
   assertEquals(need([cut('2026-12-07', '2026-12-20', { frequency: 'biweekly' })]), '2026-11-23..2026-12-06');
   assertEquals(need([cut('2027-02-26', '2027-03-10')], [], '2027-03-20'), '2027-02-11..2027-02-25');
   assertEquals(need([cut('2027-01-01', '2027-01-15')], [], '2027-01-20'), '2026-12-16..2026-12-31');
});
Deno.test('no dates are named when we cannot be sure of them', () => {
   assertEquals(need([slip({ period_end: '2026-12-10' })]), null);
   assertEquals(need([cut('2026-12-14', '2026-12-20', { frequency: 'weekly' })]), null);
   assertEquals(need([cut('2026-09-26', '2026-10-10')]), null);
   // On file for those days already, from another employer: asking for it again would be the same loop.
   assertEquals(need([nov26], [cut('2026-11-11', '2026-11-25', { employer: 'Other Store' })]), null);
});

Deno.test('the question names what we have and what is missing, and stops once they answered it', async () => {
   const { normalizeExtracted, otherHalfAsks, otherHalfQuestion } = await import('./incomeDocs.ts');
   const read = (...slips: Array<[string, string]>) =>
      normalizeExtracted({
         readable: true, doc_type: 'payslip', currency: 'PHP', period_start: slips[0][0], period_end: slips[slips.length - 1][1],
         payslip: { employer: 'ABC Corp', gross_pay: 12_000, net_pay: 10_000 },
         payslips: slips.map(([period_start, period_end]) => ({ period_start, period_end, gross_pay: 12_000, net_pay: 10_000, employer: 'ABC Corp', frequency: null }))
      });
   const row = (extracted: ReturnType<typeof read>, o = {}) => ({ extracted, decision: null, risk: 'green', verdict: 'looks_good', questions: null, answers: [], ...o });
   const a: [string, string] = ['2026-10-26', '2026-11-10'];
   const b: [string, string] = ['2026-11-26', '2026-12-10'];
   const ask = (doc: ReturnType<typeof read>, earlier: Array<ReturnType<typeof row>>) => otherHalfAsks(doc, earlier, [], 'Philippines', '2026-12-24');

   assertEquals(ask(read(b), [])[0].en, 'We have your payslip for Nov 26–Dec 10. We still need the one for Nov 11–25. No payslip for those days? Just tell us why.');
   assertEquals(ask(read(a), [row(read(b))])[0].en, 'We have your payslips for Oct 26–Nov 10 and Nov 26–Dec 10. We still need the one for Nov 11–25. No payslip for those days? Just tell us why.');
   const again = ask(read(a, b), [row(read(a)), row(read(b))])[0];
   assertEquals(again.en, 'We already have your payslips for Oct 26–Nov 10 and Nov 26–Dec 10, so please don’t send them again. We still need the one for Nov 11–25. No payslip for those days? Just tell us why.');
   assertEquals([again.id, again.kind, again.local?.includes('Nov 11–25')], ['p0', 'file', true]);

   // The missing one comes in: a whole month, nothing more to ask.
   assertEquals(ask(read(['2026-11-11', '2026-11-25']), [row(read(a)), row(read(b))]), []);
   // They told us why: not asked again. An answer to the old words, with no dates, does not count.
   const said = { answers: [{ id: 'p0', a: 'I started on Nov 26' }] };
   assertEquals(ask(read(b), [row(read(b), { questions: [again], ...said })]), []);
   assertEquals(ask(read(b), [row(read(b), { questions: [otherHalfQuestion('Philippines')], ...said })]).length, 1);
   // A declined or red send is not "on file".
   assertEquals(ask(read(a), [row(read(b), { risk: 'red' })])[0].en.includes('Nov 26'), false);
   // No dates to go by: no invented ones, and never "first payslip".
   assertEquals(/\d|first/.test(otherHalfQuestion('Philippines').en), false);
   assertEquals(otherHalfQuestion('Indonesia', halfAskOf([nov26], [], '2026-12-24')).local?.includes('Nov 11–25'), true);
});
