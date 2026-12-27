import { createElement as h } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import PaperCards from '@/app/admin/approvals/PaperCards';
import { firstOlder, paperQueue, queueWords } from '@/app/admin/approvals/paperQueue';
import type { PaperToDecide } from '@/app/admin/approvals/papersToDecide';
import { isFreshWork, splitByAge } from '@/app/admin/freshRequest';
import { callGroups, paperGroup, requestGroup } from '@/app/admin/home/homeData';
import { homeChipCounts, olderWork, waitingFor, workStatus } from '@/app/admin/home/homeWorkModel';
import { tryTwice } from '@/app/admin/home/tryTwice';
import { groupOf, groupRows, needsUsNow, pipelineRow } from '@/app/admin/requestPipeline';
import { FIXTURE_NOW, PIPELINE_FIXTURES } from '@/app/admin/requestPipelineFixtures';

// George 2026-12-27: Home is about now. What came in more than a week ago leaves the counts, and is never lost: Home and
// the page itself say how many there are. Every person here is made up.

const NOW = Date.parse('2026-12-27T05:00:00Z');
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const paper = (id: string, userId: string | null, days: number): PaperToDecide => ({
   id,
   kind: 'pre-screening',
   userId,
   name: `Person ${userId}`,
   waitingSince: daysAgo(days),
   later: false,
   href: `/admin/pre-screening?screen=${id}`
});
const INFO = { key: 'pre-screening', title: 'Pre-screenings to decide', short: 'Pre-screenings', seeAllHref: '/admin/pre-screening' };

describe('this week or older', () => {
   it('seven days, and what has no readable time is never put away', () => {
      expect([0, 6.9, 7, 7.1, 38].map((days) => isFreshWork(daysAgo(days), NOW))).toEqual([true, true, true, false, false]);
      expect([null, undefined, '', 'soon'].map((since) => isFreshWork(since, NOW))).toEqual([true, true, true, true]);
   });

   it('a person goes by the newest thing they sent, and nobody is lost or in both', () => {
      const all = [paper('a', 'u1', 20), paper('b', 'u2', 30), paper('c', 'u1', 1), paper('d', null, 12), paper('e', null, 2)];
      const { recent, older } = splitByAge(all, NOW);
      expect(recent.map((item) => item.id)).toEqual(['a', 'c', 'e']);
      expect(older.map((item) => item.id)).toEqual(['b', 'd']);
      expect(recent.length + older.length).toBe(all.length);
   });
});

describe('Home and the page itself say the same', () => {
   const papers = [paper('a', 'u1', 38), paper('b', 'u2', 27), paper('c', 'u3', 3), paper('d', 'u4', 1), paper('e', 'u4', 0.5)];

   it('the count on Home, the chip and the page heading are one number', () => {
      const group = paperGroup(INFO, papers, NOW);
      const queue = paperQueue(papers, NOW);
      expect(group.total).toBe(3);
      expect(queue.recent).toHaveLength(group.total);
      expect(queue.older).toHaveLength(group.olderTotal ?? 0);
      expect(homeChipCounts([group])).toMatchObject({ badge: 3 });
      expect(queueWords(queue.recent.length, queue.older.length)).toBe('3 need a decision, 2 older than a week');
      expect(queueWords(1, 0)).toBe('1 needs a decision');
   });

   it('the page lists this week first and puts one line above the older ones', () => {
      const { ordered, older } = paperQueue(papers, NOW);
      const ids = ordered.map((item) => item.id);
      expect(ids).toEqual(['c', 'd', 'e', 'a', 'b']);
      const html = (olderAt: number) =>
         renderToStaticMarkup(
            h(PaperCards, {
               olderAt,
               children: ids.map((id) => h('li', { key: id }, `card ${id}`))
            })
         );
      const out = html(firstOlder(ids, older));
      expect(out).toMatch(/card e.*Older than a week, still undecided.*2.*card a.*card b/);
      // The one a link opened stays on top, also when it is an old one.
      expect(firstOlder(['b', 'c', 'd', 'e', 'a'], older, 'b')).toBe(4);
      expect(firstOlder(['c', 'd'], older)).toBe(-1);
      expect(html(-1)).not.toContain('Older than a week');
   });

   it('older work is never counted, never hidden and never "nothing needs you"', () => {
      const old = paperGroup(INFO, [paper('a', 'u1', 38), paper('b', 'u1', 20), paper('c', 'u2', 9)], NOW);
      expect(old).toMatchObject({ total: 0, olderTotal: 3 });
      expect(old.older).toHaveLength(2);
      expect(homeChipCounts([old]).chips).toEqual([]);
      expect(workStatus([old])).toBe('quiet-only');
      expect(olderWork([old])).toMatchObject([{ key: 'pre-screening', label: 'Pre-screenings', total: 3, href: '/admin/pre-screening' }]);
      expect(olderWork([paperGroup(INFO, [paper('d', 'u3', 1)], NOW)])).toEqual([]);
      // On their own page it still waits for a yes or no.
      expect(waitingFor([old], 'u1', NOW)).toMatchObject([{ key: 'pre-screening', waiting: 'waiting 38 days' }]);
   });

   it('a call from three weeks ago is older, one from yesterday counts', () => {
      const call = (id: string, days: number): AdminCallApprovalRow => ({
         userId: id,
         name: `Person ${id}`,
         username: null,
         loanAccessStatus: 'pending',
         callStartsAt: daysAgo(days),
         host: null,
         joinUrl: null,
         attendance: null,
         outcome: null,
         outcomeAt: null,
         request: null
      });
      const [calls] = callGroups([call('old', 23), call('new', 1)], NOW);
      expect([calls.total, calls.items[0].userId, calls.olderTotal, calls.older?.[0].userId]).toEqual([1, 'new', 1, 'old']);
   });

   it.each([0, 5, 9, 40])('loan requests, %i days later: Home and "Needs you" on their page agree', (later) => {
      const now = FIXTURE_NOW + later * 86_400_000;
      const home = requestGroup(PIPELINE_FIXTURES, now);
      const rows = PIPELINE_FIXTURES.map((facts) => pipelineRow(facts, now));
      const lists = groupRows(rows, now);
      expect(home.total).toBe(rows.filter((row) => needsUsNow(row, now)).length);
      expect(home.total).toBe(lists.find((list) => list.key === 'us')?.rows.length ?? 0);
      expect(home.olderTotal).toBe(lists.find((list) => list.key === 'us-older')?.rows.length ?? 0);
      expect(home.total + (home.olderTotal ?? 0)).toBe(rows.filter((row) => groupOf(row) === 'us').length);
      expect(lists.flatMap((list) => list.rows)).toHaveLength(rows.length);
   });
});

describe('a second try', () => {
   it('a read that failed once is asked again, and a second failure is told', async () => {
      const once = vi.fn().mockRejectedValueOnce(new Error('busy')).mockResolvedValue('here');
      await expect(tryTwice(once, 0)).resolves.toBe('here');
      expect(once).toHaveBeenCalledTimes(2);
      const never = vi.fn().mockRejectedValue(new Error('offline'));
      await expect(tryTwice(never, 0)).rejects.toThrow('offline');
      expect(never).toHaveBeenCalledTimes(2);
   });
});
