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
   readMetaAgain: async () => undefined,
   loadPosters: async (paths: string[]) => Object.fromEntries(paths.map((path) => [path, `https://pictures.test/${path}`]))
}));
// The chart has its own tests; here only the numbers around it matter.
vi.mock('@/app/admin/ads/SpendDaysChart', () => ({ default: () => null }));

const { default: AdsSection } = await import('@/app/admin/ads/SpendSection');
const { default: AdsHomeCard } = await import('@/app/admin/ads/SpendHomeCard');

// The test browser has no pointer events: a mouse event that says what pointed.
class PointedEvent extends MouseEvent {
   pointerType: string;
   constructor(type: string, init: MouseEventInit & { pointerType: string }) {
      super(type, init);
      this.pointerType = init.pointerType;
   }
}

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
/** Opens one of the shut parts at the end of the page. */
const unfold = (title: string) =>
   act(async () =>
      [...host.querySelectorAll<HTMLButtonElement>('.bento-fold-head')].find((b) => b.textContent?.startsWith(title))!.click()
   );

describe('Admin → Facebook ads', () => {
   it('shows every step from the ad to the loan paid back, with people and both costs', async () => {
      await page(adsFixture);
      expect(steps()).toHaveLength(12);
      expect(step('New account')).toContain('392');
      expect(step('New account')).toContain('$0.21With our ad tag: $0.58');
      expect(step('Had the interview')).toContain('Still to come: 6.');
      expect(step('Finished sign-up')).toContain('Biggest drop');
   });

   it('says on top what one person costs: everything spent, divided by who came in, had an interview, got a loan', async () => {
      await page(adsFixture);
      const box = (label: string) => [...host.querySelectorAll('.spend-top .bento-box')].find((el) => el.textContent?.includes(label))!;
      const sum = (label: string) => [
         box(label).querySelector('.spend-top-big')?.textContent,
         box(label).querySelector('.spend-top-sum')?.textContent
      ];
      // It starts with the people Facebook sent us.
      expect(sum('One person funded')).toEqual(['$5.83', '$81.69 ÷ 14 people funded']);
      expect(box('One person funded').textContent).toContain('14 of 16 came from Facebook');
      expect(sum('One interview')).toEqual(['$2.92', '$81.69 ÷ 28 interviews']);
      expect(sum('One person who came in')).toEqual(['$0.21', '$81.69 ÷ 392 new accounts']);
      await press('Everyone');
      expect(sum('One person funded')).toEqual(['$5.11', '$81.69 ÷ 16 people funded']);
      await press('Our ad tag');
      expect(sum('One person who came in')).toEqual(['$0.58', '$81.69 ÷ 142 new accounts']);
   });

   it('shows the ad itself when you point at it, and puts it away again', async () => {
      vi.useFakeTimers();
      try {
         await page(adsFixture);
         const name = host.querySelector('.spend-running .spend-poster-name')!;
         const poster = () => document.body.querySelector('.spend-poster');
         const mouse = (type: string, target: Element) =>
            act(async () => target.dispatchEvent(new PointedEvent(type, { bubbles: true, pointerType: 'mouse' })));
         expect(name.querySelector('img')?.getAttribute('src')).toBe('https://pictures.test/1/sample.jpg');
         expect(poster()).toBeNull();
         await mouse('pointerover', name);
         expect(poster()?.textContent).toContain('A sample text of an ad.');
         expect(poster()?.textContent).toContain('Apply now');
         expect(poster()?.querySelector('img')?.getAttribute('src')).toBe('https://pictures.test/1/sample.jpg');
         await mouse('pointerout', name);
         await act(async () => vi.advanceTimersByTime(300));
         expect(poster()).toBeNull();
         // A finger: one tap opens, the next one closes.
         await act(async () => name.dispatchEvent(new MouseEvent('click', { bubbles: true })));
         expect(poster()).not.toBeNull();
         await act(async () => name.dispatchEvent(new MouseEvent('click', { bubbles: true })));
         expect(poster()).toBeNull();
      } finally {
         vi.useRealTimers();
      }
   });

   it('lists who got a loan, with where each of them came from', async () => {
      await page(adsFixture);
      const people = [...host.querySelectorAll('.spend-got')].map((li) => li.textContent);
      expect(people).toHaveLength(5);
      expect(host.querySelector('[aria-labelledby=spend-got-title]')?.textContent).toContain('4 surely by the ad, the others very likely.');
      expect(people[0]).toContain('Sample Person 1Our ad');
      expect(people[1]).toContain('Facebook, no ad tag');
      expect(people[3]).toContain('Somewhere else');
      expect(host.querySelector('.spend-got a')?.getAttribute('href')).toBe('/admin/user/00000000-0000-4000-8000-000000000000');
   });

   it('says what the budget gets us, a day or a month', async () => {
      await page(adsFixture);
      const plan = () => host.querySelector('.spend-plan')!.textContent!;
      expect(plan()).toContain('Budget$6.25');
      expect(plan()).toContain('New account30');
      await press('A month');
      expect(plan()).toContain('Budget$188');
      expect(plan()).toContain('Got a loan32');
      await page({ ...adsFixture, dailyBudget: 0 });
   });

   it('shows the time of day people came, and compares the days since the ads start later', async () => {
      await page(adsFixture);
      const clock = () => host.querySelector('[aria-labelledby=spend-clock-title]')!;
      const rows = () => [...clock().querySelectorAll('.spend-clock-row')].map((li) => li.textContent!);
      await press('Everyone');
      expect(rows()).toHaveLength(6);
      expect(rows()[4]).toContain('6 to 9 pmBest share so far30 people11 got our yes (37%)');
      expect(rows().filter((text) => text.includes('Best share so far'))).toHaveLength(1);
      expect(clock().querySelector('.spend-say')?.textContent).toMatch(
         /^Ads start at 6 pm, not at midnight, since Mar 10\. Since then \d+ of \d+ people got our yes \(\d+%\); before, \d+ of \d+ \(\d+%\)\. New people have had less time to get our yes, so the newest days look weaker at first\.$/
      );
      const everybody = rows().join();
      await press('Since Mar 10');
      expect(rows().join()).not.toBe(everybody);
      await press('All these days');
      await unfold('Hour by hour');
      const hours = [...clock().querySelectorAll('.spend-clock-strip li')].map((li) => li.textContent);
      expect(hours).toHaveLength(24);
      expect(hours[19]).toBe('7 pm: 11 people, 5 got our yes');
   });

   it('time of day: a handful of people gets no percentage, and a mark without people on both sides no switch', async () => {
      await page({
         ...adsFixture,
         clock: [
            [7, '2026-03-02', 'ad', 4, false, false],
            [7, '2026-03-03', 'ad', 1, false, false]
         ]
      });
      const clock = host.querySelector('[aria-labelledby=spend-clock-title]')!;
      const rows = [...clock.querySelectorAll('.spend-clock-row')].map((li) => li.textContent!);
      expect(rows[0]).toBe('Midnight to 6 amNobody');
      expect(rows[1]).toContain('2 people1 got our yesToo few to trust');
      expect(clock.textContent).not.toContain('%');
      expect(clock.querySelector('.ck-switch')).toBeNull();
      expect(clock.textContent).toContain('Ads start at 6 pm, not at midnight, since Mar 10.');
   });

   it('time of day: an older report without the hours says nobody, and nothing breaks', async () => {
      await page(adsEarlyFixture);
      const clock = host.querySelector('[aria-labelledby=spend-clock-title]')!;
      expect(clock.textContent).toContain('Nobody in these days yet.');
      expect(clock.querySelector('.spend-clock-row')).toBeNull();
   });

   it('has no name an ad blocker hides: classes, ids and pictures', async () => {
      const names = () =>
         [...host.querySelectorAll('*')].flatMap((el) => [...el.classList, el.id, el.getAttribute('src')?.split('/').pop() ?? '']);
      await page(adsFixture);
      await unfold('Hour by hour');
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
      await press('Our ad tag');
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
      expect(steps()).toHaveLength(12);
   });

   it('before the first ad there are no numbers to misread', async () => {
      const zero = { account: 0, messenger: 0, finished: 0, booked: 0, interview: 0, approved: 0, request: 0, funded: 0, repaid: 0 };
      await page({
         ...adsFixture,
         adsStarted: null,
         readAt: null,
         thbPerUsd: null,
         meta: { spend: 0, shown: 0, clicks: 0, opened: 0, signups: 0, chats: 0 },
         people: { all: zero, facebook: zero, tagged: zero }
      });
      expect(host.textContent).toContain('No ads yet');
      expect(steps()).toHaveLength(0);
   });

   it('who to win back counts one and the same group: never more to write to than there are people', async () => {
      await page(adsFixture);
      expect(host.textContent).not.toContain('Made an account, no Messenger yet');
      const all = adsFixture.stopped.reduce((sum, row) => sum + row.reachable, 0);
      expect(host.textContent).toContain(`${all} we can still write to`);
      await unfold('Who to win back');
      const rows = [...host.querySelectorAll('.spend-back-row')].map((li) =>
         [...li.querySelectorAll('.ev-fig')].map((el) => Number(el.textContent!.replace('Nobody', '0')))
      );
      expect(rows.length).toBeGreaterThan(3);
      for (const [people, write] of rows) expect(write).toBeLessThanOrEqual(people);
   });

   it('says on the shut part that people see the ad too often', async () => {
      await page({ ...adsFixture, reach: { people: 900, times: 3.4 } });
      const shut = [...host.querySelectorAll('.bento-fold-head')].find((b) => b.textContent?.startsWith('Good to know'))!;
      expect(shut.textContent).toContain('Time for a new ad');
   });

   it('a group with hardly any spend shows no share beside it, and no warning where there is no cost', async () => {
      const [first] = adsFixture.slices.place;
      const none = { account: 2, messenger: 0, finished: 0, booked: 0, interview: 0, approved: 0, request: 0, funded: 0, repaid: 0 };
      const tiny = { ...first, key: 'tiny', label: 'Tiny', meta: { ...first.meta!, spend: 0.1 } };
      const unknown = { ...first, key: 'nowhere', label: 'Nowhere', meta: null, people: { all: none, facebook: none, tagged: none } };
      await page({ ...adsFixture, slices: { ...adsFixture.slices, place: [first, tiny, unknown] } });
      await unfold('Who the ads reach');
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
      expect(steps()).toHaveLength(12);
   });

   it('the Home card says the same number as the page, and is not there before the report exists', async () => {
      loadAdsReport.mockResolvedValue(adsFixture);
      await card();
      expect(host.textContent).toContain('One person who came in$0.21$81.69 ÷ 392 who came from Facebook');
      expect(host.textContent).toContain('One person funded$5.83');
      await act(async () => root.unmount());
      root = createRoot(host);
      loadAdsReport.mockRejectedValue(new AdsOffError());
      await card();
      expect(host.textContent).toBe('');
   });
});
