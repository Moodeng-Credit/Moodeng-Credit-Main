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

describe('follow-up page (sample)', () => {
   beforeEach(async () => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      const client = new QueryClient();
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(MemoryRouter, { initialEntries: ['/follow-up-preview'] }, createElement(FollowUpPage, { sample: true }))
            )
         );
      });
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   it('shows the pay box, the four tabs and the card sections', () => {
      // The pay card: this month's amount on one ticket, the most she can earn on the other.
      const pay = container.querySelector('[aria-label="Your pay"]')!;
      expect(pay.textContent).toContain('My Pay');
      expect(pay.textContent).toContain('This month so far$56.50');
      expect(pay.textContent).toContain('$100most in a month');
      expect(pay.textContent).toContain('Last month: $82.50');
      // A row: the amount and a pill on the right, the due day under the name.
      const testa = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Testa Sampleton'))!;
      expect(testa.textContent).toContain('$22.003 days late');
      expect(testa.textContent).toContain('Was due Dec 17');
      expect(text()).toContain('Repaid after your contact: 6 × $0.75 = $4.50');
      const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map((t) => t.textContent);
      // Counts on the first three (whole list), none on Log.
      expect(tabs).toEqual(['Overdue5', 'Soon3', 'New1', 'Log']);
      expect(text()).toContain('Tried 3 times · last: no answer (yesterday)');
      expect(text()).toContain('No answer 3 days. Try Facebook, or tell the team.');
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
});
