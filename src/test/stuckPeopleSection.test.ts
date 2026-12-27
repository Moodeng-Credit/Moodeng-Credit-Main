import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StuckAll, StuckLoad, UpdateDraft, UpdateSent } from '@/app/admin/stuck/stuckApi';
import { STUCK_FIXTURES, STUCK_NOW, STUCK_PATHS } from '@/app/admin/stuck/stuckFixtures';
import type { Checklist, Paths, StuckFacts } from '@/app/admin/stuck/stuckModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadStuckPeople = vi.fn<(fresh?: boolean) => Promise<StuckLoad>>();
const loadChecklist = vi.fn<(userId: string) => Promise<Checklist | null>>();
const loadJoinedSince = vi.fn<(from: number) => Promise<string[]>>();
let paths: Paths | null = STUCK_PATHS;
const draftUpdate = vi.fn<(userId: string) => Promise<UpdateDraft>>();
const sendUpdate = vi.fn<(userId: string, step: string, text: string) => Promise<UpdateSent>>();
vi.mock('@/app/admin/stuck/stuckApi', () => ({
   loadStuckPeople: (fresh?: boolean) => loadStuckPeople(fresh),
   loadStuckAll: async (fresh?: boolean): Promise<StuckAll> => {
      const list = await loadStuckPeople(fresh);
      return list.on ? { ...list, paths } : list;
   },
   loadPaths: async (ids: string[]) => (paths ? Object.fromEntries(ids.flatMap((id) => (paths?.[id] ? [[id, paths[id]]] : []))) : null),
   loadJoinedSince: (from: number) => loadJoinedSince(from),
   loadChecklist: (userId: string) => loadChecklist(userId),
   draftUpdate: (userId: string) => draftUpdate(userId),
   sendUpdate: (userId: string, step: string, text: string) => sendUpdate(userId, step, text)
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
const rowOf = (name: string) => [...host.querySelectorAll('[data-testid=stuck-row]')].find((r) => r.textContent?.includes(name))!;
/** "signup:done … yes*:person": the dots of one line, * = the one they stand on. */
const dotsOf = (el: Element) =>
   [...el.querySelectorAll('[data-testid=path-line] .bento-path-dot')]
      .map((d) => `${d.getAttribute('data-dot')}${d.hasAttribute('data-here') ? '*' : ''}:${d.getAttribute('data-state')}`)
      .join(' ');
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
   loadJoinedSince.mockReset().mockResolvedValue([]);
   paths = STUCK_PATHS;
   draftUpdate.mockReset();
   sendUpdate.mockReset();
   getAdminCallFaces.mockClear();
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

describe('Stuck people page', () => {
   it('opens on everyone, the closest to a loan on top, with a count on every list', async () => {
      await show();
      expect(names()).toHaveLength(11);
      expect(button('All').getAttribute('aria-pressed')).toBe('true');
      await tap('Needs you');
      expect(host.querySelector('h1')?.textContent).toBe('Stuck people');
      expect(chip('Needs you')).toBe('Needs you3');
      expect(chip('Waiting on them')).toBe('Waiting on them7');
      expect(chip('Our system')).toBe('Our system1');
      expect(chip('All')).toBe('All11');
      expect(names()).toEqual(['Bea Cruz', 'Carlo Mendoza', 'Ana Reyes']);
      expect(host.querySelector('.bento-stuck-about')?.textContent).toContain('Only people who stopped in the last 7 days.');
      const first = [...host.querySelectorAll('[data-testid=stuck-row]')][0];
      expect(first.textContent).toContain('Our check · $15 · 7 of 10 done');
      expect(first.textContent).toContain('Request for $15 held: they sent back what we asked Dec 20, nobody has looked (5 days).');
      expect(first.textContent).toContain('5 days');
      expect(first.textContent).toContain('Messenger (open), Push, Email');
      expect(first.textContent).toContain('Told Dec 19 by Push and Messenger');
      // Only the people on screen have their pictures asked for.
      expect(getAdminCallFaces).toHaveBeenLastCalledWith(['u-ana', 'u-bea', 'u-carlo']);
   });

   it('every person has a line of eleven named dots, the big one says how long', async () => {
      await show();
      const faye = rowOf('Faye Villanueva');
      expect(dotsOf(faye)).toBe(
         'signup:done messenger:done interview:done payslip*:missing history:done bills:missing yes:done call:done id:done request:missing funded:later'
      );
      expect([...faye.querySelectorAll('.bento-path-name')].map((n) => n.textContent)).toEqual([
         'Signed up',
         'Messenger',
         'Interview',
         'Payslip',
         'GCash or bank',
         'Bills',
         'Our yes',
         'Call',
         'ID',
         'Request',
         'Funded'
      ]);
      expect(faye.querySelector('.bento-path-stop[data-here]')?.textContent).toBe('Payslip3 days');
      // Said once: under the dot, not in the corner as well.
      expect(faye.querySelector('.bento-sr-wait')).toBeNull();
      expect(faye.querySelector('[data-testid=path-line] .sr-only')?.textContent).toBe(
         '7 of 11 done. Stands on Payslip (income proof): missing, payslips for the whole month: not here yet, for 3 days. Also open: Bills and other papers: missing, electric bill: not here yet; Loan request sent: missing, not sent.'
      );
      // A step we do not know: no dots, and the days stay in the corner.
      expect(dotsOf(rowOf('Mara Lim'))).toBe('');
      expect(rowOf('Mara Lim').querySelector('.bento-sr-wait')?.textContent).toBe('Waiting 43 h');
   });

   it('under the sentence: what is missing, then what their chat says; nothing for someone without either', async () => {
      await show();
      const gaps = (name: string) => [...rowOf(name).querySelectorAll('[data-testid=stuck-gap]')].map((g) => g.textContent);
      expect(gaps('Ana Reyes')).toEqual([
         'Missing from them: payslips for the whole month (they sent a different paper). Not asked for yet: the bill.',
         'They asked us something (Dec 24, 6:20 PM), nobody answered yet.'
      ]);
      expect(gaps('Bea Cruz')).toEqual([]);
   });

   it('who comes first can be changed', async () => {
      await show('/admin/stuck?list=us');
      await tap('Newest');
      expect(names()).toEqual(['Carlo Mendoza', 'Ana Reyes', 'Bea Cruz']);
      await tap('Waiting longest');
      expect(names()).toEqual(['Bea Cruz', 'Ana Reyes', 'Carlo Mendoza']);
      expect([...host.querySelectorAll('.bento-sr-rank')].map((n) => n.textContent)).toEqual(['Number 1', 'Number 2', 'Number 3']);
   });

   it('the dots could not be loaded: says so, the list stays', async () => {
      paths = null;
      await show('/admin/stuck?list=us');
      expect(names()).toEqual(['Bea Cruz', 'Ana Reyes', 'Carlo Mendoza']);
      expect(host.querySelector('[role=status]')?.textContent).toContain('The dots could not be loaded. The list itself is right.');
      expect(host.querySelector('[data-testid=path-counts]')).toBeNull();
      expect(rowOf('Bea Cruz').querySelector('.bento-sr-wait')?.textContent).toBe('Waiting 5 days');
   });

   describe('"Send an update"', () => {
      const DRAFT: UpdateDraft = {
         ok: true,
         step: 'book_call',
         text: 'Hi Ana! An update on your Moodeng application.',
         button: 'Pick a time',
         ways: ['Messenger', 'push'],
         messenger_closed_hours: null
      };
      const tell = (name: string) =>
         act(async () => (host.querySelector(`[aria-label="Send ${name} an update"]`) as HTMLButtonElement).click());
      const box = () => host.querySelector('[data-testid=update-box]')!;

      it('shows the words first; nothing goes out before "Send it"', async () => {
         draftUpdate.mockResolvedValue(DRAFT);
         sendUpdate.mockResolvedValue({ ok: true, ways: ['Messenger'] });
         await show('/admin/stuck?list=us');
         await tell('Ana Reyes');
         expect(draftUpdate).toHaveBeenCalledWith('u-ana');
         expect(box().querySelector('textarea')?.value).toBe(DRAFT.ok ? DRAFT.text : '');
         expect(box().textContent).toContain('Goes by Messenger and a notification on their phone. Under it is a button: “Pick a time”.');
         expect(sendUpdate).not.toHaveBeenCalled();
         await tap('Send it');
         expect(sendUpdate).toHaveBeenCalledTimes(1);
         expect(sendUpdate).toHaveBeenCalledWith('u-ana', 'book_call', 'Hi Ana! An update on your Moodeng application.');
         expect(box().textContent).toContain('Sent by Messenger.');
      });

      it('they moved on while the window was open: the new words, and nothing was sent', async () => {
         draftUpdate.mockResolvedValue(DRAFT);
         sendUpdate.mockResolvedValue({ ok: false, reason: 'moved_on' });
         await show('/admin/stuck?list=us');
         await tell('Ana Reyes');
         await tap('Send it');
         expect(draftUpdate).toHaveBeenCalledTimes(2);
         expect(box().querySelector('[role=alert]')?.textContent).toContain('Please read them again. Nothing was sent.');
      });

      it('a lost answer never claims it was sent, and keeps the words', async () => {
         draftUpdate.mockResolvedValue(DRAFT);
         sendUpdate.mockRejectedValue(new Error('no connection'));
         await show('/admin/stuck?list=us');
         await tell('Ana Reyes');
         await tap('Send it');
         expect(box().querySelector('[role=alert]')?.textContent).toContain('We don’t know if it went out. (no connection)');
         expect(box().querySelector('textarea')?.value).toContain('Hi Ana!');
      });

      it('nothing to tell them, or no way to reach them: said in words, with nothing to send', async () => {
         draftUpdate.mockResolvedValue({ ok: false, reason: 'nothing_to_say' });
         await show('/admin/stuck?list=us');
         await tell('Ana Reyes');
         expect(box().textContent).toContain('There is nothing to tell them right now.');
         expect(box().querySelectorAll('button, textarea')).toHaveLength(0);
         // Our turn, but a paper is missing: never "nothing to do now".
         draftUpdate.mockResolvedValue({ ok: false, reason: 'papers_first', papers: ['Payslips'] });
         await tell('Carlo Mendoza');
         expect(box().textContent).toContain('Still missing: Payslips.');
         expect(box().textContent).toContain('nothing was sent');
         expect(box().querySelectorAll('button, textarea')).toHaveLength(0);
         draftUpdate.mockResolvedValue({ ...DRAFT, ways: [] } as UpdateDraft);
         await tell('Bea Cruz');
         expect(box().textContent).toContain('We have no way to reach them');
         // Known before: no button at all.
         await tap('Waiting on them');
         expect(host.querySelector('[aria-label="Send @borrower-h an update"]')).toBeNull();
      });

      it('one that went out today: no second button, it says who sent it and when', async () => {
         await show('/admin/stuck?list=them');
         expect(host.querySelector('[aria-label="Send Elmer Dela Cruz an update"]')).toBeNull();
         expect(rowOf('Elmer Dela Cruz').textContent).toContain('Update sent 3 h ago by Rosa');
         await tap('Elmer Dela Cruz');
         expect(box().textContent).toBe('Update sent 3 h ago by Rosa. You can send the next one 12 hours after it.');
         expect(draftUpdate).not.toHaveBeenCalled();
      });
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
      // One button, which only opens the words: nothing in the opened row decides anything.
      expect([...opened.querySelectorAll('button, input, textarea, select')].map((b) => b.textContent)).toEqual(['Send an update']);
      // The dots in words, without the ones that say nothing yet.
      expect([...opened.querySelectorAll('[data-testid=stuck-dots] li')].map((l) => l.textContent)).toEqual([
         'Signed up, first questions: done',
         'Messenger connected: done',
         'Interview: done',
         'Payslip (income proof): needs one of us, payslips for the whole month: sent, nobody has looked yet',
         'GCash or bank statement: done, one month of GCash or bank history: here',
         'Bills and other papers: comes later, the loan form asks for it',
         'Our yes: needs one of us, waiting for your yes or no',
         'ID check: comes later, the loan form asks for it'
      ]);
      await tap('Ana Reyes');
      expect(host.querySelector('[data-testid=stuck-opened]')).toBeNull();
   });

   it('a paper our AI is reading: no waiting time in the row, and no day in the opened one', async () => {
      const reading = { ...STUCK_FIXTURES[3], stage: 'papers', blocker: 'paper_reading', since: '2026-12-22T13:00:00Z' };
      loadStuckPeople.mockResolvedValue({ on: true, facts: [reading], at: STUCK_NOW });
      await show('/admin/stuck?list=system');
      expect(host.querySelector('.bento-sr-who')?.textContent).toContain('Our AI is reading their papers');
      expect(host.querySelector('.bento-path-wait')).toBeNull();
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
      expect(names()[0]).toBe('Faye Villanueva');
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

   it('the line on top counts who stands on each dot; one tap shows only them', async () => {
      await show();
      const dots = () => [...host.querySelectorAll('[data-testid=path-counts] button')];
      expect(dots().map((b) => b.textContent)).toEqual([
         '0Signed up',
         '1Messenger',
         '3Interview',
         '1Payslip',
         '1GCash or bank',
         '0Bills',
         '1Our yes',
         '2Call',
         '0ID',
         '1Request',
         '0Funded'
      ]);
      const payslip = () => dots()[3] as HTMLButtonElement;
      expect(payslip().getAttribute('aria-label')).toBe('Payslip: 1 person');
      expect((dots()[0] as HTMLButtonElement).disabled).toBe(true);
      await act(async () => payslip().click());
      expect(names()).toEqual(['Faye Villanueva']);
      expect(payslip().getAttribute('aria-pressed')).toBe('true');
      await act(async () => payslip().click());
      expect(names()).toHaveLength(11);
      // Someone on a step nobody named yet is counted too.
      await tap('Not on a dot');
      expect(names()).toEqual(['Mara Lim']);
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
      await show('/admin/stuck?list=us');
      await type('villanueva');
      expect(host.textContent).toContain('Nobody here by that name. 1 on the other lists.');
      await tap('Show them');
      expect(names()).toEqual(['Faye Villanueva']);
   });

   it('"Joined this week"', async () => {
      await show('/admin/stuck?list=them');
      await tap('Joined this week');
      expect(names()).toEqual(['Jun Bautista', 'Gino Ramos', 'Leo Garcia', '@borrower-h', 'Mara Lim']);
   });

   it('a step and a reason nobody named yet still show, by their keys', async () => {
      await show('/admin/stuck?list=them&step=other');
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
      expect(names()).toHaveLength(11);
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
      expect(names()).toHaveLength(10);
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
      expect(names()).toHaveLength(11);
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
      expect(host.textContent).not.toContain('Nobody got stuck');
      await tap('Refresh');
      expect(loadStuckPeople).toHaveBeenLastCalledWith(true);
      expect(host.querySelector('[role=alert]')).toBeNull();
      expect(names()).toHaveLength(11);
   });

   it('nobody stuck: says so in words', async () => {
      loadStuckPeople.mockResolvedValue({ on: true, facts: [], at: STUCK_NOW });
      await show();
      expect(host.textContent).toContain('Nobody got stuck in the last 7 days.');
      await tap('Needs you');
      expect(host.textContent).toContain('Nothing needs you right now.');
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
   it('shows how many stand on each dot, and the five closest to a loan with their dots', async () => {
      const onOpen = vi.fn();
      await render(createElement(StuckHomePanel, { onOpen }), '/admin');
      expect(host.querySelector('h3')?.textContent).toBe('How far people are');
      const body = host.querySelector('[data-testid=stuck-home]')!;
      expect(body.querySelector('p')?.textContent).toBe('3 need you · 7 waiting on them · 1 our system');
      const list = [...body.querySelectorAll('[data-testid=stuck-home-top] li')];
      expect(list.map((li) => li.querySelector('a')?.textContent)).toEqual([
         'Bea Cruz',
         'Faye Villanueva',
         'Elmer Dela Cruz',
         'Carlo Mendoza',
         'Ana Reyes'
      ]);
      expect(list.map((li) => li.querySelector('.bento-path-stop[data-here]')?.textContent)).toEqual([
         'Request5 days',
         'Payslip3 days',
         'Call7 days',
         'Call22 h',
         'Our yes2 days'
      ]);
      expect(body.querySelectorAll('[data-testid=path-counts] button')).toHaveLength(11);
      expect(list[0].querySelector('a')?.getAttribute('href')).toBe('/admin/user/u-bea');
      await act(async () => (host.querySelector('[data-testid=stuck-home-open]') as HTMLButtonElement).click());
      expect(onOpen).toHaveBeenCalledTimes(1);
   });

   it('everyone who signed up yesterday or today has a row of their own, however far they are from a loan', async () => {
      const joined = (n: number, at: string): StuckFacts => ({
         ...STUCK_FIXTURES.find((f) => f.user_id === 'u-ivy')!,
         user_id: `u-new-${n}`,
         name: `New Person${String(n).padStart(2, '0')}`,
         joined_at: at,
         since: at
      });
      // Bangkok: the first one came the day before yesterday, a minute to midnight.
      const fresh = [
         joined(0, '2026-12-23T16:59:00Z'),
         joined(1, '2026-12-23T17:00:00Z'),
         ...Array.from({ length: 11 }, (_, i) => joined(i + 2, `2026-12-25T01:${10 + i}:00Z`))
      ];
      const facts = [...STUCK_FIXTURES.filter((f) => !f.joined_at || f.joined_at < '2026-12-23T17:00:00Z'), ...fresh];
      loadStuckPeople.mockResolvedValue({ on: true, facts, at: STUCK_NOW });
      loadJoinedSince.mockResolvedValue([...fresh.slice(1).map((f) => f.user_id), 'u-said-no', 'u-also-no']);
      await render(createElement(StuckHomePanel, { onOpen: vi.fn() }), '/admin');
      expect(loadJoinedSince).toHaveBeenCalledWith(Date.parse('2026-12-23T17:00:00Z'));
      const box = host.querySelector('[data-testid=stuck-home-new]')!;
      expect(box.querySelector('p')?.textContent).toBe('New since yesterday 12');
      const rows = () => [...box.querySelectorAll('li')].map((li) => li.textContent ?? '');
      expect(rows()).toHaveLength(10);
      expect(rows()[0]).toContain('New Person01Signed up yesterday, 12:00 AM');
      expect(rows()[1]).toContain('New Person02Signed up today, 8:10 AM');
      await tap('Show all 12');
      expect(rows()).toHaveLength(12);
      expect(box.textContent).not.toContain('New Person00');
      expect(box.textContent).toContain('2 more signed up and are not in this list: we said no');
      await tap('Show fewer');
      expect(rows()).toHaveLength(10);
   });

   it('the sign-ups could not be counted: the new people are there, and nothing is said about the others', async () => {
      loadJoinedSince.mockRejectedValue(new Error('down'));
      await render(createElement(StuckHomePanel, { onOpen: vi.fn() }), '/admin');
      expect(host.querySelector('[data-testid=stuck-home-new] li')).not.toBeNull();
      expect(host.textContent).not.toContain('more signed up');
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
      // Under it their dots, and the update button.
      expect(host.querySelector('[data-testid=person-path] .bento-path-stop[data-here]')?.textContent).toBe('Payslip3 days');
      expect(host.querySelector('[data-testid=update-box] button')?.textContent).toBe('Send an update');
   });

   it('someone who stopped over 7 days ago keeps the line, with no link to a list that does not have them', async () => {
      await render(createElement(StuckLine, { userId: 'u-ivy' }), '/admin/user/u-ivy');
      const line = host.querySelector('[data-testid=where-now]')!;
      expect(line.textContent).toContain('Only signed up');
      expect(line.textContent).toContain('Waiting on them');
      expect(line.querySelector('a')).toBeNull();
      expect(host.querySelector('[data-testid=person-path]')).not.toBeNull();
      expect(host.querySelector('[data-testid=update-box]')).toBeNull();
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

describe('stuck people: no answer for a day', () => {
   const ago = (hours: number) => new Date(STUCK_NOW - hours * 3_600_000).toISOString();
   const quiet: StuckFacts = {
      ...STUCK_FIXTURES[0],
      user_id: 'u-quiet',
      name: 'Quiet Santos',
      stage: 'interview_start',
      whose: 'them',
      since: ago(50),
      check_in_at: ago(30)
   };
   beforeEach(() => {
      loadStuckPeople.mockResolvedValue({ on: true, facts: [...STUCK_FIXTURES, quiet], at: STUCK_NOW });
      loadJoinedSince.mockResolvedValue([]);
   });

   it('is not in the ranking, but in the folded list under it, with a link to the person', async () => {
      await show();
      expect(names()).not.toContain('Quiet Santos');
      const box = host.querySelector('[data-testid=stuck-quiet]')!;
      expect(box.querySelector('summary')?.textContent).toContain('No answer for over a day (1)');
      expect(box.textContent).toContain('Quiet Santos: Interview not started, we asked 30 h ago');
      expect(box.querySelector('a')?.getAttribute('href')).toBe('/admin/user/u-quiet');
   });

   it('a link to that person says why they are not there', async () => {
      await show('/admin/stuck?person=u-quiet');
      expect(host.textContent).toContain('did not answer for over a day');
   });

   it('Home says how many', async () => {
      await render(createElement(StuckHomePanel, { onOpen: () => undefined }), '/admin/home');
      expect(host.querySelector('[data-testid=stuck-home-quiet]')?.textContent).toContain('1 more did not answer us');
   });
});
