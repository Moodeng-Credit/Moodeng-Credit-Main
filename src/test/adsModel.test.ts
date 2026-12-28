import { describe, expect, it } from 'vitest';

import { adsEarlyFixture, adsFixture } from '@/app/admin/ads/spendFixtures';
import { borrowersWords, hoursWords, planWords } from '@/app/admin/ads/spendLook';
import {
   ADS_STEPS,
   type AdsReport,
   biggestDrop,
   budgetPlan,
   costOf,
   money,
   share,
   sliceCost,
   startScope,
   stepRows
} from '@/app/admin/ads/spendModel';

const { meta, people } = adsFixture;

describe('Facebook ads: what one person costs at every step', () => {
   it('goes from the ad to the loan paid back, each with its cost and the share that goes on', () => {
      const rows = stepRows(meta, people.all);
      expect(rows.map((row) => row.key)).toEqual(['shown', 'clicks', 'opened', ...ADS_STEPS.map((step) => step.key)]);
      const by = Object.fromEntries(rows.map((row) => [row.key, row]));
      expect(by.account.cost).toBeCloseTo(meta.spend / 436);
      expect(by.messenger.fromBefore).toBeCloseTo(301 / 436);
      expect(by.repaid.cost).toBeCloseTo(meta.spend / 5);
      expect(by.shown.fromBefore).toBeNull();
      // A later step is never cheaper than the one before it. Interviews are apart: not everyone needs one.
      const costs = rows.filter((row) => row.key !== 'booked' && row.key !== 'interview').map((row) => row.cost ?? Infinity);
      expect([...costs].sort((a, b) => a - b)).toEqual(costs);
   });

   it('nobody there yet, or nothing spent: no cost, never $0', () => {
      const rows = stepRows(adsEarlyFixture.meta, adsEarlyFixture.people.all);
      const repaid = rows[rows.length - 1];
      expect([repaid.count, repaid.cost, money(repaid.cost, 'usd', 32)]).toEqual([0, null, '–']);
      expect(stepRows({ ...meta, spend: 0 }, people.all).every((row) => row.cost === null)).toBe(true);
   });

   it('more new accounts than opened pages is not a share above 100%', () => {
      const rows = stepRows({ ...meta, opened: 100 }, people.all);
      expect(rows.find((row) => row.key === 'account')?.fromBefore).toBeNull();
   });

   it('names the biggest drop, but never "not paid back yet" and never from a handful of people', () => {
      expect(biggestDrop(stepRows(meta, people.all))?.key).toBe('finished');
      const few = { account: 100, messenger: 90, finished: 4, booked: 0, interview: 0, approved: 0, request: 0, funded: 0, repaid: 0 };
      expect(biggestDrop(stepRows(meta, few))?.key).toBe('finished');
      expect(biggestDrop(stepRows(meta, { ...few, account: 3, messenger: 1, finished: 1 }))).toBeNull();
   });

   it('interviews still to come are no drop, and a yes without an interview is no share above 100%', () => {
      const some = { account: 20, messenger: 18, finished: 16, booked: 12, interview: 3, approved: 5, request: 5, funded: 5, repaid: 0 };
      expect(biggestDrop(stepRows(meta, some))?.key).toBe('interview');
      expect(biggestDrop(stepRows(meta, some), 6)?.key).toBe('booked');
      expect(stepRows(meta, some).find((row) => row.key === 'approved')?.fromBefore).toBeNull();
   });

   it('what the daily budget gets us: the budget divided by the cost of one', () => {
      const report = { ...adsFixture, dailyBudget: 100, meta: { ...meta, spend: 500 } };
      const some = { account: 100, messenger: 60, finished: 25, booked: 10, interview: 4, approved: 3, request: 3, funded: 2, repaid: 0 };
      const plan = (length: 'day' | 'week' | 'month') =>
         budgetPlan({ ...report, people: { all: some, facebook: some, tagged: some } }, 'all', length).map((row) =>
            planWords(row.people, row.everyDays)
         );
      // New account, finished, booked, interview, got a loan. 500 baht for 2 loans = 250 each = one every 3 days.
      expect(plan('day')).toEqual(['20', '5', '2', '1', '1 every 3 days']);
      expect(plan('month')).toEqual(['600', '150', '60', '24', '12']);
      expect(budgetPlan({ ...report, dailyBudget: 0 }, 'all', 'day').every((row) => row.people === null)).toBe(true);
      const nobody = budgetPlan(adsEarlyFixture, 'all', 'month').find((row) => row.key === 'funded')!;
      expect([nobody.cost, nobody.people]).toEqual([null, null]);
   });

   it('says how long people take in plain words', () => {
      expect([0.4, 1, 5.2, 30, 52, null].map(hoursWords)).toEqual(['24 minutes', '1 hour', '5 hours', '30 hours', '2 days', '–']);
   });

   it('the cost of one: everyone is the cheapest, only our ad tag the dearest, from Facebook in between', () => {
      const cost = (scope: 'facebook' | 'all' | 'tagged') => costOf(adsFixture, scope, 'account')!;
      expect(cost('all')).toBeLessThan(cost('facebook'));
      expect(cost('facebook')).toBeLessThan(cost('tagged'));
      expect(costOf(adsEarlyFixture, 'facebook', 'repaid')).toBeNull();
   });

   it('says where the funded people came from, and never calls it the ad without the tag', () => {
      const words = (all: number, facebook: number, tagged: number) => {
         const some = (funded: number) => ({ ...adsFixture.people.all, funded });
         return borrowersWords({ borrowers: [], people: { all: some(all), facebook: some(facebook), tagged: some(tagged) } });
      };
      expect(words(3, 3, 0)).toBe('All 3 came from Facebook. Very likely the ad, but without our ad tag it is not proven.');
      expect(words(9, 7, 7)).toBe('7 of 9 came from Facebook. Our ad tag says it was surely the ad.');
      expect(words(3, 3, 1)).toBe('All 3 came from Facebook. 1 surely by the ad, the others very likely.');
      expect(words(2, 0, 0)).toBe('0 of 2 came from Facebook.');
      expect(words(0, 0, 0)).toBe('Nobody has a loan yet.');
      // Where it is not known, it says so, and the page starts with everyone: the cost would miss them otherwise.
      const [first, ...rest] = adsFixture.borrowers;
      const unsure = { ...adsFixture, borrowers: [{ ...first, source: 'unknown' as const }, ...rest] };
      expect(borrowersWords(unsure)).toContain('14 of 16 came from Facebook, not known for 1.');
      const nobodyKnows = { all: { ...adsFixture.people.all, funded: 1 }, facebook: { ...adsFixture.people.all, funded: 0 } };
      expect(borrowersWords({ borrowers: [{ ...first, source: 'unknown' }], people: { ...adsFixture.people, ...nobodyKnows } })).toBe(
         'Not known where 1 of 1 came from.'
      );
      expect([startScope(adsFixture), startScope(adsEarlyFixture), startScope(unsure)]).toEqual(['facebook', 'facebook', 'all']);
   });

   it('a group needs both sides for a cost', () => {
      const [known] = adsFixture.slices.age;
      expect(sliceCost(known, 'all', 'account')).toBeCloseTo(known.meta!.spend / known.people!.all.account);
      expect(sliceCost(adsFixture.slices.where_shown[0], 'all', 'account')).toBeNull();
      expect(sliceCost(adsFixture.slices.place.find((s) => s.key === 'unknown')!, 'all', 'account')).toBeNull();
   });

   it('writes money and shares plainly', () => {
      expect([
         money(4, 'usd', 32),
         money(4, 'thb', 32),
         money(12_345, 'thb', 32),
         money(0, 'usd', 32),
         money(null, 'thb', 32),
         money(5, 'usd', null)
      ]).toEqual(['$0.13', '฿4.00', '฿12,345', '$0', '–', '–']);
      expect([share(0.004), share(0), share(0.456), share(null)]).toEqual(['under 1%', '0%', '46%', '–']);
   });

   it('the sample data adds up: every list, everyone who stopped, and the days', () => {
      const report: AdsReport = adsFixture;
      for (const kind of ['age', 'gender', 'place', 'phone'] as const) {
         for (const step of ADS_STEPS.filter((s) => s.key !== 'booked' && s.key !== 'interview')) {
            expect(
               report.slices[kind].reduce((sum, s) => sum + (s.people?.all[step.key] ?? 0), 0),
               `${kind} ${step.key}`
            ).toBe(report.people.all[step.key]);
         }
      }
      const stopped = report.stopped.reduce((sum, row) => sum + row.people.all, 0);
      expect(stopped + report.saidNo.all + report.people.all.repaid).toBe(report.people.all.account);
   });
});
