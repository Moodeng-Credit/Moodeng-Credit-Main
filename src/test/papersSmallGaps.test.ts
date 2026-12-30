// Papers step, small gaps: a hole on quiet days (quietDays in @/lib/paperFaults), and the guide that sends them to GCash and
// their email says that the request is kept. Made-up papers; "today" is 31 Dec 2026.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type FaultPaper, heldMonth, quietDays } from '@/lib/paperFaults';
import { HELD_STATES } from '@/views/dashboard-v2/heldMonthStates';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';

const NOW = new Date('2026-12-31T04:00:00Z');
const held = (name: string) => heldMonth(HELD_STATES[name]) as FaultPaper;

describe('quiet days between two sends', () => {
   it('one hole, days on both sides: the two real days around it, English and Filipino', () => {
      expect(quietDays(held('two-stretches'), 'en', NOW)).toBe(
         'Nothing on those days? Send one screenshot that shows 10 Dec and 18 Dec together.'
      );
      expect(quietDays(held('two-stretches'), 'fil', NOW)).toBe(
         'Walang transaction noon? I-send ang isang screenshot na magkasama ang 10 Dec at 18 Dec.'
      );
      const gap = FAULT_STATES['short_history-gap'].paper as FaultPaper;
      expect(quietDays(gap, 'en', NOW)).toContain('10 Dec and 20 Dec together');
   });
   it.each(['first-22', 'last-22', 'middle-10', 'four-holes', 'late-3'])('%s: no line', (name) => {
      expect(quietDays(held(name), 'en', NOW)).toBeNull();
   });
   it('another fault: no line', () => {
      expect(quietDays({ ...held('two-stretches'), code: 'unreadable' }, 'en', NOW)).toBeNull();
   });
});

describe('on the page', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const show = (query: string) =>
      act(async () => root.render(h(MemoryRouter, { initialEntries: [`/x?${query}`], key: query }, h(PapersStepPreview))));
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
   beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.useRealTimers();
   });

   it('the line is on the card with a hole, not on the one without', async () => {
      await show('state=history-held-gotyme-two-stretches');
      expect(at('paper-quiet-days')?.textContent).toMatch(/10.Dec and 18.Dec together/);
      await show('state=history-held-gcash-first-22');
      expect(at('paper-fault')).not.toBeNull();
      expect(at('paper-quiet-days')).toBeNull();
   });
   it('the PDF way says the request is saved; the screenshots way does not', async () => {
      await show('state=history-held-gcash-first-22');
      await act(async () => at('paper-how')?.click());
      expect(at('app-guide-saved')?.textContent).toBe('You can leave this page. Your request is saved. Open Moodeng again to go on.');
      await act(async () => at('app-guide-way')?.click());
      expect(at('app-guide')).not.toBeNull();
      expect(at('app-guide-saved')).toBeNull();
   });
});
