import { describe, expect, it } from 'vitest';

import { docMonthlyPhp, incomeLadderLine, tier1RequestNote } from '../../supabase/functions/_shared/incomeLadder.ts';

describe('proof of income → monthly amount for the credit ladder', () => {
   it('scales a half-month payslip to a month', () => {
      expect(docMonthlyPhp({ currency: 'PHP', doc_type: 'payslip', net_pay: 9000, months_covered: 0.5 })).toBe(18000);
   });
   it('never scales up a payslip shorter than ~12 days', () => {
      expect(docMonthlyPhp({ currency: 'PHP', doc_type: 'payslip', net_pay: 20510.38, months_covered: 0.3 })).toBe(20510);
      expect(docMonthlyPhp({ currency: 'PHP', doc_type: 'payslip', net_pay: 5000, months_covered: 0.25 })).toBe(5000);
      expect(docMonthlyPhp({ currency: 'PHP', doc_type: 'payslip', net_pay: 9000, months_covered: 0.46 })).toBe(19565);
   });
   it('a payslip with no usable period counts as one month', () => {
      expect(docMonthlyPhp({ currency: 'PHP', doc_type: 'payslip', net_pay: 25125, months_covered: 1 })).toBe(25125);
      expect(docMonthlyPhp({ currency: 'PHP', doc_type: 'payslip', net_pay: 25125, months_covered: 0 })).toBe(25125);
   });
   it('a bank statement uses money coming in, not a stray net-pay figure', () => {
      expect(docMonthlyPhp({ currency: 'PHP', doc_type: 'bank_statement', net_pay: 3014, monthly_in: 8229 })).toBe(8229);
   });
   it('no net pay: the regular deposit, else money in per month', () => {
      expect(docMonthlyPhp({ currency: 'PHP', regular_deposits: [{ amount: 18848 }], monthly_in: 43149 })).toBe(18848);
      expect(docMonthlyPhp({ currency: 'PHP', regular_deposits: [], monthly_in: 8229.02 })).toBe(8229);
   });
   it('a regular deposit counts only when it looks like pay (metrics.pay, 2026-12-01)', () => {
      // No deposit looks like pay: money in, not the small repeated transfer.
      expect(docMonthlyPhp({ currency: 'PHP', regular_deposits: [{ amount: 1000 }], pay: null, monthly_in: 40552 })).toBe(40552);
      // A twice-monthly salary: per month.
      expect(docMonthlyPhp({ currency: 'PHP', regular_deposits: [{ amount: 9000 }], pay: { monthly: 18000 }, monthly_in: 20800 })).toBe(18000);
      // Read before `pay` existed: the old rule.
      expect(docMonthlyPhp({ currency: 'PHP', regular_deposits: [{ amount: 1000 }], monthly_in: 40552 })).toBe(1000);
   });
   it('not pesos or nothing readable: no amount', () => {
      expect(docMonthlyPhp({ currency: 'IDR', doc_type: 'payslip', net_pay: 2_500_000 })).toBeNull();
      expect(docMonthlyPhp({ currency: 'PHP' })).toBeNull();
   });
});

describe('team card line: said vs shows → ladder', () => {
   it('more than they said', () => {
      expect(incomeLadderLine('under_200', 18400)).toBe(
         '🪜 Said: under ₱12k · Shows: about ₱18,400/month → if approved: Tier 3 · CORE: starts $15, cap $35, at most +$5 in 30 days · ⚠️ more than they said'
      );
   });
   it('less than they said', () => {
      expect(incomeLadderLine('700_plus', 3000)).toBe(
         '🪜 Said: ₱41k+ · Shows: about ₱3,000/month → if approved: Tier 1 · NO LOAN: no loans (an existing borrower keeps their limit, no growth) · ⚠️ less than they said'
      );
   });
   it('matches', () => {
      expect(incomeLadderLine('400_700', 30000)).toBe(
         '🪜 Said: ₱23k–41k · Shows: about ₱30,000/month → if approved: Tier 5 · PRIME (income): starts $15, cap $80, at most +$10 in 30 days'
      );
   });
   it('nothing readable', () => {
      expect(incomeLadderLine(null, null)).toBe('🪜 Said: nothing · Shows: no monthly amount → their ladder stays on what they said');
   });
   it("every tier, in the team's words, straight from the tier table (upper edges inclusive)", () => {
      const line = (php: number) => incomeLadderLine(null, php).split('→ if approved: ')[1];
      expect([9_999, 10_000, 14_000, 14_001, 20_000, 20_001, 25_000, 25_001].map(line)).toEqual([
         'Tier 1 · NO LOAN: no loans (an existing borrower keeps their limit, no growth)',
         'Tier 2 · STARTER: starts $10, cap $25, at most +$3 in 30 days',
         'Tier 2 · STARTER: starts $10, cap $25, at most +$3 in 30 days',
         'Tier 3 · CORE: starts $15, cap $35, at most +$5 in 30 days',
         'Tier 3 · CORE: starts $15, cap $35, at most +$5 in 30 days',
         'Tier 4 · GROWTH: starts $15, cap $60, at most +$10 in 30 days',
         'Tier 4 · GROWTH: starts $15, cap $60, at most +$10 in 30 days',
         'Tier 5 · PRIME (income): starts $15, cap $80, at most +$10 in 30 days'
      ]);
   });
   it('the peso answers are named and compared like the old ones', () => {
      expect(incomeLadderLine('under_10k', 16_000)).toBe(
         '🪜 Said: under ₱10k · Shows: about ₱16,000/month → if approved: Tier 3 · CORE: starts $15, cap $35, at most +$5 in 30 days · ⚠️ more than they said'
      );
      expect(incomeLadderLine('20_25k', 12_000)).toBe(
         '🪜 Said: ₱20k–25k · Shows: about ₱12,000/month → if approved: Tier 2 · STARTER: starts $10, cap $25, at most +$3 in 30 days · ⚠️ less than they said'
      );
      expect(incomeLadderLine('10_15k', 12_000)).toBe(
         '🪜 Said: ₱10k–15k · Shows: about ₱12,000/month → if approved: Tier 2 · STARTER: starts $10, cap $25, at most +$3 in 30 days'
      );
      expect(incomeLadderLine('10_14k', 14_000)).toBe(
         '🪜 Said: ₱10k–14k · Shows: about ₱14,000/month → if approved: Tier 2 · STARTER: starts $10, cap $25, at most +$3 in 30 days'
      );
      expect(incomeLadderLine('14_20k', 20_001)).toBe(
         '🪜 Said: ₱14k–20k · Shows: about ₱20,001/month → if approved: Tier 4 · GROWTH: starts $15, cap $60, at most +$10 in 30 days · ⚠️ more than they said'
      );
      expect(incomeLadderLine('25k_plus', 40_000)).toBe(
         '🪜 Said: ₱25k+ · Shows: about ₱40,000/month → if approved: Tier 5 · PRIME (income): starts $15, cap $80, at most +$10 in 30 days'
      );
   });
});

describe('the team note on the loan request of a tier 1 borrower', () => {
   it('tier 1: the harsh check is asked for, the request is not blocked, the borrower is not told', () => {
      const note = tier1RequestNote({ group: 'g1' });
      expect(note).toContain('TIER 1');
      expect(note).toContain('income proof, one bill and e-wallet history');
      expect(note).toContain('NOT blocked');
      expect(note.endsWith('\n\n')).toBe(true);
   });
   it('a pass on file is said in one line; everyone else gets nothing', () => {
      expect(tier1RequestNote({ group: 'g2', tier1_pass: true })).toBe('🧪 Tier 1 pass on file: a person confirmed them; treated as tier 2.\n\n');
      for (const info of [{ group: 'g2' }, { group: 'g5' }, { group: null }, null, undefined, {}]) expect(tier1RequestNote(info)).toBe('');
   });
});
