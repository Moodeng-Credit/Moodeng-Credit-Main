import { describe, expect, it } from 'vitest';

import { adsEarlyFixture, adsFixture } from '@/app/admin/ads/spendFixtures';
import { ADS_STEPS, type AdsReport, biggestDrop, costRange, money, share, sliceCost, stepRows } from '@/app/admin/ads/spendModel';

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
      // A later step is never cheaper than the one before it.
      const costs = rows.map((row) => row.cost ?? Infinity);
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
      expect(biggestDrop(stepRows(meta, people.all))?.key).toBe('approved');
      const few = { account: 100, messenger: 90, finished: 4, approved: 0, request: 0, funded: 0, repaid: 0 };
      expect(biggestDrop(stepRows(meta, few))?.key).toBe('finished');
      expect(biggestDrop(stepRows(meta, { ...few, account: 3, messenger: 1, finished: 1 }))).toBeNull();
   });

   it('gives both ends of the range: the tag misses people, all accounts includes others', () => {
      const range = costRange(adsFixture, 'account');
      expect(range.all!).toBeLessThan(range.tagged!);
      expect(costRange(adsEarlyFixture, 'repaid')).toEqual({ all: null, tagged: null });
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
         for (const step of ADS_STEPS) {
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
