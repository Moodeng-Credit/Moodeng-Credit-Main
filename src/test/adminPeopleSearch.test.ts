// The admin search box: any word in any order, phone numbers however they are written, everyone from the server,
// recent people when empty, and the list remembered for the person page. Made-up people only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cardResult, mergePeople, peopleAsks, searchEveryone } from '@/app/admin/adminPeopleSearch';
import AdminSearch from '@/app/admin/AdminSearch';
import { phoneMatches, type SearchableUser, searchAdmin } from '@/app/admin/adminSearchModel';
import type { PersonCard } from '@/app/admin/adminSupabase';
import { readTrail, saveTrail } from '@/app/admin/trail/adminTrail';
import { noteRecentPerson } from '@/app/admin/trail/recentPeople';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({ searchPeople: vi.fn(), askAi: vi.fn() }));
vi.mock('@/app/admin/adminSupabase', () => ({ searchPeople: mocks.searchPeople, askAdminSearchAi: mocks.askAi }));
vi.mock('@/app/admin/emptyTwins', () => ({ loadEmptyTwins: () => Promise.resolve([]) }));

const user = (id: string, over: Partial<SearchableUser> = {}): SearchableUser => ({
   id,
   username: id,
   email: null,
   wallet_address: null,
   user_role: 'borrower',
   account_status: 'active',
   ...over
});
const card = (userId: string, over: Partial<PersonCard> = {}) =>
   ({
      userId,
      username: userId,
      displayName: null,
      kycName: null,
      facebookName: null,
      email: null,
      phone: null,
      role: 'borrower',
      accountStatus: 'active',
      loans: { repaid: 0, repaidLate: 0, totalBorrowed: 0, requested: 0, lastLoanAt: null },
      activeLoan: null,
      ...over
   }) as PersonCard;
const find = (query: string, users: SearchableUser[]) => searchAdmin(query, { pages: [], users, requests: [] }).map((r) => r.id);

describe('matching a person', () => {
   const lena = user('lena', { display_name: 'Leña Dela Cruz', email: 'lena@example.com', phone: '+63 917 000 4821' });

   it('needs every word, in any order, without case or accents', () => {
      expect(find('cruz LENA', [lena])).toEqual(['lena']);
      expect(find('dela example.com', [lena])).toEqual(['lena']);
      expect(find('cruz pedro', [lena])).toEqual([]);
   });

   it('reads a phone number the same however it is written', () => {
      for (const typed of ['+63 917 000 4821', '0917-000-4821', '9170004821', '0917 000', '4821'])
         expect(find(typed, [lena])).toEqual(['lena']);
      expect(phoneMatches('0918 000 4821', '639170004821')).toBe(false);
      expect(phoneMatches('09', '639170004821')).toBe(false);
   });

   it('links to requests and the call sheet only when there is one', () => {
      const requests = [
         { id: 'r', tracking_id: 't', loan_amount: 10, reason: '', borrower: null, borrower_user_id: 'lena', borrower_wallet: null }
      ];
      const [row] = searchAdmin('lena', { pages: [], users: [lena], requests });
      expect(row).toMatchObject({ hasRequest: true });
      expect(row).toHaveProperty('hasCall', undefined);
   });
});

describe('asking the server', () => {
   beforeEach(() => mocks.searchPeople.mockReset());

   it('asks a number without 0 or +63, and a name as typed plus its longest words', () => {
      expect(peopleAsks('0917 000 4821')).toEqual(['9170004821']);
      expect(peopleAsks('+639170004821')).toEqual(['9170004821']);
      expect(peopleAsks('Cruz Lena de')).toEqual(['cruz lena de', 'cruz', 'lena']);
      expect(peopleAsks('Peña')).toEqual(['peña', 'pena']);
      expect(peopleAsks('a')).toEqual([]);
   });

   it('keeps only people who match every word, and says when a part failed', async () => {
      mocks.searchPeople.mockImplementation((ask: string) =>
         ask === 'cruz'
            ? Promise.resolve({ ok: true, people: [card('a', { kycName: 'Lena Cruz' }), card('b', { kycName: 'Ben Cruz' })] })
            : ask === 'lena'
              ? Promise.resolve({ ok: false, reason: 'search_failed' })
              : Promise.resolve({ ok: true, people: [] })
      );
      const res = await searchEveryone('cruz lena');
      expect(res.people.map((p) => p.userId)).toEqual(['a']);
      expect(res.failed).toBe(true);
   });

   it('says why someone came up when it was not the name', () => {
      expect(cardResult(card('a', { displayName: 'Lena', phone: '639170004821' }), '0917 000 4821').detail).toMatch(/^phone ends 4821 · /);
      expect(cardResult(card('a', { displayName: 'Lena', kycName: 'Maria Cruz' }), 'cruz').detail).toMatch(/^name on ID: Maria Cruz · /);
      expect(cardResult(card('a', { displayName: 'Lena' }), 'lena').detail).toBe('a · borrower');
   });

   it('shows one row per person, local first, an empty account as the real one', () => {
      const local = [{ kind: 'user' as const, id: 'a', title: 'Local', detail: '' }];
      const twins = [
         { empty_id: 'a2', main_id: 'a', main_username: 'a', main_email: null },
         { empty_id: 'c2', main_id: 'c', main_username: 'cara', main_email: null }
      ];
      const rows = mergePeople(local, [card('b'), card('a', { call: {} as PersonCard['call'] }), card('a2'), card('c2')], 'x', twins);
      expect(rows.map((r) => [r.id, r.title])).toEqual([
         ['a', 'Local'],
         ['b', 'b'],
         ['c', 'cara']
      ]);
      expect(rows[0].hasCall).toBe(true);
   });
});

describe('the box', () => {
   let container: HTMLDivElement;
   let root: Root;
   const onSelect = vi.fn();
   const pages = [{ id: 'some-page', label: 'Some page', group: 'Group' }];

   const render = (users: SearchableUser[] = [], at = '/admin/user/me?x=1') =>
      act(() => root.render(h(MemoryRouter, { initialEntries: [at] }, h(AdminSearch, { pages, users, requests: [], onSelect }))));
   const input = () => container.querySelector('input') as HTMLInputElement;
   const type = (value: string) =>
      act(() => {
         input().focus();
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input(), value);
         input().dispatchEvent(new Event('input', { bubbles: true }));
      });
   const press = (key: string) =>
      act(() => void input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
   const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
   const options = () => [...container.querySelectorAll('[role=option]')].map((o) => o.firstElementChild?.textContent);

   beforeEach(() => {
      vi.useFakeTimers();
      window.localStorage.clear();
      onSelect.mockReset();
      mocks.searchPeople.mockReset().mockResolvedValue({ ok: true, people: [] });
      mocks.askAi.mockReset().mockResolvedValue([]);
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.useRealTimers();
   });

   it('empty: recent people without the one on screen, then pages; opening one saves no search', () => {
      noteRecentPerson({ id: 'old', name: 'Old Friend' });
      noteRecentPerson({ id: 'me', name: 'On Screen' });
      render();
      act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true })));
      expect(container.textContent).toContain('Recently opened');
      expect(options()).toEqual(['Old Friend', 'Some page']);
      press('Enter');
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ kind: 'user', id: 'old' }));
      expect(readTrail()).toBeNull();
   });

   it('waits 250 ms, adds server people under local ones, and remembers the list', async () => {
      mocks.searchPeople.mockResolvedValue({ ok: true, people: [card('s1', { displayName: 'Lena Server' })] });
      render([user('l1', { display_name: 'Lena Local' })], '/admin/users?stage=owe');
      type('lena');
      await wait(249);
      expect(mocks.searchPeople).not.toHaveBeenCalled();
      await wait(1);
      expect(options()).toEqual(['Lena Local', 'Lena Server']);
      press('ArrowDown');
      press('Enter');
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }));
      expect(readTrail()).toMatchObject({ label: 'Search: lena', path: '/admin/users?stage=owe', ids: ['l1', 's1'] });
   });

   it('from a person’s page: the list they were working down stays', async () => {
      const list = { label: 'Collect · All late', path: '/admin/collect?band=late', ids: ['me', 'next'] };
      saveTrail(list);
      render([user('l1', { display_name: 'Lena Local' })]);
      type('lena');
      await wait(300);
      press('Enter');
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1' }));
      expect(readTrail()).toMatchObject(list);
   });

   it('a fast Enter waits for the people instead of opening a page', async () => {
      mocks.searchPeople.mockResolvedValue({ ok: true, people: [card('s1', { displayName: 'Some One' })] });
      render();
      type('some');
      press('Enter');
      expect(onSelect).not.toHaveBeenCalled();
      await wait(300);
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ kind: 'user', id: 's1' }));
   });

   it('drops an answer to an older search', async () => {
      let answerOld: (value: unknown) => void = () => undefined;
      mocks.searchPeople.mockImplementation((ask: string) =>
         ask === 'ana'
            ? new Promise((resolve) => (answerOld = resolve))
            : Promise.resolve({ ok: true, people: [card('new', { displayName: 'Bea' })] })
      );
      render();
      type('ana');
      await wait(250);
      type('bea');
      await wait(250);
      answerOld({ ok: true, people: [card('old', { displayName: 'Ana' })] });
      await wait(0);
      expect(options()).toEqual(['Bea']);
   });

   it('a failed server search keeps the local people and says so', async () => {
      mocks.searchPeople.mockRejectedValue(new Error('down'));
      render([user('l1', { display_name: 'Lena Local' })]);
      type('lena');
      await wait(250);
      expect(options()).toEqual(['Lena Local']);
      expect(container.textContent).toContain('Couldn’t search everyone');
   });

   it('never sends a phone number to the AI; a question still goes there', async () => {
      render();
      type('0917 000 4821');
      await wait(1000);
      press('Enter');
      expect(mocks.askAi).not.toHaveBeenCalled();
      type('who still owes money');
      await wait(1000);
      expect(mocks.askAi).toHaveBeenCalledTimes(1);
   });
});
