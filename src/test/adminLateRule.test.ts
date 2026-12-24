import { describe, expect, it, vi } from 'vitest';

import { homeMoney } from '@/app/admin/adminHomeModel';
import { buildBorrowerContactRows } from '@/app/admin/adminSupabase';
import { daysPastDue, isLateAt } from '@/app/admin/lateRule';
import { dueByPerson } from '@/app/admin/usersDirectory/personRowModel';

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
