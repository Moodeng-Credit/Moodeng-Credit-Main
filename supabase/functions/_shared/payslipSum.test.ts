import { assert, assertEquals } from 'jsr:@std/assert@1';
import { type Extracted, FLAG_ONLY, mergeExtracted, normalizeExtracted, runChecks, computeMetrics, verdictOf } from './incomeDocs.ts';
import { OTHER_PAYSLIP_FLAG, PAYSLIP_SUM_ID, payslipSumQuestion, sameOff, slipsOff } from './payslipSum.ts';

// Made-up payslips: the newest adds up, the older one's printed gross is 5,000 too high.
const NEW = { period_start: '2026-10-01', period_end: '2026-10-15', gross_pay: 20000, total_deductions: 2000, net_pay: 18000, deduction_sections: [{ label: 'Government', amount: 2000 }] };
const OLD = { period_start: '2026-09-16', period_end: '2026-09-30', gross_pay: 24000, total_deductions: 1500.5, net_pay: 17499.5, deduction_sections: [{ label: 'Government', amount: 1500.5 }] };
const read = (over: Record<string, unknown> = {}): Extracted =>
   normalizeExtracted({ doc_type: 'payslip', currency: 'PHP', period_start: '2026-09-16', period_end: '2026-10-15', payslip: { employer: 'ABC', ...NEW }, payslips: [NEW, OLD], ...over });

Deno.test('every payslip of the send is added up, also the older one', () => {
   assertEquals(slipsOff(read()), [{ period_start: '2026-09-16', period_end: '2026-09-30', gross: 24000, deductions: 1500.5, net: 17499.5 }]);
});

Deno.test('payslips that add up, or whose deductions are not known, ask nothing', () => {
   assertEquals(slipsOff(read({ payslips: [NEW, { ...OLD, gross_pay: 19000 }] })), []);
   assertEquals(slipsOff(read({ payslips: [NEW, { ...OLD, total_deductions: null, deduction_sections: [] }] })), []);
   // Tax printed under its own heading, outside the total.
   assertEquals(slipsOff(read({ payslips: [NEW, { ...OLD, gross_pay: 20000, total_deductions: 1500.5, net_pay: 17499.5, deduction_sections: [{ label: 'Government', amount: 1500.5 }, { label: 'TAXES', amount: 1000 }] }] })), []);
   assertEquals(slipsOff({ ...read(), doc_type: 'bank_statement' }), []);
});

Deno.test('the newest is off: counted once, with its own days', () => {
   const off = slipsOff(read({ payslip: { employer: 'ABC', ...OLD }, payslips: [OLD, { ...NEW, period_end: '2026-09-15' }] }));
   assertEquals(off.length, 1);
   assertEquals(off[0].period_start, '2026-09-16');
});

Deno.test('asked only when the second read has the same numbers', () => {
   const off = slipsOff(read());
   assertEquals(sameOff(off, slipsOff(read())), off);
   assertEquals(sameOff(off, slipsOff(read({ payslips: [NEW, { ...OLD, gross_pay: 19000 }] }))), []);
   assertEquals(sameOff(off, slipsOff(read({ payslips: [NEW, { ...OLD, gross_pay: 25000 }] }))), []);
});

Deno.test('photos read one by one: the older photo keeps its deductions', () => {
   const one = (p: typeof NEW) => read({ payslip: { employer: 'ABC', ...p }, payslips: [], period_start: p.period_start, period_end: p.period_end });
   assertEquals(slipsOff(mergeExtracted([one(NEW), one(OLD)])).map((o) => o.gross), [24000]);
   assertEquals(slipsOff(mergeExtracted([one(OLD), one(NEW)])).map((o) => o.gross), [24000]);
});

Deno.test('the question gives both numbers and asks why, and accuses nobody', () => {
   const [ph, id] = (['Philippines', 'Indonesia'] as const).map((c) => payslipSumQuestion(slipsOff(read()), c, 'PHP'));
   assertEquals(ph.id, PAYSLIP_SUM_ID);
   for (const text of [ph.en, ph.local, id.local]) {
      assert(text.includes('₱22,499.50') && text.includes('₱17,499.50') && text.includes('Sep 16 - Sep 30'), text);
      assert(!/edit|fake|wrong|mistake|AI/.test(text), text);
   }
});

Deno.test('an older payslip that is off waits for a person: never looks_good, never "send again", never red', () => {
   const doc = { ...read(), sums_off: slipsOff(read()) };
   const flags = runChecks(doc, computeMetrics(doc), { pdfs: [], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null, now: Date.parse('2026-10-20') });
   const mine = flags.filter((f) => f.code === OTHER_PAYSLIP_FLAG);
   assertEquals(mine.map((f) => f.severity), ['orange']);
   assert(!FLAG_ONLY.has(OTHER_PAYSLIP_FLAG));
   assertEquals(verdictOf(mine, 'payslip').verdict, 'needs_review');
   // The newest itself has payslip_math already: not said twice.
   const main = read({ payslip: { employer: 'ABC', ...OLD }, payslips: [OLD] });
   const own = runChecks({ ...main, sums_off: slipsOff(main) }, computeMetrics(main), { pdfs: [], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null, now: Date.parse('2026-10-20') });
   assert(own.some((f) => f.code === 'payslip_math') && !own.some((f) => f.code === OTHER_PAYSLIP_FLAG));
});
