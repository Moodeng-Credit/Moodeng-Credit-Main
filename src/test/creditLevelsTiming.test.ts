import { describe, expect, it } from 'vitest';

import { isCeilingKnown, type LimitCeiling, parseLimitCeiling } from '@/hooks/useLimitCeiling';

import { INCOME_LADDER_FROM, LADDER5_FROM } from '@/config/creditTiers';
import { getTimingRule, TIMING_COPY, timingNeedsLoans } from '@/views/support/creditLevelsTiming';

const HOUR = 3_600_000;
const TRACK_B = '2026-11-20T00:00:00+08:00';
const after = new Date(INCOME_LADDER_FROM + HOUR).toISOString();
const before = new Date(INCOME_LADDER_FROM - 2 * 24 * HOUR).toISOString();
// A borrower the server says was on the first spin ladder (prior 'spin'), looked at during that ladder.
const SPIN_LADDER = { mode: 'step', prior: 'spin', budget: null, budgetLeft: null } as const;
const STEPS = { mode: 'step', prior: 'step', budget: null, budgetLeft: null } as const;
// On the rule since the switch (and, before it, on the first spin ladder).
const BUDGET = { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5, step: 5, prizes: [1, 2], earlyDays: 7 } as const;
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
   const row: LimitCeiling = {
      ceiling: 35,
      source: 'sign_up',
      proofUntil: null,
      answered: true,
      mode: 'step',
      budget: null,
      budgetLeft: null,
      step: null,
      prizes: [],
      earlyDays: null,
      notches: null,
      notchesFor: null,
      prior: 'step',
      hasProof: false,
      incomeAsk: false
   };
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

// 2026-11-30: the rule that replaced "pay any time" grows the limit in a loan's 2nd half (an earlier repayment
// gets a spin at most, which the help page never promises). So after the switch the page says "2nd half" for
// it; "any time" is only left for a loan funded on the first spin ladder, before the switch.
describe("help page after the switch: still only the reader's own rule", () => {
   const AFTER = LADDER5_FROM + 10 * 24 * HOUR;
   const newLoan = new Date(LADDER5_FROM + HOUR).toISOString();
   const oldSpinLoan = new Date(INCOME_LADDER_FROM + HOUR).toISOString();
   const veryOldLoan = new Date(INCOME_LADDER_FROM - 2 * 24 * HOUR).toISOString();
   const budget = { signedIn: true, ceilingKnown: true, ladder: BUDGET, now: AFTER } as const;

   it('the rule since the switch, nothing out or only new loans: the 2nd half (never "any time")', () => {
      expect(getTimingRule({ ...budget, loans: [] })).toBe('second_half');
      expect(getTimingRule({ ...budget, loans: [open(newLoan)] })).toBe('second_half');
   });
   it('with a first-spin-ladder loan still out (it pays any time): neutral until it is paid', () => {
      expect(getTimingRule({ ...budget, loans: [open(oldSpinLoan)] })).toBe('neutral');
      expect(getTimingRule({ ...budget, loans: [open(newLoan), open(oldSpinLoan)] })).toBe('neutral');
      expect(getTimingRule({ ...budget, loans: [{ ...open(oldSpinLoan), repaymentStatus: 'Paid' }] })).toBe('second_half');
   });
   it('with a loan from before any pay-anytime rule: that one is a 2nd-half loan too, so the 2nd half holds', () => {
      expect(getTimingRule({ ...budget, loans: [open(veryOldLoan)] })).toBe('second_half');
      expect(getTimingRule({ ...budget, loans: [open(newLoan), open(veryOldLoan)] })).toBe('second_half');
      // No readable funding date: it cannot have been a pay-anytime loan for sure, and the reader's rule is the 2nd half.
      expect(getTimingRule({ ...budget, loans: [open(null)] })).toBe('second_half');
   });
   it('was on the first spin ladder, loans not known yet: neutral (one of them may still pay any time)', () => {
      expect(timingNeedsLoans(BUDGET, AFTER)).toBe(true);
      expect(getTimingRule({ ...budget, loans: null })).toBe('neutral');
   });
   it('never on the first spin ladder: the 2nd half without reading loans', () => {
      const ladder = { ...BUDGET, prior: 'step' } as const;
      expect(timingNeedsLoans(ladder, AFTER)).toBe(false);
      expect(getTimingRule({ ...budget, ladder, loans: null })).toBe('second_half');
      expect(getTimingRule({ ...budget, ladder, loans: [open(oldSpinLoan)] })).toBe('second_half');
      expect(getTimingRule({ ...budget, ladder, loans: [] })).toBe('second_half');
   });
   it('before the switch the same borrower is still on the first spin ladder: any time', () => {
      expect(getTimingRule({ ...budget, now: DURING, loans: [] })).toBe('anytime');
      expect(getTimingRule({ ...budget, now: DURING, loans: [open(after)] })).toBe('anytime');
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
   it('the words: "any time" never promises a monthly amount, and the 2nd-half words never promise a spin', () => {
      const text = (rule: keyof typeof TIMING_COPY) => {
         const copy = TIMING_COPY[rule];
         return [copy.tip, copy.faqAnswer, copy.quiz.q, copy.quiz.correctLine, copy.quiz.wrongLine, ...copy.quiz.options].join(' ');
      };
      expect(text('anytime')).not.toMatch(/each month|every month|\$\d|\+\d|spin/i);
      expect(text('second_half')).not.toMatch(/spin|\$\d|\+\d|tier/i);
   });
});

describe("reading the server's answer (public.my_limit_ceiling)", () => {
   // What the server sends a borrower on the rule since the switch (migration 20261129100000, section 4).
   const answer = {
      ceiling: 35,
      mode: 'budget',
      prior: 'spin',
      source: 'sign_up',
      answered: true,
      has_proof: true,
      income_ask: true,
      budget: 5,
      budget_left: 3,
      step: 5,
      prizes: [1, 2],
      early_days: 7,
      notches: 2,
      notches_for: 5
   };
   it('the rule since the switch: every key', () => {
      expect(parseLimitCeiling(answer)).toEqual({
         ceiling: 35,
         source: 'sign_up',
         proofUntil: null,
         answered: true,
         mode: 'budget',
         budget: 5,
         budgetLeft: 3,
         step: 5,
         prizes: [1, 2],
         earlyDays: 7,
         notches: 2,
         notchesFor: 5,
         prior: 'spin',
         hasProof: true,
         incomeAsk: true,
         sureNeedsRepay: false
      });
   });
   it('each own list as the server gives it: [1], [1, 2] or [3, 5]', () => {
      expect(parseLimitCeiling({ ...answer, budget: 3, step: 1, prizes: [1] })).toMatchObject({ budget: 3, step: 1, prizes: [1] });
      expect(parseLimitCeiling({ ...answer, budget: 10, step: 10, prizes: [3, 5] })).toMatchObject({
         budget: 10,
         step: 10,
         prizes: [3, 5]
      });
      // Text numbers (Postgres numerics), repeats, any order: the same list.
      expect(parseLimitCeiling({ ...answer, prizes: ['2', 1, 2, '1'] })?.prizes).toEqual([1, 2]);
   });
   it('everything else (+$10 steps, legacy, Indonesia, a limit that does not grow): no growth keys', () => {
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
         step: null,
         prizes: [],
         earlyDays: null,
         notches: null,
         notchesFor: null,
         prior: 'step',
         hasProof: false,
         incomeAsk: false,
         sureNeedsRepay: false
      });
      // Growth keys sent with the plain rule are not kept: nothing may turn it into a spin.
      expect(
         parseLimitCeiling({ ceiling: 60, mode: 'step', budget: 5, budget_left: 5, step: 5, prizes: [1, 2], notches: 4, notches_for: 5 })
      ).toMatchObject({
         mode: 'step',
         budget: null,
         budgetLeft: null,
         step: null,
         prizes: [],
         earlyDays: null,
         notches: null,
         notchesFor: null
      });
   });
   it('an answer from before the ladder migration (no mode): the plain rule, never a spin', () => {
      expect(parseLimitCeiling({ ceiling: 35, source: 'sign_up', answered: true })).toMatchObject({
         mode: 'step',
         prior: 'step',
         budget: null,
         budgetLeft: null,
         step: null,
         prizes: [],
         hasProof: false,
         incomeAsk: false
      });
   });
   it('the rule without its monthly number, or with nonsense, reads as the plain rule', () => {
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget' })).toMatchObject({
         mode: 'step',
         budget: null,
         budgetLeft: null,
         prizes: []
      });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 'x', step: 5, prizes: [1] })).toMatchObject({
         mode: 'step',
         step: null,
         prizes: []
      });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 0, step: 5 })).toMatchObject({ mode: 'step', step: null });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'spin', budget: 5 })).toMatchObject({ mode: 'step' });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'none' })).toMatchObject({ mode: 'step' });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 5 })).toMatchObject({ mode: 'budget', budget: 5, budgetLeft: null });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 5, budget_left: 9 })).toMatchObject({ budgetLeft: 5 });
      expect(parseLimitCeiling({ ceiling: 35, mode: 'budget', budget: 5, budget_left: -2 })).toMatchObject({ budgetLeft: 0 });
   });
   it('garbage in the new keys never becomes a promise: no step, no prizes, no bar', () => {
      const base = { ceiling: 35, mode: 'budget', budget: 5, budget_left: 5 };
      for (const step of [undefined, null, 'x', 0, -3, Number.NaN, true, '']) {
         expect(parseLimitCeiling({ ...base, step })?.step).toBeNull();
      }
      // A step is never read as more than the month allows.
      expect(parseLimitCeiling({ ...base, step: 50 })?.step).toBe(5);
      expect(parseLimitCeiling({ ...base, step: '2' })?.step).toBe(2);
      for (const prizes of [undefined, null, 'x', 3, {}, [], ['x', null, 0, -1, Number.NaN, true]]) {
         expect(parseLimitCeiling({ ...base, prizes })?.prizes).toEqual([]);
      }
      expect(parseLimitCeiling({ ...base, prizes: [1, 2, 3, 4, 5, 6] })?.prizes).toEqual([1, 2, 3, 4]);
      for (const [notches, notchesFor] of [
         [undefined, undefined],
         [2, undefined],
         [undefined, 5],
         ['x', 5],
         [2, 0],
         [-1, 5],
         [2, 'x']
      ]) {
         expect(parseLimitCeiling({ ...base, notches, notches_for: notchesFor })).toMatchObject({ notches: null, notchesFor: null });
      }
      expect(parseLimitCeiling({ ...base, notches: 9, notches_for: 5 })).toMatchObject({ notches: 5, notchesFor: 5 });
      expect(parseLimitCeiling({ ...base, notches: 0, notches_for: 5 })).toMatchObject({ notches: 0, notchesFor: 5 });
      // "sure_needs_repay": only strictly true, and only on the rule it belongs to.
      expect(parseLimitCeiling({ ...base, notches: 5, notches_for: 5, sure_needs_repay: true })?.sureNeedsRepay).toBe(true);
      for (const value of [undefined, null, false, 'true', 1]) {
         expect(parseLimitCeiling({ ...base, notches: 5, notches_for: 5, sure_needs_repay: value })?.sureNeedsRepay).toBe(false);
      }
      expect(parseLimitCeiling({ ceiling: 35, mode: 'step', sure_needs_repay: true })?.sureNeedsRepay).toBe(false);
   });
   it('the first days: never fewer than 7, whatever is sent; more is taken', () => {
      const base = { ceiling: 35, mode: 'budget', budget: 5 };
      expect(parseLimitCeiling(base)?.earlyDays).toBe(7);
      expect(parseLimitCeiling({ ...base, early_days: 3 })?.earlyDays).toBe(7);
      expect(parseLimitCeiling({ ...base, early_days: 'x' })?.earlyDays).toBe(7);
      expect(parseLimitCeiling({ ...base, early_days: 10 })?.earlyDays).toBe(10);
   });
   it('has_proof and income_ask are only true when the server says exactly true', () => {
      for (const value of [undefined, null, false, 'true', 1, 'on', {}]) {
         expect(parseLimitCeiling({ ceiling: 35, has_proof: value, income_ask: value })).toMatchObject({
            hasProof: false,
            incomeAsk: false
         });
      }
      expect(parseLimitCeiling({ ceiling: 35, has_proof: true, income_ask: true })).toMatchObject({ hasProof: true, incomeAsk: true });
      // An AI-read payslip shows as source 'sign_up' with has_proof true.
      expect(parseLimitCeiling({ ceiling: 35, source: 'sign_up', has_proof: true })).toMatchObject({ source: 'sign_up', hasProof: true });
   });
   it('nothing usable: no ceiling', () => {
      expect(parseLimitCeiling(null)).toBeNull();
      expect(parseLimitCeiling('x')).toBeNull();
      expect(parseLimitCeiling({ ceiling: 0 })).toBeNull();
      expect(parseLimitCeiling({ mode: 'budget', budget: 5 })).toBeNull();
   });
   it('the app is never handed (and never keeps) a peso figure, a tier, a name or a group', () => {
      const parsed = parseLimitCeiling({
         ...answer,
         monthly_php: 12000,
         group: 'g2',
         tier: 2,
         name: 'STARTER',
         review_for: 'g5',
         frozen: true,
         tier1_pass: true
      });
      expect(Object.keys(parsed ?? {}).sort()).toEqual([
         'answered',
         'budget',
         'budgetLeft',
         'ceiling',
         'earlyDays',
         'hasProof',
         'incomeAsk',
         'mode',
         'notches',
         'notchesFor',
         'prior',
         'prizes',
         'proofUntil',
         'source',
         'step',
         'sureNeedsRepay'
      ]);
      expect(JSON.stringify(parsed)).not.toMatch(/12000|g2|STARTER|g5|frozen|tier/);
   });
});
