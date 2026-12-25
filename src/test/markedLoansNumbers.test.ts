import { act, createElement as h } from 'react';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getAdminHomeLoans } from '@/app/admin/adminSupabase';
import LoansFlowChart from '@/app/admin/charts/LoansFlowChart';
import MoneyOutChart from '@/app/admin/charts/MoneyOutChart';
import { loadLateBook } from '@/app/admin/collect/collectData';
import { rowsInBand } from '@/app/admin/collect/lateBook';
import { lateGroup } from '@/app/admin/collect/lateItems';
import { type LateCounts, useLateCounts } from '@/app/admin/collect/useLateCounts';
import { HomeWorklistView } from '@/app/admin/home/HomeWorklist';
import { homeChipCounts, type HomeWorkGroup, workStatus } from '@/app/admin/home/homeWorkModel';
import { setLoanNotCounted } from '@/app/admin/loanLabels';
import { loadForecast } from '@/app/admin/moneyForecastData';
import { moneyForecast } from '@/app/admin/moneyForecastModel';

import { COUNTED_DOLLARS, db, draw, NOW, scene } from './lateLoansScene';

// The late number behind the menu, Home, the charts and the forecast, on the same 15 late loans of which three are marked
// "not counted" (lateLoansScene.ts). It is 12, it follows a new mark, and when something cannot be read it is never
// quietly 15 or "nobody".

vi.mock('@/lib/supabase/client', async () => (await import('./lateLoansScene')).client);
const live = vi.hoisted(() => ({ tables: [] as string[][] }));
vi.mock('@/app/admin/useAdminLive', () => ({
   AdminLiveRow: ({ children }: { children?: unknown }) => children ?? null,
   useAdminLiveReload: (tables: string[]) => void live.tables.push(tables)
}));

beforeEach(() => {
   vi.useFakeTimers({ toFake: ['Date'] });
   vi.setSystemTime(NOW);
   vi.spyOn(console, 'error').mockImplementation(() => undefined);
   vi.spyOn(console, 'warn').mockImplementation(() => undefined);
   live.tables = [];
   scene();
});
afterEach(() => {
   vi.restoreAllMocks();
   vi.useRealTimers();
});

describe('the late number in the menu, on the chips and in Home’s list', () => {
   let now: LateCounts;
   function Menu({ enabled = true }: { enabled?: boolean }) {
      now = useLateCounts(enabled);
      return h('p', null, `${now.state} ${now.late?.latePeople ?? '-'}`);
   }

   it('is 12, and goes to 13 and 11 with the next mark', async () => {
      const page = await draw(h(Menu));
      expect(await page.shows('ready 12')).toBe(true);
      await setLoanNotCounted('l-scam', null);
      await act(async () => now.reload());
      expect(await page.shows('ready 13')).toBe(true);
      await setLoanNotCounted('l-scam', 'scam');
      await setLoanNotCounted('l1', 'written_down');
      await act(async () => now.reload());
      expect(await page.shows('ready 11')).toBe(true);
      await page.end();
   });

   it.each([['admin_loan_labels'], ['loans']])(
      'is not known, never 15 or 0, when %s cannot be read; works again on "Try again"',
      async (what) => {
         scene({ fail: [what] });
         const page = await draw(h(Menu));
         expect(await page.shows('failed -')).toBe(true);
         db.fail.clear();
         await act(async () => now.reload());
         expect(await page.shows('ready 12')).toBe(true);
         // Once there are numbers, a failed read keeps them.
         db.fail.add(what);
         await act(async () => now.reload());
         expect(page.text()).toBe('ready 12');
         await page.end();
      }
   );

   it('a slow read from before the mark does not put the old number back', async () => {
      const labels = db.rpc.admin_loan_labels;
      const before = labels();
      let arrive: () => void = () => undefined;
      const wait = new Promise<void>((done) => (arrive = done));
      db.rpc.admin_loan_labels = async () => {
         await wait;
         return before;
      };
      const page = await draw(h(Menu));
      expect(page.text()).toBe('loading -');
      db.rpc.admin_loan_labels = labels;
      await setLoanNotCounted('l1', 'written_down');
      await act(async () => now.reload());
      expect(await page.shows('ready 11')).toBe(true);
      await act(async () => arrive());
      expect(page.text()).toBe('ready 11');
      await page.end();
   });

   it('reads nothing before we know it is an admin', async () => {
      const page = await draw(h(Menu, { enabled: false }));
      expect(page.text()).toBe('loading -');
      await page.end();
   });

   // Every other group was read and is empty.
   const others: HomeWorkGroup = {
      key: 'requests',
      title: 'Loan requests',
      items: [],
      total: 0,
      seeAllHref: '/admin/requests',
      state: 'ready'
   };
   const counts = (over: Partial<LateCounts>): LateCounts => ({ late: null, state: 'loading', reload: () => undefined, ...over });

   it('Home does not say "Nothing needs you" while the late number is on its way or could not be read', async () => {
      expect(workStatus([others, lateGroup(counts({}), [])])).toBe('loading');
      expect(workStatus([others, lateGroup(counts({ state: 'failed' }), [])])).toBe('unsure');
      expect(homeChipCounts([others, lateGroup(counts({ state: 'failed' }), [])]).ready).toBe(false);
      const page = await draw(h(HomeWorklistView, { groups: [others, lateGroup(counts({ state: 'failed' }), [])], now: NOW }));
      expect(page.text()).toContain("Couldn't load “People late on a loan”. Try again");
      expect(page.text()).not.toContain('Nothing needs you');
      await page.end();
   });

   it('Home lists the 12 with their number; with nobody late there is no line', async () => {
      const book = await loadLateBook({ people: false });
      const late = { latePeople: 12, lateRows: rowsInBand(book, 'late') } as LateCounts['late'];
      const group = lateGroup(counts({ late, state: 'ready' }), db.tables.users as never);
      expect(group).toMatchObject({ total: 12, short: 'People late', state: 'ready' });
      expect(group.items).toHaveLength(12);
      expect(group.items.map((item) => item.userId)).not.toEqual(expect.arrayContaining(['u-scam']));
      const nobody = lateGroup(counts({ late: { latePeople: 0, lateRows: [] } as unknown as LateCounts['late'], state: 'ready' }), []);
      expect(workStatus([others, nobody])).toBe('empty');
      expect(homeChipCounts([others, nobody])).toMatchObject({ chips: [], ready: true });
   });
});

describe('what else is built on the marks', () => {
   it('Collect does not put "Contact first" on a marked loan', async () => {
      const book = await loadLateBook();
      const marked = rowsInBand(book, 'not-counted');
      expect(marked).toHaveLength(4);
      expect(marked.filter((row) => row.first)).toEqual([]);
   });

   it('the forecast leaves the three out, and fails instead of counting them when the marks cannot be read', async () => {
      const { late } = moneyForecast(await loadForecast(), NOW);
      expect(late).toMatchObject({ loans: 12 });
      expect(late.owed).toBeCloseTo(COUNTED_DOLLARS);
      db.fail.add('loan_not_counted');
      await expect(loadForecast()).rejects.toMatchObject({ message: 'loan_not_counted could not be read' });
   });

   it('the loans behind Home and People fail loudly, never as an empty list', async () => {
      expect(await getAdminHomeLoans()).toHaveLength(18);
      db.fail.add('loans');
      await expect(getAdminHomeLoans()).rejects.toMatchObject({ message: 'loans could not be read' });
   });

   it.each([
      ['the week chart', LoansFlowChart],
      ['the money chart', MoneyOutChart]
   ])('%s reads again when a loan is marked', async (_, Chart) => {
      const page = await draw(h(Chart));
      expect(live.tables).toContainEqual(['loans', 'admin_audit_logs']);
      await page.end();
   });
});
