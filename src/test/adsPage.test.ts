import { act, createElement, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { adsEarlyFixture, adsFixture } from '@/app/admin/ads/spendFixtures';
import type { AdsReport } from '@/app/admin/ads/spendModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadAdsReport = vi.fn<(from: string | null, to: string | null) => Promise<AdsReport>>();
class AdsOffError extends Error {}
vi.mock('@/app/admin/ads/spendApi', () => ({
   AdsOffError,
   loadAdsReport: (from: string | null, to: string | null) => loadAdsReport(from, to),
   readMetaAgain: async () => undefined
}));
// The chart has its own tests; here only the numbers around it matter.
vi.mock('@/app/admin/ads/SpendDaysChart', () => ({ default: () => null }));

const { default: AdsSection } = await import('@/app/admin/ads/SpendSection');
const { default: AdsHomeCard } = await import('@/app/admin/ads/SpendHomeCard');

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
   loadAdsReport.mockReset();
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});

const show = (node: ReactElement) => act(async () => root.render(createElement(MemoryRouter, null, node)));
const page = async (report: AdsReport) => {
   loadAdsReport.mockResolvedValue(report);
   await show(createElement(AdsSection));
};
const card = () => show(createElement(AdsHomeCard, { onOpen: () => undefined }));
const steps = () => [...host.querySelectorAll('.spend-step')];
const step = (name: string) => steps().find((li) => li.querySelector('.spend-step-name b')?.textContent === name)!.textContent!;
const press = (words: string) =>
   act(async () => [...host.querySelectorAll('button')].find((button) => button.textContent === words)!.click());

describe('Admin → Facebook ads', () => {
   it('shows every step from the ad to the loan paid back, with people and both costs', async () => {
      await page(adsFixture);
      expect(steps()).toHaveLength(10);
      expect(step('New account')).toContain('436');
      expect(step('New account')).toContain('$0.19 to $0.58');
      expect(step('Approved')).toContain('Biggest drop');
   });

   it('has no name an ad blocker hides: classes, ids and pictures', async () => {
      const names = () =>
         [...host.querySelectorAll('*')].flatMap((el) => [...el.classList, el.id, el.getAttribute('src')?.split('/').pop() ?? '']);
      await page(adsFixture);
      expect(names().filter((name) => /(^|-)(ads?|fb|facebook|sponsor|promo|banner)(-|$)/i.test(name))).toEqual([]);
      await card();
      expect(names().filter((name) => /(^|-)(ads?|fb|facebook|sponsor|promo|banner)(-|$)/i.test(name))).toEqual([]);
   });

   it('leaves out today when it says "a day", because today only just began', async () => {
      const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
      const [day] = adsFixture.days;
      await page({
         ...adsFixture,
         thbPerUsd: 32,
         days: [
            { ...day, spend: 64 },
            { ...day, day: today, spend: 0 }
         ]
      });
      const stat = [...host.querySelectorAll('.ev-tile')].find((tile) => tile.textContent?.startsWith('Spent a day'));
      expect(stat?.textContent).toContain('$2.00');
   });

   it('counts only people with our ad tag when asked to', async () => {
      await page(adsFixture);
      await press('Only with our ad tag');
      expect(step('New account')).toContain('142');
      expect(step('New account')).toContain('These are not people who left');
   });

   it('nobody there yet reads as nobody and no cost, never as $0', async () => {
      await page(adsEarlyFixture);
      expect(step('Paid it back')).toContain('Nobody yet');
      expect(step('Paid it back')).toContain('–');
      expect(
         steps()
            .map((li) => li.textContent)
            .join(' ')
      ).not.toContain('$0.00');
   });

   it('when Meta did not answer it says so and keeps the numbers', async () => {
      await page(adsEarlyFixture);
      expect(host.querySelector('[role=alert]')?.textContent).toContain('Meta could not be read');
      expect(steps()).toHaveLength(10);
   });

   it('before the first ad there are no numbers to misread', async () => {
      const zero = { account: 0, messenger: 0, finished: 0, approved: 0, request: 0, funded: 0, repaid: 0 };
      await page({
         ...adsFixture,
         adsStarted: null,
         readAt: null,
         thbPerUsd: null,
         meta: { spend: 0, shown: 0, clicks: 0, opened: 0, signups: 0, chats: 0 },
         people: { all: zero, tagged: zero }
      });
      expect(host.textContent).toContain('No ads yet');
      expect(steps()).toHaveLength(0);
   });

   it('a group with hardly any spend shows no share beside it, and no warning where there is no cost', async () => {
      const [first] = adsFixture.slices.place;
      const none = { account: 2, messenger: 0, finished: 0, approved: 0, request: 0, funded: 0, repaid: 0 };
      const tiny = { ...first, key: 'tiny', label: 'Tiny', meta: { ...first.meta!, spend: 0.1 } };
      const unknown = { ...first, key: 'nowhere', label: 'Nowhere', meta: null, people: { all: none, tagged: none } };
      await page({ ...adsFixture, slices: { ...adsFixture.slices, place: [first, tiny, unknown] } });
      await press('Place');
      const more = [...host.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Show all'));
      if (more) await act(async () => more.click());
      const row = (name: string) => [...host.querySelectorAll('.spend-who-row')].find((li) => li.querySelector('b')?.textContent === name)!;
      expect(row('Tiny').textContent).not.toContain('%');
      expect(row(first.label).textContent).toContain('%');
      expect(row('Nowhere').textContent).not.toContain('Too few');
   });

   it('a read that failed shows no numbers and offers to try again', async () => {
      loadAdsReport.mockRejectedValue(new Error('no answer'));
      await show(createElement(AdsSection));
      expect(host.querySelector('[role=alert]')?.textContent).toContain('Couldn’t load the numbers');
      expect(steps()).toHaveLength(0);
      loadAdsReport.mockResolvedValue(adsFixture);
      await press('Try again');
      expect(steps()).toHaveLength(10);
   });

   it('the Home card says the same number as the page, and is not there before the report exists', async () => {
      loadAdsReport.mockResolvedValue(adsFixture);
      await card();
      expect(host.textContent).toContain('$0.19 to $0.58');
      await act(async () => root.unmount());
      root = createRoot(host);
      loadAdsReport.mockRejectedValue(new AdsOffError());
      await card();
      expect(host.textContent).toBe('');
   });
});
