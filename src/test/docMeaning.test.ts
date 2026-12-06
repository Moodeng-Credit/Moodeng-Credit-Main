import { describe, expect, it } from 'vitest';

import { CLAIM_IDS } from '@/lib/evidence/claims';
import {
   DOC_MEANING,
   INCOME_DEFINITIONS,
   type IncomeLevel,
   incomeProofLine,
   incomeStrength,
   pesos,
   sameCompany
} from '@/lib/evidence/docMeaning';

// What each paper proves (docMeaning.ts). Made-up people and employers only.
const READER_TYPES = [
   'payslip',
   'gcash_history',
   'maya_history',
   'bank_statement',
   'remittance',
   'business_permit',
   'gig_earnings',
   'seller_payout',
   'freelance_earnings',
   'sss_contributions',
   'other'
];

describe('DOC_MEANING', () => {
   it('has every reader doc type plus coe and bill, and only known claim ids', () => {
      expect(Object.keys(DOC_MEANING).sort()).toEqual([...READER_TYPES, 'coe', 'bill'].sort());
      for (const m of Object.values(DOC_MEANING)) {
         for (const c of m.claims) expect(CLAIM_IDS as readonly string[]).toContain(c);
      }
   });

   it('gives each paper its role', () => {
      const role = (t: keyof typeof DOC_MEANING) => DOC_MEANING[t].role;
      expect(['payslip', 'coe', 'gig_earnings', 'seller_payout', 'freelance_earnings'].map((t) => role(t as never))).toEqual(
         Array(5).fill('says')
      );
      expect(['gcash_history', 'maya_history', 'bank_statement', 'remittance'].map((t) => role(t as never))).toEqual(
         Array(4).fill('lands')
      );
      expect(['sss_contributions', 'business_permit', 'bill'].map((t) => role(t as never))).toEqual(Array(3).fill('record'));
      expect(role('other')).toBe('none');
      expect(DOC_MEANING.payslip.not_shown).toContain('that the money arrived');
      expect(DOC_MEANING.remittance.not_shown.join(' ')).toContain('support, not pay');
   });
});

describe('incomeStrength', () => {
   it('none: no paper that says or lands (records and other papers do not count)', () => {
      expect(incomeStrength([]).level).toBe('none');
      const s = incomeStrength([
         { type: 'bill' },
         { type: 'sss_contributions' },
         { type: 'business_permit' },
         { type: 'other' },
         { type: 'selfie' }
      ]);
      expect(s).toMatchObject({ level: 'none', says: [], lands: [] });
   });

   it('says_only: a payslip alone (Andrea Lim, made up)', () => {
      const s = incomeStrength([{ type: 'payslip', monthly_php: 18_000, employer: 'Northwind Bakery' }]);
      expect(s).toEqual({ level: 'says_only', says: ['payslip'], lands: [], gap: 'Payslip only: not yet seen landing in an account.' });
      expect(incomeProofLine(s)).toBe('Income: payslip only. Not yet seen landing in an account.');
      const two = incomeStrength([{ type: 'payslip' }, { type: 'coe' }, { type: 'payslip' }]);
      expect(two.says).toEqual(['payslip', 'coe']);
      expect(two.gap).toBe('Payslip and certificate of employment only: not yet seen landing in an account.');
   });

   it('lands_only: a GCash history alone; a remittance alone is family support, not pay', () => {
      const g = incomeStrength([{ type: 'gcash_history', monthly_php: 9_500 }]);
      expect(g).toEqual({ level: 'lands_only', says: [], lands: ['gcash_history'], gap: 'Money lands, but no paper says what it is for.' });
      expect(incomeProofLine(g)).toBe('Income: GCash history only. Money lands, but no paper says what it is for.');
      const r = incomeStrength([{ type: 'remittance', monthly_php: 5_000 }]);
      expect(r.level).toBe('lands_only');
      expect(r.gap).toContain('family support, not pay');
      expect(incomeProofLine(r)).toBe('Income: remittance only. Family support, not pay.');
   });

   it('says_and_lands: the amounts differ by more than 25% (Carlo Reyes, made up)', () => {
      const s = incomeStrength([
         { type: 'payslip', monthly_php: 18_000 },
         { type: 'gcash_history', monthly_php: 9_500 }
      ]);
      expect(s).toEqual({
         level: 'says_and_lands',
         says: ['payslip'],
         lands: ['gcash_history'],
         gap: 'Payslip says ₱18,000, the account shows ₱9,500 landing.'
      });
      expect(incomeProofLine(s)).toBe('Income: payslip and GCash history. Payslip says ₱18,000, the account shows ₱9,500 landing.');
   });

   it('says_and_lands: amounts that cannot be compared (missing or zero)', () => {
      for (const [a, b] of [
         [null, 9_000],
         [18_000, 0],
         [undefined, undefined]
      ]) {
         const s = incomeStrength([
            { type: 'payslip', monthly_php: a },
            { type: 'bank_statement', monthly_php: b }
         ]);
         expect(s.level).toBe('says_and_lands');
         expect(s.gap).toBe("Payslip and bank statement in, but the amounts can't be compared yet.");
      }
   });

   it('says_and_lands, never agrees: a payslip and a remittance of the same amount (support is not pay)', () => {
      const s = incomeStrength([
         { type: 'payslip', monthly_php: 15_000 },
         { type: 'remittance', monthly_php: 15_000 }
      ]);
      expect(s.level).toBe('says_and_lands');
      expect(s.gap).toBe('Payslip says ₱15,000, but only family support is seen landing, not the pay.');
   });

   it('agrees: within 25% of the said pay, exactly 25% included (Dina Cruz, made up)', () => {
      const s = incomeStrength([
         { type: 'payslip', monthly_php: 20_000, employer: 'Harbor Logistics Inc.' },
         { type: 'gcash_history', monthly_php: 15_000, sender: 'HARBOR LOGISTICS' }
      ]);
      expect(s).toEqual({ level: 'agrees', says: ['payslip'], lands: ['gcash_history'], gap: null });
      expect(incomeProofLine(s)).toBe('Income: payslip and GCash history agree.');
      const over = incomeStrength([
         { type: 'payslip', monthly_php: 20_000 },
         { type: 'gcash_history', monthly_php: 14_999 }
      ]);
      expect(over.level).toBe('says_and_lands');
      const above = incomeStrength([
         { type: 'gig_earnings', monthly_php: 10_000 },
         { type: 'maya_history', monthly_php: 12_500 }
      ]);
      expect(above.level).toBe('agrees');
   });

   it('agrees: several papers of one kind compare their highest amounts; a remittance is left out of the comparison', () => {
      const s = incomeStrength([
         { type: 'payslip', monthly_php: 9_000 },
         { type: 'payslip', monthly_php: 18_000 },
         { type: 'gcash_history', monthly_php: 4_000 },
         { type: 'bank_statement', monthly_php: 17_000 },
         { type: 'remittance', monthly_php: 60_000 }
      ]);
      expect(s.level).toBe('agrees');
      expect(s.lands).toEqual(['gcash_history', 'bank_statement', 'remittance']);
   });

   it('agrees, but a sender that does not fit the employer is named (the level does not change)', () => {
      const s = incomeStrength([
         { type: 'payslip', monthly_php: 18_000, employer: 'Harbor Logistics Inc.' },
         { type: 'gcash_history', monthly_php: 18_000, sender: 'Elena Torres' }
      ]);
      expect(s.level).toBe('agrees');
      expect(s.gap).toBe('Amounts agree, but the money comes from Elena Torres, not the employer Harbor Logistics Inc.');
   });

   it('never says "no income proof" when any says or lands paper exists', () => {
      const sets = [
         [{ type: 'payslip' }],
         [{ type: 'gcash_history' }],
         [{ type: 'remittance' }],
         [
            { type: 'payslip', monthly_php: 18_000 },
            { type: 'gcash_history', monthly_php: 9_500 }
         ],
         [{ type: 'payslip' }, { type: 'remittance' }],
         [
            { type: 'payslip', monthly_php: 18_000 },
            { type: 'gcash_history', monthly_php: 18_000 }
         ],
         []
      ];
      const levels = new Set<IncomeLevel>();
      for (const docs of sets) {
         const s = incomeStrength(docs);
         levels.add(s.level);
         expect(incomeProofLine(s).toLowerCase()).not.toContain('no income proof');
         expect((s.gap ?? '').toLowerCase()).not.toContain('no income proof');
      }
      expect([...levels].sort()).toEqual(['agrees', 'lands_only', 'none', 'says_and_lands', 'says_only']);
   });
});

describe('helpers', () => {
   it('pesos with commas', () => {
      expect(pesos(18000)).toBe('₱18,000');
      expect(pesos(1234567.4)).toBe('₱1,234,567');
      expect(pesos(950)).toBe('₱950');
   });

   it('sameCompany: loose match without Inc/Corp and punctuation', () => {
      expect(sameCompany('Harbor Logistics Inc.', 'HARBOR LOGISTICS')).toBe(true);
      expect(sameCompany('Harbor Logistics Corp', 'Elena Torres')).toBe(false);
   });

   it('INCOME_DEFINITIONS is the shared text', () => {
      expect(INCOME_DEFINITIONS.startsWith('DEFINITIONS (use these words the same way every time)\n- Stated income:')).toBe(true);
      expect(INCOME_DEFINITIONS.split('\n')).toHaveLength(9);
   });
});
