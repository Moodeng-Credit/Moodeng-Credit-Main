import { describe, expect, it } from 'vitest';

import {
   autoPayLoans,
   curveRows,
   loansRate,
   moneyBack,
   newBorrowers,
   paidCurve,
   paidRate,
   type RepayLoanRow,
   repayLoans,
   repaymentPicture
} from '@/app/admin/repaymentModel';

const NOW = Date.parse('2026-12-22T04:00:00Z');
const loan = (
   id: string,
   user: string,
   funded: string,
   due: string,
   repaidAt: string | null,
   more: Partial<RepayLoanRow> = {}
): RepayLoanRow => ({
   id,
   borrower_user_id: user,
   loan_amount: 20,
   total_repayment_amount: 22,
   repaid_amount: repaidAt ? 22 : 0,
   repayment_status: repaidAt ? 'Paid' : 'Unpaid',
   repayment_schedule: null,
   funded_at: `${funded}T04:00:00Z`,
   due_date: `${due}T00:00:00Z`,
   due_timezone: 'Asia/Manila',
   due_moved_days: null,
   repaid_at: repaidAt ? `${repaidAt}T04:00:00Z` : null,
   borrower: {
      username: `sample_${user}`,
      created_at: user.startsWith('old') ? '2026-08-01T00:00:00Z' : '2026-11-10T00:00:00Z',
      is_test: false
   },
   ...more
});

describe('repayment numbers on the admin home', () => {
   it('the curve matches the worked example in R (survival::aml, "Maintained" group)', () => {
      const days = [9, 13, -13, 18, 23, -28, 31, 34, -45, 48, -161]; // minus = still open that day ("+" in R)
      const curve = paidCurve(days.map((d) => ({ day: Math.abs(d), paid: d > 0 })));
      const open = (day: number) => Number((1 - curve.find((p) => p.day === day)!.paid).toFixed(3));
      // summary(survfit(Surv(time, status) ~ 1, aml[aml$x == "Maintained", ]))
      expect([9, 13, 18, 23, 31, 34, 48].map(open)).toEqual([0.909, 0.818, 0.716, 0.614, 0.491, 0.368, 0.184]);
   });

   it('the 95% range is the Wilson one', () => {
      const r = paidRate(2, 7);
      expect([r.rate!, r.low, r.high].map((n) => Number(n.toFixed(3)))).toEqual([0.286, 0.082, 0.641]);
      expect(paidRate(0, 0).rate).toBeNull();
   });

   it('groups loans, counts only the ones whose due day has ended, and leaves test accounts out', () => {
      const rows = [
         loan('a', 'n1', '2026-11-12', '2026-12-01', '2026-11-30'),
         loan('b', 'n1', '2026-12-02', '2026-12-15', null),
         loan('c', 'n2', '2026-11-12', '2026-12-22', null), // due today: not late yet
         loan('d', 'old1', '2026-11-12', '2026-12-10', '2026-12-12'),
         loan('e', 'old1', '2026-10-01', '2026-10-20', '2026-10-20'), // before Nov 1
         loan('f', 'n3', '2026-11-12', '2026-12-01', null, { borrower: { username: 't', created_at: '2026-11-10', is_test: true } })
      ];
      const loans = repayLoans(rows, NOW);
      expect(loans.map((l) => [l.id, l.group, l.cameDue, l.day])).toEqual([
         ['a', 'new_first', true, -1],
         ['b', 'new_later', true, 7],
         ['c', 'new_first', false, 0],
         ['d', 'older', true, 2]
      ]);
      expect(loansRate(loans.filter((l) => l.cameDue))).toMatchObject({ paid: 2, of: 3 });
   });

   it('counts a person once: repaid the first loan, late on the second = late', () => {
      const people = newBorrowers(
         repayLoans(
            [
               loan('a', 'n1', '2026-11-12', '2026-12-01', '2026-11-30'),
               loan('b', 'n1', '2026-12-02', '2026-12-15', null),
               loan('c', 'n2', '2026-11-12', '2026-12-05', null),
               loan('d', 'n3', '2026-11-12', '2026-12-05', '2026-12-05'),
               loan('e', 'n4', '2026-12-12', '2027-01-12', null)
            ],
            NOW
         )
      );
      expect(people.map((p) => [p.name, p.standing, p.late])).toEqual([
         ['sample_n1', 'paid_then_late', 22],
         ['sample_n2', 'never_paid', 22],
         ['sample_n3', 'paid_all', 0]
      ]);
   });

   it('a loan in parts: a missed part is late from its own day, and only parts due so far count as due', () => {
      const parts = (paid: number) =>
         loan('p', 'old1', '2026-11-06', '2027-01-11', null, {
            loan_amount: 50,
            total_repayment_amount: 60,
            repaid_amount: paid,
            repayment_schedule: [
               { due: '2026-11-22', amount: 20 },
               { due: '2026-12-11', amount: 20 },
               { due: '2027-01-11', amount: 20 }
            ]
         });
      const [late] = repayLoans([parts(20)], NOW);
      expect(late).toMatchObject({ cameDue: true, paid: false, day: 11, dueNow: 40, backNow: 20, late: 20 });
      const [onTrack] = repayLoans([parts(40)], NOW);
      expect(onTrack).toMatchObject({ cameDue: false, dueNow: 40, backNow: 40 });
   });

   it('money back against the share that only recovers what was lent', () => {
      const loans = repayLoans(
         [loan('a', 'n1', '2026-11-12', '2026-12-01', '2026-11-30'), loan('b', 'n2', '2026-11-12', '2026-12-02', null)],
         NOW
      );
      const m = moneyBack(loans);
      expect(m).toMatchObject({ due: 44, back: 22, share: 0.5 });
      expect(m.breakEven).toBeCloseTo(0.909, 3);
   });

   it("a group's line stops where its loans stop being watched", () => {
      const rows = curveRows(
         repayLoans([loan('a', 'n1', '2026-11-12', '2026-12-10', '2026-12-12'), loan('b', 'old1', '2026-11-12', '2026-12-02', null)], NOW)
      );
      expect(rows.find((r) => r.day === 1)).toMatchObject({ new_first: 0, older: 0, new_later: null });
      expect(rows.find((r) => r.day === 2)).toMatchObject({ new_first: 1 });
      expect(rows.find((r) => r.day === 3)).toMatchObject({ new_first: null, older: 0 });
   });

   it('auto-pay keys: newest key per open loan, and which end too early', () => {
      const rows = [
         loan('a', 'n1', '2026-12-02', '2027-01-23', null),
         loan('b', 'n2', '2026-12-02', '2027-01-10', null),
         loan('c', 'n3', '2026-12-02', '2027-01-10', null),
         loan('d', 'n4', '2026-11-12', '2026-12-01', null), // late, key ends in 5 days
         loan('e', 'n5', '2026-11-12', '2026-12-01', '2026-12-01'),
         loan('f', 'old1', '2026-09-25', '2026-11-24', null), // given before Nov 1: not in this panel
         loan('g', '56c16e1c-team', '2026-12-03', '2027-01-06', null) // team account
      ];
      const key = (loan_id: string, day: string) => ({ loan_id, valid_until: `${day}T04:00:00Z` });
      const { open, withKey } = autoPayLoans(
         rows,
         [
            key('a', '2027-01-18'),
            key('b', '2027-01-05'),
            key('b', '2027-02-24'),
            key('c', '2026-12-20'),
            key('d', '2026-12-27'),
            key('e', '2027-02-01'),
            key('f', '2027-02-01'),
            key('g', '2027-02-01')
         ],
         NOW
      );
      expect(open).toBe(4);
      expect(withKey.map((k) => [k.loanId, k.spare, k.endsEarly])).toEqual([
         ['a', -5, true],
         ['d', 26, true],
         ['b', 45, false]
      ]);
   });

   it('scammed people are out with all their loans; a marked loan is out alone, and still was their first one', () => {
      const rows = [
         loan('a', 'n1', '2026-11-12', '2026-12-01', '2026-11-30'),
         loan('b', 'n1', '2026-12-02', '2026-12-15', null),
         loan('c', 'n2', '2026-11-12', '2026-12-10', null),
         loan('d', 'n2', '2026-11-20', '2026-12-12', '2026-12-12'),
         loan('e', 'n3', '2026-11-20', '2026-12-30', null)
      ];
      const keys = [
         { loan_id: 'b', valid_until: '2026-12-23T00:00:00Z' },
         { loan_id: 'e', valid_until: '2027-02-01T00:00:00Z' }
      ];
      const now = repaymentPicture(rows, keys, NOW, { scammed: new Set(['n1']), marked: new Map([['c', 'separate']]) });
      expect(now.due.map((l) => [l.id, l.group])).toEqual([['d', 'new_later']]);
      expect(now.people.map((p) => [p.userId, p.standing])).toEqual([['n2', 'paid_all']]);
      expect(now.leftOut).toEqual([
         { userId: 'n1', name: 'sample_n1', why: 'scammed', loans: 2, cameDue: 2, paid: 1 },
         { userId: 'n2', name: 'sample_n2', why: 'separate', loans: 1, cameDue: 1, paid: 0 }
      ]);
      // Their loan is not in "1 of 1", but a key that stops too early is still named.
      expect([now.auto.open, now.auto.withKey.map((k) => k.loanId), now.auto.earlyLeftOut.map((k) => k.loanId)]).toEqual([1, ['e'], ['b']]);

      const everyone = repaymentPicture(rows, keys, NOW);
      expect([everyone.due.length, everyone.leftOut, everyone.auto.open, everyone.auto.earlyLeftOut]).toEqual([4, [], 3, []]);
   });
});
