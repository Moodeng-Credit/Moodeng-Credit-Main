import { describe, expect, it } from 'vitest';

import { type LandedDoc, payrollLines, withPayrollLanding, withPayslipLanding, withProfileBand } from '@/app/admin/user/proofOfIncome/landedPay';
import { landedPays, misreadLine, missingAsks, type ProofDoc, readRightIn, steps, strengthPill, withoutMisread, worryFlags } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import { incomeParts, type IncomeView } from '@/lib/evidence/teamView';

// Invented names and figures only.
const AT = '2026-12-01T00:00:00Z';
const base = (said: number | null = 18_500, landed: number | null = null): IncomeView =>
   incomeParts({
      incomeDocs: [
         { doc_type: 'bank_statement', monthly_php: landed, readable: true, holder_match: null, created_at: AT },
         { doc_type: 'coe', label: 'salary notice', monthly_php: said, readable: true, holder_match: null, created_at: AT }
      ]
   });
const history = (lines: Array<[string | null, number, string]>, over: Partial<LandedDoc> & { currency?: string } = {}): LandedDoc => ({
   doc_type: 'bank_statement',
   verdict: 'needs_review',
   extracted: {
      currency: over.currency ?? 'PHP',
      transactions: lines.map(([date, amount, description]) => ({ date, amount, description }))
   },
   ...('verdict' in over ? { verdict: over.verdict } : {})
});
const step4 = (v: IncomeView) => steps(v).find((s) => s.key === 'adds_up');

describe('withPayrollLanding', () => {
   it('one payroll line on a short history agrees with the notice', () => {
      const v = withPayrollLanding(withProfileBand(base(), '200_400'), [history([['2026-11-19', 18_500, 'TEST PAYROLL CM']])]);
      expect(step4(v)).toMatchObject({
         status: 'done',
         text: 'Salary notice says ₱18,500 a month, ₱18,500 landed on 19 Nov (TEST PAYROLL CM)'
      });
      expect(strengthPill(v).word).toBe('Proven');
      expect(missingAsks(v.parts, v.strength)).toEqual([]);
   });
   it('two paydays in a month are added up', () => {
      const v = withPayrollLanding(base(), [
         history([
            ['2026-11-15', 9_000, 'PAYROLL'],
            ['2026-11-30', 9_200, 'PAYROLL']
         ])
      ]);
      expect(step4(v)?.status).toBe('done');
      expect(step4(v)?.text).toContain('₱18,200 landed on 15 Nov and 30 Nov');
   });
   it('a half-month payday waits; it is not a mismatch', () => {
      const v = withPayrollLanding(base(), [history([['2026-11-15', 9_250, 'PAYROLL']])]);
      expect(step4(v)?.status).toBe('todo');
      expect(step4(v)?.text).toContain('one half-month payday');
   });
   it('a clearly different amount is off', () => {
      const v = withPayrollLanding(base(), [history([['2026-11-15', 4_000, 'PAYROLL']])]);
      expect(step4(v)?.status).toBe('off');
      expect(strengthPill(v).note).toBe('paper and money landing do not agree yet');
   });
   it('the same line in two sends counts once', () => {
      const h = history([['2026-11-15', 9_250, 'PAYROLL']]);
      expect(payrollLines([h, h])).toHaveLength(1);
      expect(step4(withPayrollLanding(base(), [h, h]))?.status).toBe('todo');
   });
   it('not from a salary loan, an unnamed deposit, another currency or a resend', () => {
      const v = base();
      for (const d of [
         history([['2026-11-15', 18_500, 'SALARY LOAN RELEASE']]),
         history([['2026-11-15', 18_500, 'Received from J. Example']]),
         history([['2026-11-15', 18_500, 'PAYROLL']], { currency: 'IDR' }),
         history([['2026-11-15', 18_500, 'PAYROLL']], { verdict: 'resend' })
      ])
         expect(withPayrollLanding(v, [d])).toBe(v);
   });
   it('leaves a view that already compared, or has no pay figure, alone', () => {
      const d = [history([['2026-11-19', 18_500, 'PAYROLL']])];
      for (const v of [base(18_500, 6_000), base(18_500, 18_000), base(null)]) expect(withPayrollLanding(v, d)).toBe(v);
   });
});

describe('wording and the said step', () => {
   it('the notice is named, and "not compared" is not "do not agree"', () => {
      const v = base();
      expect(v.strength.gap).toBe("Salary notice and bank statement in, but the amounts can't be compared yet.");
      expect(strengthPill(v).note).toBe('paper and money landing not compared yet');
   });
   it('a profile band counts as said; nothing picked does not, and is never Proven', () => {
      expect(withProfileBand(base(), '200_400').parts[0]).toMatchObject({ ok: true, text: '₱12k–23k a month, picked on their profile' });
      expect(withProfileBand(base(), null).parts[0].ok).toBe(false);
      const v = withPayrollLanding(base(), [history([['2026-11-19', 18_500, 'PAYROLL']])]);
      expect(strengthPill(v)).toMatchObject({
         word: 'Nearly',
         note: 'paper and money landing agree, but they have not said what they earn'
      });
   });
});

describe('withPayslipLanding', () => {
   const flag = (code: string, severity: 'red' | 'orange' | 'info', detail: string) => ({ code, severity, detail });
   const doc = (id: string, over: Record<string, unknown> = {}) =>
      ({ id, created_at: AT, status: 'done', doc_type: 'bank_statement', verdict: 'needs_review', score: 50, files: [], flags: [], ...over }) as unknown as ProofDoc;
   const LANDED = flag('salary_landed', 'info', 'Payslip net pay 18500.5 landed on 2026-12-10 in ABC (Sample Bank) ✅');
   const slip = (id: string, net: number, flags: unknown[] = [], over: Record<string, unknown> = {}) => {
      const { gross = 22_000, from = '2026-11-16', to = '2026-11-30', ...rest } = over as { gross?: number; from?: string; to?: string };
      return doc(id, {
         doc_type: 'payslip',
         flags,
         extracted: { currency: 'PHP', period_start: from, period_end: to, payslip: { gross_pay: gross, total_deductions: 3_500, net_pay: net } },
         ...rest
      });
   };
   const BAD = flag('payslip_math', 'red', 'The sum is off');

   it('pay found landing settles step 4', () => {
      const v = withPayslipLanding(base(40_000, 18_500), [doc('a', { flags: [LANDED] }), slip('r', 18_500.5)]);
      expect(step4(v)).toMatchObject({ status: 'done', text: 'The take-home pay on the payslip landed in ABC: ₱18,501 on 10 Dec' });
      expect(missingAsks(v.parts, v.strength).join()).not.toContain('40,000');
   });
   it('a payslip that does not add up keeps step 4 open, unless it was read right in another send', () => {
      const v = base(40_000, 18_500);
      const wrong = slip('w', 185_000, [BAD]);
      const bank = doc('a', { flags: [LANDED] });
      expect(withPayslipLanding(v, [bank, wrong])).toBe(v);
      expect(step4(withPayslipLanding(v, [bank, wrong, slip('r', 18_500.5)]))?.status).toBe('done');
   });
   it('only the newest clean payslip settles it, and only when nothing else disagrees', () => {
      const v = base(40_000, 18_500);
      const bank = doc('a', { flags: [LANDED] });
      const ok = slip('r', 18_500.5);
      const newer = { from: '2026-12-01', to: '2026-12-15' };
      const notFound = flag('salary_not_landed', 'orange', "Payslip net pay 40000 (period ending 2026-12-15) doesn't show up in ABC around payday");
      for (const docs of [
         [bank], // no payslip to look at
         [bank, ok, slip('n', 40_000, [], newer)], // an old pay landed, the newest did not
         [bank, ok, slip('n', 40_000, [notFound], newer)],
         [doc('a', { flags: [LANDED, notFound] }), ok],
         [bank, slip('r', 18_500.5, [flag('name_mismatch', 'red', 'Another name')])],
         [bank, slip('r', 18_500.5, [], { decision: 'declined' })]
      ])
         expect(withPayslipLanding(v, docs)).toBe(v);
      // The same fixed pay landed in another period: this payday was not seen.
      expect(withPayslipLanding(v, [doc('a', { flags: [flag('salary_landed', 'info', 'Payslip net pay 18500.5 landed on 2026-11-15 in ABC ✅')] }), ok])).toBe(v);
      // The amounts agree but the money comes from somebody else: that warning stays.
      const other = { ...v, strength: { ...v.strength, level: 'agrees' as const, gap: 'Amounts agree, but the money comes from ROSA LIM' } };
      expect(withPayslipLanding(other, [bank, ok])).toBe(other);
      // Another paper says far more than this payslip comes to in a month.
      const more = base(90_000, 18_500);
      expect(withPayslipLanding(more, [bank, ok])).toBe(more);
   });
   it('another currency is named', () => {
      const bank = doc('a', { flags: [flag('salary_landed', 'info', 'Payslip net pay 4850000 landed on 2026-12-01 in ABC ✅')] });
      const idr = doc('i', { doc_type: 'payslip', extracted: { currency: 'IDR', period_start: '2026-11-01', period_end: '2026-11-30', payslip: { net_pay: 4_850_000 } } });
      const view = base(null, 18_500);
      const asBoth = { ...view, strength: { ...view.strength, level: 'says_and_lands' as const } };
      expect(step4(withPayslipLanding(asBoth, [bank, idr]))?.text).toContain('IDR 4,850,000');
   });
   it('read right elsewhere needs the same payslip: period, gross and deductions', () => {
      const wrong = slip('w', 185_000, [BAD]);
      expect(readRightIn(wrong, [wrong, slip('r', 18_500)])?.id).toBe('r');
      expect(readRightIn(slip('w', 185_000, [BAD], { from: '2026-10-01' }), [slip('r', 18_500)])?.id).toBe('r');
      expect(readRightIn(wrong, [wrong, slip('r', 18_400, [BAD])])).toBeNull();
      // Fixed pay: the payslip of another payday has the same numbers and proves nothing.
      expect(readRightIn(wrong, [wrong, slip('r', 18_500, [], { from: '2026-11-01', to: '2026-11-15' })])).toBeNull();
      expect(readRightIn(slip('r', 18_500), [wrong])).toBeNull();
      expect(misreadLine(wrong, slip('r', 18_500))).toContain('If this photo really shows ₱185,000, it was changed.');
   });
   it('only the notes about the wrong sum go; signs of a changed paper stay', () => {
      const wrong = slip('w', 185_000.5, [BAD]);
      const sum = flag('visual_anomaly', 'orange', 'Net pay 185,000.50 does not reconcile with gross minus deductions');
      const font = flag('visual_anomaly', 'orange', 'Net pay 185,000.50 is in a different font');
      const covered = flag('visual_anomaly', 'orange', 'Amounts are covered');
      expect(withoutMisread(wrong, [BAD, sum, font, covered])).toEqual([font, covered]);
      const early = flag('payslip_sent_before_period_end', 'orange', 'The period ends 2026-11-17, after it was sent');
      expect(withoutMisread(slip('w', 17, [BAD]), [BAD, early])).toEqual([early]);
   });
   it('a sum that is off in another read stays the thing to look at', () => {
      const v = base(40_000, 18_500);
      const off = { ...v, parts: v.parts.map((p) => (p.key === 'adds_up' ? { ...p, text: 'Payslip: the sum is off' } : p)) };
      expect(withPayslipLanding(off, [doc('a', { flags: [LANDED] }), slip('r', 18_500.5)])).toBe(off);
   });
   it('nothing landed: the view is untouched', () => {
      const v = base(40_000, 18_500);
      expect(withPayslipLanding(v, [doc('a')])).toBe(v);
   });
   it('"no regular pay" is not shown next to pay that landed', () => {
      const no = flag('no_regular_income', 'orange', 'No deposit that looks like regular pay.');
      const story = flag('story_mismatch', 'orange', "Doesn't fit across their answers: Says full-time income, bank shows no regular pay");
      const other = flag('story_mismatch', 'orange', "Doesn't fit across their answers: Two different employers");
      const withPay = doc('a', { flags: [LANDED, no, story, other] });
      expect(worryFlags(withPay).map((f) => f.detail)).toEqual([other.detail]);
      const landed = landedPays([withPay]);
      const same = doc('b', { flags: [no], extracted: { transactions: [{ date: '2026-12-10', amount: 18_500.5, description: 'CREDIT' }] } });
      expect(worryFlags(same, landed)).toEqual([]);
      expect(worryFlags(doc('c', { flags: [no] }), landed)).toHaveLength(1);
      // One line with several points keeps the others.
      const three = flag('story_mismatch', 'orange', "Doesn't fit across their answers: Works at A, payslip is from B · Says full-time, bank shows no regular pay · Account in another name");
      expect(worryFlags(doc('a', { flags: [LANDED, three] })).map((f) => f.detail)).toEqual([
         "Doesn't fit across their answers: Works at A, payslip is from B · Account in another name"
      ]);
      // Three months of history and one matching deposit is still no regular pay.
      expect(worryFlags(doc('a', { flags: [LANDED, no], extracted: { period_start: '2026-09-01', period_end: '2026-12-10' } }))).toHaveLength(1);
      // Pay from a payslip in another person's name is not their pay.
      expect(landedPays([withPay, slip('x', 18_500.5, [flag('name_mismatch', 'red', 'Another name')])])).toEqual([]);
   });
});
