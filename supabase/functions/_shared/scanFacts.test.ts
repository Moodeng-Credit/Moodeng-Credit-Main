// deno test --no-lock supabase/functions/_shared/scanFacts.test.ts
// Facts from the full copy of a read, with invented documents (made-up people and employers only).
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type Extracted, normalizeExtracted, withoutScanExtras } from './incomeDocs.ts';
import { deductionKind, EMPTY_FACTS, hireDateOf, isCashIn, monthOfText, scanFacts, senderOf, viaOf } from './scanFacts.ts';

type Tx = Extracted['transactions'][number];
const tx = (date: string, amount: number, description: string, source_text = ''): Tx => ({ date, amount, description, balance: null, page: 1, source_text });
const doc = (over: Partial<Extracted>): Extracted => ({
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: 'Maria Santos',
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-09-01',
   period_end: '2026-11-30',
   opening_balance: null,
   closing_balance: null,
   payslip: null,
   fields: [],
   transactions: [],
   visual_anomalies: [],
   ...over
});

Deno.test('senderOf: the other party, original casing, no phone or reference; null when none', () => {
   assertEquals(senderOf({ description: 'Received GCash from Juan Dela Cruz 0917***1234' }), 'Juan Dela Cruz');
   assertEquals(senderOf({ description: 'INSTAPAY TRANSFER FROM ACME TRADING REF 123456789' }), 'ACME TRADING');
   assertEquals(senderOf({ description: 'Payroll credit ACME Trading Inc.' }), 'ACME Trading Inc');
   assertEquals(senderOf({ description: 'Transfer from 09171234567 to 09189876543' }), '09171234567');
   assertEquals(senderOf({ description: '', source_text: 'Aug 15 Received from ACME Trading +12,000.00 13,000.00' }), 'ACME Trading');
   assertEquals(senderOf({ description: 'Interest earned', source_text: '2026-11-30 Interest earned 12.50' }), null);
   assertEquals(senderOf({ description: '' }), null);
   assertEquals(senderOf({ description: 'Received from ' + 'A Very Long Company Name Trading And General Merchandise Corporation' })?.length, 40);
});

Deno.test('cash-ins: own money in, with the channel', () => {
   assert(isCashIn({ description: 'Cash In via 7-Eleven' }, []));
   assert(isCashIn({ description: 'Cash-in from BPI' }, []));
   assert(isCashIn({ description: 'Over the counter deposit' }, []));
   assert(isCashIn({ description: 'Transfer from own account' }, []));
   assert(isCashIn({ description: 'Received from MARIA SANTOS' }, ['Maria Santos']));
   assert(isCashIn({ description: 'Received from Santos, Maria L.' }, ['Maria Santos']));
   assert(!isCashIn({ description: 'Received from Juan Dela Cruz' }, ['Maria Santos']));
   assert(!isCashIn({ description: 'Cash incentive ACME Trading' }, []));
   assertEquals(viaOf('Cash In via 7-Eleven'), '7-Eleven');
   assertEquals(viaOf('Cash-in from BPI'), 'Bank transfer');
   assertEquals(viaOf('Cash in at Cebuana Lhuillier'), 'Cebuana');
   assertEquals(viaOf('Cash in'), null);
});

Deno.test('a 3-month GCash history: top money in, cash-ins, senders by month, the payer\'s months', () => {
   const d = doc({
      transactions: [
         tx('2026-09-15', 8400, 'Received GCash from ACME Trading'),
         tx('2026-09-20', 2000, 'Cash In via 7-Eleven'),
         tx('2026-09-22', -500, 'Sent to Juan Dela Cruz'),
         tx('2026-10-15', 8400, 'Received GCash from ACME Trading'),
         tx('2026-10-18', 1500, 'Received GCash from Juan Dela Cruz'),
         tx('2026-11-15', 8400, 'Received GCash from Acme Trading'),
         tx('2026-11-20', 5000, 'Cash-in from BPI'),
         tx('2026-11-21', 3000, 'Received from MARIA SANTOS'),
         tx('2026-11-25', 700, 'Interest earned'),
         tx('2026-11-26', 900, 'Received GCash from Ana Reyes'),
         tx('2026-11-27', 650, 'Received GCash from Ben Cruz')
      ]
   });
   const f = scanFacts(d);
   assertEquals(f.top_in.length, 5);
   assertEquals(f.top_in[0], { php: 8400, date: '2026-09-15', sender: 'ACME Trading', text: 'Received GCash from ACME Trading' });
   assertEquals(
      f.top_in.map((r) => [r.php, r.sender]),
      [
         [8400, 'ACME Trading'],
         [8400, 'ACME Trading'],
         [8400, 'Acme Trading'],
         [1500, 'Juan Dela Cruz'],
         [900, 'Ana Reyes']
      ]
   );
   assertEquals(f.cash_in, [
      { php: 5000, date: '2026-11-20', text: 'Cash-in from BPI', via: 'Bank transfer' },
      { php: 3000, date: '2026-11-21', text: 'Received from MARIA SANTOS', via: null },
      { php: 2000, date: '2026-09-20', text: 'Cash In via 7-Eleven', via: '7-Eleven' }
   ]);
   assertEquals(f.senders[0], { sender: 'ACME Trading', total_php: 25200, count: 3, months: ['2026-09', '2026-10', '2026-11'] });
   assertEquals(f.senders.map((s) => s.sender), ['ACME Trading', 'Juan Dela Cruz', 'Ana Reyes', 'Ben Cruz']);
   assertEquals(f.pay_sender, 'ACME Trading');
   assertEquals(f.months_with_pay, ['2026-09', '2026-10', '2026-11']);
   assertEquals(f.payslip, null);
   assertEquals(f.sss, null);
});

Deno.test('a payment that came back is not money in to ask about', () => {
   const f = scanFacts(doc({ transactions: [tx('2026-11-03', 8000, 'Reversal of 000001'), tx('2026-11-04', 700, 'Received from Ana Reyes')] }));
   assertEquals([f.top_in.map((x) => x.php), f.senders.map((x) => x.sender)], [[700], ['Ana Reyes']]);
});

Deno.test('the account name given separately also marks own cash-ins', () => {
   const d = doc({ holder_name: null, transactions: [tx('2026-11-02', 4000, 'Received from Maria Santos'), tx('2026-11-03', 1000, 'Received from Juan Dela Cruz')] });
   assertEquals(scanFacts(d).cash_in.length, 0);
   const f = scanFacts(d, { holderName: 'Maria Santos' });
   assertEquals(f.cash_in.map((c) => c.php), [4000]);
   assertEquals(f.top_in.map((c) => c.sender), ['Juan Dela Cruz']);
   assertEquals(f.pay_sender, null);
   assertEquals(f.months_with_pay, []);
});

Deno.test('payslip: deduction lines preferred, each with its kind; hire date and YTD', () => {
   const d = doc({
      doc_type: 'payslip',
      period_start: '2026-11-01',
      period_end: '2026-11-15',
      transactions: [],
      payslip: {
         employer: 'ACME Trading',
         gross_pay: 12000,
         total_deductions: 3450,
         net_pay: 8550,
         deduction_sections: [
            { label: 'Government Deductions', amount: 1450 },
            { label: 'Loan Deductions', amount: 2000 }
         ],
         deduction_lines: [
            { label: 'SSS Contribution', amount: 450 },
            { label: 'PhilHealth', amount: 300 },
            { label: 'Pag-IBIG', amount: 100 },
            { label: 'Withholding Tax', amount: 600 },
            { label: 'SSS Loan', amount: 1800 },
            { label: 'Cash Advance', amount: 200 },
            { label: 'Uniform', amount: 0 }
         ],
         hire_date: '2026-03-01',
         ytd_gross: 252000
      }
   });
   const f = scanFacts(d);
   assertEquals(f.payslip, {
      employer: 'ACME Trading',
      gross_pay: 12000,
      net_pay: 8550,
      total_deductions: 3450,
      deductions: [
         { label: 'SSS Contribution', amount: 450, kind: 'tax_contribution' },
         { label: 'PhilHealth', amount: 300, kind: 'tax_contribution' },
         { label: 'Pag-IBIG', amount: 100, kind: 'tax_contribution' },
         { label: 'Withholding Tax', amount: 600, kind: 'tax_contribution' },
         { label: 'SSS Loan', amount: 1800, kind: 'loan_advance' },
         { label: 'Cash Advance', amount: 200, kind: 'loan_advance' }
      ],
      hire_date: '2026-03-01',
      ytd_gross: 252000,
      period_start: '2026-11-01',
      period_end: '2026-11-15'
   });
});

Deno.test('payslip without lines (setting off read): the block subtotals; hire date from a printed field', () => {
   const d = doc({
      doc_type: 'payslip',
      fields: [{ key: 'date_hired', label: 'Date Hired', value: '2025-06-16', page: 1, source_text: 'Date Hired: 06/16/2025' }],
      payslip: { employer: 'ACME Trading', gross_pay: 12000, total_deductions: 2800, net_pay: 9200, deduction_sections: [{ label: 'Government Deductions', amount: 1800 }, { label: 'Other Deductions', amount: 1000 }] }
   });
   const f = scanFacts(d);
   assertEquals(f.payslip?.deductions, [
      { label: 'Government Deductions', amount: 1800, kind: 'tax_contribution' },
      { label: 'Other Deductions', amount: 1000, kind: 'other' }
   ]);
   assertEquals(f.payslip?.hire_date, '2025-06-16');
   assertEquals(f.payslip?.ytd_gross, null);
});

Deno.test('a hire date that is no real past day is no date', () => {
   const TODAY = '2026-12-15';
   const field = (value: string, label = 'Date hired') =>
      hireDateOf({ payslip: null, fields: [{ key: label.toLowerCase().replace(/ /g, '_'), label, value }] } as never, TODAY);
   assertEquals(field('2024-03-04'), '2024-03-04');
   assertEquals(field(TODAY), TODAY);
   for (const bad of ['2024-13-45', '2024-02-31', '0202-03-04', '1900-01-01', '2026-12-16', '2099-01-01', '03/04/2024', '2 years', ''])
      assertEquals(field(bad), null, bad);
   // the payslip's own field is held to the same: the next believable one is read instead
   const own = (hire_date: string) =>
      hireDateOf({ payslip: { hire_date }, fields: [{ key: 'date_hired', label: 'Date hired', value: '2025-06-16' }] } as never, TODAY);
   assertEquals([own('2024-03-04'), own('2024-13-45'), own('2027-01-01')], ['2024-03-04', '2025-06-16', '2025-06-16']);
   // and a payslip's stored facts use the same rule
   const facts = scanFacts({ doc_type: 'payslip', payslip: { hire_date: '0202-03-04' }, fields: [], transactions: [] } as never);
   assertEquals(facts.payslip?.hire_date ?? null, null);
});

Deno.test('a date beside "hired" or "start date" that is not the first day at work is left out', () => {
   const of = (label: string) =>
      hireDateOf({ payslip: null, fields: [{ key: 'x', label, value: '2024-03-04' }] } as never, '2026-12-15');
   for (const label of ['Date of Employment', 'Date Started', 'Start Date', 'Hired on']) assertEquals(of(label), '2024-03-04', label);
   for (const label of ['Project start date', 'Regularization start date', 'Date of employment certificate', 'Employment date end', 'Hire date until'])
      assertEquals(of(label), null, label);
});

Deno.test('deductionKind: Philippine payslip labels', () => {
   const cases: Array<[string, ReturnType<typeof deductionKind>]> = [
      ['SSS Contribution', 'tax_contribution'],
      ['SSS', 'tax_contribution'],
      ['SSS Premium', 'tax_contribution'],
      ['SSS EE Share', 'tax_contribution'],
      ['PhilHealth', 'tax_contribution'],
      ['PhilHealth Contribution', 'tax_contribution'],
      ['PHIC', 'tax_contribution'],
      ['Pag-IBIG Contribution', 'tax_contribution'],
      ['Pag-ibig', 'tax_contribution'],
      ['HDMF', 'tax_contribution'],
      ['HDMF Premium', 'tax_contribution'],
      ['Withholding Tax', 'tax_contribution'],
      ['W-Tax', 'tax_contribution'],
      ['W/Tax', 'tax_contribution'],
      ['WTax', 'tax_contribution'],
      ['Tax', 'tax_contribution'],
      ['Government Deductions', 'tax_contribution'],
      ['SSS Loan', 'loan_advance'],
      ['SSS Salary Loan', 'loan_advance'],
      ['SSS Sal. Loan', 'loan_advance'],
      ['Pag-IBIG Loan', 'loan_advance'],
      ['HDMF MPL', 'loan_advance'],
      ['HDMF Calamity Loan', 'loan_advance'],
      ['SSS Calamity', 'loan_advance'],
      ['Salary Loan', 'loan_advance'],
      ['Company Loan', 'loan_advance'],
      ['Coop Loan', 'loan_advance'],
      ['Cash Advance', 'loan_advance'],
      ['Cash Adv.', 'loan_advance'],
      ['CA', 'loan_advance'],
      ['C/A', 'loan_advance'],
      ['Vale', 'loan_advance'],
      ['Loan Amortization', 'loan_advance'],
      ['Motorcycle Amort.', 'loan_advance'],
      ['Salary Advance', 'loan_advance'],
      ['Loan Deductions', 'loan_advance'],
      ['Canteen', 'other'],
      ['Uniform', 'other'],
      ['Late / Tardiness', 'other'],
      ['Absences', 'other'],
      ['Other Deductions', 'other'],
      ['Coop Share Capital', 'other'],
      ['Pag-IBIG MP2', 'other'],
      ['Medicare', 'other'],
      ['', 'other']
   ];
   for (const [label, kind] of cases) assertEquals(deductionKind(label), kind, label);
   // The same answer as the other screens (deductionType.ts isLoanLine).
   for (const label of ['SSS SLOAN', 'Pag-IBIG MP Ln', 'SUNNY SAVINGS BANK', 'SUNNYBANK', 'Tendo Deduction']) assertEquals(deductionKind(label), 'loan_advance', label);
   assert(cases.length >= 20);
});

Deno.test('SSS contributions: employer, months, first and last', () => {
   const d = doc({
      doc_type: 'sss_contributions',
      period_start: '2026-01-01',
      period_end: '2026-06-30',
      fields: [
         { key: 'employer', label: 'Employer', value: 'ACME Trading', page: 1, source_text: 'Employer: ACME TRADING' },
         { key: 'sss_no', label: 'SS Number', value: '****5678', page: 1, source_text: '' },
         ...['2026-01', '2026-02', '2026-03', '2026-05'].map((m) => ({ key: `contribution_${m}`, label: m, value: '1,350', page: 1, source_text: '' })),
         { key: 'jun', label: 'Jun 2026', value: '1350', page: 1, source_text: '' }
      ]
   });
   assertEquals(scanFacts(d).sss, { employer: 'ACME Trading', months: 5, first: '2026-01', last: '2026-06' });
   // No month per field: the period the reader gave, counted inclusive.
   assertEquals(scanFacts(doc({ doc_type: 'sss_contributions', period_start: '2025-11-01', period_end: '2026-02-28', fields: [] })).sss, { employer: null, months: 4, first: '2025-11', last: '2026-02' });
   assertEquals(monthOfText('October 2026'), '2026-10');
   assertEquals(monthOfText('10/2026'), '2026-10');
   assertEquals(monthOfText('2026/7'), '2026-07');
   assertEquals(monthOfText('Employer'), null);
});

Deno.test('odd input never throws', () => {
   assertEquals(scanFacts(null), EMPTY_FACTS);
   assertEquals(scanFacts(undefined), EMPTY_FACTS);
   const weird = { transactions: [null, { amount: 'abc' }, { amount: 50, date: 7, description: null }], payslip: { deduction_lines: 'x' }, fields: 'no' } as unknown as Extracted;
   const f = scanFacts(weird);
   assertEquals(f.top_in, [{ php: 50, date: null, sender: null, text: '' }]);
   assertEquals(f.payslip?.deductions, []);
   assertEquals(scanFacts({ doc_type: 'sss_contributions' } as unknown as Extracted).sss, { employer: null, months: 0, first: null, last: null });
   // Same input, same output.
   const d = doc({ transactions: [tx('2026-11-01', 100, 'Received from Ana Reyes')] });
   assertEquals(JSON.stringify(scanFacts(d)), JSON.stringify(scanFacts(d)));
});

Deno.test('every payslip of a send keeps its own deductions; one payslip adds no list', () => {
   const slip = (period_end: string, net_pay: number, deduction_lines: Array<{ label: string; amount: number }>) => ({
      period_start: null, period_end, gross_pay: 20000, net_pay, total_deductions: 20000 - net_pay, deduction_sections: [], deduction_lines, employer: 'Sample School', frequency: null
   });
   const newest = slip('2026-12-31', 18000, [{ label: 'SSS', amount: 1500 }, { label: 'Bank Loan', amount: 500 }]);
   const older = slip('2026-12-15', 15000, [{ label: 'Withholding Tax', amount: 3000 }, { label: 'Bank Loan', amount: 2000 }]);
   const raw = (payslips: unknown[]) => ({ readable: true, doc_type: 'payslip', currency: 'PHP', period_end: '2026-12-31', payslip: newest, payslips });
   const full = normalizeExtracted(raw([newest, older]), { scan: true });
   const facts = scanFacts(full);
   assertEquals(facts.payslips?.map((p) => p.deductions.map((d) => [d.label, d.amount])), [[['SSS', 1500], ['Bank Loan', 500]], [['Withholding Tax', 3000], ['Bank Loan', 2000]]]);
   assertEquals(facts.payslips?.[1].total_deductions, 5000);
   assertEquals(scanFacts(normalizeExtracted(raw([newest]), { scan: true })).payslips, undefined);
   // The Documents page's own read stays without them, whatever the reader sent.
   assert(!JSON.stringify(withoutScanExtras(full)).includes('deduction_lines'));
   assert(!JSON.stringify(normalizeExtracted(raw([newest, older]))).includes('deduction_lines'));
});
