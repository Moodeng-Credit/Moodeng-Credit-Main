import { describe, expect, it, vi } from 'vitest';

import { homeMoney } from '@/app/admin/adminHomeModel';
import { deriveLoanStatus } from '@/app/admin/adminStatus';
import { buildBorrowerContactRows } from '@/app/admin/adminSupabase';
import { daysPastDue, dueNow, isLateAt, isLoanLate, lateOwed, partText } from '@/app/admin/lateRule';
import { dueByPerson } from '@/app/admin/usersDirectory/personRowModel';
import { daysLate } from '@/app/admin/WhatsAppPersonCard';

vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: vi.fn(), isSupabaseBrowserConfigured: () => false }));

const DUE = '2026-12-25T00:00:00+00:00';
const at = (iso: string) => Date.parse(iso);
const loan = (more: object = {}) => ({
   borrower_user_id: 'a',
   total_repayment_amount: 22,
   repaid_amount: 0,
   repayment_status: 'Unpaid',
   funded_at: '2026-12-01T00:00:00Z',
   due_date: DUE,
   due_timezone: 'Asia/Manila',
   ...more
});

describe('admin: late only when the due day is over where they live', () => {
   it('is not late at 8 am, noon or one minute to midnight in Manila on the due day, and late at midnight', () => {
      for (const now of ['2026-12-25T00:00:01Z', '2026-12-25T04:00:00Z', '2026-12-25T15:59:00Z']) {
         expect(isLateAt(DUE, 'Asia/Manila', at(now))).toBe(false);
         expect(daysPastDue(DUE, 'Asia/Manila', at(now))).toBe(0);
      }
      expect(isLateAt(DUE, 'Asia/Manila', at('2026-12-25T16:00:00Z'))).toBe(true);
      expect(daysPastDue(DUE, 'Asia/Manila', at('2026-12-25T16:00:00Z'))).toBe(1);
   });

   it("goes by the borrower's own time zone, and Manila when there is none", () => {
      const now = at('2026-12-25T18:00:00Z');
      expect(isLateAt(DUE, 'Asia/Riyadh', now)).toBe(false);
      expect(isLateAt(DUE, 'Asia/Tokyo', at('2026-12-25T15:00:00Z'))).toBe(true);
      expect(isLateAt(DUE, null, now)).toBe(true);
      expect(isLateAt(DUE, 'UTC', now)).toBe(true);
   });

   it('says nothing without a due date or a real payment time', () => {
      expect(isLateAt(null, 'Asia/Manila', at('2026-12-25T18:00:00Z'))).toBe(false);
      expect(isLateAt(DUE, 'Asia/Manila', NaN)).toBe(false);
      expect(daysPastDue(undefined, null)).toBeNull();
      expect(daysPastDue('not a date', null)).toBeNull();
   });

   it('Home and Users agree: due today is not late money', () => {
      const noon = at('2026-12-25T04:00:00Z');
      const nextDay = at('2026-12-25T16:00:00Z');
      expect(homeMoney([loan()], noon)).toMatchObject({ outstanding: 22, late: 0, borrowersLate: 0 });
      expect(dueByPerson([loan()], noon).get('a')).toMatchObject({ days: 0, lateAmount: 0 });
      expect(homeMoney([loan()], nextDay)).toMatchObject({ late: 22, borrowersLate: 1 });
      expect(dueByPerson([loan()], nextDay).get('a')).toMatchObject({ days: -1, lateAmount: 22 });
      const riyadh = loan({ due_timezone: 'Asia/Riyadh' });
      expect(homeMoney([riyadh], nextDay).late).toBe(0);
      expect(dueByPerson([riyadh], nextDay).get('a')?.lateAmount).toBe(0);
   });

   it('somebody who paid on the due day did not repay late', () => {
      const users = [{ id: 'a', username: 'a' }];
      const row = (repaid_at: string | null, now: string) => buildBorrowerContactRows(users, [loan({ repaid_at })], [], at(now))[0];
      expect(row('2026-12-25T12:00:00Z', '2026-12-28T00:00:00Z')).toMatchObject({ repaidLateCount: 0, overdueNowCount: 0 });
      expect(row('2026-12-25T16:30:00Z', '2026-12-28T00:00:00Z')).toMatchObject({ repaidLateCount: 1, overdueNowCount: 0 });
      expect(row(null, '2026-12-25T12:00:00Z')).toMatchObject({ repaidLateCount: 0, overdueNowCount: 0 });
      expect(row(null, '2026-12-25T16:30:00Z')).toMatchObject({ overdueNowCount: 1 });
   });
});

describe('admin: a loan paid back in parts is late when a part is missed', () => {
   // $90 in three parts of $30; the loan's own due date is the last part's.
   const SCHEDULE = [
      { due: '2026-12-10', amount: 30 },
      { due: '2027-01-10', amount: 30 },
      { due: '2027-02-10', amount: 30 }
   ];
   const parts = (more: object = {}) =>
      loan({
         loan_status: 'Lent',
         total_repayment_amount: 90,
         repaid_amount: 30,
         repayment_status: 'Partial',
         due_date: '2027-02-10T00:00:00+00:00',
         repayment_schedule: SCHEDULE,
         ...more
      });
   const partDay = at('2027-01-10T15:59:00Z');
   const dayAfter = at('2027-01-10T16:00:00Z');

   it('goes by the next unpaid part: not late on its day, late the day after, for that part only', () => {
      expect(dueNow(parts())).toBe('2027-01-10T00:00:00.000Z');
      expect(partText(parts())).toBe('Part 2 of 3: $30');
      expect(isLoanLate(parts(), partDay)).toBe(false);
      expect(lateOwed(parts(), partDay)).toBe(0);
      expect(isLoanLate(parts(), dayAfter)).toBe(true);
      expect(lateOwed(parts(), dayAfter)).toBe(30);
   });

   it('counts every missed part, takes off what they paid, and never more than is left', () => {
      expect(lateOwed(parts({ repaid_amount: 0 }), dayAfter)).toBe(60);
      expect(lateOwed(parts({ repaid_amount: 40 }), dayAfter)).toBe(20);
      expect(partText(parts({ repaid_amount: 40.5 }))).toBe('Part 2 of 3: $19.50');
      expect(lateOwed(parts(), at('2027-03-01T00:00:00Z'))).toBe(60);
   });

   it('is fine again once the part is paid, and paying ahead is not late', () => {
      expect(isLoanLate(parts({ repaid_amount: 60 }), dayAfter)).toBe(false);
      expect(dueNow(parts({ repaid_amount: 60 }))).toBe('2027-02-10T00:00:00.000Z');
   });

   it('Home, Users, contacts, the status badge and the WhatsApp card agree', () => {
      const users = [{ id: 'a', username: 'a' }];
      const card = {
         amount: 80,
         owed: 60,
         dueDate: '2027-02-10T00:00:00+00:00',
         dueTimezone: 'Asia/Manila',
         repaidAmount: 30,
         fundedAt: null,
         status: 'Partial'
      };
      const contact = (now: number) => buildBorrowerContactRows(users, [parts({ repaid_at: null })], [], now)[0].overdueNowCount;
      expect(homeMoney([parts()], partDay)).toMatchObject({ outstanding: 60, late: 0, borrowersLate: 0 });
      expect(homeMoney([parts()], dayAfter)).toMatchObject({ outstanding: 60, late: 30, borrowersLate: 1 });
      expect(dueByPerson([parts()], partDay).get('a')).toMatchObject({ days: 0, lateAmount: 0 });
      expect(dueByPerson([parts()], dayAfter).get('a')).toMatchObject({ days: -1, lateAmount: 30, date: '2027-01-10T00:00:00.000Z' });
      expect([contact(partDay), contact(dayAfter)]).toEqual([0, 1]);
      expect([deriveLoanStatus(parts(), partDay), deriveLoanStatus(parts(), dayAfter)]).toEqual(['funded', 'overdue']);
      vi.useFakeTimers();
      vi.setSystemTime(dayAfter);
      expect(daysLate({ ...card, schedule: SCHEDULE })).toBe(1);
      expect(daysLate(card)).toBeLessThan(0);
      vi.useRealTimers();
   });

   it('a broken or missing list of parts goes by the loan’s own due date', () => {
      for (const repayment_schedule of [null, undefined, [], [{ due: 'soon', amount: 30 }], 'x']) {
         expect(isLoanLate(parts({ repayment_schedule }), dayAfter)).toBe(false);
         expect(lateOwed(parts({ repayment_schedule }), at('2027-02-10T16:00:00Z'))).toBe(60);
         expect(partText(parts({ repayment_schedule }))).toBeNull();
      }
   });
});
