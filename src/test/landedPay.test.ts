import { describe, expect, it } from 'vitest';

import { landedPays, misreadLine, type ProofDoc, readRightIn, withoutMisread, worryFlags } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';

// Invented names and figures only.
const AT = '2026-12-01T00:00:00Z';
describe('pay that landed, and a payslip read wrong', () => {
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
