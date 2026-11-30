import { describe, expect, it } from 'vitest';

import type { RepayStreak } from '@/lib/friendReferrals';
import type { Loan } from '@/types/loanTypes';
import { FAST_REPAY_NOTICE_SNOOZE_MS, getFastRepayNotice, isFastRepayNoticeDue } from '@/views/dashboard-v2/fastRepayNotice';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Nov 24 2026, 10:00 Manila.
const NOW = Date.parse('2026-11-24T02:00:00Z');
const firstVoucher: RepayStreak = { current: 0, best: 0, nextStep: 1, toGo: 1, nextPhp: 50 };
const noRewardsLeft: RepayStreak = { current: 0, best: 0, nextStep: null, toGo: null, nextPhp: null };

const loan = (over: Partial<Loan> & { fundedHoursAgo?: number; dueInDays?: number } = {}): Loan => {
   const { fundedHoursAgo = 3, dueInDays = 30, ...rest } = over;
   return {
      id: 'loan-1',
      loanAmount: 15,
      totalRepaymentAmount: 16.5,
      repaidAmount: 0,
      loanStatus: 'Lent',
      dueTimezone: 'Asia/Manila',
      fundedAt: new Date(NOW - fundedHoursAgo * HOUR).toISOString(),
      dueDate: new Date(NOW + dueInDays * DAY).toISOString(),
      ...rest
   } as Loan;
};

const notice = (loans: Loan[], over: Partial<Parameters<typeof getFastRepayNotice>[0]> = {}) =>
   getFastRepayNotice({
      loans,
      now: NOW,
      currentLimit: 15,
      isVerified: true,
      joinedAt: '2026-11-20T00:00:00Z',
      streak: firstVoucher,
      locale: 'en',
      ...over
   });

describe('fast-repay notice: who sees it', () => {
   it('a full-limit loan funded 3h ago: shows the level-up, the 48h mark and the food window', () => {
      const result = notice([loan()]);
      expect(result?.loanId).toBe('loan-1');
      expect(result?.countsFrom.toISOString()).toBe(new Date(NOW - 3 * HOUR + 48 * HOUR).toISOString());
      expect(result?.levelUp).toEqual({ from: 15, to: 25 });
      expect(result?.rewardLine).toMatch(/^Pay .+ – .+ → ₱50 food$/);
      expect(result?.reward?.label).toBe('₱50 food');
      expect(result?.reward?.from).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
   });

   it('nothing once the 48 hours are over', () => {
      expect(notice([loan({ fundedHoursAgo: 49 })])).toBeNull();
   });

   it('a small (trust-building) loan: no level-up, only the food window', () => {
      const result = notice([loan({ loanAmount: 5, totalRepaymentAmount: 5.5 })]);
      expect(result?.levelUp).toBeNull();
      expect(result?.rewardLine).toContain('₱50 food');
   });

   it('nothing when waiting gains nothing (small loan, no streak reward left)', () => {
      expect(notice([loan({ loanAmount: 5, totalRepaymentAmount: 5.5 })], { streak: noRewardsLeft })).toBeNull();
   });

   it('never says wait when the loan is due before the 48 hours are up', () => {
      expect(notice([loan({ dueInDays: 1 })])).toBeNull();
   });

   it('never says wait when another open loan is overdue or due within 2 days', () => {
      const dueSoon = loan({ id: 'loan-2', fundedHoursAgo: 20 * 24, dueInDays: 2 });
      expect(notice([loan(), dueSoon])).toBeNull();
      const overdue = loan({ id: 'loan-3', fundedHoursAgo: 40 * 24, dueInDays: -3 });
      expect(notice([loan(), overdue])).toBeNull();
   });

   it('ignores paid and refunded loans', () => {
      expect(notice([loan({ repaidAmount: 16.5 })])).toBeNull();
      expect(notice([loan({ refundedAt: new Date(NOW).toISOString() })])).toBeNull();
   });
});

describe('fast-repay notice: 24-hour snooze', () => {
   it('shows when never seen, hides for 24h after closing, then shows again', () => {
      expect(isFastRepayNoticeDue(null, NOW)).toBe(true);
      expect(isFastRepayNoticeDue(NOW - 2 * HOUR, NOW)).toBe(false);
      expect(isFastRepayNoticeDue(NOW - FAST_REPAY_NOTICE_SNOOZE_MS, NOW)).toBe(true);
   });
});

describe('fast-repay notice: income ceiling (2026-11-27)', () => {
   it('never shows a level-up past the ceiling', () => {
      const result = notice([loan({ loanAmount: 45, totalRepaymentAmount: 49.5 })], { currentLimit: 45, ceiling: 50 });
      expect(result?.levelUp).toEqual({ from: 45, to: 50 });
   });
   // Decided per loan (review 2026-11-28): only a pay-anytime loan (the first spin ladder) skips the lesson.
   // The server says who was on the first spin ladder (prior 'spin') and who is on the rule since the switch
   // (mode 'budget': step, month cap, what is left of it); the lesson follows that answer and the loan's
   // funding date, never the ceiling number.
   const SPIN_LADDER = { mode: 'step', prior: 'spin', budget: null, budgetLeft: null } as const;
   const BUDGET = { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5, step: 5, prizes: [1, 2], earlyDays: 7 } as const;
   it('ceiling 35, loan funded before the pay-anytime rule: still gets its lesson (first half)', () => {
      // Nov 27 2026, noon Manila: after the 2nd-half rule began, before the pay-anytime one.
      const now = Date.parse('2026-11-27T04:00:00Z');
      const old = loan({ fundedAt: new Date(now - 3 * HOUR).toISOString(), dueDate: new Date(now + 30 * DAY).toISOString() });
      const result = notice([old], { ceiling: 35, ladder: SPIN_LADDER, now });
      expect(result?.loanId).toBe('loan-1');
      expect(result?.levelUp).toEqual({ from: 15, to: 25 });
      expect(result && result.countsFrom.getTime() > now + 10 * DAY).toBe(true);
   });
   it('ceiling 35, that same loan in its second half: nothing to warn about', () => {
      const funded = Date.parse('2026-11-27T01:00:00Z');
      const old = loan({ fundedAt: new Date(funded).toISOString(), dueDate: new Date(funded + 30 * DAY).toISOString() });
      expect(notice([old], { ceiling: 35, ladder: SPIN_LADDER, now: funded + 16 * DAY })).toBeNull();
   });
   it('ceiling 35, loan on the pay-anytime rule: no "before you repay" lesson at all', () => {
      // Nov 29 2026, noon Manila: funded 3 hours ago, after the pay-anytime rule began.
      const now = Date.parse('2026-11-29T04:00:00Z');
      const fresh = loan({ fundedAt: new Date(now - 3 * HOUR).toISOString(), dueDate: new Date(now + 30 * DAY).toISOString() });
      expect(notice([fresh], { ceiling: 35, ladder: SPIN_LADDER, now })).toBeNull();
      // The same loan held by someone not on that rule does get the lesson.
      expect(notice([fresh], { ceiling: 60, now })?.levelUp).toEqual({ from: 15, to: 25 });
   });
   it('the same $35 ceiling without the spin rule (the server says +$10 steps): keeps the lesson; the number alone decides nothing', () => {
      const now = Date.parse('2026-11-29T04:00:00Z');
      const fresh = loan({ fundedAt: new Date(now - 3 * HOUR).toISOString(), dueDate: new Date(now + 30 * DAY).toISOString() });
      // e.g. someone who joined before the first spin ladder existed (Track A): prior 'step'.
      expect(notice([fresh], { ceiling: 35, now, joinedAt: '2026-09-10T00:00:00Z' })).not.toBeNull();
      expect(notice([fresh], { ceiling: 35, ladder: { mode: 'step', prior: 'step' }, now })?.levelUp).toEqual({ from: 15, to: 25 });
      expect(notice([fresh], { ceiling: 35, ladder: null, now })).not.toBeNull();
   });
   // 2026-11-30: was "pays any time, so no lesson at all". The rule since the switch grows the limit only for a
   // loan held into its 2nd half (paying in the first days adds nothing), so the lesson is back, with THEIR
   // step as the raise, never +$10.
   it('the rule since the switch, loan funded after it: the lesson, with the 2nd-half day and their own step', () => {
      const now = Date.parse('2026-12-10T04:00:00Z');
      const fresh = loan({ fundedAt: new Date(now - 3 * HOUR).toISOString(), dueDate: new Date(now + 30 * DAY).toISOString() });
      const result = notice([fresh], { ceiling: 35, ladder: BUDGET, now });
      expect(result?.levelUp).toEqual({ from: 15, to: 20 });
      // The day it counts is the start of the 2nd half (about day 15), not day 7 (when only a spin starts).
      expect(result && result.countsFrom.getTime() > now + 10 * DAY).toBe(true);
      // A step of $1 from a $10 limit: 10 → 11, nothing else.
      const step1 = { mode: 'budget', prior: 'step', budget: 3, budgetLeft: 3, step: 1, prizes: [1], earlyDays: 7 } as const;
      expect(notice([fresh], { ceiling: 25, ladder: step1, currentLimit: 10, now })?.levelUp).toEqual({ from: 10, to: 11 });
      // Less left of the month than their step: what is left.
      expect(notice([fresh], { ceiling: 35, ladder: { ...BUDGET, budgetLeft: 2 }, now })?.levelUp).toEqual({ from: 15, to: 17 });
      // A +$10 borrower with the very same loan and a higher ceiling gets +$10.
      expect(notice([fresh], { ceiling: 45, ladder: { mode: 'step', prior: 'step' }, now })?.levelUp).toEqual({ from: 15, to: 25 });
   });
   it('the rule since the switch: the month used up, or the amount not known = no "limit goes up" line', () => {
      const now = Date.parse('2026-12-10T04:00:00Z');
      const fresh = loan({ fundedAt: new Date(now - 3 * HOUR).toISOString(), dueDate: new Date(now + 30 * DAY).toISOString() });
      for (const ladder of [
         { ...BUDGET, budgetLeft: 0 },
         { ...BUDGET, budgetLeft: null },
         { ...BUDGET, step: null }
      ]) {
         expect(notice([fresh], { ceiling: 35, ladder, now })?.levelUp ?? null).toBeNull();
         // With no food reward to wait for either, there is nothing to say at all.
         expect(notice([fresh], { ceiling: 35, ladder, now, streak: noRewardsLeft })).toBeNull();
      }
      // At their top: the same.
      expect(notice([fresh], { ceiling: 15, ladder: BUDGET, now })?.levelUp ?? null).toBeNull();
   });
   // 2026-11-30: was 15 → 25. A +$10 loan from before the switch keeps its rule (the 2nd half), but its raise
   // is written after the switch, and the server then cuts it to their month and their step.
   it('on the rule since the switch, a loan funded before the first spin ladder: the 2nd-half lesson, the raise cut to their step', () => {
      const now = Date.parse('2026-11-27T04:00:00Z');
      const old = loan({ fundedAt: new Date(now - 3 * HOUR).toISOString(), dueDate: new Date(now + 30 * DAY).toISOString() });
      expect(notice([old], { ceiling: 35, ladder: BUDGET, now })?.levelUp).toEqual({ from: 15, to: 20 });
      expect(notice([old], { ceiling: 35, ladder: { ...BUDGET, budgetLeft: 2 }, now })?.levelUp).toEqual({ from: 15, to: 17 });
      // A borrower still on the +$10 steps (the server says so) keeps the +$10.
      expect(notice([old], { ceiling: 35, ladder: { mode: 'step', prior: 'spin' }, now })?.levelUp).toEqual({ from: 15, to: 25 });
   });
   it('at the ceiling: no level-up line at all', () => {
      const result = notice([loan({ loanAmount: 35, totalRepaymentAmount: 38.5 })], { currentLimit: 35, ceiling: 35 });
      expect(result?.levelUp ?? null).toBeNull();
   });
   it('no ceiling: unchanged', () => {
      expect(notice([loan()], { ceiling: null })?.levelUp).toEqual({ from: 15, to: 25 });
   });
});
