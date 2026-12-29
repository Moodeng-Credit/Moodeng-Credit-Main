import { act, createElement as h, type ReactNode } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Contact } from '@/app/admin/collect/contactModel';
import type { BookRow } from '@/app/admin/collect/lateBook';
import { paperGroup } from '@/app/admin/home/homeData';
import HomeFold from '@/app/admin/home/HomeFold';
import { HomeWorklistView, packBoxes } from '@/app/admin/home/HomeWorklist';
import type { HomeWorkGroup } from '@/app/admin/home/homeWorkModel';
import type { LateChat } from '@/app/admin/home/lateChats';
import { LatePeopleView, type LatePeopleViewProps } from '@/app/admin/home/LatePeople';
import { lateToContact } from '@/app/admin/home/lateToContact';
import { noteFlags } from '@/app/admin/home/noteWords';
import { MESSENGER_INBOX_URL } from '@/lib/callQueue';

// Admin → Home on the screen: the late people, what waits for our answer, and the parts that stay shut. Every person here
// is made up.

const NOW = Date.parse('2026-12-27T05:00:00Z');
const TODAY = '2026-12-27';
let host: HTMLDivElement;
let root: Root;
const draw = (node: ReactNode) => act(async () => root.render(h(MemoryRouter, null, node)));
const text = () => (host.textContent ?? '').replace(/\s+/g, ' ');
const button = (words: string) =>
   [...host.querySelectorAll('button')].find((one) => one.textContent?.includes(words)) as HTMLButtonElement | undefined;
const press = (words: string) => act(async () => button(words)?.click());

beforeEach(() => {
   window.localStorage.clear();
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.restoreAllMocks();
});

const row = (userId: string, name: string, daysLate: number, phone: string | null = null): BookRow => ({
   loanId: `loan-${userId}`,
   trackingId: null,
   userId,
   person: { id: userId, username: userId, display_name: name, whatsapp_number: phone, facebook_name: `${name} FB` } as never,
   dueDollars: 10,
   leftDollars: 10,
   dueOn: '2026-12-01',
   daysLate,
   band: '1-3',
   coming: [],
   part: null,
   notCounted: null,
   money: null,
   team: false,
   indonesia: false,
   first: false
});
const ROWS = Array.from({ length: 13 }, (_, i) => row(`u${i + 1}`, `Mango Number${i + 1}`, i + 1, i ? null : '+639170000011'));
const late = (more: Partial<LatePeopleViewProps> = {}, contacts: Contact[] = []): ReactNode =>
   h(LatePeopleView, {
      people: lateToContact(ROWS, { contacts, calls: null }, TODAY, NOW),
      counts: { latePeople: 13, lateDollars: 130, dueTodayPeople: 2, dueTodayDollars: 34.1 },
      state: 'ready',
      history: 'ready',
      today: TODAY,
      now: NOW,
      ...more
   });
const lateRows = () => [...host.querySelectorAll('[data-testid="home-late-row"]')];

describe('Home: the late people', () => {
   it('five first, all 13 on a tap, with the numbers and who is due today', async () => {
      await draw(late());
      expect(text()).toMatch(/13 ?people late ?· ?\$130/);
      expect(lateRows()).toHaveLength(5);
      // All of them got our automatic reminder: never "not contacted".
      expect(lateRows()[0].textContent).toContain('No contact saved yet');
      expect(text()).not.toMatch(/not contacted/i);
      expect(text()).toContain('Due today: 2 people, $34.10');
      await press('Show all 13');
      expect(lateRows()).toHaveLength(13);
   });

   it('nothing on Home sends a message by itself: links to a chat, and the box that saves a talk', async () => {
      const onTalk = vi.fn();
      await draw(late({ onTalk }));
      const first = lateRows()[0];
      expect([...first.querySelectorAll('a[target="_blank"]')].map((a) => a.getAttribute('href'))).toEqual([
         MESSENGER_INBOX_URL,
         'https://wa.me/639170000011'
      ]);
      expect([...first.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['Talked to them']);
      expect(lateRows()[1].textContent).not.toContain('WhatsApp');
      expect(text()).not.toMatch(/Send reminder|Send check-in/);
      await press('Talked to them');
      expect(onTalk.mock.calls[0][0]).toMatchObject({ userId: 'u1' });
   });

   it('Messenger copies their Facebook name, and says it when the browser does not allow that', async () => {
      const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('blocked'));
      vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
      await draw(late());
      const link = lateRows()[0].querySelector('a[target="_blank"]') as HTMLAnchorElement;
      link.addEventListener('click', (event) => event.preventDefault());
      await act(async () => link.click());
      expect(writeText).toHaveBeenCalledWith('Mango Number1 FB');
      expect(lateRows()[0].querySelector('[role="status"]')?.textContent).toContain('Mango Number1 FB');
      await act(async () => link.click());
      expect(lateRows()[0].querySelector('[role="status"]')?.textContent).toMatch(/Search there for: Mango Number1 FB/);
      vi.unstubAllGlobals();
   });

   it('what we do not know is never "nobody" or "not contacted"', async () => {
      const onReload = vi.fn();
      await draw(late({ people: null, counts: null, state: 'failed', onReload }));
      expect(text()).toContain('Could not load who is late.');
      expect(text()).not.toMatch(/Nobody is late|\$0/);
      await press('Try again');
      expect(onReload).toHaveBeenCalledTimes(1);
      await draw(late({ people: null, counts: null, state: 'loading' }));
      expect(text()).not.toMatch(/Nobody is late|Could not/);
      for (const history of ['loading', 'failed'] as const) {
         await draw(late({ history }));
         expect(text()).not.toContain('No contact saved yet');
      }
      await draw(late({ stale: true, notesFailed: true, labelsMissing: true }));
      expect(text()).toMatch(/may be old/);
      expect(text()).toMatch(/Could not load the team notes/);
      expect(text()).toMatch(/“not counted” marks/);
      await draw(late({ menuFailed: true, onReload }));
      expect(text()).toContain('Could not refresh the late number in the menu.');
      await press('Try again');
      expect(onReload).toHaveBeenCalledTimes(2);
      await draw(late({ people: [], counts: { latePeople: 0, lateDollars: 0, dueTodayPeople: 0, dueTodayDollars: 0 } }));
      expect(text()).toContain('Nobody is late.');
      expect(text()).not.toContain('Due today');
   });

   it('says who wrote to us, and who was written to in the inbox', async () => {
      const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
      const chats = new Map<string, LateChat>([
         ['u1', { typedAt: ago(3), wroteAt: ago(9) }],
         ['u4', { typedAt: null, wroteAt: ago(5) }]
      ]);
      await draw(late({ people: lateToContact(ROWS, { contacts: [], calls: null }, TODAY, NOW, chats) }));
      expect(lateRows()[0].textContent).toMatch(/Mango Number4.*Heard from them 5 hours ago/);
      await press('Show all 13');
      expect(lateRows()[12].textContent).toMatch(/Mango Number1.*Written on Messenger 3 hours ago/);
   });

   it('a deal the team wrote down stands on the row, before anyone writes', async () => {
      const note = { id: 'n1', userId: 'u2', source: 'person', lines: [{ text: 'Due moved to Jan 2, no fee' }] };
      await draw(late({ notes: [note as never] }));
      expect(lateRows()[1].textContent).toContain('Due moved to Jan 2, no fee');
      expect(lateRows()[0].textContent).not.toContain('Due moved');
   });

   it('a long team note is one line with a tap for the rest, and the word that matters stays in sight', async () => {
      const long = 'Wrote that the phone was stolen and somebody else took the money out. Looks like they were scammed.';
      const notes = [
         { id: 'n1', userId: 'u2', source: 'chat', lines: [{ text: 'Said: I work in a shop' }] },
         { id: 'n2', userId: 'u2', source: 'person', lines: [{ text: long }, { text: 'Promised to pay on Jan 5' }] }
      ];
      await draw(late({ notes: notes as never }));
      const note = lateRows()[1].querySelector('[data-testid=row-notes]')!;
      // What a person typed comes first; the lines after it wait behind the tap.
      expect(note.querySelector('.home-note-text')?.textContent).toBe(long);
      expect(note.textContent).not.toContain('I work in a shop');
      expect([...note.querySelectorAll('.home-note-flag')].map((flag) => flag.textContent)).toEqual(['About a scam', 'About a promise']);
      const more = note.querySelector('button')!;
      expect(more.getAttribute('aria-expanded')).toBe('false');
      expect(more.textContent).toContain('All 3 lines');
      await act(async () => more.click());
      expect(more.getAttribute('aria-expanded')).toBe('true');
      expect([...note.querySelectorAll('li')].map((line) => line.textContent)).toEqual([
         long,
         'Promised to pay on Jan 5',
         'Said: I work in a shop'
      ]);
      expect(noteFlags([{ text: 'Called, no answer' }])).toEqual([]);
      expect(noteFlags([{ text: 'Do not call before noon' }, { text: 'Due moved to Jan 2, no fee' }])).toEqual([
         'About a deal',
         'Read first'
      ]);
      // A flag never claims more than the note: a person who pays late has promised nothing.
      expect(noteFlags([{ text: 'Always pays late, never on time' }])).toEqual(['Read first']);
      expect(noteFlags([{ text: 'Pays on Jan 15, her payday' }])).toEqual(['About a promise']);
   });
});

describe('Home: what waits for our answer', () => {
   const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
   const screens = (days: number[]) =>
      paperGroup(
         {
            key: 'pre-screening',
            title: 'Pre-screenings to decide',
            short: 'Pre-screenings',
            seeAllHref: '/admin/pre-screening',
            tone: 'soon'
         },
         days.map((day, i) => ({
            id: `p${i}`,
            kind: 'pre-screening' as const,
            userId: `s${i}`,
            name: `Guava Number${i}`,
            waitingSince: ago(day),
            later: false,
            href: `/admin/pre-screening?screen=p${i}`
         })),
         NOW
      );
   const info = (key: string, more: Partial<HomeWorkGroup> = {}): HomeWorkGroup => ({
      key,
      title: `Title ${key}`,
      items: [],
      total: 0,
      seeAllHref: `/admin/${key}`,
      state: 'ready',
      tone: 'soon',
      ...more
   });
   const lateNow = info('late', {
      tone: 'now',
      total: 13,
      title: 'People late on a loan',
      items: [{ id: 'u1', title: 'Mango Number1', href: '/admin/collect' }]
   });
   const show = (groups: HomeWorkGroup[], decisionNames?: boolean) => draw(h(HomeWorklistView, { groups, now: NOW, decisionNames }));

   it('names this week, and keeps the older ones on one line with a link', async () => {
      await show([screens([38, 27, 23, 3, 1]), lateNow]);
      expect(text()).toContain('Guava Number3');
      expect(text()).toContain('Guava Number4');
      for (const old of ['Number0', 'Number1', 'Number2']) expect(text()).not.toContain(`Guava ${old}`);
      expect(text()).toMatch(/2 ?waiting/);
      const older = host.querySelector('[data-testid="home-older"]');
      expect(older?.textContent).toMatch(/Older than a week, still undecided:.*Pre-screenings ?3/);
      expect(older?.querySelector('a')?.getAttribute('href')).toBe('/admin/pre-screening');
      // The late people have their own box.
      expect(text()).not.toContain('Mango Number1');
   });

   it('without names it keeps the count and the link, so nobody is lost when another box names them', async () => {
      await show(
         [screens([20, 3, 1]), info('bills', { total: 1, items: [{ id: 'b', title: 'Database bill', href: '/admin/bills' }] })],
         false
      );
      expect(text()).not.toContain('Guava');
      expect(text()).toMatch(/2 Pre-screenings to decide|Pre-screenings to decide ?2/);
      expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain('/admin/pre-screening');
      expect(host.querySelector('[data-testid="home-older"]')?.textContent).toMatch(/Pre-screenings ?1/);
      expect(text()).toContain('Database bill');
   });

   it('says how many proof links the app is on, with a link to them, and nothing when it is on none', async () => {
      const line = () => host.querySelector('[data-testid="home-app-links"]');
      const view = (total: number) =>
         draw(h(HomeWorklistView, { groups: [lateNow, screens([1])], now: NOW, appLinks: { total, asks: 4, closes: 1 } }));
      await view(5);
      expect(line()?.textContent).toContain('The app is on 5 more: it asks 4 again, it closes 1.');
      expect(line()?.querySelector('a')?.getAttribute('href')).toBe('/admin/proof-requests?show=app');
      await view(0);
      expect(line()).toBeNull();
   });

   it('says how many income papers wait for Claude, as a quiet line, and nothing when none waits', async () => {
      const line = () => host.querySelector('[data-testid="home-waits-claude"]');
      const view = (waitingForClaude: number) => draw(h(HomeWorklistView, { groups: [lateNow, screens([1])], now: NOW, waitingForClaude }));
      await view(1);
      expect(line()?.textContent).toContain('1 paper waits for Claude’s next batch. Nothing to do.');
      expect(line()?.querySelector('a')?.getAttribute('href')).toBe('/admin/claude-reads');
      await view(3);
      expect(line()?.textContent).toContain('3 papers wait for Claude’s next batch.');
      await view(0);
      expect(line()).toBeNull();
   });

   it('says "nothing" only when it is true', async () => {
      await show([lateNow, info('bills', { state: 'loading' })]);
      expect(text()).not.toMatch(/Nothing/);
      await show([lateNow, info('bills', { state: 'failed', retry: () => undefined })]);
      expect(text()).not.toMatch(/Nothing/);
      expect(button('Try again')).toBeTruthy();
      await show([lateNow, info('bills')]);
      expect(text()).not.toContain('Nothing needs you right now');
      await show([lateNow, screens([20])]);
      expect(text()).not.toContain('Nothing else is waiting');
      await show([info('late'), info('bills')]);
      expect(text()).toContain('Nothing needs you right now.');
   });
});

describe('Home: the boxes side by side', () => {
   it('the most pressing ones across the top, no box lost, and each box keeps its place for a phone', () => {
      const boxes = [3, 2, 5, 3, 2, 2];
      const columns = packBoxes(boxes, (height) => height);
      expect(columns.map((column) => column[0].place)).toEqual([0, 1, 2]);
      expect(
         columns
            .flat()
            .map((one) => one.place)
            .sort()
      ).toEqual([0, 1, 2, 3, 4, 5]);
      expect(columns.map((column) => column.reduce((sum, one) => sum + one.box, 0))).toEqual([7, 5, 5]);
      expect(packBoxes([1], (height) => height)).toEqual([[{ box: 1, place: 0 }], [], []]);
   });
});

describe('Home: a part that stays shut', () => {
   it('reads nothing until it is opened, stops when it is shut, and remembers', async () => {
      const mounted = vi.fn();
      const Inside = () => {
         mounted();
         return h('p', null, 'inside');
      };
      const fold = () => draw(h(HomeFold, { id: 'test', title: 'Charts', art: 'bars', hint: 'What is in it', children: h(Inside) }));
      await fold();
      expect(mounted).not.toHaveBeenCalled();
      expect(button('Charts')?.getAttribute('aria-expanded')).toBe('false');
      await press('Charts');
      expect(text()).toContain('inside');
      act(() => root.unmount());
      root = createRoot(host);
      await fold();
      expect(text()).toContain('inside');
      await press('Charts');
      expect(text()).not.toContain('inside');
   });

   it('works when the browser keeps nothing', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
         throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
         throw new Error('blocked');
      });
      await draw(h(HomeFold, { id: 'test', title: 'Charts', art: 'bars', hint: 'What is in it', children: 'inside' }));
      await press('Charts');
      expect(text()).toContain('inside');
   });
});
