import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StuckLoad } from '@/app/admin/stuck/stuckApi';
import { STUCK_FIXTURES, STUCK_NOW } from '@/app/admin/stuck/stuckFixtures';
import type { Checklist } from '@/app/admin/stuck/stuckModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadStuckPeople = vi.fn<(fresh?: boolean) => Promise<StuckLoad>>();
const loadChecklist = vi.fn<(userId: string) => Promise<Checklist | null>>();
vi.mock('@/app/admin/stuck/stuckApi', () => ({
   loadStuckPeople: (fresh?: boolean) => loadStuckPeople(fresh),
   loadChecklist: (userId: string) => loadChecklist(userId)
}));
const getAdminCallFaces = vi.fn<(ids: string[]) => Promise<object>>(async () => ({}));
vi.mock('@/app/admin/adminSupabase', () => ({ getAdminCallFaces: (ids: string[]) => getAdminCallFaces(ids) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseBrowserConfigured: false, getSupabaseBrowserClient: () => ({}) }));

const { default: StuckPeopleSection } = await import('@/app/admin/stuck/StuckPeopleSection');
const { default: StuckHomePanel } = await import('@/app/admin/stuck/StuckHomePanel');
const { default: StuckLine } = await import('@/app/admin/stuck/StuckLine');

let root: Root;
let host: HTMLDivElement;
const render = (node: ReturnType<typeof createElement>, url = '/admin/stuck') =>
   act(async () => root.render(createElement(MemoryRouter, { initialEntries: [url] }, node)));
const show = (url?: string) => render(createElement(StuckPeopleSection), url);
const button = (text: string) => {
   const hit = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
   if (!hit) throw new Error(`no button: ${text}`);
   return hit;
};
const tap = (text: string) => act(async () => button(text).click());
const names = () => [...host.querySelectorAll('[data-testid=stuck-row] .bento-sr-who b')].map((n) => n.textContent);
const chip = (label: string) => [...host.querySelectorAll('.bento-chip')].find((b) => b.textContent?.startsWith(label))?.textContent;
const type = (text: string) =>
   act(async () => {
      const input = host.querySelector('input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });

beforeEach(() => {
   vi.useFakeTimers({ toFake: ['Date'] });
   vi.setSystemTime(STUCK_NOW);
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
   Element.prototype.scrollIntoView = vi.fn();
   loadStuckPeople.mockReset().mockResolvedValue({ on: true, facts: STUCK_FIXTURES, at: STUCK_NOW });
   loadChecklist.mockReset().mockResolvedValue(null);
   getAdminCallFaces.mockClear();
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

describe('Stuck people page', () => {
   it('opens on who needs us, the newest on top, with a count on every list', async () => {
      await show();
      expect(host.querySelector('h1')?.textContent).toBe('Stuck people');
      expect(chip('Needs you')).toBe('Needs you3');
      expect(chip('Waiting on them')).toBe('Waiting on them7');
      expect(chip('Our system')).toBe('Our system1');
      expect(chip('All')).toBe('All11');
      expect(names()).toEqual(['Carlo Mendoza', 'Ana Reyes', 'Bea Cruz']);
      expect(host.querySelector('.bento-stuck-about')?.textContent).toContain('Only people who stopped in the last 7 days, newest first.');
      const first = [...host.querySelectorAll('[data-testid=stuck-row]')][2];
      expect(first.textContent).toContain('Our check · $15');
      expect(first.textContent).toContain('Request for $15 held: they sent back what we asked Dec 20, nobody has looked (5 days).');
      expect(first.textContent).toContain('5 days');
      expect(first.textContent).toContain('Messenger (open), Push, Email');
      expect(first.textContent).toContain('Told Dec 19 by Push and Messenger');
      // Only the people on screen have their pictures asked for.
      expect(getAdminCallFaces).toHaveBeenCalledWith(['u-ana', 'u-bea', 'u-carlo']);
   });

   it('a tap on a person drops their details down under the row, and a second tap folds them', async () => {
      await show();
      expect(host.querySelector('[data-testid=stuck-opened]')).toBeNull();
      await tap('Ana Reyes');
      const opened = host.querySelector('[data-testid=stuck-opened]')!;
      const facts = [...opened.querySelectorAll('dl > div')].map(
         (d) => `${d.querySelector('dt')?.textContent}: ${d.querySelector('dd')?.textContent}`
      );
      expect(facts).toEqual([
         'Stopped here: Dec 23, 10:00 AM Bangkok (2 days)',
         'We asked them: Dec 22, 4:00 PM Bangkok',
         'Group: New, pay provenPayslip Dec 15, ₱9,200Employer on the payslip matches what they said',
         'Last told: No reminder on record',
         'Last seen: Dec 24, 6:20 PM',
         'We can reach them by: Messenger (closed), Push, EmailMessenger is closed: they have not written to us in the last 24 hours, so we cannot message them freely there.',
         'Joined: Dec 21, 9:10 AM'
      ]);
      expect(host.textContent).not.toContain('Free text from our AI');
      const links = [...opened.querySelectorAll('a')].map((a) => `${a.textContent} → ${a.getAttribute('href')}`);
      expect(links).toEqual([
         'Open profile → /admin/user/u-ana',
         'Open in New applicants → /admin/new-applicants?view=sort',
         'Open Pre-screening → /admin/pre-screening'
      ]);
      // Reading only: nothing in the opened row sends or decides.
      expect(opened.querySelectorAll('button, input, textarea, select')).toHaveLength(0);
      await tap('Ana Reyes');
      expect(host.querySelector('[data-testid=stuck-opened]')).toBeNull();
   });

   it('a paper our AI is reading: no waiting time in the row, and no day in the opened one', async () => {
      const reading = { ...STUCK_FIXTURES[3], stage: 'papers', blocker: 'paper_reading', since: '2026-12-22T13:00:00Z' };
      loadStuckPeople.mockResolvedValue({ on: true, facts: [reading], at: STUCK_NOW });
      await show('/admin/stuck?list=system');
      expect(host.querySelector('.bento-sr-who')?.textContent).toContain('Our AI is reading their papers');
      expect(host.querySelector('.bento-sr-wait')?.textContent).toBe('');
      expect(host.querySelector('[data-late]')).toBeNull();
      await tap('Dina Santos');
      expect(host.querySelector('[data-testid=stuck-opened]')?.textContent).not.toContain('Stopped here');
   });

   it('someone with a request leads to the Requests page, opened on them', async () => {
      await show();
      await tap('Bea Cruz');
      const links = [...host.querySelectorAll('[data-testid=stuck-opened] a')].map((a) => a.getAttribute('href'));
      expect(links).toEqual(['/admin/user/u-bea', '/admin/requests?person=u-bea']);
      expect(host.querySelector('[data-testid=stuck-opened]')?.textContent).toContain('Loan request$15, Waiting for papers');
   });

   it('the other lists, and "All" with each list under its name', async () => {
      await show();
      await tap('Our system');
      expect(names()).toEqual(['Dina Santos']);
      await tap('Waiting on them');
      expect(names()).toHaveLength(7);
      expect(names()[0]).toBe('Leo Garcia');
      // Nobody we can reach: said in words, with the amber mark.
      const hana = [...host.querySelectorAll('[data-testid=stuck-row]')].find((r) => r.textContent?.includes('@borrower-h'))!;
      expect(hana.querySelector('.bento-state[data-tone=warn]')?.textContent).toBe('No way to reach them');
      await tap('All');
      expect([...host.querySelectorAll('.bento-stuck-group h2')].map((h) => h.textContent)).toEqual([
         'Needs you 3',
         'Waiting on them 7',
         'Our system 1'
      ]);
      expect(names()).toHaveLength(11);
   });

   it('the steps are buttons with a count; one tap shows only that step', async () => {
      await show();
      await tap('Waiting on them');
      const steps = () => [...host.querySelectorAll('.bento-stuck-steps .bento-step')].map((b) => b.textContent);
      expect(steps()).toEqual([
         'All',
         'Not connected yet1',
         'Interview not started1',
         'Started, not finished1',
         'We asked them1',
         'Waiting to book1',
         'Papers missing1',
         'wallet setup1'
      ]);
      await tap('Papers missing');
      expect(names()).toEqual(['Faye Villanueva']);
      expect(button('Papers missing').getAttribute('aria-pressed')).toBe('true');
      await tap('Papers missing');
      expect(names()).toHaveLength(7);
   });

   it('finds a person by name, and says so when nobody matches', async () => {
      await show('/admin/stuck?list=all');
      await type('villanueva');
      expect(names()).toEqual(['Faye Villanueva']);
      await type('zzz');
      expect(names()).toEqual([]);
      expect(host.textContent).toContain('Nobody matches.');
      await tap('Show everyone');
      expect(names()).toHaveLength(11);
   });

   it('a name that is on another list: says so and shows them', async () => {
      await show();
      await type('villanueva');
      expect(host.textContent).toContain('Nobody here by that name. 1 on the other lists.');
      await tap('Show them');
      expect(names()).toEqual(['Faye Villanueva']);
   });

   it('"Joined this week"', async () => {
      await show('/admin/stuck?list=them');
      await tap('Joined this week');
      expect(names()).toEqual(['Leo Garcia', 'Jun Bautista', '@borrower-h', 'Mara Lim', 'Gino Ramos']);
   });

   it('a step and a reason nobody named yet still show, by their keys', async () => {
      await show('/admin/stuck?list=them&step=wallet_setup');
      expect(names()).toEqual(['Mara Lim']);
      const row = host.querySelector('[data-testid=stuck-row]')!;
      expect(row.textContent).toContain('wallet setup');
      expect(row.textContent).toContain('wallet not made');
      expect(row.textContent).toContain('Not known');
   });

   it('a link to one person opens their list with their row open', async () => {
      await show('/admin/stuck?person=u-faye');
      expect(button('Waiting on them').getAttribute('aria-pressed')).toBe('true');
      expect(host.querySelector('[data-open] .bento-sr-words')?.textContent).toBe(
         'Loan form for $20 not sent: Electric bill and Payslip missing, 3 days.'
      );
      expect(host.querySelector('[data-testid=stuck-opened]')?.textContent).toContain('Missing papersElectric bill, Payslip');
   });

   it('a link to someone who stopped over 7 days ago says that, never "not stuck", and leads to their page', async () => {
      await show('/admin/stuck?person=u-ivy');
      const said = host.querySelector('[role=status]')!;
      expect(said.textContent).toBe('That person stopped more than 7 days ago, so they are not on this list. Open their page');
      expect(said.querySelector('a')?.getAttribute('href')).toBe('/admin/user/u-ivy');
      expect(names()).toHaveLength(3);
   });

   it('someone who looks like a no is off the list, named above it, and a link to them says why', async () => {
      const no = {
         ...STUCK_FIXTURES.find((f) => f.user_id === 'u-ana')!,
         detail: {
            flags: ['🎰 Small betting in their statement: Some Casino (2 lines, ₱1,200)', 'borrowing to repay other loans (a loan app)']
         }
      };
      loadStuckPeople.mockResolvedValue({ on: true, facts: STUCK_FIXTURES.map((f) => (f.user_id === 'u-ana' ? no : f)), at: STUCK_NOW });
      await show('/admin/stuck?person=u-ana');
      expect(names()).not.toContain('Ana Reyes');
      expect(names()).toHaveLength(2);
      const said = host.querySelector('[data-testid=stuck-left-out]')!;
      expect(said.textContent).toBe(
         'Look like a no, so not on this list. They still need your no: Ana Reyes (betting in their history, borrowing to repay loans)'
      );
      expect(said.querySelector('a')?.getAttribute('href')).toBe('/admin/user/u-ana');
      expect(host.querySelector('[role=status]')?.textContent).toContain('That person looks like a no, so they are not on this list.');
   });

   it('a link to someone who is no longer stuck says so', async () => {
      await show('/admin/stuck?person=u-gone');
      expect(host.querySelector('[role=status]')?.textContent).toBe('That person is not stuck right now.');
      expect(names()).toHaveLength(3);
   });

   it('says only "This list is not ready yet" while the database does not have the list', async () => {
      loadStuckPeople.mockResolvedValue({ on: false });
      await show();
      expect(host.querySelector('[data-testid=stuck-people]')?.textContent).toBe(
         'Stuck peopleThis list is not ready yet. It shows here as soon as it is switched on.'
      );
      expect(host.querySelectorAll('button, input')).toHaveLength(0);
   });

   it('a failed read says so and Refresh reads again', async () => {
      loadStuckPeople.mockRejectedValueOnce(new Error('Admins only'));
      await show();
      expect(host.querySelector('[role=alert]')?.textContent).toContain('Couldn’t load the list. Tap Refresh to try again. (Admins only)');
      // No number that could be read as "nobody is stuck".
      expect(chip('Needs you')).toBe('Needs you–');
      expect(host.textContent).not.toContain('Nothing needs you right now.');
      await tap('Refresh');
      expect(loadStuckPeople).toHaveBeenLastCalledWith(true);
      expect(host.querySelector('[role=alert]')).toBeNull();
      expect(names()).toHaveLength(3);
   });

   it('nobody stuck: says so in words', async () => {
      loadStuckPeople.mockResolvedValue({ on: true, facts: [], at: STUCK_NOW });
      await show();
      expect(host.textContent).toContain('Nothing needs you right now.');
      await tap('All');
      expect(host.textContent).toContain('Nobody got stuck in the last 7 days.');
   });

   it('a long list comes 60 at a time', async () => {
      const many = Array.from({ length: 130 }, (_, i) => ({
         ...STUCK_FIXTURES[8],
         user_id: `u-many-${i}`,
         username: `borrower-many-${i}`,
         name: `Person ${String(i).padStart(3, '0')}`,
         since: new Date(STUCK_NOW - (i + 1) * 3600_000).toISOString()
      }));
      loadStuckPeople.mockResolvedValue({ on: true, facts: many, at: STUCK_NOW });
      await show('/admin/stuck?list=them');
      expect(names()).toHaveLength(60);
      expect(host.textContent).toContain('60 of 130 shown');
      await tap('Show 60 more');
      expect(names()).toHaveLength(120);
      await tap('Show 10 more');
      expect(names()).toHaveLength(130);
      expect(host.textContent).not.toContain('shown');
   });
});

describe('Stuck people on Home', () => {
   it('shows the three numbers and the three newest who wait for us', async () => {
      const onOpen = vi.fn();
      await render(createElement(StuckHomePanel, { onOpen }), '/admin');
      expect(host.querySelector('h3')?.textContent).toBe('Stuck people');
      const body = host.querySelector('[data-testid=stuck-home]')!;
      expect(body.querySelector('p')?.textContent).toBe('3 need you · 7 waiting on them · 1 our system');
      expect([...body.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
         'Carlo MendozaCall done, your yes or no22 h',
         'Ana ReyesWaiting for your yes or no2 days',
         'Bea CruzOur check5 days'
      ]);
      expect(body.querySelector('a')?.getAttribute('href')).toBe('/admin/user/u-carlo');
      await act(async () => (host.querySelector('[data-testid=stuck-home-open]') as HTMLButtonElement).click());
      expect(onOpen).toHaveBeenCalledTimes(1);
   });

   it('is not there while the list is not switched on; says so when it could not be read', async () => {
      loadStuckPeople.mockResolvedValue({ on: false });
      await render(createElement(StuckHomePanel, { onOpen: vi.fn() }), '/admin');
      expect(host.textContent).toBe('');
      loadStuckPeople.mockRejectedValue(new Error('down'));
      act(() => root.unmount());
      root = createRoot(host);
      await render(createElement(StuckHomePanel, { onOpen: vi.fn() }), '/admin');
      expect(host.textContent).toContain('Couldn’t load this list. Open it to try again.');
   });

   it('says so when nobody is stuck', async () => {
      loadStuckPeople.mockResolvedValue({ on: true, facts: [], at: STUCK_NOW });
      await render(createElement(StuckHomePanel, { onOpen: vi.fn() }), '/admin');
      expect(host.textContent).toContain('Nobody got stuck in the last 7 days.');
   });
});

describe('The person page line', () => {
   it('says where they are now in the list’s own words, and leads to their row', async () => {
      await render(createElement(StuckLine, { userId: 'u-faye' }), '/admin/user/u-faye');
      const line = host.querySelector('[data-testid=where-now]')!;
      expect(line.textContent).toBe(
         'Where they are now: Papers missing · Loan form for $20 not sent: Electric bill and Payslip missing, 3 days. · Waiting on them'
      );
      expect(line.querySelector('a')?.getAttribute('href')).toBe('/admin/stuck?person=u-faye');
   });

   it('someone who stopped over 7 days ago keeps the line, with no link to a list that does not have them', async () => {
      await render(createElement(StuckLine, { userId: 'u-ivy' }), '/admin/user/u-ivy');
      const line = host.querySelector('[data-testid=where-now]')!;
      expect(line.textContent).toContain('Only signed up');
      expect(line.textContent).toContain('Waiting on them');
      expect(line.querySelector('a')).toBeNull();
   });

   it('a yes or a no on the page reads the list again, so the old step does not stay', async () => {
      await render(createElement(StuckLine, { userId: 'u-ana', status: 'none' }), '/admin/user/u-ana');
      expect(host.textContent).toContain('Waiting for your yes or no');
      expect(loadStuckPeople).toHaveBeenLastCalledWith(false);
      loadStuckPeople.mockResolvedValue({ on: true, facts: [], at: STUCK_NOW });
      await render(createElement(StuckLine, { userId: 'u-ana', status: 'rejected' }), '/admin/user/u-ana');
      expect(loadStuckPeople).toHaveBeenLastCalledWith(true);
      expect(host.textContent).toBe('');
   });

   it('shows nothing for someone who is not stuck, while the list is off, or when it could not be read', async () => {
      await render(createElement(StuckLine, { userId: 'u-not-stuck' }), '/admin/user/u-not-stuck');
      expect(host.textContent).toBe('');
      loadStuckPeople.mockResolvedValue({ on: false });
      await render(createElement(StuckLine, { userId: 'u-faye', key: 'off' }), '/admin/user/u-faye');
      expect(host.textContent).toBe('');
      loadStuckPeople.mockRejectedValue(new Error('down'));
      loadChecklist.mockRejectedValue(new Error('down'));
      await render(createElement(StuckLine, { userId: 'u-faye', key: 'down' }), '/admin/user/u-faye');
      expect(host.textContent).toBe('');
   });

   const LIST: Checklist = {
      answer: 'them',
      line: 'A paper is missing.',
      lines: [
         { key: 'id', label: 'ID', state: 'done', text: 'checked' },
         { key: 'history', label: 'Money history', state: 'missing', text: 'not here yet' },
         { key: 'betting', label: 'Betting', state: 'later', text: '' }
      ]
   };
   it('the one checklist under it: the answer beside the step, a line each, no second box', async () => {
      loadChecklist.mockResolvedValue(LIST);
      await render(createElement(StuckLine, { userId: 'u-faye' }), '/admin/user/u-faye');
      expect(loadChecklist).toHaveBeenLastCalledWith('u-faye');
      expect(host.querySelector('[data-testid=where-now] a')?.textContent).toBe('Waiting on them');
      expect([...host.querySelectorAll('[data-testid=checklist] li')].map((l) => l.textContent)).toEqual([
         'ID (done): checked',
         'Money history (missing): not here yet',
         'Betting (later)'
      ]);
   });
   it('someone the 45-day list no longer has still gets their answer; an empty list adds nothing', async () => {
      loadChecklist.mockResolvedValue({ ...LIST, answer: 'ready' });
      await render(createElement(StuckLine, { userId: 'u-not-stuck' }), '/admin/user/u-not-stuck');
      expect(host.querySelector('[data-testid=where-now]')?.textContent).toBe('Where they are now: A paper is missing. · Ready');
      loadChecklist.mockResolvedValue({ answer: 'no', line: 'Closed.', lines: [] });
      await render(createElement(StuckLine, { userId: 'u-not-stuck', key: 'closed' }), '/admin/user/u-not-stuck');
      expect(host.textContent).toBe('');
   });
});
