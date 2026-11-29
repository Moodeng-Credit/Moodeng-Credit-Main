import { describe, expect, it } from 'vitest';

import { isCeilingKnown, parseLimitCeiling } from '@/hooks/useLimitCeiling';

import { INCOME_LADDER_FROM, LADDER5_FROM } from '@/config/creditTiers';
import { getTimingRule, timingNeedsLoans } from '@/views/support/creditLevelsTiming';

const HOUR = 3_600_000;
const TRACK_B = '2026-11-20T00:00:00+08:00';
const after = new Date(INCOME_LADDER_FROM + HOUR).toISOString();
const before = new Date(INCOME_LADDER_FROM - 2 * 24 * HOUR).toISOString();
// A borrower the server says was on the first spin ladder (prior 'spin'), looked at during that ladder.
const SPIN_LADDER = { mode: 'step', prior: 'spin', budget: null, budgetLeft: null } as const;
const STEPS = { mode: 'step', prior: 'step', budget: null, budgetLeft: null } as const;
const BUDGET = { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5 } as const;
const DURING = INCOME_LADDER_FROM + 3 * 24 * HOUR;
const lowIncome = { signedIn: true, ceilingKnown: true, ladder: SPIN_LADDER, now: DURING } as const;
void TRACK_B;
const open = (fundedAt: string | null) => ({ loanStatus: 'Lent', repaymentStatus: 'Pending', refundedAt: null, fundedAt });

describe('help page: "pay any time" only when every open loan is pay-anytime (review 2026-11-29, fix 4)', () => {
   it('loans not known yet (loading or failed): neutral', () => {
      expect(getTimingRule({ ...lowIncome, loans: null })).toBe('neutral');
      expect(getTimingRule({ ...lowIncome })).toBe('neutral');
   });

   it('no loans, or only new ones out: any time', () => {
      expect(getTimingRule({ ...lowIncome, loans: [] })).toBe('anytime');
      expect(getTimingRule({ ...lowIncome, loans: [open(after)] })).toBe('anytime');
   });

   it('an open loan funded before the cutoff: neutral (paying it now would not grow the limit)', () => {
      expect(getTimingRule({ ...lowIncome, loans: [open(before)] })).toBe('neutral');
      expect(getTimingRule({ ...lowIncome, loans: [open(after), open(before)] })).toBe('neutral');
   });

   it('an open loan with no or a broken funding date: neutral', () => {
      expect(getTimingRule({ ...lowIncome, loans: [open(null)] })).toBe('neutral');
      expect(getTimingRule({ ...lowIncome, loans: [open('nope')] })).toBe('neutral');
   });

   it('old loans that are paid back, refunded or not funded do not count', () => {
      expect(getTimingRule({ ...lowIncome, loans: [{ ...open(before), repaymentStatus: 'Paid' }] })).toBe('anytime');
      expect(getTimingRule({ ...lowIncome, loans: [{ ...open(before), refundedAt: before }] })).toBe('anytime');
      expect(getTimingRule({ ...lowIncome, loans: [{ ...open(before), loanStatus: 'Pending' }] })).toBe('anytime');
   });

   it('a microsecond funding time after the cutoff still counts as new', () => {
      expect(getTimingRule({ ...lowIncome, loans: [open(after.replace('Z', '456+00:00'))] })).toBe('anytime');
   });

   it('not low income: the 2nd-half rule, whatever the loans', () => {
      expect(getTimingRule({ ...lowIncome, ladder: STEPS, loans: null })).toBe('second_half');
      expect(getTimingRule({ ...lowIncome, ladder: STEPS, loans: [open(before)] })).toBe('second_half');
      expect(getTimingRule({ ...lowIncome, ladder: null, loans: null })).toBe('second_half');
   });

   it('signed out or ceiling unknown: neutral', () => {
      expect(getTimingRule({ ...lowIncome, signedIn: false, loans: [] })).toBe('neutral');
      expect(getTimingRule({ ...lowIncome, ceilingKnown: false, loans: [] })).toBe('neutral');
   });
});

describe('the ceiling stays "known" once answered (review 2026-11-29, fix 5)', () => {
   const row = {
      ceiling: 35,
      source: 'sign_up',
      proofUntil: null,
      answered: true,
      mode: 'step',
      budget: null,
      budgetLeft: null,
      prior: 'step'
   } as const;
   it('never answered (loading, or the first read failed): not known', () => {
      expect(isCeilingKnown(true, undefined)).toBe(false);
   });
   it('answered "no ceiling" (null): known', () => {
      expect(isCeilingKnown(true, null)).toBe(true);
   });
   it('a cached answer after a failed background refetch (data kept): still known', () => {
      expect(isCeilingKnown(true, row)).toBe(true);
   });
   it('not enabled (previews): known', () => {
      expect(isCeilingKnown(false, undefined)).toBe(true);
   });
});

describe("help page after the switch to the five groups: still only the reader's own rule", () => {
   const AFTER = LADDER5_FROM + 10 * 24 * HOUR;
   const newLoan = new Date(LADDER5_FROM + HOUR).toISOString();
   const oldSpinLoan = new Date(INCOME_LADDER_FROM + HOUR).toISOString();
   const veryOldLoan = new Date(INCOME_LADDER_FROM - 2 * 24 * HOUR).toISOString();
   const budget = { signedIn: true, ceilingKnown: true, ladder: BUDGET, now: AFTER } as const;

   it('monthly budget, nothing out or only new loans: any time', () => {
      expect(getTimingRule({ ...budget, loans: [] })).toBe('anytime');
      expect(getTimingRule({ ...budget, loans: [open(newLoan)] })).toBe('anytime');
   });
   it('monthly budget with a first-spin-ladder loan still out: both pay any time, so "any time" holds', () => {
      expect(getTimingRule({ ...budget, loans: [open(oldSpinLoan)] })).toBe('anytime');
   });
   it('monthly budget with a loan from before any pay-anytime rule: neutral', () => {
      expect(getTimingRule({ ...budget, loans: [open(veryOldLoan)] })).toBe('neutral');
      expect(getTimingRule({ ...budget, loans: [open(newLoan), open(veryOldLoan)] })).toBe('neutral');
      expect(getTimingRule({ ...budget, loans: [open(null)] })).toBe('neutral');
   });
   it('monthly budget, loans not known yet: neutral', () => {
      expect(getTimingRule({ ...budget, loans: null })).toBe('neutral');
   });
   it('monthly budget whose old rule was the +$10 steps, with a loan from before the switch out: neutral (that loan is a 2nd-half loan)', () => {
      const ladder = { ...BUDGET, prior: 'step' } as const;
      expect(getTimingRule({ ...budget, ladder, loans: [open(oldSpinLoan)] })).toBe('neutral');
      expect(getTimingRule({ ...budget, ladder, loans: [] })).toBe('anytime');
   });
   it('+$10 steps now, but a first-spin-ladder loan is still out: neutral until it is paid; 2nd half after', () => {
      const ladder = { mode: 'step', prior: 'spin', budget: null, budgetLeft: null } as const;
      const steps = { signedIn: true, ceilingKnown: true, ladder, now: AFTER } as const;
      expect(timingNeedsLoans(ladder, AFTER)).toBe(true);
      expect(getTimingRule({ ...steps, loans: null })).toBe('neutral');
      expect(getTimingRule({ ...steps, loans: [open(oldSpinLoan)] })).toBe('neutral');
      expect(getTimingRule({ ...steps, loans: [open(newLoan)] })).toBe('second_half');
      expect(getTimingRule({ ...steps, loans: [] })).toBe('second_half');
   });
   it('+$10 steps, never on a spin: the 2nd half without reading loans', () => {
      expect(timingNeedsLoans(STEPS, AFTER)).toBe(false);
      expect(timingNeedsLoans(null, AFTER)).toBe(false);
      expect(getTimingRule({ signedIn: true, ceilingKnown: true, ladder: STEPS, now: AFTER })).toBe('second_half');
   });
});

describe("reading the server's answer (public.my_limit_ceiling)", () => {
   it('a monthly budget with what is left', () => {
      expect(
         parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 5, budget_left: 3, prior: 'spin', source: 'sign_up', answered: true })
      ).toEqual({
         ceiling: 35,
         source: 'sign_up',
         proofUntil: null,
         answered: true,
         mode: 'budget',
         budget: 5,
         budgetLeft: 3,
         prior: 'spin'
      });
   });
   it('+$10 steps: no budget fields', () => {
      expect(
         parseLimitCeiling({ ceiling: 60, mode: 'step', prior: 'step', source: 'income_proof', answered: true, proof_until: '2027-02-01' })
      ).toEqual({
         ceiling: 60,
         source: 'income_proof',
         proofUntil: '2027-02-01',
         answered: true,
         mode: 'step',
         budget: null,
         budgetLeft: null,
         prior: 'step'
      });
   });
   it('an answer from before the ladder migration (no mode): the plain rule, never a spin', () => {
      expect(parseLimitCeiling({ ceiling: 35, source: 'sign_up', answered: true })).toMatchObject({
         mode: 'step',
         prior: 'step',
         budget: null,
         budgetLeft: null
      });
   });
   it('a budget rule without its number, or with nonsense, is not shown as a budget', () => {
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget' })).toMatchObject({ mode: 'step', budget: null, budgetLeft: null });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 'x' })).toMatchObject({ mode: 'step' });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 5 })).toMatchObject({ mode: 'budget', budget: 5, budgetLeft: null });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 5, budget_left: 9 })).toMatchObject({ budgetLeft: 5 });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 5, budget_left: -2 })).toMatchObject({ budgetLeft: 0 });
   });
   it('nothing usable: no ceiling', () => {
      expect(parseLimitCeiling(null)).toBeNull();
      expect(parseLimitCeiling('x')).toBeNull();
      expect(parseLimitCeiling({ ceiling: 0 })).toBeNull();
      expect(parseLimitCeiling({ mode: 'budget', budget: 5 })).toBeNull();
   });
   it('the app is never handed (and never keeps) a peso figure or a group', () => {
      const parsed = parseLimitCeiling({
         ceiling: 35,
         mode: 'budget',
         budget: 5,
         budget_left: 5,
         monthly_php: 12000,
         group: 'g2',
         review_for: 'g5'
      });
      expect(Object.keys(parsed ?? {}).sort()).toEqual([
         'answered',
         'budget',
         'budgetLeft',
         'ceiling',
         'mode',
         'prior',
         'proofUntil',
         'source'
      ]);
   });
});
