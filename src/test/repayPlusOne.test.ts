import { describe, expect, it } from 'vitest';

import { parseLimitGrowth, parseRepayGrowth } from '@/lib/limitGrowth';

import type { CreditLevelUp, ProgressionOutcome } from '../../supabase/functions/_shared/creditProgression.ts';
import { earlyPlayRaised } from '../../supabase/functions/_shared/earlyRepayPlayText.ts';
import { applyRepayPlusOne, earnedLevelUp, growthNoneReason, plusOneMayApply } from '../../supabase/functions/_shared/repayPlusOne.ts';

// +$1 per on-time repayment (migration 20261206190000_repay_plus_one.sql). The SQL was tested on a copy of the
// live data in rolled-back transactions; these pin the edge-function side (when the +$1 is asked for, what the
// app is sent) and the app's tolerant reader. No real people, no network.

type Call = { name: string; args: Record<string, unknown> };
const LOAN = '00000000-0000-4000-8000-000000000001';

const fakeAdmin = (answer: unknown, opts: { error?: string; code?: string; throws?: boolean } = {}) => {
   const calls: Call[] = [];
   const admin = {
      rpc: async (name: string, args: Record<string, unknown>) => {
         calls.push({ name, args });
         if (opts.throws) throw new Error('network down');
         if (opts.error) return { data: null, error: { message: opts.error, code: opts.code } };
         return { data: answer, error: null };
      }
   };
   return { admin, calls };
};

const progression = (outcome: ProgressionOutcome, levelUp: CreditLevelUp | null = null) => ({ outcome, levelUp });

describe('the +$1 after the growth step', () => {
   it('is only asked to apply when the growth step raised nothing', () => {
      expect(plusOneMayApply(progression('none'))).toBe(true);
      expect(plusOneMayApply(progression('not_eligible'))).toBe(true);
      // A retry: the first run decided (a spin saved for later may still raise).
      expect(plusOneMayApply(progression('already'))).toBe(false);
      expect(plusOneMayApply(progression('already', { fromLimit: 15, toLimit: 17 }))).toBe(false);
      expect(plusOneMayApply(progression('applied', { fromLimit: 15, toLimit: 17, claim: true }))).toBe(false);
      expect(
         plusOneMayApply(progression('waiting', { fromLimit: 15, toLimit: 16, spin: true, unlocksAt: '2026-12-10T00:00:00.000Z' }))
      ).toBe(false);
      // Growth was due but not applied (the team was told): the +$1 must not stand in for it.
      for (const outcome of ['held', 'failed', 'paused', 'not_approved'] as const)
         expect(plusOneMayApply(progression(outcome))).toBe(false);
   });

   it('switch off: nothing new is sent (no growth), the growth step level-up passes through', async () => {
      const { admin, calls } = fakeAdmin({ status: 'none', reason: 'off', on: false });
      const r = await applyRepayPlusOne(admin, LOAN, progression('none'));
      expect(calls).toEqual([{ name: 'apply_repay_plus_one', args: { p_loan: LOAN, p_apply: true } }]);
      expect(r).toEqual({ levelUp: null, growth: null, error: null });

      const step = { fromLimit: 15, toLimit: 17, claim: true };
      const off2 = await applyRepayPlusOne(
         fakeAdmin({ status: 'none', reason: 'not_asked', on: false }).admin,
         LOAN,
         progression('applied', step)
      );
      expect(off2).toEqual({ levelUp: step, growth: null, error: null });

      // Off = exactly as before: even a level-up the +$1 code would filter is passed on untouched.
      const odd = { fromLimit: 15, toLimit: 15, spin: true, unlocksAt: '2026-12-10T00:00:00.000Z' };
      const off3 = await applyRepayPlusOne(
         fakeAdmin({ status: 'none', reason: 'off', on: false }).admin,
         LOAN,
         progression('waiting', odd)
      );
      expect(off3.levelUp).toBe(odd);
   });

   it('the function not deployed yet (migration not applied) = off, silently', async () => {
      const step = { fromLimit: 15, toLimit: 17, claim: true };
      const missing = fakeAdmin(null, {
         error: 'Could not find the function public.apply_repay_plus_one(p_apply, p_loan) in the schema cache',
         code: 'PGRST202'
      });
      expect(await applyRepayPlusOne(missing.admin, LOAN, progression('applied', step))).toEqual({
         levelUp: step,
         growth: null,
         error: null
      });
      expect(await applyRepayPlusOne(missing.admin, LOAN, progression('none'))).toEqual({ levelUp: null, growth: null, error: null });
   });

   it('applied: a +$1 level-up (plusOne) and growth amount 1', async () => {
      const { admin } = fakeAdmin({ status: 'applied', from: 15, to: 16, claim: true, paced: false, on: true });
      const r = await applyRepayPlusOne(admin, LOAN, progression('none'));
      expect(r.levelUp).toEqual({ fromLimit: 15, toLimit: 16, claim: true, plusOne: true });
      expect(r.growth).toEqual({ amount: 1, none_reason: null });
      expect(r.error).toBeNull();
   });

   it('a paced +$1 has no claim (the paced limit moved)', async () => {
      const { admin } = fakeAdmin({ status: 'applied', from: '15', to: '16', claim: false, paced: true, on: true });
      const r = await applyRepayPlusOne(admin, LOAN, progression('not_eligible'));
      expect(r.levelUp).toEqual({ fromLimit: 15, toLimit: 16, claim: false, plusOne: true });
   });

   it('the growth step raised: not applied again, growth = the step', async () => {
      const step = { fromLimit: 15, toLimit: 17, claim: true };
      const { admin, calls } = fakeAdmin({ status: 'none', reason: 'not_asked', on: true });
      const r = await applyRepayPlusOne(admin, LOAN, progression('applied', step));
      expect(calls[0].args.p_apply).toBe(false);
      expect(r).toEqual({ levelUp: step, growth: { amount: 2, none_reason: null }, error: null });
   });

   it('nothing earned: no level-up, growth 0 with the reason in the app words', async () => {
      const cases: Array<[string, string | null]> = [
         ['month', 'month_used'],
         ['at_ceiling', 'at_top'],
         ['late', 'late'],
         ['not_full_limit', 'not_full_limit'],
         ['already_raised', null],
         ['overdue', null],
         ['not_verified', null]
      ];
      for (const [reason, mapped] of cases) {
         const r = await applyRepayPlusOne(fakeAdmin({ status: 'none', reason, on: true }).admin, LOAN, progression('none'));
         expect(r.levelUp).toBeNull();
         expect(r.growth).toEqual({ amount: 0, none_reason: mapped });
      }
      expect(growthNoneReason(undefined)).toBeNull();
   });

   it('never sends a level-up with nothing earned', async () => {
      expect(earnedLevelUp({ fromLimit: 15, toLimit: 15 })).toBeNull();
      expect(earnedLevelUp({ fromLimit: Number.NaN, toLimit: 16 })).toBeNull();
      const r = await applyRepayPlusOne(fakeAdmin({ status: 'applied', from: 16, to: 16, on: true }).admin, LOAN, progression('none'));
      expect(r.levelUp).toBeNull();
      expect(r.growth).toEqual({ amount: 1, none_reason: null });
      // A growth step level-up with nothing on it is not passed on either.
      const flat = await applyRepayPlusOne(
         fakeAdmin({ status: 'none', reason: 'month', on: true }).admin,
         LOAN,
         progression('none', { fromLimit: 15, toLimit: 15 })
      );
      expect(flat.levelUp).toBeNull();
   });

   it('never throws: a database error or a thrown call comes back as an error message', async () => {
      const step = { fromLimit: 15, toLimit: 17 };
      const e1 = await applyRepayPlusOne(fakeAdmin(null, { error: 'boom' }).admin, LOAN, progression('applied', step));
      expect(e1).toEqual({ levelUp: step, growth: null, error: '+$1 not checked: boom' });
      const e2 = await applyRepayPlusOne(fakeAdmin(null, { throws: true }).admin, LOAN, progression('none'));
      expect(e2).toEqual({ levelUp: null, growth: null, error: '+$1 not checked: network down' });
   });
});

describe('"Repaid early, play to grow" stays quiet after a +$1', () => {
   it('a +$1 row for the loan counts as a raise (a paced +$1 writes no claim)', () => {
      const flat = { from_limit: 15, to_limit: 15 };
      expect(earlyPlayRaised({ marker: flat, claim: null, spin: null, plusOne: null })).toBe(false);
      expect(earlyPlayRaised({ marker: flat, claim: null, spin: null, plusOne: { id: 'e1' } })).toBe(true);
      expect(earlyPlayRaised({ marker: { from_limit: 15, to_limit: 17 }, claim: null, spin: null, plusOne: null })).toBe(true);
      expect(earlyPlayRaised({ marker: null, claim: { id: 'c1' }, spin: null, plusOne: null })).toBe(true);
      expect(earlyPlayRaised({ marker: null, claim: null, spin: { from_limit: 15, to_limit: 15 }, plusOne: null })).toBe(false);
   });
});

describe("the app's reader for my_limit_growth()", () => {
   // The shape public.my_limit_growth() answered in the rolled-back test (made-up borrower).
   const sample = {
      on: true,
      tier: 2,
      budget: 3,
      used: 1,
      left: 2,
      resets_at: '2027-01-02T13:47:48.814936+00:00',
      limit: 15,
      usable_limit: 15,
      ceiling: 25,
      spin_slices: [2, 1, 1, 1, 2, 1, 1, 1],
      streak: { count: 2, every: 3, amount: 1 },
      open_loan: {
         loan_id: LOAN,
         phase: 'early',
         early_amount: 1,
         early_spin: false,
         full_amount: 2,
         full_from: '2026-12-11T13:47:47.814936+00:00',
         grace_amount: 0,
         grace_until: '2026-12-20T16:00:00+00:00',
         none_reason: null,
         due_date: '2026-12-18T13:47:47.814936+00:00',
         zone: 'Asia/Manila'
      }
   };

   it('reads every field', () => {
      expect(parseLimitGrowth(sample)).toEqual({
         on: true,
         tier: 2,
         budget: 3,
         used: 1,
         left: 2,
         resetsAt: '2027-01-02T13:47:48.814936+00:00',
         limit: 15,
         usableLimit: 15,
         ceiling: 25,
         spinSlices: [2, 1, 1, 1, 2, 1, 1, 1],
         streak: { count: 2, every: 3, amount: 1 },
         openLoan: {
            loanId: LOAN,
            phase: 'early',
            earlyAmount: 1,
            earlySpin: false,
            fullAmount: 2,
            fullFrom: '2026-12-11T13:47:47.814936+00:00',
            graceAmount: 0,
            graceUntil: '2026-12-20T16:00:00+00:00',
            noneReason: null,
            dueDate: '2026-12-18T13:47:47.814936+00:00',
            zone: 'Asia/Manila'
         }
      });
   });

   it('missing or odd fields become null, never a guess; anything unreadable is off', () => {
      expect(parseLimitGrowth({ on: false, tier: null })).toMatchObject({
         on: false,
         tier: null,
         openLoan: null,
         streak: null,
         spinSlices: null
      });
      for (const raw of [null, undefined, 'x', 42, []]) expect(parseLimitGrowth(raw).on).toBe(false);
      expect(parseLimitGrowth({ on: 'true' }).on).toBe(false);
      const odd = parseLimitGrowth({
         ...sample,
         left: 'lots',
         used: true,
         spin_slices: [2, 'x'],
         open_loan: { loan_id: LOAN, phase: 'soon', none_reason: 'tired', early_amount: '1' }
      });
      expect(odd.left).toBeNull();
      expect(odd.used).toBeNull();
      expect(odd.spinSlices).toBeNull();
      expect(odd.openLoan).toMatchObject({ loanId: LOAN, phase: null, noneReason: null, earlyAmount: 1, fullAmount: null, zone: null });
   });

   it("reads confirm-loan-payment's growth", () => {
      expect(parseRepayGrowth(undefined)).toBeNull();
      expect(parseRepayGrowth({ amount: 0, none_reason: 'month_used' })).toEqual({ amount: 0, noneReason: 'month_used' });
      expect(parseRepayGrowth({ amount: 1, none_reason: null })).toEqual({ amount: 1, noneReason: null });
      expect(parseRepayGrowth({ amount: 0, none_reason: 'weird' })).toEqual({ amount: 0, noneReason: null });
      expect(parseRepayGrowth({ none_reason: 'late' })).toBeNull();
   });
});
