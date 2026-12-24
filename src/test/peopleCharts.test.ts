import { describe, expect, it } from 'vitest';

import {
   approvalFunnel,
   type FunnelFacts,
   type FunnelLoan,
   type FunnelPerson,
   funnelTakeaway
} from '@/app/admin/charts/approvalFunnelModel';
import { cameToCall, dayIndex, dayLabel, durationText, median } from '@/app/admin/charts/peopleChartsModel';
import { askedAt, requestsFlow, requestsTakeaway } from '@/app/admin/charts/requestsFlowModel';
import { stageBars, stagesTakeaway } from '@/app/admin/charts/usersStagesModel';
import { stageCounts, type StagePerson, STAGES } from '@/app/admin/usersDirectory/directoryStages';

// Noon in Bangkok on 10 Oct 2026.
const NOW = Date.parse('2026-10-10T05:00:00Z');
const HOUR = 3_600_000;
const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
const days = (n: number) => n * 24;
const NO_CALL = { video_call_starts_at: null, video_call_outcome: null, video_call_joined_at: null, video_call_arrived_at: null };

describe('shared bits', () => {
   it('puts a moment on its Bangkok day', () => {
      expect(dayLabel(dayIndex(Date.parse('2026-10-09T16:59:00Z')))).toBe('Oct 9');
      expect(dayLabel(dayIndex(Date.parse('2026-10-09T17:00:00Z')))).toBe('Oct 10');
   });
   it('finds the middle and says how long', () => {
      expect(median([])).toBeNull();
      expect(median([9, 1, 5])).toBe(5);
      expect(median([1, 3])).toBe(2);
      expect([20 * 60_000, 5 * HOUR, 72 * HOUR].map(durationText)).toEqual(['20 min', '5 hours', '3 days']);
   });
   it('goes by the team mark first, then by Zoom around this call', () => {
      const call = { ...NO_CALL, video_call_starts_at: at(-5) };
      expect(cameToCall({ ...call, video_call_outcome: 'attended' })).toBe(true);
      expect(cameToCall({ ...call, video_call_outcome: 'no_show', video_call_joined_at: at(-5) })).toBe(false);
      expect(cameToCall({ ...call, video_call_arrived_at: at(-5.2) })).toBe(true);
      expect(cameToCall({ ...call, video_call_joined_at: at(-30) })).toBe(false);
      expect(cameToCall(call)).toBe(false);
   });
});

const person = (id: string, over: Partial<FunnelPerson> = {}): FunnelPerson => ({
   id,
   created_at: at(-days(5)),
   user_role: 'borrower',
   is_test: false,
   loan_access_status: 'none',
   loan_access_approved_at: null,
   ...NO_CALL,
   ...over
});
const loan = (id: string, over: Partial<FunnelLoan> = {}): FunnelLoan => ({
   borrower_user_id: id,
   funded_at: at(-days(3)),
   due_date: at(days(10)),
   due_timezone: null,
   total_repayment_amount: 12,
   repaid_amount: 0,
   repayment_schedule: null,
   repayment_status: 'Unpaid',
   offplatform_settled_at: null,
   ...over
});
const funnel = (facts: Partial<FunnelFacts>, range = 30) =>
   approvalFunnel({ people: [], screened: [], booked: [], loans: [], ...facts }, range, NOW);
const counts = (f: ReturnType<typeof funnel>) => f.rows.map((r) => r.count);

describe('approvalFunnel', () => {
   it('counts someone who skipped steps at every step before the one they reached', () => {
      const f = funnel({ people: [person('a'), person('b', { loan_access_status: 'approved' })] });
      expect(counts(f)).toEqual([2, 1, 1, 1, 1, 0, 0]);
      for (const r of f.rows) expect(r.fromBefore ?? 0).toBeLessThanOrEqual(1);
   });
   it('leaves out test, team and lender accounts and older sign-ups', () => {
      const people = [
         person('a'),
         person('b', { is_test: true }),
         person('c', { user_role: 'lender' }),
         person('56c16e1c-0000'),
         person('d', { created_at: at(-days(40)) })
      ];
      expect(counts(funnel({ people }))[0]).toBe(1);
      expect(counts(funnel({ people }, 90))[0]).toBe(2);
   });
   it('names the biggest drop', () => {
      const f = funnel({ people: ['a', 'b', 'c', 'd'].map((id) => person(id)), screened: ['a'] });
      expect(f.biggestDrop?.key).toBe('screened');
      expect(funnelTakeaway(f)).toBe('Biggest drop: 3 of 4 (75%) signed up but have not sent their pre-screening.');
   });
   it('does not call an open loan that is not due a drop, and counts only the first loan', () => {
      const f = funnel({
         people: ['a', 'b', 'c'].map((id) => person(id)),
         loans: [
            loan('a'),
            loan('b', { due_date: at(-days(4)) }),
            loan('c', { repayment_status: 'Paid' }),
            loan('c', { funded_at: at(-days(1)), due_date: at(-1) })
         ]
      });
      expect(counts(f)).toEqual([3, 3, 3, 3, 3, 3, 1]);
      expect(f.rows[6].lost).toBe(1);
      expect(f.stillPaying).toBe(1);
      expect(funnelTakeaway(f)).toContain('1 of 3 (33%) got a first loan and are late');
   });
   it('does not count a loan the team closed as paid back', () => {
      const f = funnel({ people: [person('a')], loans: [loan('a', { repayment_status: 'Paid', offplatform_settled_at: at(-1) })] });
      expect(counts(f)[6]).toBe(0);
   });
   it('says nothing with nobody in it', () => {
      expect(funnelTakeaway(funnel({}))).toBe('');
   });
});

describe('requestsFlow', () => {
   const sent = (hours: number, funded: number | null, over = {}) => ({
      borrower_user_id: 'a',
      created_at: at(hours),
      funded_at: funded == null ? null : at(funded),
      borrower: { is_test: false },
      ...over
   });
   it('reads when a removed request was sent from its tracking id', () => {
      expect(askedAt(`LOAN-${NOW}-abc1234`)).toBe(NOW);
      expect(askedAt('other')).toBeNaN();
      expect(askedAt(null)).toBeNaN();
   });
   it('puts each request on the day it was sent', () => {
      const flow = requestsFlow(
         {
            loans: [
               sent(-1, null),
               sent(-26, -25),
               sent(-50, -47),
               sent(-2, -1, { borrower: { is_test: true } }),
               sent(-days(45), -days(44))
            ],
            removed: [
               { user_id: 'b', tracking_id: `LOAN-${NOW - 26 * HOUR}-abc1234`, is_test: false },
               { user_id: 'c', tracking_id: `LOAN-${NOW}-abc1234`, is_test: true },
               { user_id: 'd', tracking_id: 'other', is_test: false }
            ]
         },
         NOW
      );
      expect(flow.days).toHaveLength(30);
      expect(flow.days.at(-1)).toMatchObject({ label: 'Oct 10', approved: 0, removed: 0, waiting: 1 });
      expect(flow.days.at(-2)).toMatchObject({ approved: 1, removed: 1, waiting: 0 });
      expect(flow.totals).toEqual({ approved: 2, removed: 1, waiting: 1 });
      expect(flow.medianMs).toBe(2 * HOUR);
      expect(requestsTakeaway(flow)).toBe(
         '2 of 4 requests approved (50%). Half of those had the money within 2 hours of asking. 1 still waiting.'
      );
   });
});

describe('stageBars', () => {
   const user = (id: string, over: Partial<StagePerson> = {}): StagePerson => ({
      id,
      user_role: 'borrower',
      activeLoanCount: 0,
      overdueLoanCount: 0,
      openRequestCount: 0,
      borrowedLoanCount: 1,
      loan_access_status: 'approved',
      outstandingDue: 0,
      lastLoanAt: null,
      created_at: null,
      ...over
   });
   const users = [user('a', { activeLoanCount: 1 }), user('b', { activeLoanCount: 1, overdueLoanCount: 1 }), user('c')];
   it('matches the chips and leaves Everyone out', () => {
      const chips = stageCounts(users);
      expect(stageBars(users).map((b) => [b.key, b.count])).toEqual(
         STAGES.filter((s) => s.key !== 'everyone').map((s) => [s.key, chips[s.key]])
      );
   });
   it('says how many owe and how many are late', () => {
      expect(stagesTakeaway(users)).toBe('3 people in this list. 2 owe money now, and 1 of them is overdue (50%).');
      expect(stagesTakeaway([user('c')])).toBe('1 person in this list. Nobody owes money right now.');
      expect(stagesTakeaway([])).toBe('');
   });
});
