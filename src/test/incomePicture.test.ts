// The scorecard's income picture: a payslip's gross split by kind of deduction, the pay seen landing, the history
// held and what is missing. Every person, employer, lender and amount here is invented.
import { describe, expect, it } from 'vitest';

import { buildHouseholdBudget, paySeenOf } from '@/app/admin/scorecard/householdBudget';
import { buildIncomePicture, deductionType, moneyText, type PictureDoc } from '@/app/admin/scorecard/incomePicture';
import type { ScanRow } from '@/lib/evidence/teamView';

import { isLoanLine } from '../../supabase/functions/_shared/deductionType';

const payslipDoc = (payslip: Record<string, unknown>, over: Partial<PictureDoc> = {}): PictureDoc => ({
   created_at: '2026-12-01T03:00:00.000Z',
   doc_type: 'payslip',
   verdict: 'looks_good',
   extracted: { currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-15', payslip },
   ...over
});

const history = (
   transactions: Array<Record<string, unknown>>,
   over: Partial<PictureDoc> = {},
   period: [string, string] = ['2026-11-16', '2026-11-19']
): PictureDoc => ({
   created_at: '2026-12-02T03:00:00.000Z',
   doc_type: 'bank_statement',
   verdict: 'needs_review',
   extracted: { currency: 'PHP', period_start: period[0], period_end: period[1], transactions },
   metrics: { regular_deposits: [], months_covered: 0.25 },
   ...over
});

const scan = (facts: Record<string, unknown>, at = '2026-12-03T03:00:00.000Z'): ScanRow => ({
   id: 's1',
   origin: 'income_doc',
   slot: null,
   paths: ['u/test.jpg'],
   doc_type: 'payslip',
   readable: true,
   facts,
   model: 'test',
   created_at: at
});

const part = (pic: ReturnType<typeof buildIncomePicture>, key: string) => pic?.payslip?.bar.find((b) => b.key === key);

describe('deductionType', () => {
   it('sorts a label by kind, loans first', () => {
      expect(deductionType('SSS Contribution')).toBe('government');
      expect(deductionType('SSS Loan')).toBe('loans');
      expect(deductionType('Pag-IBIG Loan')).toBe('loans');
      expect(deductionType('Shoplater loan amortization')).toBe('loans');
      expect(deductionType('Cash Advance')).toBe('loans');
      expect(deductionType('LATE/UNDERTIME')).toBe('attendance');
      expect(deductionType('Holiday LOP_TEAM_Oct')).toBe('attendance');
      expect(deductionType('Cooperative Share')).toBe('company');
      // Their part of a contribution is the contribution, not a share in a co-op.
      expect(deductionType('SSS CONTRIBUTION EMPLOYEE SHARE')).toBe('government');
      expect(deductionType('PHIC CONTRIBUTION EMPLOYEE SHARE')).toBe('government');
      expect(deductionType('HDMF CONTRIBUTION EMPLOYEE SHARE')).toBe('government');
      expect(deductionType('PhilHealth EE Share')).toBe('government');
      expect(deductionType('Employee Share Capital')).toBe('company');
      expect(deductionType('Pag-IBIG MP2 Employee Share')).toBe('company');
      expect(deductionType('Provident Fund')).toBe('company');
      expect(deductionType('Meals')).toBe('company');
      expect(deductionType('Uniform')).toBe('company');
      expect(deductionType('Other Deductions')).toBe('unexplained');
      // A label we do not know may be a lender: never filed as harmless.
      expect(deductionType('QuickPeso Inc.')).toBe('unexplained');
   });

   it('knows the loans and contributions that print a short name', () => {
      for (const loan of ['SSS SL', 'HDMFSL', 'HDMF SL', 'SAVII', 'Savii (LESS)', 'MTSLA', 'PayWatch EWA']) {
         expect([loan, deductionType(loan)]).toEqual([loan, 'loans']);
         expect(isLoanLine(loan)).toBe(true);
      }
      for (const own of ['SSSEE', 'HDMFEE', 'PHICEE', 'PHIL EE', 'HMDF', 'MPF EMPLOYEE', 'SSS MPF EE', 'WISP Employee contribution'])
         expect([own, deductionType(own)]).toEqual([own, 'government']);
      expect(deductionType('MySSS PenBoost EE Contrib')).toBe('company');
      // Not a loan: a fee, savings, a contribution, a word that only looks like it.
      for (const no of ['MTSLA-MEMBERSHIP', 'CS/SAVINGS', 'SSS', 'SSS SLP Contribution', 'Slippers'])
         expect([no, isLoanLine(no)]).toEqual([no, false]);
   });

   // George, 2026-12-24: two real loans were filed as government money and as savings.
   it('a loan is a loan however it is printed, and the name of a bank does not make it savings', () => {
      expect(deductionType('SSS SLOAN')).toBe('loans');
      expect(deductionType('HDMF SLOAN')).toBe('loans');
      for (const label of ['SSS SLOAN', 'Pag-IBIG MP Ln', 'SUNNY SAVINGS BANK', 'SUNNYBANK', 'Demo Lending Corp', 'Tendo Deduction'])
         expect([label, isLoanLine(label)]).toEqual([label, true]);
      for (const label of [
         'SSS Contribution',
         'HDMF MP2 - 1',
         'Provident Fund',
         'Cooperative Share',
         'Meals',
         'Other Deductions',
         'Total Deductions'
      ])
         expect([label, isLoanLine(label)]).toEqual([label, false]);
      // The label alone does not say what a bank line is for: the sort stays, and they are asked (notAddingUp.ts).
      expect(deductionType('SUNNYBANK')).toBe('unexplained');
      expect(deductionType('SUNNY SAVINGS BANK')).toBe('company');
   });

   it('a printed total, or pay read as a deduction, is not a line', () => {
      expect(deductionType('Total Deductions')).toBeNull();
      expect(deductionType('Deductions')).toBeNull();
      expect(deductionType('Deduction (page 1, Oct 16-31)')).toBeNull();
      expect(deductionType('De Minimis')).toBeNull();
      expect(deductionType('Allowance')).toBeNull();
   });
});

describe('payslip split', () => {
   it('a 13th month: the printed pay is shown, the normal pay is kept next to it, from a photo and from a paper', () => {
      const slip = {
         employer: 'Test Works Inc.',
         gross_pay: 28000,
         net_pay: 27000,
         total_deductions: 1000,
         one_time_pay: [{ label: '13th Month Pay', amount: 18000 }]
      };
      const photo = buildIncomePicture({ docs: [], scans: [scan({ payslip: { ...slip, deductions: [] } })] })?.payslip;
      const paper = buildIncomePicture({ docs: [payslipDoc(slip)], scans: [] })?.payslip;
      for (const p of [photo, paper]) expect(p).toMatchObject({ gross: 28000, net: 27000, oneTime: { php: 18000, normalNet: 9000 } });
      const plain = buildIncomePicture({ docs: [payslipDoc({ ...slip, one_time_pay: undefined })], scans: [] })?.payslip;
      expect(plain).not.toHaveProperty('oneTime');
   });

   it('lines by kind, shares of gross that add up to the whole', () => {
      const pic = buildIncomePicture({
         docs: [],
         scans: [
            scan({
               payslip: {
                  employer: 'Test Works Inc.',
                  gross_pay: 20000,
                  net_pay: 14000,
                  total_deductions: 6000,
                  deductions: [
                     { label: 'SSS', amount: 900, kind: 'tax_contribution' },
                     { label: 'PhilHealth', amount: 500, kind: 'tax_contribution' },
                     { label: 'Withholding Tax', amount: 600, kind: 'tax_contribution' },
                     { label: 'Coop Loan', amount: 2500, kind: 'loan_advance' },
                     { label: 'Pag-IBIG Loan', amount: 1000, kind: 'loan_advance' },
                     { label: 'Meals', amount: 300, kind: 'other' },
                     { label: 'Cooperative Share', amount: 200, kind: 'other' }
                  ]
               }
            })
         ]
      });
      expect(pic?.payslip?.detail).toBe('lines');
      expect(pic?.payslip?.bar.map((b) => b.key)).toEqual(['government', 'loans', 'company', 'left']);
      expect(part(pic, 'government')?.php).toBe(2000);
      expect(part(pic, 'loans')?.share).toBeCloseTo(0.175);
      expect(part(pic, 'left')?.php).toBe(14000);
      expect(pic?.payslip?.lenders).toEqual(['Coop Loan', 'Pag-IBIG Loan']);
      expect(pic?.payslip?.bar.reduce((n, b) => n + b.share, 0)).toBeCloseTo(1);
      expect(pic?.missing.map((m) => m.key)).toEqual(['history']);
   });

   it('lines that do not reach the total leave a "not explained" part and a missing item', () => {
      const pic = buildIncomePicture({
         docs: [
            payslipDoc({
               employer: 'Test Clinic',
               gross_pay: 12000,
               net_pay: 6000,
               total_deductions: 6000,
               deduction_sections: [
                  { label: 'SSS Cont.', amount: 600 },
                  { label: 'Pag-ibig Cont.', amount: 200 },
                  { label: 'Total Deduction', amount: 6000 }
               ]
            })
         ],
         scans: []
      });
      expect(part(pic, 'government')?.php).toBe(800);
      expect(part(pic, 'unexplained')?.php).toBe(5200);
      expect(pic?.missing.find((m) => m.key === 'unexplained')?.text).toBe('What ₱5,200 of deductions is for');
   });

   it('one total only: everything taken is "not explained", and a heavy one is worth asking about', () => {
      const pic = buildIncomePicture({
         docs: [
            payslipDoc({
               employer: 'Test School',
               gross_pay: 30000,
               net_pay: 6000,
               total_deductions: 24000,
               deduction_sections: [{ label: 'Deductions', amount: 24000 }]
            })
         ],
         scans: []
      });
      expect(pic?.payslip?.detail).toBe('total');
      expect(pic?.payslip?.bar.map((b) => b.key)).toEqual(['unexplained', 'left']);
      expect(pic?.payslip?.taken).toBeCloseTo(0.8);
      expect(pic?.missing.find((m) => m.key === 'deduction_lines')?.why).toBe(
         '80% of gross is taken and only the total was read: worth asking'
      );
   });

   it('the same payslip read twice is drawn once: the read with lines wins over a newer total-only read', () => {
      const slip = { employer: 'Test Works Inc.', gross_pay: 10000, net_pay: 9000, total_deductions: 1000 };
      const pic = buildIncomePicture({
         docs: [
            payslipDoc({ ...slip, deduction_sections: [{ label: 'Deductions', amount: 1000 }] }, { created_at: '2026-12-10T00:00:00.000Z' })
         ],
         scans: [
            scan(
               { payslip: { ...slip, deductions: [{ label: 'SSS', amount: 1000, kind: 'tax_contribution' }] } },
               '2026-12-01T00:00:00.000Z'
            )
         ]
      });
      expect(pic?.payslip?.detail).toBe('lines');
      expect(pic?.payslip?.gross).toBe(10000);
   });

   it('a read that does not add up is not drawn (net above gross)', () => {
      const pic = buildIncomePicture({
         docs: [payslipDoc({ employer: 'Test Co', gross_pay: 70000, net_pay: 160000, total_deductions: 20000 })],
         scans: []
      });
      expect(pic?.payslip).toBeNull();
      expect(pic?.payslipUnreadable).toBe(true);
      expect(pic?.missing.map((m) => m.key)).toContain('payslip_clear');
   });

   it('lines that come to more than was taken are not trusted', () => {
      const pic = buildIncomePicture({
         docs: [
            payslipDoc({
               gross_pay: 10000,
               net_pay: 9000,
               total_deductions: 1000,
               deduction_lines: [
                  { label: 'SSS', amount: 1000 },
                  { label: 'Tax', amount: 1000 }
               ]
            })
         ],
         scans: []
      });
      expect(pic?.payslip?.detail).toBe('total');
   });

   it('a paper asked to be sent again is left out', () => {
      const pic = buildIncomePicture({
         docs: [payslipDoc({ gross_pay: 10000, net_pay: 9000, total_deductions: 1000 }, { verdict: 'resend' })],
         scans: []
      });
      expect(pic?.payslip).toBeNull();
      expect(pic?.payslipUnreadable).toBe(false);
   });
});

describe('no payslip: a payroll line in a short history', () => {
   /** The paper it came from: these have no id or files, so only when it was sent. */
   const SENT = { at: '2026-12-02T03:00:00.000Z', paths: [] };
   const docs = [
      history(
         [
            { date: '2026-11-16', amount: -2000, description: 'ATM WDL' },
            { date: '2026-11-19', amount: 18500, description: 'TEST PAYROLL CM' },
            { date: '2026-11-19', amount: -9000, description: 'ATM WDL' }
         ],
         { questions: [{ id: 'q1', team: 'Can you send your November payslip?', kind: 'file' }], answers: [] }
      )
   ];

   it('the payroll line is the pay seen landing, even with four days of history', () => {
      const pic = buildIncomePicture({ docs, scans: [] });
      expect(pic?.payslip).toBeNull();
      expect(pic?.landing).toEqual({
         php: 18500,
         date: '2026-11-19',
         text: 'TEST PAYROLL CM',
         paper: 'Bank statement',
         named: true,
         from: SENT
      });
      expect(pic?.history).toEqual({ days: 4, paper: 'Bank statement', from: SENT });
      expect(pic?.missing.map((m) => m.key)).toEqual(['payslip', 'history_long']);
      expect(pic?.missing[0].why).toBe('A question for it was written, no answer yet');
   });

   it('the 30-day statement counts as the history held', () => {
      const pic = buildIncomePicture({ docs, scans: [], statements: [{ days_covered: 30, source_app: 'gcash' }] });
      expect(pic?.history).toEqual({ days: 30, paper: '30-day money history' });
      expect(pic?.missing.map((m) => m.key)).toEqual(['payslip']);
   });

   it('the days between two photos that no photo shows are not history held', () => {
      const gap = history([], {}, ['2026-11-10', '2026-12-10']);
      (gap.extracted as Record<string, unknown>).unseen = [{ from: '2026-11-12', to: '2026-12-06' }];
      const pic = buildIncomePicture({ docs: [gap], scans: [] });
      expect(pic?.history).toEqual({ days: 6, paper: 'Bank statement', from: SENT });
      expect(pic?.missing.map((m) => m.key)).toContain('history_long');
   });

   it('a window from a misread year is not believed', () => {
      const pic = buildIncomePicture({ docs: [history([], {}, ['2025-11-28', '2026-12-02'])], scans: [] });
      expect(pic?.history).toBeNull();
   });

   it('never asked reads as never asked; a history with no pay in it is missing "their pay arriving"', () => {
      const pic = buildIncomePicture({ docs: [history([{ date: '2026-11-17', amount: 500, description: 'Send Money' }])], scans: [] });
      expect(pic?.landing).toBeNull();
      expect(pic?.missing.map((m) => m.key)).toEqual(['payslip', 'history_long', 'landing']);
      expect(pic?.missing[0].why).toBe('No ask for one on their papers');
   });
});

describe('edges', () => {
   it('nothing loaded = no picture; loaded and empty = everything missing', () => {
      expect(buildIncomePicture({ docs: null, scans: null })).toBeNull();
      expect(buildIncomePicture({ docs: [], scans: [] })?.missing.map((m) => m.key)).toEqual(['payslip', 'history']);
   });

   it('a repeating deposit nobody names as pay is shown, and still listed as missing', () => {
      const pic = buildIncomePicture({
         docs: [
            history([], { metrics: { regular_deposits: [{ amount: 4700, description: 'From a person' }], months_covered: 1 } }, [
               '2026-11-01',
               '2026-11-30'
            ])
         ],
         scans: []
      });
      expect(pic?.landing).toMatchObject({ php: 4700, named: false });
      expect(pic?.missing.map((m) => m.key)).toEqual(['payslip', 'landing_named']);
   });

   it('the payslip net landing in the history agrees', () => {
      const pic = buildIncomePicture({
         docs: [
            payslipDoc({ gross_pay: 20000, net_pay: 18500, total_deductions: 1500 }),
            history([{ date: '2026-11-19', amount: 18500, description: 'TEST PAYROLL CM' }])
         ],
         scans: []
      });
      expect(pic?.agree).toBe(true);
   });

   it('a "salary loan" deposit is not pay; a payslip known only from scan facts takes the market currency', () => {
      const loan = buildIncomePicture({
         docs: [history([{ date: '2026-11-19', amount: 9000, description: 'SALARY LOAN PROCEEDS' }])],
         scans: []
      });
      expect(loan?.landing).toBeNull();
      const idr = buildIncomePicture({
         docs: [],
         scans: [scan({ payslip: { gross_pay: 5000000, net_pay: 4500000, total_deductions: 500000, deductions: [] } })],
         currency: 'IDR'
      });
      expect(idr?.currency).toBe('IDR');
   });

   it('money: pesos, or the code for another currency', () => {
      expect(moneyText('PHP', 18500)).toBe('₱18,500');
      expect(moneyText('IDR', 2500000)).toBe('IDR 2,500,000');
   });
});

describe('pay landing in a history sent at sign-up', () => {
   const read = (text: string, over: Record<string, unknown> = {}) => ({
      proof: {
         readable: true,
         status: 'read',
         doc_type: 'gcash_history',
         currency: 'PHP',
         history: { largest_in: [{ php: 9_000, date: '2026-11-15', text }] },
         ...over
      }
   });
   const landing = (intakeReads: unknown, scans: ScanRow[] = []) => buildIncomePicture({ docs: [], scans, intakeReads })?.landing;
   it('a payroll line counts; a salary loan, another currency or a payslip does not', () => {
      expect(landing(read('TEST PAYROLL'))).toEqual({
         php: 9_000,
         date: '2026-11-15',
         text: 'TEST PAYROLL',
         paper: 'GCash history',
         named: true
      });
      expect(landing(read('SALARY LOAN'))).toBeNull();
      expect(landing(read('TEST PAYROLL', { currency: 'IDR' }))).toBeNull();
      expect(landing(read('TEST PAYROLL', { doc_type: 'payslip' }))).toBeNull();
      expect(landing(undefined)).toBeNull();
   });
   it('the same from the scan of a history', () => {
      const facts = { top_in: [{ php: 9_500, date: '2026-11-30', sender: null, text: 'SALARY NOV' }] };
      expect(landing(undefined, [{ ...scan(facts), doc_type: 'bank_statement' }])).toMatchObject({ php: 9_500, named: true });
   });
});

describe('two half-month payslips in one send', () => {
   const half = (from: string, to: string, net: number) => ({
      period_start: from,
      period_end: to,
      gross_pay: net,
      net_pay: net,
      employer: 'Sample Trading'
   });
   const both = (metrics: Record<string, unknown>) =>
      payslipDoc(
         {},
         {
            extracted: {
               currency: 'PHP',
               period_start: '2026-11-01',
               period_end: '2026-11-30',
               payslip: { employer: 'Sample Trading', gross_pay: 8000, net_pay: 8000, total_deductions: 0 },
               slips: [half('2026-11-16', '2026-11-30', 8000), half('2026-11-01', '2026-11-15', 9100)]
            },
            metrics
         }
      );
   const full = { net_pay: 17100, gross_pay: 17100, months_covered: 1, pay_month: { status: 'full', count: 2 } };
   // The newer scan of the same send: one payslip's pay, the days of both.
   const later = scan({
      payslip: {
         employer: 'Sample Trading',
         gross_pay: 8000,
         net_pay: 8000,
         total_deductions: 0,
         deductions: [],
         period_start: '2026-11-01',
         period_end: '2026-11-30'
      }
   });

   it('one payslip’s pay is never shown as the month', () => {
      for (const scans of [[], [later]]) {
         const slip = buildIncomePicture({ docs: [both(full)], scans })?.payslip;
         expect(slip).toMatchObject({ net: 8000, periodDays: 15, month: { net: 17100, count: 2 } });
      }
   });

   it('a longer stretch is brought back to one month, and less than a month is no month', () => {
      const month = (m: Record<string, unknown>) => buildIncomePicture({ docs: [both({ ...full, ...m })], scans: [] })?.payslip?.month;
      expect(month({ net_pay: 34200, months_covered: 2, pay_month: { status: 'full', count: 4 } })).toEqual({ net: 17100, count: 4 });
      expect(month({ pay_month: { status: 'part', count: 1 } })).toBeUndefined();
   });

   it('one payslip printed two weeks after its month still covers that month', () => {
      const doc = payslipDoc(
         {},
         {
            extracted: {
               currency: 'PHP',
               period_start: '2026-11-01',
               period_end: '2026-12-15',
               payslip: { employer: 'Sample School', gross_pay: 30000, net_pay: 12000, total_deductions: 18000 },
               slips: [half('2026-11-01', '2026-11-30', 12000)]
            }
         }
      );
      expect(buildIncomePicture({ docs: [doc], scans: [] })?.payslip).toMatchObject({ net: 12000, periodDays: 30, period: '2026-11-30' });
   });
});

// A school's payslips (invented numbers) that print one date each, the second December payday paid with the first.
describe('payslips that print only a pay date', () => {
   const dated = (end: string, net: number, over: Record<string, unknown> = {}) => ({
      employer: 'Sample School',
      period_start: null,
      period_end: end,
      gross_pay: 20000,
      net_pay: net,
      total_deductions: 20000 - net,
      ...over
   });
   const bonus = dated('2026-12-15', 42000, {
      gross_pay: 50000,
      total_deductions: 8000,
      one_time_pay: [{ label: '13th Month Pay', amount: 30000 }]
   });
   const plain = dated('2026-12-31', 15000);
   const send = (...slips: Array<ReturnType<typeof dated>>) =>
      payslipDoc({}, { extracted: { currency: 'PHP', period_end: slips[0].period_end, payslip: slips[0], slips } });
   const bank = (...rows: Array<[string, number, string?]>) =>
      history(
         rows.map(([date, amount, description = 'PAYROLL']) => ({ date, amount, description })),
         {},
         ['2026-12-04', '2027-01-04']
      );
   const both = bank(['2026-12-15', 15000], ['2026-12-15', 42000]);
   const picture = (...docs: PictureDoc[]) => buildIncomePicture({ docs, scans: [] });

   it('two of them half a month apart are one month, without the 13th month', () => {
      expect(picture(send(plain, bonus))?.payslipsMonth).toMatchObject({ count: 2, net: 57000, oneTime: { php: 30000, normalNet: 27000 } });
   });
   it('one alone, two a month apart, or two employers are no month', () => {
      expect(picture(send(plain))?.payslipsMonth).toBeNull();
      expect(picture(send(plain, dated('2026-11-30', 15000)))?.payslipsMonth).toBeNull();
      expect(picture(send(plain, { ...bonus, employer: 'Other Trading' }))?.payslipsMonth).toBeNull();
   });
   it('finds each payslip on its own line, and says which one came early', () => {
      // The same history sent twice is still one line.
      expect(picture(send(plain, bonus), both, both)?.landed).toEqual([
         { net: 15000, period: '2026-12-31', date: '2026-12-15', early: true, named: true },
         { net: 42000, period: '2026-12-15', date: '2026-12-15', early: false, named: true }
      ]);
   });
   it('the payday before is never taken for an early one', () => {
      // The same pay every payday: one line on the 15th is the 15th's.
      const same = dated('2026-12-15', 15000);
      const once = bank(['2026-12-15', 15000]);
      expect(picture(send(plain, same), once)?.landed).toEqual([
         { net: 15000, period: '2026-12-15', date: '2026-12-15', early: false, named: true }
      ]);
      expect(picture(send(plain), once)?.landed).toEqual([]);
   });
   it('other amounts, money out and another currency are no match', () => {
      expect(picture(send(plain), bank(['2026-12-31', 14800], ['2026-12-31', -15000]))?.landed).toEqual([]);
   });
   it('the box says where the pay arrived and what was left out', () => {
      const income = picture(send(plain, bonus), both);
      const h = buildHouseholdBudget({ user: { pay_answers: null }, income, goes: null });
      expect(h).toMatchObject({
         payMonth: 27000,
         payFrom: 'payslip',
         paySource: 'from 2 payslips of one month',
         paySeen: 'Seen arriving: ₱42,000 and ₱15,000 on 15 Dec. ₱30,000 of the pay was a 13th month or bonus, left out here'
      });
      expect(paySeenOf(picture(send(plain, bonus), bank(['2026-12-15', 42000])))).toMatch(/^Seen arriving \(1 of 2\): ₱42,000 on 15 Dec/);
      expect(paySeenOf(picture(send(plain, bonus)))).toBeNull();
      // The server also reads histories the page does not hold; money under their own name is not pay arriving.
      const landing = { status: 'landed', payslip_net: 15000, landed_on: '2026-12-29' };
      expect(paySeenOf(picture(send(plain, bonus)), landing)).toMatch(/^Seen arriving \(1 of 2\): ₱15,000 on 29 Dec/);
      expect(paySeenOf(picture(send(plain, bonus)), { ...landing, payslip_net: 9999 })).toBeNull();
      expect(paySeenOf(income, { ...landing, from_self: true })).toBeNull();
   });
});

describe('every payslip of a send has its own deductions', () => {
   const one = (end: string, net: number, deductions: Array<[string, number]>) => ({
      employer: 'Sample School',
      gross_pay: 20000,
      net_pay: net,
      total_deductions: 20000 - net,
      period_start: null,
      period_end: end,
      deductions: deductions.map(([label, amount]) => ({ label, amount, kind: 'other' }))
   });
   const newest = one('2026-12-31', 18000, [
      ['SSS', 1500],
      ['Bank Loan', 500]
   ]);
   const older = one('2026-12-15', 15000, [
      ['Withholding Tax', 3000],
      ['Bank Loan', 2000]
   ]);
   const doc = payslipDoc(
      {},
      {
         extracted: {
            currency: 'PHP',
            period_end: '2026-12-31',
            payslip: { ...newest, deductions: undefined },
            slips: [newest, older].map(({ deductions: _d, ...s }) => s)
         }
      }
   );

   it('the month has the lines of both, the same loan added up', () => {
      const month = buildIncomePicture({ docs: [doc], scans: [scan({ payslip: newest, payslips: [newest, older] })] })?.payslipsMonth;
      expect(month).toMatchObject({ count: 2, net: 33000, detail: 'lines' });
      expect(month?.bar.find((b) => b.key === 'loans')).toMatchObject({ php: 2500, lines: [{ label: 'Bank Loan', php: 2500 }] });
      expect(month?.bar.find((b) => b.key === 'government')?.php).toBe(4500);
      expect(month?.bar.find((b) => b.key === 'unexplained')).toBeUndefined();
   });
   it('an older read with the lines of the newest only is still a total for the other', () => {
      const month = buildIncomePicture({ docs: [doc], scans: [scan({ payslip: newest })] })?.payslipsMonth;
      expect(month).toMatchObject({ count: 2, net: 33000, detail: 'total', listed: { count: 1, totalOnly: 1 } });
   });
});
