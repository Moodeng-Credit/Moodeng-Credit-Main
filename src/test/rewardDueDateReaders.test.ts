import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { countsFromAt, evaluateCreditProgression } from '@/lib/creditLeveling';
import { evaluateCreditProgression as evaluateStaging } from '@/lib/creditLevelingStaging';
import { getRewardFromAt } from '@/lib/loanDeadline';
import { isRepaidBeforeSecondHalf } from '@/lib/repaySourceCopy';
import { loanRewardDueDate, rewardDueDate } from '@/lib/rewardDueDate';
import type { Loan } from '@/types/loanTypes';
import { getFastRepayNotice } from '@/views/dashboard-v2/fastRepayNotice';
import { getFastRepayNotice as getFastRepayNoticeStaging } from '@/views/dashboard-v2/fastRepayNoticeStaging';

import { shouldSendEarlyPlay } from '../../supabase/functions/_shared/earlyRepayPlayText';
import { repaidBeforeSecondHalf } from '../../supabase/functions/_shared/repayCheckInText';
import { type EligInput, type EligLoan, isEarlyRepayment, repeatAutoEligible } from '../../supabase/functions/_shared/repeatAutoEligible';
import { rewardDueDate as edgeRewardDueDate } from '../../supabase/functions/_shared/rewardDueDate';
import { fullRaiseFromAt } from '../../supabase/functions/_shared/creditAndPoints';
import { evaluateCreditProgression as evaluateEdgeStaging } from '../../supabase/functions/_shared/creditAndPointsStaging';

// V2 (review of #2412): every reader of the reward windows uses the due date before the borrower's own moves, through
// ONE helper on each side (src/lib/rewardDueDate.ts, supabase/functions/_shared/rewardDueDate.ts). Made-up loans only.
// The reviewer's example: a 7-day loan funded 15 Dec, due 22 Dec (Manila), moved +7 on day 5 (now due 29 Dec).
// The server's reward start: 18 Dec 16:00 UTC (19 Dec in Manila). On the moved date it would be 21 Dec 16:00 UTC.
const FUNDED = '2026-12-15T00:00:00.000Z';
const ORIGINAL = '2026-12-22T00:00:00.000Z';
const MOVED = '2026-12-29T00:00:00.000Z';
const ZONE = 'Asia/Manila';
const PAID_DAY_6 = '2026-12-20T03:00:00.000Z'; // after the original halfway, before the moved one
const SERVER_START = '2026-12-18T16:00:00.000Z';
const MOVED_START = '2026-12-21T16:00:00.000Z';
// The growth rules also wait 7 days after funding, which hides the difference on a 7-day loan. So for them: a 30-day
// loan funded 15 Dec, due 14 Jan, moved +7 (21 Jan): 2nd half from 30 Dec (Manila) unmoved, 3 Jan on the moved date.
const ORIGINAL_30 = '2027-01-14T00:00:00.000Z';
const MOVED_30 = '2027-01-21T00:00:00.000Z';
const PAID_31_DEC = '2026-12-31T03:00:00.000Z'; // in the 2nd half of the loan as lent, not of the moved one

const read = (path: string) => readFileSync(path, 'utf8');

describe('V2 the helper (web and edge mirror, and the database)', () => {
   it('moved +7: the original due date; the reward start is the server one, not the moved one', () => {
      expect(rewardDueDate(MOVED, 7, ZONE)).toBe(ORIGINAL);
      expect(getRewardFromAt(FUNDED, rewardDueDate(MOVED, 7, ZONE), ZONE)?.toISOString()).toBe(SERVER_START);
      expect(getRewardFromAt(FUNDED, MOVED, ZONE)?.toISOString()).toBe(MOVED_START);
   });

   it('whole days on the loan clock, the same answers as app_private.loan_reward_due_date (move_due_date.test.sql V6)', () => {
      expect(rewardDueDate('2027-03-16T07:00:00Z', 5, 'America/Los_Angeles')).toBe('2027-03-11T08:00:00.000Z');
      expect(rewardDueDate('2026-12-23T16:00:00Z', 3, 'Asia/Manila')).toBe('2026-12-20T16:00:00.000Z');
      expect(rewardDueDate('2026-12-23T16:00:00Z', 3, null)).toBe('2026-12-20T16:00:00.000Z');
      // W5: a zone nobody knows reads like Manila on both sides, as the database does (move_due_date.test.sql W5).
      expect(rewardDueDate('2026-12-23T16:00:00Z', 3, 'Mars/Base')).toBe('2026-12-20T16:00:00.000Z');
      expect(edgeRewardDueDate('2026-12-23T16:00:00Z', 3, 'Mars/Base')).toBe('2026-12-20T16:00:00.000Z');
   });

   it('nothing moved (0, missing, odd values): the very same value back, untouched', () => {
      const date = new Date(ORIGINAL);
      for (const days of [0, null, undefined, -2, 1.5, 'x', NaN]) {
         expect(rewardDueDate(ORIGINAL, days, ZONE)).toBe(ORIGINAL);
         expect(rewardDueDate(date, days, ZONE)).toBe(date);
      }
      expect(rewardDueDate(null, 3, ZONE)).toBeNull();
      expect(loanRewardDueDate({ dueDate: ORIGINAL })).toBe(ORIGINAL);
      expect(loanRewardDueDate({ dueDate: MOVED, dueMovedDays: 7, dueTimezone: ZONE })).toBe(ORIGINAL);
   });

   it('the edge copy answers the same on a grid of loans (zones, times, days)', () => {
      const dues = ['2026-12-22T00:00:00Z', '2026-12-23T16:00:00Z', '2027-03-16T07:00:00Z', '2027-11-08T08:00:00Z', 'nope'];
      const zones = ['Asia/Manila', 'America/Los_Angeles', 'Europe/London', '', null, 'Not/AZone'];
      for (const due of dues)
         for (const zone of zones)
            for (const days of [0, 1, 3, 7, 14, null, -1])
               expect(edgeRewardDueDate(due, days, zone)).toBe(rewardDueDate(due, days, zone));
      expect(read('src/lib/rewardDueDate.ts').split('\n').slice(2).join('\n')).toContain(
         read('supabase/functions/_shared/rewardDueDate.ts').split('\n').slice(2).join('\n')
      );
   });
});

describe('V2 web readers: a moved loan reads like the unmoved one; nothing moved = today exactly', () => {
   it('Repay: "where did the money come from?" is not asked for a payment after the original halfway', () => {
      const ask = (over: { dueDate: string; dueMovedDays?: number | null }) =>
         isRepaidBeforeSecondHalf({ fundedAt: FUNDED, dueTimezone: ZONE, paidAt: PAID_DAY_6, ...over });
      expect(ask({ dueDate: MOVED, dueMovedDays: 7 })).toBe(false);
      expect(ask({ dueDate: ORIGINAL })).toBe(false);
      expect(ask({ dueDate: MOVED })).toBe(true); // the bug: the moved date alone
      expect(ask({ dueDate: MOVED, dueMovedDays: 0 })).toBe(ask({ dueDate: MOVED }));
   });

   it('Repay / creditLeveling: the level-up preview counts the payment; late still reads the moved date', () => {
      const evaluate = (rewardDue?: string | null, dueDate = MOVED_30, paidAt = PAID_31_DEC) =>
         evaluateCreditProgression({
            currentLimit: 15,
            isVerified: true,
            repaidAmount: 16.5,
            totalRepaymentAmount: 16.5,
            loanAmount: 15,
            dueDate,
            dueTimezone: ZONE,
            ...(rewardDue === undefined ? {} : { rewardDueDate: rewardDue }),
            paidAt,
            fundedAt: FUNDED,
            joinedAt: '2026-11-20T00:00:00Z'
         });
      expect(evaluate(loanRewardDueDate({ dueDate: MOVED_30, dueMovedDays: 7, dueTimezone: ZONE })).shouldLevelUp).toBe(true);
      expect(evaluate(ORIGINAL_30, ORIGINAL_30).shouldLevelUp).toBe(true); // as if never moved
      expect(evaluate().shouldLevelUp).toBe(false); // the moved date alone: "too early"
      expect(evaluate(loanRewardDueDate({ dueDate: MOVED_30, dueMovedDays: 0 }))).toEqual(evaluate());
      expect(evaluate(null)).toEqual(evaluate());
      // On time is the moved date (D2): paid 16 Jan, after the original day, still on time.
      expect(evaluate(ORIGINAL_30, MOVED_30, '2027-01-16T03:00:00Z').isLate).toBe(false);
      expect(countsFromAt(FUNDED, loanRewardDueDate({ dueDate: MOVED_30, dueMovedDays: 7, dueTimezone: ZONE }), ZONE)).toEqual(
         countsFromAt(FUNDED, ORIGINAL_30, ZONE)
      );
      expect(countsFromAt(FUNDED, MOVED_30, ZONE)?.getTime()).toBeGreaterThan(countsFromAt(FUNDED, ORIGINAL_30, ZONE)!.getTime());
   });

   it('dashboard fast-repay notice: the same "counts from" as the unmoved loan; 0 days = identical notice', () => {
      const now = Date.parse('2026-12-15T05:00:00Z');
      const loan = (over: Partial<Loan>): Loan =>
         ({ id: 'l1', loanAmount: 15, totalRepaymentAmount: 16.5, repaidAmount: 0, loanStatus: 'Lent', dueTimezone: ZONE, fundedAt: FUNDED, ...over }) as Loan;
      const notice = (l: Loan) =>
         getFastRepayNotice({ loans: [l], now, currentLimit: 15, isVerified: true, joinedAt: '2026-11-20T00:00:00Z', streak: null, locale: 'en' });
      const moved = notice(loan({ dueDate: MOVED_30, dueMovedDays: 7 }));
      const unmoved = notice(loan({ dueDate: ORIGINAL_30 }));
      expect(moved?.countsFrom.toISOString()).toBeTruthy();
      expect(moved?.countsFrom.toISOString()).toBe(unmoved?.countsFrom.toISOString());
      expect(notice(loan({ dueDate: MOVED_30 }))?.countsFrom.toISOString()).not.toBe(unmoved?.countsFrom.toISOString()); // the bug
      expect(notice(loan({ dueDate: MOVED_30, dueMovedDays: 0 }))).toEqual(notice(loan({ dueDate: MOVED_30 })));
   });

   it('W6 the frozen staging copies (run while the ladder gate is closed, loading or errored) read the reward date too', () => {
      const evaluate = (rewardDue?: string | null, dueDate = MOVED_30, paidAt = PAID_31_DEC) =>
         evaluateStaging({
            currentLimit: 15,
            isVerified: true,
            repaidAmount: 16.5,
            totalRepaymentAmount: 16.5,
            loanAmount: 15,
            dueDate,
            dueTimezone: ZONE,
            ...(rewardDue === undefined ? {} : { rewardDueDate: rewardDue }),
            paidAt,
            fundedAt: FUNDED,
            joinedAt: '2026-11-20T00:00:00Z'
         });
      expect(evaluate(loanRewardDueDate({ dueDate: MOVED_30, dueMovedDays: 7, dueTimezone: ZONE })).shouldLevelUp).toBe(true);
      expect(evaluate(ORIGINAL_30, ORIGINAL_30).shouldLevelUp).toBe(true);
      expect(evaluate().shouldLevelUp).toBe(false); // the moved date alone: "too early"
      expect(evaluate(loanRewardDueDate({ dueDate: MOVED_30, dueMovedDays: 0 }))).toEqual(evaluate());
      expect(evaluate(null)).toEqual(evaluate());
      expect(evaluate(ORIGINAL_30, MOVED_30, '2027-01-16T03:00:00Z').isLate).toBe(false);
      const now = Date.parse('2026-12-15T05:00:00Z');
      const loan = (over: Partial<Loan>): Loan =>
         ({ id: 'l1', loanAmount: 15, totalRepaymentAmount: 16.5, repaidAmount: 0, loanStatus: 'Lent', dueTimezone: ZONE, fundedAt: FUNDED, ...over }) as Loan;
      const notice = (l: Loan) =>
         getFastRepayNoticeStaging({ loans: [l], now, currentLimit: 15, isVerified: true, joinedAt: '2026-11-20T00:00:00Z', streak: null, locale: 'en' });
      const moved = notice(loan({ dueDate: MOVED_30, dueMovedDays: 7 }));
      const unmoved = notice(loan({ dueDate: ORIGINAL_30 }));
      expect(moved?.countsFrom.toISOString()).toBeTruthy();
      expect(moved?.countsFrom.toISOString()).toBe(unmoved?.countsFrom.toISOString());
      expect(notice(loan({ dueDate: MOVED_30 }))?.countsFrom.toISOString()).not.toBe(unmoved?.countsFrom.toISOString());
      expect(notice(loan({ dueDate: MOVED_30, dueMovedDays: 0 }))).toEqual(notice(loan({ dueDate: MOVED_30 })));
      // Repay hands the live copy's input (with rewardDueDate) to the staging copy as is.
      expect(read('src/views/repay/Repay.tsx')).toContain('gateClosed ? stagingLeveling.evaluateCreditProgression(input) : evaluateCreditProgressionLive(input)');
   });

   it('X5 the edge frozen copies (creditProgressionStaging / creditAndPointsStaging) read the reward date too', () => {
      const evaluate = (rewardDue?: string | null, dueDate = MOVED_30, paidAt = PAID_31_DEC) =>
         evaluateEdgeStaging({
            currentLimit: 15,
            isVerified: true,
            repaidAmount: 16.5,
            totalRepaymentAmount: 16.5,
            loanAmount: 15,
            dueDate,
            dueTimezone: ZONE,
            ...(rewardDue === undefined ? {} : { rewardDueDate: rewardDue }),
            paidAt,
            fundedAt: FUNDED,
            joinedAt: '2026-11-20T00:00:00Z'
         });
      expect(evaluate(edgeRewardDueDate(MOVED_30, 7, ZONE)).shouldLevelUp).toBe(true);
      expect(evaluate(ORIGINAL_30, ORIGINAL_30).shouldLevelUp).toBe(true);
      expect(evaluate().shouldLevelUp).toBe(false); // the moved date alone: "too early"
      expect(evaluate(edgeRewardDueDate(MOVED_30, 0, ZONE))).toEqual(evaluate());
      expect(evaluate(null)).toEqual(evaluate());
      expect(evaluate(ORIGINAL_30, MOVED_30, '2027-01-16T03:00:00Z').isLate).toBe(false); // late reads the moved date
      expect(read('supabase/functions/_shared/creditProgressionStaging.ts')).toContain(
         'rewardDueDate: rewardDueDate(String(loan.due_date), loan.due_moved_days,'
      );
   });

   it('every web reader goes through the helper (static read of the sources)', () => {
      const repay = read('src/views/repay/Repay.tsx');
      expect(repay.match(/loanRewardDueDate\(selectedLoan\)/g)).toHaveLength(7);
      expect(repay).toContain('dueMovedDays: selectedLoan.dueMovedDays,');
      const fast = read('src/views/dashboard-v2/fastRepayNotice.ts');
      expect(fast).toContain('countsFromAt(loan.fundedAt, loanRewardDueDate(loan), loan.dueTimezone');
      expect(fast).toContain('rewardDueDate: loanRewardDueDate(loan),');
      expect(fast).toContain('getRewardFromAt(loan.fundedAt, loanRewardDueDate(loan), zone)');
      expect(read('src/views/dashboard-v2/useDashboardV2Model.ts')).toContain('getRewardFromAt(loan.fundedAt, loanRewardDueDate(loan), getLoanTimezone(loan))');
      expect(read('src/views/dashboard-v2/DashboardV2.tsx')).toContain('countsFromAt(openFullLimitLoan.fundedAt, loanRewardDueDate(openFullLimitLoan)');
      // The app's loans are read whole (select '*'), so due_moved_days arrives without naming it.
      expect(read('src/store/slices/loanSlice.ts')).toContain("supabase.from('loans').select('*')");
   });
});

describe('W1 the last-four-days full step: the bots and the database say the same day for a moved loan', () => {
   // Made-up tier-4 loan: funded 17 Dec 2026, due 16 Jan 2027 (Manila), moved +7 by the borrower (23 Jan).
   // move_due_date_last4.sql (run by move_due_date.sh) pins the database's app_private.loan_full_from_at to the
   // same instant, 2027-01-11T16:00:00Z (12 Jan, 00:00 Manila), with the rule forced on.
   it('fullRaiseFromAt on the reward date = loan_full_from_at after 20261220210000; the moved date alone says 19 Jan', () => {
      const funded = '2026-12-17T02:00:00Z';
      const moved = '2027-01-23T15:59:59Z';
      const on = 0; // the rule switched on for every funding moment
      const bots = fullRaiseFromAt(funded, edgeRewardDueDate(moved, 7, ZONE), ZONE, 'g4', on);
      expect(bots?.toISOString()).toBe('2027-01-11T16:00:00.000Z');
      expect(bots?.toISOString()).toBe(fullRaiseFromAt(funded, '2027-01-16T15:59:59Z', ZONE, 'g4', on)?.toISOString());
      expect(fullRaiseFromAt(funded, moved, ZONE, 'g4', on)?.toISOString()).toBe('2027-01-18T16:00:00.000Z'); // the bug
      expect(read('supabase/functions/_shared/creditProgression.ts')).toContain('fullRaiseFromAt(fundedAt, rewardDue, dueTimezone');
      expect(read('supabase/functions/_shared/messengerLoanTiming.ts')).toContain('fullRaiseFromAt(loan.funded_at, rewardDue, loan.due_timezone');
   });
});

describe('V2 edge readers (repeat auto-approve, "play to grow", check-in)', () => {
   const paidLoan: EligLoan = {
      id: 'loan-a',
      loan_amount: 25,
      loan_status: 'Lent',
      repayment_status: 'Paid',
      created_at: '2026-12-14T10:00:00Z',
      funded_at: FUNDED,
      due_date: MOVED_30,
      due_moved_days: 7,
      due_timezone: ZONE,
      repaid_at: PAID_31_DEC
   };
   const input = (last: EligLoan): EligInput => ({
      now: Date.parse('2027-01-05T03:00:00Z'),
      request: { id: 'req-1', loan_amount: 25, created_at: '2027-01-05T03:00:00Z' },
      loans: [last, { id: 'req-1', loan_amount: 25, loan_status: 'Requested', repayment_status: null, created_at: '2027-01-05T03:00:00Z', funded_at: null, due_date: null }],
      cap: { capped: false, soft: false, over: false, cap: null },
      linkedBad: 0,
      lastRead: null,
      timingFlagsAt: [],
      context: {}
   });
   const withoutKey = (l: EligLoan): EligLoan => {
      const copy = { ...l };
      delete copy.due_moved_days;
      return copy;
   };

   it('repeat auto-approve: paid after the original halfway = not "repaid before its 2nd half" (keeps auto-approval)', () => {
      expect(repeatAutoEligible(input(paidLoan))).toEqual({ eligible: true, reasons: [] });
      expect(repeatAutoEligible(input({ ...withoutKey(paidLoan), due_date: ORIGINAL_30 }))).toEqual({ eligible: true, reasons: [] }); // never moved
      expect(repeatAutoEligible(input(withoutKey(paidLoan))).reasons).toContain('last loan repaid before its 2nd half'); // the bug
      expect(repeatAutoEligible(input({ ...paidLoan, due_moved_days: 0 }))).toEqual(repeatAutoEligible(input(withoutKey(paidLoan))));
   });

   it('repeat auto-approve: "repaid early" (a day before the due date) reads the date before the move', () => {
      const byOld = { ...paidLoan, due_date: MOVED, repaid_at: '2026-12-21T20:00:00Z' }; // 7-day loan, on its original due day
      expect(isEarlyRepayment(byOld)).toBe(false);
      expect(isEarlyRepayment(withoutKey(byOld))).toBe(true); // 7 days before the moved date
      expect(isEarlyRepayment({ ...byOld, due_moved_days: 0 })).toBe(isEarlyRepayment(withoutKey(byOld)));
   });

   it('"play to grow" and the check-in: not "too early" after the original halfway; 0 = today', () => {
      const play = (over: Record<string, unknown>) =>
         shouldSendEarlyPlay({
            loan: { repayment_status: 'Paid', funded_at: FUNDED, repaid_at: PAID_31_DEC, due_date: MOVED_30, due_timezone: ZONE, ...over },
            lowIncome: false,
            raised: false
         });
      expect(play({ due_moved_days: 7 })).toBe(false);
      expect(play({})).toBe(true);
      expect(play({ due_moved_days: 0 })).toBe(play({}));
      const checkIn = (over: Record<string, unknown>) =>
         repaidBeforeSecondHalf({ id: 'l', repayment_status: 'Paid', funded_at: FUNDED, repaid_at: PAID_31_DEC, due_date: MOVED_30, due_timezone: ZONE, ...over });
      expect(checkIn({ due_moved_days: 7 })).toBe(false);
      expect(checkIn({})).toBe(true);
      expect(checkIn({ due_moved_days: 0 })).toBe(checkIn({}));
   });

   it('W3 the loaders read the whole loan row: due_moved_days when the column exists, and no failing query before its migration', () => {
      // A named due_moved_days in a select fails the whole query while the column does not exist yet (functions deployed
      // before 20261220210000); '*' never does, and a row without the field reads as 0 days (the pins above).
      for (const f of ['repeatAutoEligibleLoad.ts', 'earlyRepayPlayMessage.ts', 'repayCheckIn.ts']) {
         const src = read(`supabase/functions/_shared/${f}`);
         expect(src).not.toMatch(/select\([^)]*due_moved_days/);
         expect(src).toMatch(/from\('loans'\)\s*(\/\/[^\n]*\n\s*)*\.select\('\*'\)/);
      }
      expect(read('supabase/functions/_shared/messengerLoanTiming.ts')).toContain('due_moved_days: openRow.due_moved_days ?? 0,');
      expect(read('supabase/functions/_shared/autoRepayRun.ts')).toContain('due_moved_days: (loan as { due_moved_days?: number | null }).due_moved_days ?? 0,');
      expect(read('supabase/functions/_shared/walletArrivalRun.ts')).toContain('due_moved_days: (first as { due_moved_days?: number | null }).due_moved_days ?? 0,');
      expect(read('supabase/functions/_shared/messengerSmartAck.ts')).toContain('due_moved_days: loan.due_moved_days ?? 0,');
      expect(read('supabase/functions/_shared/creditProgression.ts')).toContain('rewardDueDate(dueDate, loan.due_moved_days, dueTimezone)');
   });
});
