// "Move my due date" (M3): a borrower's own move changes nothing about what a payment earns. The growth step's
// too-early rule (evaluateCreditProgression, the `step` rule in _shared/creditProgression.ts) counts the halfway day
// from the due date before the borrower's moves; a team extension keeps today's behaviour. Made-up loan.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { mapSupabaseLoanToLoan } from '@/store/slices/loanSlice';

import { evaluateCreditProgression, rewardDueDate } from '../../supabase/functions/_shared/creditAndPoints.ts';

const DAY = 86_400_000;
const funded = Date.parse('2026-12-01T03:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
// A 7-day loan: due day 8 Dec (stored as midnight UTC, Manila), funded 1 Dec.
const due = '2026-12-08T00:00:00.000Z';
const movedDue = '2026-12-15T00:00:00.000Z'; // moved +7 on day 5
const paidDay6 = iso(funded + 6 * DAY);

const evaluate = (dueDate: string, reward?: string) =>
   evaluateCreditProgression({
      currentLimit: 40,
      isVerified: true,
      repaidAmount: 46,
      totalRepaymentAmount: 46,
      loanAmount: 40,
      dueDate,
      rewardDueDate: reward ?? null,
      dueTimezone: 'Asia/Manila',
      paidAt: paidDay6,
      fundedAt: iso(funded),
      joinedAt: '2026-11-20T00:00:00Z',
      earlyRuleForAll: false
   });

describe('M3 reward windows after a move', () => {
   it('rewardDueDate takes off only the borrower-moved days', () => {
      expect(rewardDueDate(movedDue, 7)).toBe(due);
      expect(rewardDueDate(due, 0)).toBe(due);
      expect(rewardDueDate(due, null)).toBe(due);
      expect(rewardDueDate(due, undefined)).toBe(due);
      expect(rewardDueDate(due, -2)).toBe(due);
      expect(rewardDueDate(due, 'x')).toBe(due);
   });

   it("the reviewer's example: 7-day loan moved +7 on day 5, paid on day 6 still grows the limit", () => {
      expect(evaluate(due).shouldLevelUp).toBe(true); // not moved: day 6 is in the second half
      expect(evaluate(movedDue, rewardDueDate(movedDue, 7)).shouldLevelUp).toBe(true); // own move: the same
   });

   it('the other way: judged on the moved date (before this fix) it would be "too early"', () => {
      expect(evaluate(movedDue).shouldLevelUp).toBe(false);
   });

   it('a team extension of 7 days (due_moved_days 0) is judged exactly as today', () => {
      expect(evaluate(movedDue, rewardDueDate(movedDue, 0))).toEqual(evaluate(movedDue));
      expect(evaluate(movedDue, rewardDueDate(movedDue, 0)).shouldLevelUp).toBe(false);
   });

   it('on time is still judged by the moved date', () => {
      expect(evaluate(movedDue, rewardDueDate(movedDue, 7)).isLate).toBe(false);
   });
});

describe('M3 the growth step passes the date before the borrower moves (static read of the source)', () => {
   const src = readFileSync(join(process.cwd(), 'supabase/functions/_shared/creditProgression.ts'), 'utf8');
   it('reads loans.due_moved_days and hands the reward date to the too-early rule and the team-alert reading', () => {
      expect(src).toContain('const rewardDue = rewardDueDate(dueDate, loan.due_moved_days, dueTimezone);');
      expect(src).toContain('rewardDueDate: rewardDue,');
      expect(src).toContain('fullRaiseFromAt(fundedAt, rewardDue, dueTimezone');
   });
});

describe('M3 the app reads due_moved_days and the Repay chip uses the date before the move', () => {
   const row = (over: Record<string, unknown>) =>
      mapSupabaseLoanToLoan({ id: 'loan-1', due_date: movedDue, due_timezone: 'Asia/Manila', hash: [], ...over } as never);
   it('loans.due_moved_days → Loan.dueMovedDays (missing or 0 = none)', () => {
      expect(row({ due_moved_days: 7 }).dueMovedDays).toBe(7);
      expect(row({ due_moved_days: 0 }).dueMovedDays).toBeUndefined();
      expect(row({}).dueMovedDays).toBeUndefined();
   });
   it('every halfway read on the Repay screen goes through rewardDueDate (static read of the source)', () => {
      const repay = readFileSync(join(process.cwd(), 'src/views/repay/Repay.tsx'), 'utf8');
      expect(repay.match(/loanRewardDueDate\(selectedLoan\)/g)).toHaveLength(7);
      expect(repay).not.toMatch(/(countsFromAt|isTooEarlyRepay|getRewardFromAt)\([^)]*selectedLoan\.dueDate/);
   });
});
