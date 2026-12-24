import { describe, expect, it } from 'vitest';

import type { ComingDueLoan } from '@/app/admin/adminSupabase';
import { contactFirst, contactOrder } from '@/app/admin/comingDueModel';
import { type ForecastLoanRow, moneyForecast } from '@/app/admin/moneyForecastModel';

const NOW = Date.parse('2026-12-24T04:00:00Z');
const CODE = 'code-id';
/** Made-up loans. `who`: m… = signed up with the code, n… = other new borrower, o… = older. */
const loan = (
   id: string,
   who: string,
   funded: string,
   due: string,
   repaidAt: string | null,
   more: Partial<ForecastLoanRow> = {}
): ForecastLoanRow => ({
   id,
   borrower_user_id: `${who}-sample-user`,
   total_repayment_amount: 22,
   repaid_amount: repaidAt ? 22 : 0,
   repayment_schedule: null,
   funded_at: `${funded}T04:00:00Z`,
   due_date: `${due}T00:00:00Z`,
   due_timezone: 'Asia/Manila',
   repaid_at: repaidAt ? `${repaidAt}T04:00:00Z` : null,
   refunded_at: null,
   borrower: {
      created_at: who.startsWith('o') ? '2026-08-01T00:00:00Z' : '2026-11-10T00:00:00Z',
      is_test: false,
      redeemed_referral_code_id: who.startsWith('m') ? CODE : null
   },
   ...more
});
const run = (rows: ForecastLoanRow[], covered: Array<[string, string]> = []) =>
   moneyForecast({ rows, covered: new Map(covered), mahjidCodeId: CODE }, NOW);
const group = (f: ReturnType<typeof run>, id: string) => f.groups.find((g) => g.group === id)!;

describe('money we can expect back', () => {
   it('expects the share the past gives, with small new groups leaning on all new borrowers', () => {
      const f = run([
         loan('a', 'm1', '2026-11-12', '2026-12-01', null),
         loan('b', 'm2', '2026-11-12', '2026-12-01', '2026-11-30'),
         loan('c', 'n1', '2026-11-12', '2026-12-01', '2026-12-01'),
         loan('d', 'n2', '2026-11-12', '2026-12-01', '2026-12-03'),
         loan('e', 'm3', '2026-12-10', '2026-12-30', null)
      ]);
      const mahjid = group(f, 'mahjid');
      expect(mahjid.bands.last.past).toMatchObject({ of: 2, unpaid: 1, weight: 7 });
      // (1 not paid + 5 x the 1 in 4 of all new borrowers) / (2 + 5)
      expect(mahjid.bands.last.past.share).toBeCloseTo(2.25 / 7);
      expect(mahjid).toMatchObject({ loans: 1, owed: 22 });
      expect(f.expected).toBeCloseTo(22 * (1 - 2.25 / 7));
      expect(f.low).toBeGreaterThanOrEqual(0);
      expect(f.low).toBeLessThan(f.expected);
      expect(f.high).toBe(22);
      expect(f.late).toEqual({ loans: 1, owed: 22 });
   });

   it('an old loan we closed was not paid back if its due day was over, and says nothing if it was not', () => {
      const closed = { repaid_amount: 22, refunded_at: '2026-12-20T00:00:00Z' };
      const rows = [
         loan('late', 'm1', '2026-11-12', '2026-12-01', null, closed),
         loan('early', 'm2', '2026-11-12', '2026-12-22', null, closed)
      ];
      const f = run(rows, [
         ['late', '2026-12-20T00:00:00Z'],
         ['early', '2026-12-20T00:00:00Z']
      ]);
      expect(group(f, 'mahjid').bands.early.past).toMatchObject({ of: 1, unpaid: 1 });
      expect(f).toMatchObject({ loans: 0, owed: 0, late: { loans: 0, owed: 0 } });
      // The same rows without a plan are plain refunds: left out.
      expect(group(run(rows), 'mahjid').bands.early.past.of).toBe(0);
   });

   it('nothing is expected from a loan that is behind on a part', () => {
      const schedule = [
         { due: '2026-12-10', amount: 40 },
         { due: '2027-01-10', amount: 40 }
      ];
      const parts = (paid: number) =>
         run([
            loan('a', 'o1', '2026-11-12', '2027-01-10', null, {
               total_repayment_amount: 80,
               repaid_amount: paid,
               repayment_schedule: schedule
            })
         ]);
      expect(parts(10)).toMatchObject({ loans: 0, owed: 0, late: { loans: 1, owed: 70 } });
      expect(parts(40)).toMatchObject({ loans: 1, owed: 40, late: { loans: 0, owed: 0 } });
   });

   it('a late loan the team left out is not in the late note, but still counts in how often loans fail', () => {
      const rows = [loan('a', 'm1', '2026-11-12', '2026-12-01', null), loan('b', 'm2', '2026-11-12', '2026-12-02', null)];
      const f = moneyForecast({ rows, covered: new Map(), mahjidCodeId: CODE, leftOut: new Set(['b']) }, NOW);
      expect(run(rows).late).toEqual({ loans: 2, owed: 44 });
      expect(f.late).toEqual({ loans: 1, owed: 22 });
      expect(group(f, 'mahjid').bands.last.past).toMatchObject({ of: 2, unpaid: 2 });
   });

   it('the last week starts 7 days before the due day, and a loan due today is not late', () => {
      const f = run([
         loan('a', 'o1', '2026-12-01', '2026-12-24', null),
         loan('b', 'o2', '2026-12-01', '2026-12-31', null),
         loan('c', 'o3', '2026-12-01', '2027-01-01', null)
      ]);
      expect(group(f, 'older').bands.last.loans).toBe(2);
      expect(group(f, 'older').bands.early.loans).toBe(1);
      // No past loan at all: no division by zero.
      expect(f).toMatchObject({ loans: 3, owed: 66, expected: 66, low: 66, high: 66 });
   });

   it('leaves out our team, test accounts and unfinished rows', () => {
      const team = loan('a', 'o1', '2026-12-01', '2026-12-30', null, { borrower_user_id: '56c16e1c-team' });
      const test = loan('b', 'o2', '2026-12-01', '2026-12-30', null);
      const f = run([
         team,
         { ...test, borrower: { ...test.borrower!, is_test: true } },
         { ...test, borrower: null },
         { ...test, due_date: null }
      ]);
      expect(f).toMatchObject({ loans: 0, owed: 0 });
   });
});

describe('coming due: who to contact first', () => {
   const due = (id: string, days: number, joined: string | null) =>
      ({ id, days_until_due: days, borrower: { id: `sample-${id}`, created_at: joined } }) as ComingDueLoan;
   const NEW = '2026-11-10T00:00:00Z';
   const OLD = '2026-08-10T00:00:00Z';

   it('puts new borrowers in their last 7 days on top and keeps the due-date order otherwise', () => {
      const loans = [
         due('late', -2, NEW),
         due('old1', 0, OLD),
         due('new1', 1, NEW),
         due('old2', 3, OLD),
         due('new2', 7, NEW),
         due('new3', 8, NEW)
      ];
      expect(contactOrder(loans).map((l) => l.id)).toEqual(['new1', 'new2', 'late', 'old1', 'old2', 'new3']);
   });

   it('says nothing about late loans, unknown sign-up days or our own team', () => {
      expect(contactFirst(due('a', -1, NEW))).toBe(false);
      expect(contactFirst(due('b', 2, null))).toBe(false);
      expect(contactFirst({ ...due('c', 2, NEW), borrower: null })).toBe(false);
      expect(contactFirst({ ...due('d', 2, NEW), borrower: { id: '56c16e1c-team', created_at: NEW } as ComingDueLoan['borrower'] })).toBe(
         false
      );
   });
});
