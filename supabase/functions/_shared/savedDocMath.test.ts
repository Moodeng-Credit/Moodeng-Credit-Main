import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { computeMetrics, type Extracted, type Flag } from './incomeDocs.ts';
import { freshMath, type SavedDoc, withFreshMath } from './savedDocMath.ts';

// Made-up people and amounts.
const tx = (date: string, amount: number, balance: number | null, description = 'Transfer') => ({ date, description, amount, balance, page: 1, source_text: '' });
const doc = (o: Partial<Extracted>): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'bank_statement',
   holder_name: 'Maria Cruz',
   institution: 'Bank',
   currency: 'PHP',
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   opening_balance: 100,
   closing_balance: 800,
   payslip: null,
   fields: [],
   transactions: [],
   visual_anomalies: [],
   ...o
});
const red = (code: string): Flag => ({ code, severity: 'red', detail: code });
const row = (extracted: Extracted, flags: Flag[], o: Partial<SavedDoc> = {}): SavedDoc => ({
   created_at: '2026-12-12T01:00:00Z',
   analyzed_at: '2026-12-12T01:01:00Z',
   doc_type: extracted.doc_type,
   files: [{ mime: 'application/pdf' }],
   extracted,
   metrics: computeMetrics(extracted),
   flags,
   risk: 'red',
   score: 15,
   ...o
});
const codes = (r: ReturnType<typeof freshMath>) => r?.flags.map((f) => f.code);

// 100 + 5,000 − 3,900 − 200 − 200 = 800: the second −200 top-up is the repeat the old reader dropped.
const list = [tx('2026-11-03', 5000, null), tx('2026-11-10', -3900, null), tx('2026-11-12', -200, null, 'Data top-up')];
const interest = [tx('2026-11-20', 0.01, 64, 'Interest (gross 0.01)'), tx('2026-11-21', 0.01, 54, 'Interest (gross 0.01)'), tx('2026-11-28', 0, 0.6, 'Interest (gross 0.00)')];

Deno.test('a statement read before the repeat-row fix loses its false math flags, other flags stay', () => {
   const old = row(doc({ transactions: [...list, ...interest] }), [red('balance_math'), { ...red('running_balance'), severity: 'orange' }, { ...red('no_regular_income'), severity: 'orange' }]);
   const r = freshMath(old);
   assertEquals(codes(r), ['no_regular_income']);
   assertEquals(r?.risk, 'orange');
   assertEquals((r?.score ?? 0) > 30, true);
});

Deno.test('the same gap read AFTER the fix is still red', () => {
   const r = freshMath(row(doc({ transactions: list }), [red('balance_math')], { analyzed_at: '2026-12-14T01:00:00Z' }));
   assertEquals(r, null);
});

Deno.test('a PDF whose gap is no listed row stays red, whenever it was read', () => {
   assertEquals(freshMath(row(doc({ transactions: list, closing_balance: 9000 }), [red('balance_math')])), null);
});

Deno.test('a payslip with tax outside the deductions is cleared; an edited net pay or a missing number is not', () => {
   const slip = (net_pay: number | null, files = [{ mime: 'image/jpeg' }]) =>
      row(
         doc({
            doc_type: 'payslip',
            opening_balance: null,
            closing_balance: null,
            payslip: { employer: 'ACME', gross_pay: 50000, total_deductions: 12000, net_pay, deduction_sections: [{ label: 'DEDUCTIONS BEFORE TAX', amount: 3000 }, { label: 'TAXES', amount: 4500 }] }
         }),
         [red('payslip_math')],
         { files }
      );
   assertEquals(codes(freshMath(slip(33500))), []);
   assertEquals(freshMath(slip(33500))?.risk, 'green');
   assertEquals(freshMath(slip(39500)), null);
   assertEquals(freshMath(slip(null)), null);
});

Deno.test('an old photo read that does not add up is our misread now, not a red flag', () => {
   const rows = [tx('2026-11-01', 100, 200), tx('2026-11-03', 50, 900), tx('2026-11-05', 50, 20), tx('2026-11-07', 50, 5000), tx('2026-11-09', 50, 1)];
   const r = freshMath(row(doc({ transactions: rows, opening_balance: 100, closing_balance: 1 }), [red('running_balance')], { files: [{ mime: 'image/jpeg' }] }));
   assertEquals(codes(r), ['read_unreliable']);
   assertEquals([r?.risk, r?.score], ['orange', null]);
});

Deno.test('rows our reader lost stay our mistake: without the text of the PDF the sums can not turn it into theirs', () => {
   const short = doc({ opening_balance: 1000, closing_balance: 300, transactions: [tx('2026-11-03', -100, 900), tx('2026-11-04', -50, 450), tx('2026-11-05', -150, 300)] });
   const ours: Flag = { code: 'rows_incomplete', severity: 'orange', detail: 'x' };
   assertEquals(freshMath(row(short, [ours])), null);
   assertEquals(codes(freshMath(row(short, [red('running_balance')]))), ['running_balance'], 'nothing said so when it was read');
});

Deno.test('a document without math flags, or never read, is left alone', () => {
   assertEquals(freshMath(row(doc({ transactions: list }), [red('gambling')])), null);
   assertEquals(freshMath({ ...row(doc({}), [red('balance_math')]), extracted: null }), null);
});

Deno.test('withFreshMath: fixes the matching document, drops its old note; a list that does not line up is untouched', () => {
   const rows = [row(doc({ transactions: [...list, ...interest] }), [red('balance_math')])];
   const docs = [{ at: '2026-12-12', type: 'bank_statement', risk: 'red', score: 15, flags: ['balance_math'], note: 'Balance errors are red flags', team_decision: 'approved' }];
   const [d] = withFreshMath(docs, rows) as Array<Record<string, unknown>>;
   assertEquals([d.flags, d.note, d.risk, d.sent_as, d.team_decision], [undefined, undefined, 'green', 'pdf', 'approved']);
   assertEquals(withFreshMath([{ ...docs[0], at: '2026-12-01' }], rows)[0].risk, 'red');
   assertEquals(withFreshMath([...docs, ...docs], rows).length, 2);
});

Deno.test('a payslip misread once and read right in a later send is not "wrong math"; two wrong reads still are', () => {
   const slip = (net: number, to = '2026-11-15') =>
      row(doc({ doc_type: 'payslip', period_start: '2026-11-01', period_end: to, payslip: { employer: 'Acme', gross_pay: 30000, total_deductions: 5000, net_pay: net } }), [red('payslip_math'), red('visual_anomaly')]);
   const misread = slip(90000);
   assertEquals(codes(freshMath(misread, [misread, slip(25000)])), ['visual_anomaly']);
   assertEquals(freshMath(misread, [misread, slip(90000)]), null);
   assertEquals(freshMath(misread), null);
   // Fixed pay: another period's payslip with the same numbers says nothing about this one.
   assertEquals(freshMath(misread, [misread, slip(25000, '2026-11-30')]), null);
});
