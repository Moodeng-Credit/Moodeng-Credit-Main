import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The public "Just funded" list (home page) and /funded: amount, group, day and rounded wait. Never initials or a
// clock time (George, 2026-12-28). See supabase/migrations/20261228080000_landing_activity_no_initials.sql.
const read = (name: string) => readFileSync(`public/landing/${name}`, 'utf8');
const CLOCK = /\d:\d\d ?(am|pm)/i;
const row = (amount: number, kind: string, about_minutes: number, funded_on: string) => ({ amount, kind, about_minutes, funded_on });
const FEED = {
   latest: [
      row(20, 'Bills and rent', 25, '2026-12-28'),
      row(15, 'Food and fare', 300, '2026-12-27'),
      row(15, 'Personal need', 2880, '2026-12-25')
   ],
   median_minutes_to_fund: 40
};
const OLD_FEED = {
   recent: [{ initials: 'A. B.', amount: 20, kind: 'Bills and rent', minutes_to_fund: 23, funded_at: '2026-12-28T01:02:03Z' }]
};

let answer: unknown;
const open = async (html: string, script: string) => {
   document.body.innerHTML = new DOMParser().parseFromString(read(html), 'text/html').body.innerHTML;
   document.body.className = 'lm cr';
   new Function(read(script))();
   await vi.advanceTimersByTimeAsync(3000);
};
beforeEach(() => {
   vi.useFakeTimers();
   // 28 December, 00:30 in Manila: still the 27th in London.
   vi.setSystemTime(new Date('2026-12-27T16:30:00Z'));
   answer = FEED;
   window.fetch = vi.fn(async () => new Response(JSON.stringify(answer))) as never;
});
afterEach(() => {
   vi.useRealTimers();
   document.body.innerHTML = '';
});

describe.each(['index.html', 'old-mobile.html'])('the list on %s', (html) => {
   const rows = () =>
      [...document.querySelectorAll('.live-row')].map(
         (r) =>
            `${r.querySelector('b')?.textContent} | ${r.querySelector('.live-main span')?.textContent} | ${r.querySelector('.live-when')?.textContent}`
      );
   it('shows amount, group, wait and day', async () => {
      await open(html, 'live-section.js');
      expect(rows()).toEqual([
         '$20 for bills and rent | funded in 25 min | today',
         '$15 for food and fare | funded the same day | yesterday',
         '$15 for personal need | funded | 3 days ago'
      ]);
   });
   it('keeps the saved day, without clock times, when the feed has nothing for it', async () => {
      answer = OLD_FEED;
      await open(html, 'live-section.js');
      expect(rows()).toHaveLength(4);
      expect(document.querySelector('.live')?.textContent).not.toMatch(CLOCK);
      expect(document.querySelector('.live')?.textContent).toContain('Names and reasons stay private.');
      expect(document.querySelector('.live')?.textContent).not.toMatch(/initials|A\. B\./);
   });
});

describe('/funded', () => {
   const tickets = () =>
      [...document.querySelectorAll('.fd-stub')].map((t) =>
         [...t.querySelectorAll('.fd-amt, .fd-for b, .fd-when, .fd-stamp, .fd-more')].map((n) => n.textContent).join(' | ')
      );
   it('live: the day and the rounded wait on every ticket, also when pulled out', async () => {
      await open('funded.html', 'learn-funded.js');
      expect(tickets()).toEqual([
         '$20 | for bills and rent | today | Funded in 25 min | AskedFunded 25 min later',
         '$15 | for food and fare | yesterday | Funded in 5 hours | AskedFunded 5 hours later',
         '$15 | for personal need | 3 days ago | Funded in 2 days | AskedFunded 2 days later'
      ]);
      expect(document.querySelector('[data-fd-list]')?.textContent).not.toMatch(CLOCK);
      expect(document.querySelector('[data-fd-eg="day"]')?.textContent).toBe('today');
   });
   it('no feed: the saved day, without clock times or initials', async () => {
      answer = OLD_FEED;
      await open('funded.html', 'learn-funded.js');
      expect(tickets()).toHaveLength(4);
      expect(tickets()[0]).toBe('$15 | for bills and rent | 28 Nov | Funded in 25 min | AskedFunded 25 min later');
      expect(document.querySelector('main')?.textContent).not.toMatch(CLOCK);
      expect(document.querySelector('main')?.textContent).not.toContain('A. B.');
   });
   it('asked again later: only the loans above the ones we had drop in', async () => {
      await open('funded.html', 'learn-funded.js');
      await vi.advanceTimersByTimeAsync(6 * 60000);
      answer = { latest: [row(30, 'Business stock', 10, '2026-12-28'), ...FEED.latest] };
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
      expect(tickets()).toHaveLength(4);
      expect(tickets()[0]).toContain('$30 | for business stock | today');
   });
});
