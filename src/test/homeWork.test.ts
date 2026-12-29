import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { isAdminTab } from '@/app/admin/adminNav';
import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import { billsGroup, callGroups, HOME_WORK_LOADERS, paperGroup } from '@/app/admin/home/homeData';
import { HomeWorklistView } from '@/app/admin/home/HomeWorklist';
import {
   firstItems,
   homeChipCounts,
   type HomeWorkGroup,
   orderGroups,
   waitingFor,
   waitingWords,
   withAlso,
   workStatus
} from '@/app/admin/home/homeWorkModel';
import { createHomeWorkStore } from '@/app/admin/home/homeWorkStore';
import { nextLook, parseLook, SAME_LOOK_MS } from '@/app/admin/home/lastLook';

const NOW = Date.parse('2026-12-25T05:00:00Z'); // noon in Bangkok
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();

const group = (key: string, count: number, more: Partial<HomeWorkGroup> = {}): HomeWorkGroup => ({
   key,
   title: `Title ${key}`,
   items: Array.from({ length: count }, (_, i) => ({
      id: `${key}${i}`,
      title: `Person ${i}`,
      userId: `u${i}`,
      waitingSince: ago(i + 1),
      href: `/admin/${key}`
   })),
   total: count,
   seeAllHref: `/admin/${key}`,
   state: 'ready',
   tone: 'soon',
   ...more
});

describe('home worklist rules', () => {
   it('puts the most pressing groups first and the longest waiting person on top', () => {
      const ordered = orderGroups([
         group('creators', 1, { tone: 'plain' }),
         group('bills', 1),
         group('something-new', 1),
         group('calls', 1, { tone: 'now' }),
         group('requests', 3, { tone: 'now' })
      ]);
      expect(ordered.map((g) => g.key)).toEqual(['requests', 'calls', 'bills', 'something-new', 'creators']);
      expect(ordered[0].items.map((item) => item.id)).toEqual(['requests2', 'requests1', 'requests0']);
   });

   it('what holds nobody up goes under the others, however long it waits', () => {
      const papers = group('proof-requests', 3);
      papers.items[2] = { ...papers.items[2], later: true };
      expect(orderGroups([papers])[0].items.map((item) => item.id)).toEqual(['proof-requests1', 'proof-requests0', 'proof-requests2']);
   });

   it('a line says what else of the same person waits, and only what is counted', () => {
      const [calls, screens, creators] = withAlso([
         group('calls', 1, { tone: 'now' }),
         group('pre-screening', 2),
         group('creators', 1, { tone: 'plain' })
      ]);
      expect(calls.items[0].detail).toBe('also here with: a pre-screening');
      expect(screens.items.map((item) => item.detail)).toEqual(['also here with: a call', undefined]);
      expect(creators.items[0].detail).toBeUndefined();
      const [later] = withAlso([group('calls', 1, { planned: true }), group('income-docs', 1)]).slice(1);
      expect(later.items[0].detail).toBeUndefined();
   });

   it('says when two accounts on the list have the same full name', () => {
      const line = (id: string, title: string, userId: string) => ({ id, title, userId, href: '/admin/calls' });
      const named = (key: string, items: HomeWorkGroup['items']) => ({ ...group(key, 0), items, total: items.length });
      const details = (groups: HomeWorkGroup[]) => withAlso(groups).flatMap((g) => g.items.map((item) => item.detail));
      const twin = 'another account here has the same name';
      expect(details([named('calls', [line('1', 'Ana Test', 'a')]), named('income-docs', [line('2', 'ana  test', 'b')])])).toEqual([
         twin,
         twin
      ]);
      expect(details([named('calls', [line('1', 'Ana', 'a')]), named('income-docs', [line('2', 'Ana', 'b')])])).toEqual([
         undefined,
         undefined
      ]);
      expect(details([named('calls', [line('1', 'Ana Test', 'a')]), named('income-docs', [line('2', 'Ana Test', 'a')])])).toEqual([
         'also here with: an income paper',
         'also here with: a call'
      ]);
   });

   it('three papers of one person are one line, and still count as three', () => {
      const paper = (id: string, userId: string | null) => ({
         id,
         kind: 'income-paper' as const,
         userId,
         name: `Person ${userId}`,
         waitingSince: ago(5),
         later: false,
         why: 'No yes or no yet',
         href: `/admin/income-docs?doc=${id}`
      });
      const got = paperGroup({ key: 'income-docs', title: 'Income papers', seeAllHref: '/admin/income-docs' }, [
         paper('a', 'u1'),
         paper('b', 'u2'),
         paper('c', 'u1'),
         paper('d', 'u1'),
         paper('e', null)
      ]);
      expect(got.items.map((item) => [item.id, item.detail])).toEqual([
         ['a', '3 papers · No yes or no yet'],
         ['b', 'No yes or no yet'],
         ['e', 'No yes or no yet']
      ]);
      expect(got.total).toBe(5);
      expect(firstItems(got).seeAll).toBe(5);
   });

   it("a person's page lists what waits about them, and nothing Home does not count", () => {
      const groups = [
         group('proof-requests', 2),
         group('requests', 1, { tone: 'now' }),
         group('calls-today', 3, { tone: 'now', planned: true }),
         group('creators', 2, { tone: 'plain' })
      ];
      expect(waitingFor(groups, 'u0', NOW).map((line) => [line.title, line.waiting, line.href])).toEqual([
         ['Loan request to decide', 'waiting 1 hour', '/admin/requests'],
         ['Proof sent in, to check', 'waiting 1 hour', '/admin/proof-requests']
      ]);
      expect(waitingFor(groups, 'u2', NOW)).toEqual([]);
   });

   it('a group handed in from elsewhere replaces its namesake instead of counting twice', () => {
      expect(orderGroups([group('bills', 1), group('bills', 4)]).map((g) => g.total)).toEqual([4]);
   });

   it('says how long somebody has waited', () => {
      expect(waitingWords(ago(0.5), NOW)).toBe('waiting 30 min');
      expect(waitingWords(ago(1), NOW)).toBe('waiting 1 hour');
      expect(waitingWords(ago(24), NOW)).toBe('waiting 1 day');
      expect(waitingWords(ago(75), NOW)).toBe('waiting 3 days');
      expect(waitingWords(ago(-2), NOW)).toBe('');
      expect(waitingWords(null, NOW)).toBe('');
   });

   it('shows the first few, then how many there are in all', () => {
      expect(firstItems(group('bills', 3)).seeAll).toBeNull();
      const { shown, seeAll } = firstItems(group('bills', 8));
      expect([shown.length, seeAll]).toEqual([3, 8]);
   });

   it('says "nothing" only when every group was read and is empty', () => {
      expect(workStatus([])).toBe('loading');
      expect(workStatus([group('a', 0), group('b', 0, { state: 'loading' })])).toBe('loading');
      expect(workStatus([group('a', 0), group('b', 0, { state: 'failed' })])).toBe('unsure');
      expect(workStatus([group('a', 0), group('b', 2, { tone: 'plain' })])).toBe('quiet-only');
      expect(workStatus([group('a', 0), group('b', 1)])).toBe('work');
      expect(workStatus([group('a', 0), group('b', 0)])).toBe('empty');
   });

   it('counts only what waits now: no quiet lines, nothing planned for later', () => {
      const counts = homeChipCounts([
         group('requests', 2, { tone: 'now', short: 'Loan requests' }),
         group('calls-today', 3, { tone: 'now', planned: true, seeAllHref: '/admin/calls' }),
         group('creators', 9, { tone: 'plain' }),
         group('bills', 1),
         group('income-docs', 0)
      ]);
      expect(counts.chips.map((chip) => `${chip.count} ${chip.label} ${chip.tab} ${chip.tone}`)).toEqual([
         '2 Loan requests requests warn',
         '1 Title bills bills info'
      ]);
      expect(counts).toMatchObject({ badge: 3, ready: true });
      expect(homeChipCounts([group('requests', 0, { state: 'failed' })])).toMatchObject({ badge: 0, ready: false });
   });
});

describe('home worklist sources', () => {
   const call = (id: string, startsAt: string, more: Partial<AdminCallApprovalRow> = {}): AdminCallApprovalRow => ({
      userId: id,
      name: `Person ${id}`,
      username: null,
      loanAccessStatus: 'pending',
      callStartsAt: startsAt,
      host: null,
      joinUrl: null,
      attendance: null,
      outcome: null,
      outcomeAt: null,
      request: null,
      ...more
   });

   it('splits calls into the ones to decide and the ones later today, Bangkok time', () => {
      const [decide, today] = callGroups(
         [call('a', ago(30)), call('b', ago(-3)), call('c', ago(-20)), call('d', ago(50), { outcome: 'no_show' })],
         NOW
      );
      expect(decide.items.map((item) => item.href)).toEqual(['/admin/calls?sheet=a']);
      expect(today.items).toHaveLength(1);
      expect(today.items[0]).toMatchObject({ userId: 'b', detail: 'Call at 3:00 pm' });
      expect(today.planned).toBe(true);
   });

   it('lists affiliate and lender bills, not the ones we cannot pay yet', () => {
      const wallet = `0x${'a'.repeat(40)}`;
      const affiliate = {
         user_id: 'x',
         username: 'sample',
         display_name: 'Sample Person',
         wallet_address: wallet,
         ahead: 0,
         owed: 7.5,
         items: []
      };
      const bills = billsGroup({
         today: '2026-12-25',
         cover_after_days: 7,
         affiliates: [affiliate, { ...affiliate, user_id: 'y', wallet_address: null }],
         lender_covers: [],
         vault_loans: []
      });
      expect(bills.items.map((item) => item.detail)).toEqual(['$7.50 to pay']);
   });

   it('gives every group its own key and a page that exists', () => {
      const infos = HOME_WORK_LOADERS.flatMap((loader) => loader.groups);
      expect(new Set(infos.map((info) => info.key)).size).toBe(infos.length);
      expect(infos.every((info) => isAdminTab(info.seeAllHref.replace('/admin/', '')))).toBe(true);
   });
});

describe('home worklist store', () => {
   const info = (key: string) => ({ key, title: key, seeAllHref: `/admin/${key}` });

   it('one failed read leaves the others alone, and "Try again" reads it again', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      let broken = true;
      const store = createHomeWorkStore([
         { groups: [info('bills')], live: false, load: async () => [group('bills', 2)] },
         {
            groups: [info('calls')],
            live: true,
            load: async () => {
               if (broken) throw new Error('offline');
               return [group('calls', 1)];
            }
         }
      ]);
      expect(store.get().map((g) => g.state)).toEqual(['loading', 'loading']);
      await store.refresh();
      expect(store.get().map((g) => [g.state, g.total])).toEqual([
         ['ready', 2],
         ['failed', 0]
      ]);
      broken = false;
      await store.retry('calls');
      expect(store.get()[1]).toMatchObject({ state: 'ready', total: 1 });
      // A later failure keeps what was known, marked as failed.
      broken = true;
      await store.changed();
      expect(store.get()[1]).toMatchObject({ state: 'failed', total: 1 });
      vi.restoreAllMocks();
   });

   it('two screens asking at the same moment read once', async () => {
      const load = vi.fn(async () => [group('calls', 1)]);
      const store = createHomeWorkStore([{ groups: [info('calls')], live: true, load }]);
      await Promise.all([store.changed(), store.changed(), store.refresh()]);
      expect(load).toHaveBeenCalledTimes(1);
   });
});

describe('home worklist on screen', () => {
   const html = (groups: HomeWorkGroup[]) =>
      renderToStaticMarkup(createElement(MemoryRouter, null, createElement(HomeWorklistView, { groups, now: NOW })));

   it('names the person, opens them and the exact place, and says how long they waited', () => {
      const out = html([group('requests', 6, { tone: 'now' })]);
      expect(out).toContain('href="/admin/user/u5"');
      expect(out).toContain('href="/admin/requests"');
      expect(out).toContain('waiting 6 hours');
      expect(out).toContain('See all 6');
   });

   it('never says all clear while loading or after a failed read', () => {
      expect(html([group('a', 0, { state: 'loading' })])).toContain('Checking what needs you');
      const failed = html([group('a', 0, { state: 'failed', retry: () => undefined }), group('b', 0)]);
      expect(failed).toContain('Try again');
      expect(failed).not.toContain('Nothing needs you');
      expect(html([group('a', 0)])).toContain('Nothing needs you right now.');
   });
});

describe('since you last looked', () => {
   it('a quick return is the same look; after a break the list starts where the last one ended', () => {
      const first = nextLook(null, NOW);
      expect(NOW - first.since).toBe(24 * 3_600_000);
      const quick = nextLook(first, NOW + 60_000);
      expect(quick).toEqual({ since: first.since, seenAt: NOW + 60_000 });
      const later = nextLook(quick, NOW + 60_000 + SAME_LOOK_MS + 1);
      expect(later.since).toBe(quick.seenAt);
   });

   it('ignores a broken saved value', () => {
      expect(parseLook('{"since":1,"seenAt":2}')).toEqual({ since: 1, seenAt: 2 });
      expect(parseLook('{"since":"x"}')).toBeNull();
      expect(parseLook('nope')).toBeNull();
   });
});
