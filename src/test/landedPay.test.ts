import { describe, expect, it } from 'vitest';

import { type LandedDoc, payrollLines, withPayrollLanding, withProfileBand } from '@/app/admin/user/proofOfIncome/landedPay';
import { missingAsks, steps, strengthPill } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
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
