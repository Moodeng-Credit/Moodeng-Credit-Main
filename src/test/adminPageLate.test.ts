import { act, createElement as h, type ReactNode, useEffect } from 'react';

import { Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forget } from '@/app/admin/adminPageCache';
import { setLoanNotCounted } from '@/app/admin/loanLabels';
import AdminPanelPage from '@/app/admin/page';

import { db, draw, NOW, scene } from './lateLoansScene';

// The admin page as a whole (menu, chips on top, the red line, the page under it) on the same 15 late loans of which
// three are marked "not counted" (lateLoansScene.ts). Its parts have their own tests; this is about them together.

vi.mock('@/lib/supabase/client', async () => (await import('./lateLoansScene')).client);
vi.mock('react-redux', async (original) => ({
   ...(await original<object>()),
   useSelector: (pick: (state: unknown) => unknown) => pick({ auth: { user: { id: 'boss', username: 'boss' } } })
}));
// The second try of a failed read comes at once here, not after 4 seconds.
vi.mock('@/app/admin/home/tryTwice', () => ({ tryTwice: (read: () => Promise<unknown>) => read().catch(read) }));
vi.mock('@/hooks/useIsFundingAdmin', () => ({ useIsFundingAdmin: () => false }));
vi.mock('@/app/admin/user/files/pdfPages', () => ({}));
// Live updates without the connection: `changed()` tells every part on the screen that a table changed.
const live = vi.hoisted(() => new Set<{ tables: string[]; reload: () => unknown }>());
vi.mock('@/app/admin/useAdminLive', async (original) => ({
   ...(await original<object>()),
   AdminLiveProvider: ({ children }: { children: ReactNode }) => children,
   useAdminLiveReload: (tables: string[], reload: () => unknown) =>
      useEffect(() => {
         const mine = { tables, reload };
         live.add(mine);
         return () => void live.delete(mine);
      })
}));
const changed = (table: string) =>
   act(async () => [...live].filter((one) => one.tables.includes(table)).forEach((one) => void one.reload()));

const open = (at: string) => draw(h(Routes, null, h(Route, { path: '/admin/:tab?', element: h(AdminPanelPage) })), at);

beforeEach(() => {
   vi.useFakeTimers({ toFake: ['Date'] });
   vi.setSystemTime(NOW);
   vi.spyOn(console, 'error').mockImplementation(() => undefined);
   vi.spyOn(console, 'warn').mockImplementation(() => undefined);
   // The test browser cannot scroll.
   Element.prototype.scrollIntoView = () => undefined;
   scene();
   db.tables.admin_users = [{ id: 'a1', user_id: 'boss', role: 'admin', active: true, display_name: 'Boss' }];
   db.rpc.admin_directory_bundle = () => ({ users: db.tables.users, loans: db.tables.loans });
   for (const kept of ['admin', 'users', 'homeLoans', 'loanLabels'] as const) forget(kept);
   window.localStorage.clear();
});
afterEach(() => {
   vi.restoreAllMocks();
   vi.useRealTimers();
   window.history.replaceState(null, '', '/');
});

describe('the admin page', () => {
   it.each([
      ['/admin', '/admin/home'],
      ['/admin/home', '/admin/home'],
      ['/admin?q=Zelda&user=u1', '/admin/users?q=Zelda&user=u1'],
      ['/admin/people?q=ana', '/admin/users?q=ana']
   ])('%s shows %s in the address bar', async (from, to) => {
      const at = { path: '', how: '' };
      const Address = () => {
         const { pathname, search } = useLocation();
         at.path = `${pathname}${search}`;
         at.how = useNavigationType();
         return null;
      };
      const page = await draw(
         h('div', null, h(Address), h(Routes, null, h(Route, { path: '/admin/:tab?', element: h(AdminPanelPage) }))),
         from
      );
      expect(at.path).toBe(to);
      // Replaced, not added: the Back button must not bounce between the two addresses.
      if (from !== to) expect(at.how).toBe('REPLACE');
      await page.end();
   });

   it('says 12 in the menu, on the chip and in the box, and goes to 11 when somebody else marks a loan', async () => {
      const page = await open('/admin/users');
      expect(await page.shows(/Money ?12.*12 People late.*Late right now ?\$186 ?12 people/)).toBe(true);
      expect(page.text()).toContain('3 not counted, $53: Zelda, separate · Wigan, written down · Xander, scam');
      expect(page.text()).not.toContain('Late numbers can be too high');
      // The first of the twelve, $10.
      await setLoanNotCounted('l1', 'written_down');
      await changed('admin_audit_logs');
      expect(await page.shows(/Money ?11.*11 People late.*Late right now ?\$176 ?11 people/)).toBe(true);
      expect(page.text()).toContain('4 not counted, $63');
      await page.end();
   });

   it('Home: the late people have their own box with the same 12, the newest late first, and the money waits for a tap', async () => {
      const page = await open('/admin');
      const names = () => [...page.box.querySelectorAll('[data-testid="home-late-row"] a[href^="/admin/user/"]')].map((a) => a.textContent);
      expect(await page.shows(/Money ?12.*12 People late.*12 ?people late ?· ?\$186\.00/)).toBe(true);
      expect(names()).toEqual([1, 2, 3, 4, 5].map((n) => `Late Number${n}`));
      const button = (words: string) =>
         [...page.box.querySelectorAll('button')].find((one) => one.textContent?.includes(words)) as HTMLButtonElement;
      await act(async () => button('Show all 12').click());
      expect(names()).toEqual(Array.from({ length: 12 }, (_, i) => `Late Number${i + 1}`));
      // Marked "not counted": on no list of late people.
      for (const name of ['Zelda', 'Wigan', 'Xander']) expect(page.text()).not.toContain(name);
      // The money card reads the database only once somebody opens it.
      expect(page.text()).not.toContain('12 people late with $186.00.');
      await act(async () => button('Money with borrowers').click());
      expect(await page.shows('12 people late with $186.00.')).toBe(true);
      await page.end();
   });

   it('Home: when the late loans cannot be read it says so, and never that nobody is late', async () => {
      db.fail.add('loans');
      const page = await open('/admin');
      expect(await page.shows('Could not load who is late.')).toBe(true);
      expect(page.text()).not.toMatch(/Nobody is late|Nothing needs you|\d+ People late/);
      db.fail.delete('loans');
      const again = page.box.querySelector('[data-testid="home-late"] [role="alert"] button') as HTMLButtonElement;
      await act(async () => again.click());
      expect(await page.shows(/12 ?people late ?· ?\$186\.00/)).toBe(true);
      // The same tap brings the number in the menu and on top back.
      expect(await page.shows(/Money ?12.*12 People late/)).toBe(true);
      await page.end();
   });

   it('Home: what they promised on Messenger is shown; when it cannot be read it says so, and the last contact stays', async () => {
      db.rpc.admin_chat_promises = () => [
         { loan_id: 'l1', user_id: 'u1', kind: 'will_pay', day: '2020-01-02', words: 'bukas po', said_at: '2020-01-01T02:00:00Z' }
      ];
      const page = await open('/admin');
      expect(await page.shows(/Promised .*2.*, not paid/)).toBe(true);
      await page.end();
      delete db.rpc.admin_chat_promises;
      const without = await open('/admin');
      expect(await without.shows('Could not load what they said on Messenger about paying.')).toBe(true);
      expect(await without.shows('No contact saved yet')).toBe(true);
      await without.end();
   });

   it('Home: when the Messenger times cannot be read, nobody is called "not contacted"', async () => {
      db.fail.add('messenger_contacts');
      const page = await open('/admin');
      expect(await page.shows('Could not load what we already did.')).toBe(true);
      expect(page.text()).toContain('Last contact not loaded');
      expect(page.text()).not.toContain('No contact saved yet');
      db.fail.delete('messenger_contacts');
      // Back from the other tab: it reads them again.
      await act(async () => document.dispatchEvent(new Event('visibilitychange')));
      expect(await page.shows('No contact saved yet')).toBe(true);
      await page.end();
   });

   it.each([
      ['admin_loan_labels', 'the “not counted” marks'],
      ['loans', 'the open loans']
   ])('when %s cannot be read, it says that late numbers can be too high', async (what, words) => {
      db.fail.add(what);
      const page = await open('/admin/users');
      expect(await page.shows('Late numbers can be too high for now. Everything else on this page is up to date.')).toBe(true);
      expect(page.text()).toContain(`Could not load ${words}`);
      // Not known: no number on the chip or in the menu.
      expect(page.text()).not.toMatch(/\d+ People late/);
      await page.end();
   });

   it('"Show everyone" after a linked search says it is loading, never a count of only the people it found', async () => {
      let release: () => void = () => undefined;
      const slow = new Promise<void>((done) => (release = done));
      db.rpc.admin_directory_bundle = async (args) => {
         if (!args?.p_search) await slow;
         const users = db.tables.users.filter((user) => !args?.p_search || user.display_name === args.p_search);
         return { users, loans: db.tables.loans };
      };
      // The page reads a linked search from the browser's own address.
      window.history.replaceState(null, '', '/admin/users?q=Zelda%20Mangga');
      const page = await open('/admin/users?q=Zelda%20Mangga');
      const everyone = () => page.box.querySelector('[data-count="everyone"]')?.textContent;
      expect(await page.shows('Matching “Zelda Mangga”')).toBe(true);
      for (let i = 0; i < 200 && everyone() !== '1'; i += 1) await act(async () => new Promise<void>((done) => setTimeout(done, 5)));
      expect(everyone()).toBe('1');
      const button = [...page.box.querySelectorAll('button')].find((one) => one.textContent?.trim() === 'Show everyone');
      await act(async () => button?.click());
      expect(everyone()).toBe('…');
      expect(page.text()).toContain('Loading people');
      await act(async () => release());
      for (let i = 0; i < 200 && everyone() === '…'; i += 1) await act(async () => new Promise<void>((done) => setTimeout(done, 5)));
      expect(everyone()).toBe(String(db.tables.users.length));
      await page.end();
   });

   it('says nothing about late numbers when something else cannot be read', async () => {
      db.fail = new Set(['admin_directory_bundle', 'users']);
      const page = await open('/admin/users');
      expect(await page.shows('Could not load the list of people. Everything else on this page is up to date.')).toBe(true);
      expect(await page.shows('12 People late')).toBe(true);
      await page.end();
   });
});
