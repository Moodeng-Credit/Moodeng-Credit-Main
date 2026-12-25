import { describe, expect, it } from 'vitest';

import {
   buildAccessRequestEvents,
   buildAuditEvents,
   buildLoanEvents,
   buildRejectionEvent,
   buildUserEvents,
   dropDoubles
} from '@/app/admin/adminLiveData';

const req = (over: Record<string, unknown>) => ({
   id: 'r1',
   user_id: 'u1',
   created_at: '2026-11-01T00:00:00Z',
   expires_at: '2026-11-03T00:00:00Z',
   decided_at: '2026-11-02T00:00:00Z',
   ...over
});

describe('borrower history', () => {
   it('keeps who decided when it is a name, never as an account id', () => {
      const [, decided] = buildAccessRequestEvents([req({ status: 'approved', decided_by: '@host' })]);
      expect(decided).toMatchObject({ label: 'Approved', actorId: null, actorName: '@host' });
   });

   it('says a missed call and a released slot in words', () => {
      expect(buildAccessRequestEvents([req({ status: 'no_show', decided_by: '@host' })])[1].label).toBe('Missed the call');
      expect(buildAccessRequestEvents([req({ status: 'expired', decided_by: 'unconfirmed-slot-released' })])[1]).toMatchObject({
         label: 'Call slot released, never confirmed',
         actorName: null
      });
   });

   it('leaves out the risk rows the system writes by itself', () => {
      const logs = [
         { id: 1, created_at: '2026-11-01T00:00:00Z', action: 'update', target_table: 'admin_risk_profiles' },
         { id: 2, created_at: '2026-11-01T00:00:00Z', action: 'extend_loan', target_table: 'loans' }
      ];
      expect(buildAuditEvents(logs, []).map((e) => e.label)).toEqual(['Extend loan']);
   });

   it('says what was done in plain words, never the name of a table', () => {
      const log = (id: number, action: string, target_table: string) => ({ id, created_at: '2026-11-01T00:00:00Z', action, target_table });
      const logs = [
         { ...log(1, 'loan_not_counted', 'loans'), after: 'scam' },
         // The same action with nothing after it: the mark was taken off again.
         { ...log(5, 'loan_not_counted', 'loans'), after: null },
         log(2, 'insert', 'admin_account_restrictions'),
         log(3, 'insert', 'admin_integrity_runs'),
         log(4, 'update', 'some_table')
      ];
      expect(buildAuditEvents(logs, []).map((e) => [e.label, e.detail])).toEqual([
         ['Loan marked “not counted”', null],
         ['Loan counted again', null],
         ['Account restricted', null],
         ['Update', 'some table']
      ]);
   });

   it('shows Approved once, the line that says who', () => {
      const events = dropDoubles([
         ...buildUserEvents({ id: 'u1', loan_access_approved_at: '2026-11-02T00:01:00Z' }),
         ...buildAccessRequestEvents([req({ status: 'approved', decided_by: '@host' })])
      ]);
      expect(events.filter((e) => e.label === 'Approved').map((e) => e.actorName)).toEqual(['@host']);
   });

   it('an old loan the Mahjid program closed is not a refund', () => {
      const at = '2026-12-24T05:00:00Z';
      const loan = { id: 'l', borrower_user_id: 'u1', loan_amount: 15, loan_status: 'Lent', repayment_status: 'Paid', refunded_at: at };
      expect(buildLoanEvents([{ ...loan, offplatform_settled_at: at }]).map((e) => [e.label, e.status])).toEqual([
         ['Old loan closed, still to repay', 'closed_owing']
      ]);
      expect(buildLoanEvents([loan]).map((e) => e.label)).toEqual(['Refunded']);
   });

   it('a late repayment and a missed part say so', () => {
      const loan = { id: 'l', borrower_user_id: 'u1', loan_amount: 50, loan_status: 'Lent', funded_at: '2026-10-01T00:00:00Z' };
      const late = buildLoanEvents([
         {
            ...loan,
            repayment_status: 'Paid',
            due_date: '2026-10-20T00:00:00Z',
            due_timezone: 'Asia/Manila',
            repaid_at: '2026-10-22T00:00:00Z'
         }
      ]);
      expect(late.at(-1)?.label).toBe('Repaid late');
      const part = buildLoanEvents([
         {
            ...loan,
            repayment_status: 'Partial',
            due_date: '2099-01-20T00:00:00Z',
            due_timezone: 'Asia/Manila',
            repaid_amount: 20,
            repayment_schedule: [
               { due: '2026-10-10', amount: 20 },
               { due: '2026-11-10', amount: 20 },
               { due: '2099-01-20', amount: 15 }
            ]
         }
      ]);
      expect(part.at(-1)).toMatchObject({ label: 'A part went overdue', at: '2026-11-10T00:00:00.000Z' });
   });
});

describe('buildRejectionEvent', () => {
   const user = { id: 'u1', loan_access_status: 'rejected' };

   it('uses the pre-screening decision when the request never said it', () => {
      const [e] = buildRejectionEvent(
         user,
         [],
         [{ team_decision: 'not_fit', team_decided_at: '2026-11-05T00:00:00Z', team_decided_by: '@host', team_reason: 'Vague answers' }],
         null
      );
      expect(e).toMatchObject({ label: 'Rejected', at: '2026-11-05T00:00:00Z', actorName: '@host', detail: 'Vague answers' });
   });

   it('no saved date: still says rejected, with the saved reason', () => {
      const [e] = buildRejectionEvent({ ...user, loan_access_reject_reason: 'missed_calls' }, [], [], null);
      expect(e).toMatchObject({ at: '', detail: 'missed their calls' });
   });

   it('adds nothing when the request already shows it, or they are not rejected', () => {
      const declined = buildAccessRequestEvents([req({ status: 'rejected', decided_by: '@host' })]);
      expect(buildRejectionEvent(user, declined, [], null)).toEqual([]);
      expect(buildRejectionEvent({ id: 'u1', loan_access_status: 'approved' }, [], [], null)).toEqual([]);
   });

   it('approved first, rejected later: the old decline does not hide it', () => {
      const events = [
         ...buildAccessRequestEvents([req({ status: 'rejected', decided_by: '@host' })]),
         ...buildAccessRequestEvents([req({ id: 'r2', status: 'approved', decided_at: '2026-11-10T00:00:00Z', decided_by: '@host' })])
      ];
      expect(buildRejectionEvent(user, events, [], '2026-11-20T00:00:00Z')[0]).toMatchObject({
         at: '2026-11-20T00:00:00Z',
         detail: 'linked to another account'
      });
   });
});
