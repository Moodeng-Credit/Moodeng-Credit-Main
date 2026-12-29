import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, statSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FollowUpPage from '@/app/follow-up/page';
import { filmFor, SAVED_FILMS } from '@/app/follow-up/savedFilms';
import { FOLLOW_UP_RESULTS, quickPayDays } from '@/lib/followUpBoard';
import { MAHJID_RESULTS } from '@/lib/mahjidCalls';

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: () => {
         throw new Error('sample mode must not call the server');
      }
   })
}));
vi.mock('react-redux', () => ({ useSelector: () => undefined }));

describe('the little films', () => {
   it('every film has its pictures, and none is heavy for a phone', () => {
      for (const scene of Object.values(SAVED_FILMS)) {
         for (const file of [scene.src, scene.first, scene.still]) expect(existsSync(`public${file}`), file).toBe(true);
         expect(statSync(`public${scene.src}`).size, scene.src).toBeLessThan(120_000);
         const frames = scene.steps.map((s) => (typeof s === 'number' ? s : s[0]));
         expect(Math.max(...frames)).toBeLessThan(scene.cols * scene.rows);
      }
   });

   it('a day, no answer and a talk each have their own; only a finished day gets the big one', () => {
      expect(filmFor('will_pay')).toBe('pin');
      expect(filmFor('no_answer')).toBe('later');
      expect(filmFor('talked')).toBe('note');
      for (const r of [...FOLLOW_UP_RESULTS, ...MAHJID_RESULTS]) expect(filmFor(r.value)).not.toBe('done');
   });
});

describe('quickPayDays', () => {
   const labels = (today: string) => quickPayDays(today).map((d) => d.label);
   it('today, tomorrow and the next two pay days', () => {
      expect(labels('2026-12-05')).toEqual(['Today', 'Tomorrow', 'Dec 15', 'Dec 30']);
   });
   it('never the same day twice, over the year end and in February', () => {
      expect(labels('2026-12-29')).toEqual(['Today', 'Tomorrow', 'Jan 15', 'Jan 30']);
      expect(labels('2027-02-10')).toEqual(['Today', 'Tomorrow', 'Feb 15', 'Feb 28']);
   });
});

describe('follow-up page: what she sees after a save (sample)', () => {
   let container: HTMLDivElement;
   let root: Root;
   beforeEach(async () => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      vi.useFakeTimers();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client: new QueryClient() },
               createElement(
                  MemoryRouter,
                  { initialEntries: ['/follow-up-preview?tab=overdue'] },
                  createElement(FollowUpPage, { sample: true })
               )
            )
         );
      });
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.useRealTimers();
   });

   const click = async (el: Element | undefined) => {
      if (!el) throw new Error('nothing to click');
      await act(async () => {
         el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
   };
   const named = (box: Element, label: string) => Array.from(box.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
   const tab = (label: string) =>
      click(Array.from(container.querySelectorAll('[role="tab"]')).find((t) => t.textContent?.startsWith(label)));
   const person = (name: string) => Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes(name))!;
   const contact = async (name: string, answer: string) => {
      await click(named(person(name), 'Log a contact'));
      await click(named(person(name), answer));
      await click(named(person(name), 'Save'));
   };
   const day = () => container.querySelector('[data-testid="follow-up-day"]')!.textContent;
   const note = () => container.querySelector('[data-testid="follow-up-saved"]');

   it('says what was saved, moves the ring, and goes away by itself', async () => {
      expect(day()).toBe('Today1 of 6 done');
      expect(note()).toBeNull();
      await contact('Nemo Nocontact', 'No answer');
      expect(note()!.textContent).toContain('SavedNo answer');
      expect(note()!.querySelector('[data-film="call-later"]')).not.toBeNull();
      await act(async () => {
         vi.advanceTimersByTime(4000);
      });
      expect(note()).toBeNull();
   });

   it('someone who gives a day counts as done too', async () => {
      await contact('Nemo Nocontact', 'Will pay');
      expect(person('Nemo Nocontact').closest('section')!.querySelector('h2')!.textContent).toBe('Waiting for their pay day');
      expect(day()).toBe('Today2 of 6 done');
      expect(note()!.querySelector('[data-film="call-pin"]')).not.toBeNull();
   });

   it('a day button fills in the day', async () => {
      await click(named(person('Nemo Nocontact'), 'Log a contact'));
      await click(named(person('Nemo Nocontact'), 'Will pay'));
      const input = () => person('Nemo Nocontact').querySelector<HTMLInputElement>('input[type="date"]')!;
      const tomorrow = input().value;
      await click(named(person('Nemo Nocontact'), 'Today'));
      expect(input().value < tomorrow).toBe(true);
   });

   it('the big one only when nobody is left on any list', async () => {
      for (const name of ['Mocky Placeholder-Delacruz', 'Promisa Pastday', 'Nemo Nocontact']) await contact(name, 'Talked');
      await tab('Soon');
      await contact('Todaya', 'Talked');
      expect(note()!.textContent).not.toContain('All done');
      await tab('New');
      await contact('Pretend Person', 'Talked');
      expect(day()).toBe('TodayAll done');
      expect(note()!.textContent).toContain('All done for today');
   });

   it('her pay is behind a tap', async () => {
      const button = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.startsWith('My pay'))!;
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(container.querySelector('#follow-up-pay')!.getAttribute('data-open')).toBe('false');
      await click(button);
      expect(container.querySelector('#follow-up-pay')!.getAttribute('data-open')).toBe('true');
   });
});
