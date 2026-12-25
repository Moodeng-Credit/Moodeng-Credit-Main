import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { readTrail, saveTrail } from '@/app/admin/trail/adminTrail';
import PersonTopBar from '@/app/admin/user/PersonTopBar';
import UsersDirectory from '@/app/admin/usersDirectory/UsersDirectory';

// Users list → a person → the next person → back to the same list, as it is drawn. Every person is invented.

vi.mock('@/app/admin/AdminHistory', () => ({ BorrowerTimeline: () => null, RecentChangesFeed: () => null }));
vi.mock('@/app/admin/ProofHistory', () => ({ default: () => null }));
vi.mock('@/app/admin/DirectoryApprovalControl', () => ({ default: () => null }));
vi.mock('@/app/admin/DirectoryCreditLevelControl', () => ({ default: () => null }));
vi.mock('@/app/admin/useAdminLive', () => ({ AdminLiveRow: ({ children }: { children: unknown }) => children }));
vi.mock('@/app/admin/usersDirectory/useNearFaces', () => ({ useNearFaces: () => ({ faces: {}, loader: null }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const person = (id: string, name: string, owed: number) =>
   ({
      id,
      display_name: name,
      username: id,
      user_role: 'borrower',
      account_status: 'active',
      loan_access_status: 'approved',
      activeLoanCount: 1,
      overdueLoanCount: owed > 50 ? 1 : 0,
      openRequestCount: 0,
      borrowedLoanCount: 1,
      paidLoanCount: 0,
      lentLoanCount: 0,
      outstandingDue: owed,
      created_at: '2026-12-01T00:00:00Z'
   }) as unknown as AdminDirectoryUser;
const USERS = [person('a', 'Ana Bituin', 60), person('b', 'Ben Mangga', 90), person('c', 'Cara Dalandan', 20)];

const setSortKey = vi.fn();
const onClearSearch = vi.fn();
function List({ search = '' }: { search?: string }) {
   return h(UsersDirectory, {
      ages: new Map(),
      aiReads: new Map(),
      handlers: {} as never,
      loaded: true,
      onClearSearch,
      onSelectUser: () => undefined,
      scores: {
         ready: true,
         failed: false,
         stored: new Map(),
         due: new Map(),
         sortKey: 'newest',
         direction: 'high',
         setSortKey,
         setDirection: () => undefined,
         sort: (list: unknown[]) => list,
         sortText: '',
         fill: { status: 'idle' }
      } as never,
      search,
      selectedUserId: '',
      users: USERS
   });
}
let where = '';
function Where() {
   const { pathname, search } = useLocation();
   where = pathname + search;
   return null;
}
const Person = () => h('div', null, h(PersonTopBar, { userId: useParams().userId ?? '' }), h('input', { id: 'typing' }));

describe('Users list and the bar on a person page', () => {
   let box: HTMLDivElement;
   let root: Root;
   const scrollTo = vi.fn();
   const open = (path: string, search = '') =>
      act(() =>
         root.render(
            h(
               MemoryRouter,
               { initialEntries: [path] },
               h(Where),
               h(
                  Routes,
                  null,
                  h(Route, { element: h(Person), path: '/admin/user/:userId' }),
                  h(Route, { element: h(List, { search }), path: '/admin/:tab?' })
               )
            )
         )
      );
   const click = (el: Element | null | undefined) => {
      expect(el).toBeTruthy();
      act(() => {
         el!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      });
   };
   const press = (key: string, over: KeyboardEventInit = {}, from: EventTarget = document.body) =>
      act(() => {
         from.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...over }));
      });
   const bar = () => box.querySelector('[data-testid="person-top-bar"]');
   const link = (words: string) => [...box.querySelectorAll('a')].find((a) => a.textContent === words);

   beforeEach(() => {
      window.localStorage.clear();
      vi.stubGlobal('scrollTo', scrollTo);
      scrollTo.mockClear();
      setSortKey.mockClear();
      onClearSearch.mockClear();
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
      vi.unstubAllGlobals();
   });

   it('goes down the list and back to the same tab and place', () => {
      open('/admin/users');
      expect(where).toBe('/admin/users');
      click(box.querySelector('[data-stage="overdue"]'));
      expect(where).toBe('/admin/users?stage=overdue');
      vi.stubGlobal('scrollY', 420);
      click(box.querySelector('[aria-label="Open Ben Mangga"]'));
      expect(where).toBe('/admin/user/b');
      expect(bar()?.textContent).toContain('Back to Users · Overdue');
      expect(bar()?.textContent).toContain('1 of 2');
      expect(link('Previous')).toBeUndefined();
      click(link('Next'));
      expect(where).toBe('/admin/user/a');
      expect(bar()?.textContent).toContain('2 of 2');
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
      click(link('Back to Users · Overdue'));
      expect(where).toBe('/admin/users?stage=overdue');
      expect(box.querySelector('[data-stage="overdue"]')?.getAttribute('aria-pressed')).toBe('true');
      expect(scrollTo).toHaveBeenLastCalledWith(0, 420);
   });

   it('the name link remembers the list too', () => {
      open('/admin/users?stage=overdue');
      click(link('Ana Bituin'));
      expect(readTrail()).toMatchObject({ label: 'Users · Overdue', path: '/admin/users?stage=overdue', ids: ['b', 'a'] });
   });

   it('steps with the keys, but not while typing, with a modifier, or past the end', () => {
      saveTrail({ label: 'Pre-screenings', path: '/admin/pre-screening', ids: ['a', 'b', 'c'] });
      open('/admin/user/b');
      press('j', {}, box.querySelector('#typing')!);
      press('j', { metaKey: true });
      expect(where).toBe('/admin/user/b');
      press('j');
      expect(where).toBe('/admin/user/c');
      press(']');
      expect(where).toBe('/admin/user/c');
      press('k');
      press('[');
      expect(where).toBe('/admin/user/a');
   });

   it('someone who is not on the list gets "All users" and no steps', () => {
      saveTrail({ label: 'Pre-screenings', path: '/admin/pre-screening', ids: ['a', 'b'] });
      open('/admin/user/z');
      expect(link('All users')?.getAttribute('href')).toBe('/admin/users');
      expect(bar()?.textContent).not.toContain('Next');
   });

   it('the order in the address is handed to the scores', () => {
      open('/admin/users?sort=job');
      expect(setSortKey).toHaveBeenCalledWith('job');
   });

   it('"Show everyone" ends the search in the address too, and keeps showing everyone', () => {
      open('/admin?q=ana&user=a', 'ana');
      expect(box.querySelector('[data-stage="everyone"]')?.getAttribute('aria-pressed')).toBe('true');
      click([...box.querySelectorAll('button')].find((b) => b.textContent === 'Show everyone'));
      expect(onClearSearch).toHaveBeenCalled();
      expect(where.startsWith('/admin/users?')).toBe(true);
      expect(where).toContain('stage=everyone');
   });
});
