import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FollowUpPage from '@/app/follow-up/page';

// Renders /follow-up-preview (made-up people) and clicks through one contact, so a broken page shows up in CI.
// Sample mode never calls the server: any RPC here fails the test.
const rpc = vi.fn(() => {
   throw new Error('sample mode must not call the server');
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
vi.mock('react-redux', () => ({ useSelector: () => undefined }));

let container: HTMLDivElement;
let root: Root;

const text = () => container.textContent ?? '';
const button = (label: string) => {
   const el = Array.from(container.querySelectorAll<HTMLElement>('button, a')).find((b) => b.textContent?.trim() === label);
   if (!el) throw new Error(`no "${label}" button`);
   return el;
};
const click = async (el: HTMLElement) => {
   await act(async () => {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
   });
};

const renderAt = async (address: string) => {
   const client = new QueryClient();
   await act(async () => {
      root.render(
         createElement(
            QueryClientProvider,
            { client },
            createElement(MemoryRouter, { initialEntries: [address] }, createElement(FollowUpPage, { sample: true }))
         )
      );
   });
};

/** Types into a React-controlled input. */
const typeInto = async (input: HTMLInputElement, value: string) => {
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
};

describe('follow-up page (sample)', () => {
   beforeEach(async () => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      await renderAt('/follow-up-preview?tab=overdue');
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   it('shows the pay box, the tabs and the card sections', () => {
      // The pay card: this month's amount on one ticket, the most she can earn on the other.
      const pay = container.querySelector('[aria-label="Your pay"]')!;
      expect(text()).toContain('My pay$56.50');
      expect(pay.textContent).toContain('This month so far$56.50');
      expect(pay.textContent).toContain('$100most in a month');
      expect(pay.textContent).toContain('Last month: $82.50');
      // A row: the amount and a pill on the right, the due day under the name.
      const testa = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Testa Sampleton'))!;
      expect(testa.textContent).toContain('$22.003 days late');
      expect(testa.textContent).toContain('Was due Dec 17');
      expect(text()).toContain('Repaid after your contact: 6 × $0.75 = $4.50');
      const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map((t) => t.textContent);
      // Counts on the first three (whole list), none on Calls, Log or Contract.
      expect(tabs).toEqual(['Overdue5', 'Soon4', 'New1', 'Calls', 'Log', 'Contract']);
      expect(text()).toContain('Tried 3 times · last: no answer (yesterday)');
      expect(text()).toContain('No answer on 3 days. Try a Facebook message.');
      expect(text()).toMatch(/Said [A-Z][a-z]{2} \d+, not paid yet/);
      expect(text()).toContain('Wrong number: tell the team');
      // Call buttons use tel: links.
      expect(container.querySelector('a[href="tel:+639170000001"]')).not.toBeNull();
   });

   it('a tap opens "What happened?" on the card; Save shows the contact line and a Log entry', async () => {
      const nemoCard = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Nemo Nocontact'))!;
      const logCall = Array.from(nemoCard.querySelectorAll('button')).find((b) => b.textContent === 'Log a contact')!;
      await click(logCall);
      expect(nemoCard.textContent).toContain('What happened?');
      await click(Array.from(nemoCard.querySelectorAll('button')).find((b) => b.textContent === 'Will pay')!);
      expect(nemoCard.querySelector('input[type="date"]')).not.toBeNull();
      await click(Array.from(nemoCard.querySelectorAll('button')).find((b) => b.textContent === 'Save')!);
      expect(text()).not.toContain('What happened?');
      expect(text()).toContain('Waiting for their pay day');
      const after = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Nemo Nocontact'))!;
      expect(after.textContent).toMatch(/Contacted today · Will pay [A-Z][a-z]{2} \d+/);
      await click(button('Log'));
      expect(text()).toContain('Nemo Nocontact');
      expect(text()).toContain('Repaid after');
      expect(rpc).not.toHaveBeenCalled();
   });

   it('finds a person on any list by name or number, and says who is left today', async () => {
      expect(container.querySelector('[data-testid="follow-up-today"]')!.textContent).toMatch(/^\d+ left on this list today$/);
      const box = container.querySelector<HTMLInputElement>('input[type="search"]')!;
      const headings = () => Array.from(container.querySelectorAll('[role="tabpanel"] h2')).map((h) => h.textContent);
      await typeInto(box, '0917 000 0001');
      expect(headings()).toEqual(['Overdue']);
      expect(text()).toContain('Testa Sampleton');
      expect(text()).not.toContain('Mocky Placeholder');
      await typeInto(box, 'zzz');
      expect(text()).toContain('Nobody on your lists with that name or number');
      await typeInto(box, '');
      expect(headings()).toContain('Their pay day passed');
      expect(headings()).toContain('The team takes over');
   });

   it('Skip after a tap moves the card under Done today', async () => {
      const card = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Mocky Placeholder-Delacruz'))!;
      await click(Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Log a contact')!);
      await click(Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Skip')!);
      expect(text()).toContain('Done today');
      const after = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Mocky Placeholder-Delacruz'))!;
      expect(after.textContent).toContain('Contacted today');
      expect(after.textContent).toContain('Add what happened');
   });

   it('shows a short summary of each person', () => {
      const testa = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Testa Sampleton'))!;
      expect(testa.textContent).toContain('Repaid 3 loans before, 1 late · Borrowed $20.00 on Nov 17');
      expect(testa.textContent).toMatch(/Your note \([A-Z][a-z]{2} \d+\): Rang twice/);
      const mocky = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Mocky Placeholder'))!;
      expect(mocky.textContent).toContain('First loan');
   });

   it("a team note shows on that person's card only", () => {
      const notes = Array.from(container.querySelectorAll('[data-testid="follow-up-team-note"]'));
      expect(notes.map((n) => n.textContent)).toEqual(['Team note: Asked for more days until the 22nd, no reply since.']);
      expect(notes[0].closest('li')!.textContent).toContain('Nemo Nocontact');
   });

   it('Messages: three ready messages, what to say on a call, the number; Copy says Copied and logs nothing', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      const card = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Testa Sampleton'))!;
      await click(Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Messages')!);
      const panel = card.querySelector('[aria-label="Messages"]')!;
      expect(panel).not.toBeNull();
      expect(panel.textContent).toContain('Reminder');
      expect(panel.textContent).toContain('Ask what day');
      expect(panel.textContent).toContain('Taglish');
      expect(panel.textContent).toContain('On a call');
      expect(panel.textContent).toContain('Hi, am I talking to Testa? This is the Moodeng team.');
      expect(panel.textContent).toContain('Number: +63 917 000 0001');
      expect(panel.querySelectorAll('a[href^="https://wa.me/639170000001?text="]').length).toBe(3);
      const copy = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Copy')!;
      await click(copy);
      expect(writeText).toHaveBeenCalledWith(
         'Hi Testa, this is the Moodeng team. Your payment of $22.00 was due on Dec 17. Can you pay today at moodeng.app?'
      );
      expect(copy.textContent).toBe('Copied');
      expect(panel.textContent).toContain('After you send it, tap "Log a contact".');
      // Copy never logs a contact.
      expect(card.textContent).not.toContain('What happened?');
      expect(rpc).not.toHaveBeenCalled();
   });

   it('an unconfirmed number: only Hello, no "On a call"', async () => {
      await click(Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]')).find((t) => t.textContent?.startsWith('Soon'))!);
      const card = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Dummy Demo'))!;
      await click(Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Messages')!);
      const panel = card.querySelector('[aria-label="Messages"]')!;
      expect(panel.textContent).toContain('Hello');
      expect(panel.textContent).not.toContain('Reminder');
      expect(panel.textContent).not.toContain('On a call');
      expect(panel.textContent).not.toContain('$');
   });

   it('a WhatsApp tap inside Messages logs a contact like the main button', async () => {
      const card = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Testa Sampleton'))!;
      await click(Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Messages')!);
      const wa = card.querySelector<HTMLElement>('[aria-label="Messages"] a[href^="https://wa.me/"]')!;
      // jsdom would try to navigate: keep the click on the page.
      wa.addEventListener('click', (e) => e.preventDefault());
      await click(wa);
      expect(card.textContent).toContain('What happened?');
   });
   it('Calls tab: the team call list with tel: buttons and the three outcomes, no links into the admin pages', async () => {
      await click(button('Calls'));
      const panel = container.querySelector('[data-testid="follow-up-calls"]')!;
      expect(panel.querySelector('[data-testid="call-today"]')).not.toBeNull();
      expect(panel.querySelectorAll('[data-testid="call-row"]').length).toBeGreaterThan(0);
      expect(panel.querySelector('a[href^="tel:+63"]')).not.toBeNull();
      // Who has to pay today and in the next 2 days is on the list too, before the late ones.
      const tags = Array.from(panel.querySelectorAll('[data-testid="call-row"]')).map((r) => r.querySelector('span')!.textContent);
      expect(tags.slice(2, 5)).toEqual(['due today', 'due in 2 days', 'late, no reply']);
      expect(panel.textContent).toContain('No answer');
      expect(panel.textContent).toContain('Reached');
      // A person with no number: she is sent to her own lists, never to an admin page or the Page inbox.
      expect(panel.querySelector('[data-testid="call-helper-no-number"]')).not.toBeNull();
      // One narrow column, also on a computer: cards only, the admin's wide table would run off the page.
      expect(panel.querySelectorAll('[data-testid="call-row"]').length).toBeGreaterThan(0);
      expect(panel.querySelector('table')).toBeNull();
      expect(panel.querySelector('a[href^="/admin"]')).toBeNull();
      expect(panel.querySelector('[data-testid="call-message"]')).toBeNull();
      // A tap in sample mode calls no server (the rpc mock throws) and takes the row off the list.
      const before = panel.querySelectorAll('[data-testid="call-row"]').length;
      const first = panel.querySelector('[data-testid="call-row"]')!;
      await click(Array.from(first.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'No answer')!);
      expect(panel.querySelectorAll('[data-testid="call-row"]').length).toBe(before - 1);
   });

   it('Soon tab: due in the next 3 days on top and counted for today, with what an extension costs; the rest can wait', async () => {
      await click(Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]')).find((t) => t.textContent?.startsWith('Soon'))!);
      const titles = Array.from(container.querySelectorAll('[role="tabpanel"] h2')).map((h) => h.textContent);
      expect(titles.slice(0, 2)).toEqual(['Due today and in the next 3 days', 'Due in 4 to 10 days']);
      expect(container.querySelector('[data-testid="follow-up-today"]')!.textContent).toBe('1 left on this list today');
      expect(container.querySelectorAll('[data-testid="follow-up-extend"]')).toHaveLength(1);
      expect(container.querySelector('[data-testid="follow-up-extend"]')!.textContent).toContain('1 week: +$1, pays $30.00 by Dec 27');
   });

   it('Contract tab: who signed and when, the text, and Copy', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      await click(button('Contract'));
      const panel = container.querySelector('[aria-label="Your contract"]')!;
      expect(panel.textContent).toContain('Signed by Hana Sample Helper');
      expect(panel.textContent).toMatch(/\d+ [A-Z][a-z]{2} \d{4}, \d+:\d{2} [AP]M \(Philippine time\)/);
      expect(panel.textContent).toContain('Work and confidentiality agreement');
      expect(panel.querySelector('h3')!.textContent).toBe('Part A: The work');
      expect(panel.querySelector('h4')!.textContent).toBe('1. What you do');
      expect(Array.from(panel.querySelectorAll('li')).map((li) => li.textContent)).toContain('Fixed pay: US$ 40 a month.');
      expect(panel.textContent).toContain('For Moodeng: Sam Sample, Director, Sample Company LLC');
      // No sign form once signed, and no borrower cards on this tab.
      expect(panel.querySelector('form')).toBeNull();
      expect(text()).not.toContain('Testa Sampleton');
      await click(button('Copy'));
      const copiedText = (writeText.mock.calls[0] as unknown as [string])[0];
      expect(copiedText).toContain('# Part A: The work');
      expect(copiedText).toContain('Signed by Hana Sample Helper on ');
      expect(rpc).not.toHaveBeenCalled();
   });
});

describe('follow-up page (sample, contract not signed yet)', () => {
   beforeEach(async () => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      await renderAt('/follow-up-preview?contract=sign');
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   const nameInput = () => container.querySelector<HTMLInputElement>('#follow-up-sign-name')!;
   const tick = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

   it('shows only the contract: no pay box, no tabs, no people', () => {
      expect(text()).toContain('Before you start');
      expect(text()).toContain('Work and confidentiality agreement');
      expect(text()).toContain('Part A: The work');
      expect(text()).toContain('I have read this contract and I agree to it.');
      expect(container.querySelector('[aria-label="Your pay"]')).toBeNull();
      expect(container.querySelectorAll('[role="tab"]').length).toBe(0);
      expect(text()).not.toContain('Testa Sampleton');
      expect(text()).not.toContain('Signed by');
   });

   it('does not sign without the tick or with a name that is not a full name', async () => {
      await click(button('Sign and start'));
      expect(container.querySelector('[role="alert"]')!.textContent).toBe('Tick the box first');
      await click(tick());
      await click(button('Sign and start'));
      expect(container.querySelector('[role="alert"]')!.textContent).toBe('Type your full name');
      await typeInto(nameInput(), 'Hana');
      await click(button('Sign and start'));
      expect(container.querySelector('[role="alert"]')!.textContent).toBe('Type your first name and last name');
      await typeInto(nameInput(), 'Hana Helper 2');
      await click(button('Sign and start'));
      expect(container.querySelector('[role="alert"]')!.textContent).toBe('Use letters only, no numbers or symbols');
      // Still the sign screen.
      expect(container.querySelectorAll('[role="tab"]').length).toBe(0);
   });

   it('tick + full name signs: the lists appear and the Contract tab shows the signature', async () => {
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
      await click(tick());
      await typeInto(nameInput(), '  Hana   Maria Helper ');
      await click(button('Sign and start'));
      expect(text()).not.toContain('Before you start');
      expect(container.querySelector('[aria-label="Your pay"]')).not.toBeNull();
      // The page opens on the Mahjid call list; her other lists are one tap away.
      expect(container.querySelector('[data-testid="mahjid-calls"]')).not.toBeNull();
      await click(container.querySelector<HTMLElement>('[role="tab"]')!);
      expect(text()).toContain('Testa Sampleton');
      await click(button('Contract'));
      expect(container.querySelector('[aria-label="Your contract"]')!.textContent).toContain('Signed by Hana Maria Helper');
      expect(scrollTo).toHaveBeenCalledWith(0, 0);
      scrollTo.mockRestore();
      expect(rpc).not.toHaveBeenCalled();
   });
});

describe('follow-up page (admin, read-only view of a helper)', () => {
   beforeEach(() => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      rpc.mockImplementation(((name: string) =>
         Promise.resolve({
            data:
               name === 'admin_followup_board'
                  ? {
                       allowed: true,
                       viewing: 'sample.helper',
                       overdue: [
                          { key: 'a', first_name: 'Ana', full_name: 'Ana Sample', owed: 10, days_late: 2, team_note: ' Refuses to pay. ' },
                          { key: 'b', first_name: 'Ben', full_name: 'Ben Sample', owed: 12, days_late: 1, team_note: '' }
                       ]
                    }
                  : null,
            error: null
         })) as never);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      rpc.mockReset();
      rpc.mockImplementation(() => {
         throw new Error('sample mode must not call the server');
      });
   });

   it('shows the team note there too', async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(MemoryRouter, { initialEntries: ['/follow-up?as=sample.helper'] }, createElement(FollowUpPage))
            )
         );
      });
      for (let i = 0; i < 5 && !text().includes('Ana Sample'); i++) await act(() => new Promise((r) => setTimeout(r, 0)));
      expect(rpc).toHaveBeenCalledWith('admin_followup_board', { p_who: 'sample.helper' });
      const notes = Array.from(container.querySelectorAll('[data-testid="follow-up-team-note"]'));
      expect(notes.map((n) => n.textContent)).toEqual(['Team note: Refuses to pay.']);
      expect(notes[0].closest('li')!.textContent).toContain('Ana Sample');
   });
});

describe("follow-up page (admin's own page: everyone's updates)", () => {
   const when = new Date().toISOString();
   const row = { owed: 10, days_late: 2, last_contact_at: null };
   let team: { data: unknown; error: unknown };
   let own: Record<string, unknown>;

   beforeEach(() => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      own = {
         allowed: true,
         overdue: [
            { ...row, key: 'a', first_name: 'Ana', full_name: 'Ana Sample' },
            { ...row, key: 'b', first_name: 'Ben', full_name: 'Ben Sample' },
            { ...row, key: 'c', first_name: 'Cy', full_name: 'Cy Sample' }
         ]
      };
      const contact = { last_contact_at: when, last_channel: 'call', tries: 1, contacts: 1, contacted_today: true };
      team = {
         data: {
            allowed: true,
            people: {
               a: {
                  ...contact,
                  last_result: 'no_answer',
                  last_contact_id: 5,
                  last_by: 'Hana',
                  last_mine: false,
                  note: 'Rang twice',
                  note_at: when,
                  note_by: 'Hana',
                  note_mine: false
               },
               b: { ...contact, last_result: null, last_contact_id: 6, last_by: 'boss', last_mine: true },
               c: { ...contact, last_result: null, last_contact_id: 7, last_by: 'Hana', last_mine: false }
            },
            log: [
               { id: 6, name: 'Ben Sample', by: 'boss', mine: true, channel: 'call', list: 'overdue', created_at: when },
               {
                  id: 5,
                  name: 'Ana Sample',
                  by: 'Hana',
                  mine: false,
                  channel: 'call',
                  list: 'overdue',
                  result: 'no_answer',
                  created_at: when
               }
            ]
         },
         error: null
      };
      rpc.mockReset();
      rpc.mockImplementation(((name: string) =>
         Promise.resolve(name === 'team_followup_updates' ? team : { data: own, error: null })) as never);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   const open = async (address: string) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(MemoryRouter, { initialEntries: [address] }, createElement(FollowUpPage))
            )
         );
      });
      for (let i = 0; i < 10 && container.querySelector('[aria-busy]'); i++) await act(() => new Promise((r) => setTimeout(r, 0)));
   };
   const card = (name: string) => Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes(name))!;

   it('cards say who made the contact and whose note it is', async () => {
      await open('/follow-up?tab=overdue');
      expect(card('Ana Sample').textContent).toContain('Called today · No answer · by Hana');
      expect(card('Ana Sample').textContent).toMatch(/Hana's note \([^)]+\): Rang twice/);
      expect(card('Ben Sample').textContent).toContain('Called today · by you');
      expect(text()).toContain('Done today');
   });

   it('"Add what happened" only on your own contact', async () => {
      await open('/follow-up?tab=overdue');
      expect(card('Ben Sample').textContent).toContain('Add what happened');
      expect(card('Cy Sample').textContent).toContain('by Hana');
      expect(card('Cy Sample').textContent).not.toContain('Add what happened');
   });

   it("the Log is everyone's, with names", async () => {
      await open('/follow-up?tab=log');
      expect(text()).toContain("Everyone's contacts");
      expect(card('Ana Sample').textContent).toContain('Hana · Called');
      expect(card('Ben Sample').textContent).toContain('You · Called');
   });

   it("says so when the team's updates could not load", async () => {
      team = { data: null, error: { code: '500' } };
      await open('/follow-up?tab=overdue');
      expect(text()).toContain("Could not load the team's updates");
      expect(text()).toContain('Ana Sample');
   });

   it('a helper is never shown, or asked for, the team updates', async () => {
      const month = { fixed: 40, total: 40, payable: 40 };
      own = { ...own, pay: { enabled: true, this_month: month, last_month: month } };
      await open('/follow-up?tab=log');
      expect(rpc).not.toHaveBeenCalledWith('team_followup_updates');
      expect(text()).not.toContain("Everyone's contacts");
   });
});

describe('follow-up page: "Call again this evening"', () => {
   beforeEach(() => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      vi.useFakeTimers({ toFake: ['Date'] });
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      const month = { fixed: 40, total: 40, payable: 40 };
      rpc.mockReset();
      rpc.mockImplementation((() =>
         Promise.resolve({
            data: {
               allowed: true,
               pay: { enabled: true, this_month: month, last_month: month },
               call_again: ['m'],
               overdue: [
                  { key: 'n', first_name: 'Nora', full_name: 'Nora Notyet', owed: 10, days_late: 2 },
                  {
                     key: 'm',
                     first_name: 'Mia',
                     full_name: 'Mia Missed',
                     owed: 10,
                     days_late: 2,
                     last_contact_at: '2026-12-22T02:00:00Z',
                     last_channel: 'call',
                     last_result: 'no_answer',
                     last_contact_id: 4,
                     contacted_today: true,
                     tries: 1
                  }
               ],
               due_soon: [{ key: 's', first_name: 'Sol', full_name: 'Sol Soon', owed: 10, days_left: 1 }]
            },
            error: null
         })) as never);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.useRealTimers();
   });

   const sectionsAt = async (iso: string) => {
      vi.setSystemTime(new Date(iso));
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(MemoryRouter, { initialEntries: ['/follow-up?tab=overdue'] }, createElement(FollowUpPage))
            )
         );
      });
      for (let i = 0; i < 10 && container.querySelector('[aria-busy]'); i++) await act(() => new Promise((r) => setTimeout(r, 0)));
      return Array.from(container.querySelectorAll('h2'))
         .map((h) => h.textContent)
         .filter((t) => t !== 'My Pay');
   };

   it('sits under the list during the day', async () => {
      expect(await sectionsAt('2026-12-22T11:00:00+08:00')).toEqual(['Overdue', 'Call again this evening']);
      expect(text()).toContain('Call once more between 5 and 7 PM, never after 8 PM.');
   });
   it('comes first at 5 PM', async () => {
      expect(await sectionsAt('2026-12-22T17:00:00+08:00')).toEqual(['Call again this evening', 'Overdue']);
   });
   it('Calls tab: a missed call before 3 PM comes back this evening, not tomorrow', async () => {
      vi.setSystemTime(new Date('2026-12-22T10:00:00+08:00'));
      await renderAt('/follow-up-preview?tab=calls');
      const tapFirst = () =>
         click(
            Array.from(container.querySelectorAll<HTMLElement>('[data-testid="call-row"] button')).find(
               (b) => b.textContent === 'No answer'
            )!
         );
      await tapFirst();
      expect(text()).toContain('call again this evening, from your Overdue or Soon list.');
      vi.setSystemTime(new Date('2026-12-22T15:00:00+08:00'));
      await tapFirst();
      expect(text()).toContain('back tomorrow.');
   });
   it('is Done today after 8 PM', async () => {
      expect(await sectionsAt('2026-12-22T20:00:00+08:00')).toEqual(['Overdue', 'Done today']);
   });
   it('says it is too late to call from 8 PM, and nothing during the day', async () => {
      await sectionsAt('2026-12-22T20:00:00+08:00');
      expect(text()).toContain('Too late to call now. Call between 10 AM and 8 PM');
   });
   it('shows when the missed call was', async () => {
      await sectionsAt('2026-12-22T17:00:00+08:00');
      expect(text()).toContain('Called today at 10:00 AM · No answer');
      expect(text()).not.toContain('to call now');
   });
   it('from 5 PM the other tab points to people to call again', async () => {
      await sectionsAt('2026-12-22T17:00:00+08:00');
      expect(text()).not.toContain('more to call again');
      await click(Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]')).find((t) => t.textContent?.startsWith('Soon'))!);
      await click(button('1 more to call again on Overdue'));
      expect(text()).toContain('Mia Missed');
   });
   it('the Calls tab says it is too late too', async () => {
      await sectionsAt('2026-12-22T21:00:00+08:00');
      await click(button('Calls'));
      expect(text()).toContain('Too late to call now.');
   });
});

describe('follow-up page: a call with no result saved', () => {
   beforeEach(async () => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      await renderAt('/follow-up-preview?tab=overdue');
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });
   const card = () => Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Testa Sampleton'))!;
   const inCard = (label: string) =>
      Array.from(card().querySelectorAll<HTMLElement>('button, a')).find((b) => b.textContent?.trim() === label)!;

   it('call, then a message: the call still waits on top, and one tap notes "Cannot be reached"', async () => {
      await click(inCard('Call'));
      await click(inCard('Skip'));
      await click(inCard('WhatsApp'));
      await click(inCard('Skip'));
      expect(card().closest('section')!.querySelector('h2')!.textContent).toBe('Save what happened');
      expect(card().textContent).toContain('Called today · nothing saved yet');
      await click(inCard('Add what happened'));
      await click(inCard('No answer'));
      await click(inCard('Cannot be reached'));
      await click(inCard('Talked'));
      expect(card().querySelector('textarea')!.value).toBe('');
      await click(inCard('No answer'));
      await click(inCard('Cannot be reached'));
      expect(card().querySelector('textarea')!.value).toBe('Cannot be reached');
      await click(inCard('Save'));
      expect(text()).not.toContain('Save what happened');
      expect(card().textContent).toContain('Cannot be reached');
   });
});
