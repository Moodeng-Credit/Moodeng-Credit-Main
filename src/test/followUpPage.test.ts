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
      expect(text()).toContain('This month so far: $56.50 of $100.00');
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
      const logCall = Array.from(nemoCard.querySelectorAll('button')).find((b) => b.textContent === 'Log a call')!;
      await click(logCall);
      expect(nemoCard.textContent).toContain('What happened?');
      await click(Array.from(nemoCard.querySelectorAll('button')).find((b) => b.textContent === 'Will pay')!);
      expect(nemoCard.querySelector('input[type="date"]')).not.toBeNull();
      await click(Array.from(nemoCard.querySelectorAll('button')).find((b) => b.textContent === 'Save')!);
      expect(text()).not.toContain('What happened?');
      expect(text()).toContain('Waiting for their pay day');
      const after = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Nemo Nocontact'))!;
      expect(after.textContent).toMatch(/Called today · Will pay [A-Z][a-z]{2} \d+/);
      await click(button('Log'));
      expect(text()).toContain('Nemo Nocontact');
      expect(text()).toContain('Repaid after');
      expect(rpc).not.toHaveBeenCalled();
   });

   it('Skip after a tap moves the card under Done today', async () => {
      const card = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Mocky Placeholder-Delacruz'))!;
      await click(Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Log a call')!);
      await click(Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Skip')!);
      expect(text()).toContain('Done today');
      const after = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Mocky Placeholder-Delacruz'))!;
      expect(after.textContent).toContain('Called today');
      expect(after.textContent).toContain('Add what happened');
   });
});
