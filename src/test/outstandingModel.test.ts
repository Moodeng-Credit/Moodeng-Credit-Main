import { describe, expect, it } from 'vitest';

import {
   bookingRows,
   type BookingScreen,
   type BookingUser,
   type NextLoan,
   nextLoanRows,
   type NextUser
} from '@/app/admin/outstandingModel';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const screen = (id: string, userId: string | null, decidedAt: string, extra: Partial<BookingScreen> = {}): BookingScreen => ({
   id,
   name: id,
   score: 80,
   userId,
   decidedAt,
   decidedBy: 'Emma',
   createdAt: decidedAt,
   bookNudges: 0,
   bookNudgedAt: null,
   ...extra
});
const user = (id: string, extra: Partial<BookingUser> = {}): BookingUser => ({
   id,
   loanAccessStatus: 'none',
   callStartsAt: null,
   bookingUid: null,
   callOutcome: null,
   messenger: true,
   whatsapp: false,
   username: id,
   ...extra
});

describe('waiting to book', () => {
   it('keeps good fits with no call, drops approved/rejected, passed calls next, booked last', () => {
      const rows = bookingRows(
         [
            screen('a', 'ua', '2026-12-02T00:00:00Z'),
            screen('b', 'ub', '2026-11-29T00:00:00Z'),
            screen('c', 'uc', '2026-12-01T00:00:00Z'),
            screen('d', 'ud', '2026-12-01T00:00:00Z'),
            screen('e', 'ue', '2026-12-01T00:00:00Z'),
            screen('f', null, '2026-12-01T00:00:00Z')
         ],
         [
            user('ua'),
            user('ub'),
            user('uc', { loanAccessStatus: 'approved' }),
            user('ud', { callStartsAt: '2026-12-04T03:00:00Z' }),
            user('ue', { callStartsAt: '2026-12-02T03:00:00Z' })
         ],
         NOW
      );
      expect(rows.map((r) => [r.id, r.stage])).toEqual([
         ['b', 'not_booked'],
         ['a', 'not_booked'],
         ['e', 'call_passed'],
         ['f', 'no_account'],
         ['d', 'booked']
      ]);
      expect(rows[0].waitingDays).toBe(4);
   });

   it('one row per person, their newest pre-screening', () => {
      const rows = bookingRows([screen('old', 'u', '2026-11-20T00:00:00Z'), screen('new', 'u', '2026-12-01T00:00:00Z')], [user('u')], NOW);
      expect(rows.map((r) => r.id)).toEqual(['new']);
   });
});

const nu = (id: string, cs = 30): NextUser => ({ id, name: id, username: id, cs, paused: false, accountStatus: 'active', market: 'PH' });
const loan = (id: string, userId: string, extra: Partial<NextLoan> = {}): NextLoan => ({
   id,
   userId,
   amount: 20,
   loanStatus: 'Lent',
   repaymentStatus: 'Paid',
   repaidAt: '2026-12-01T00:00:00Z',
   createdAt: '2026-11-20T00:00:00Z',
   refundedAt: null,
   ...extra
});

describe('repaid → next loan', () => {
   it('lists repaid borrowers with nothing out: asked, then spin, then ready', () => {
      const rows = nextLoanRows(
         [nu('ready'), nu('asked'), nu('spin'), nu('owes'), nu('never')],
         [
            loan('1', 'ready'),
            loan('2', 'asked'),
            loan('3', 'asked', {
               loanStatus: 'Requested',
               repaymentStatus: 'Unpaid',
               repaidAt: null,
               amount: 40,
               createdAt: '2026-12-03T01:00:00Z'
            }),
            loan('4', 'spin'),
            loan('5', 'owes'),
            loan('6', 'owes', { repaymentStatus: 'Unpaid', repaidAt: null }),
            loan('7', 'never', { repaymentStatus: 'Unpaid', repaidAt: null })
         ],
         [{ userId: 'spin', unlocksAt: '2026-12-04T01:00:00Z', heldReason: null, appliedAt: null }],
         [{ userId: 'ready', verdict: 'ready', createdAt: '2026-12-01T00:00:00Z', reasons: 'on time' }],
         NOW
      );
      expect(rows.map((r) => [r.userId, r.stage])).toEqual([
         ['asked', 'asked'],
         ['spin', 'spin'],
         ['ready', 'ready']
      ]);
      expect(rows[0].asked?.amount).toBe(40);
      expect(rows[2].read?.verdict).toBe('ready');
      expect(rows[2].daysSinceRepaid).toBe(2);
   });

   it('started-but-unsent requests and unclaimed limit raises come between asked and ready', () => {
      const rows = nextLoanRows(
         [nu('ready'), nu('draft'), nu('claim')],
         [loan('1', 'ready'), loan('2', 'draft'), loan('3', 'claim')],
         [],
         [],
         NOW,
         [{ userId: 'draft', amount: 30, updatedAt: '2026-12-02T00:00:00Z' }],
         [{ userId: 'claim', amount: 5, earnedAt: '2026-12-02T00:00:00Z' }]
      );
      expect(rows.map((r) => [r.userId, r.stage])).toEqual([
         ['draft', 'draft'],
         ['claim', 'claim'],
         ['ready', 'ready']
      ]);
      expect(rows[0].draft?.amount).toBe(30);
   });
});
