// What the guides tell PostHog (@/lib/guideEvents): opened (on which step), each step seen, the button, and the app they pick.
// Only our own ids. And the two buttons to press: the phone they are on, or Android with "iPhone?" when we can't tell.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';

const sent = vi.hoisted(() => ({ events: [] as Array<[string, Record<string, unknown>]> }));
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: Record<string, unknown>) => sent.events.push([e, p]) } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
/** The rows the page asked about; the test says which came on the screen. */
let watched: Element[] = [];
let onSeen: (rows: Element[]) => void = () => undefined;
class SeenObserver {
   constructor(tell: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) {
      watched = [];
      onSeen = (rows) => tell(rows.map((target) => ({ target, isIntersecting: watched.includes(target) })));
   }
   observe = (row: Element) => watched.push(row);
   unobserve = (row: Element) => {
      watched = watched.filter((x) => x !== row);
   };
   disconnect = () => undefined;
}
const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid=${id}]`);
const tap = (id: string) => act(async () => at(id)?.click());
const show = (state: string) =>
   act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client: new QueryClient() },
            h(MemoryRouter, { initialEntries: [`/papers-step-preview?state=${state}`], key: state }, h(PapersStepPreview))
         )
      )
   );
const guideEvents = () => sent.events.filter(([e]) => e.startsWith('paper_guide_'));
const phone = (userAgent: string) => vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent);

beforeEach(() => {
   vi.useFakeTimers({ now: new Date('2026-12-30T04:00:00Z'), toFake: ['Date'] });
   vi.stubGlobal('IntersectionObserver', SeenObserver);
   window.localStorage.clear();
   sent.events = [];
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
   vi.unstubAllGlobals();
   vi.restoreAllMocks();
});

const GCASH = { place: 'loan_request', paper: 'papers_history', code: 'short_history', variant: 'dates' };

describe('the events', () => {
   it('open on its step, each step once, the button; again when it is opened again', async () => {
      await show('short_history-dates');
      expect(guideEvents()).toEqual([]);
      await tap('paper-how');
      expect(guideEvents()).toEqual([['paper_guide_open', { ...GCASH, guide: 'gcash', step: 3, steps: 5, way: 'pdf' }]]);
      const rows = [...host.querySelectorAll('[data-testid=app-guide] li')];
      act(() => onSeen(rows.slice(0, 2)));
      act(() => onSeen(rows.slice(0, 3)));
      expect(guideEvents().slice(1)).toEqual([1, 2, 3].map((step) => ['paper_guide_step', { ...GCASH, guide: 'gcash', step, steps: 5 }]));
      sent.events = [];
      await tap('app-guide-send');
      expect(guideEvents()).toEqual([['paper_guide_send', { ...GCASH, guide: 'gcash', button: 'send' }]]);
      await tap('app-guide-back');
      await tap('paper-how');
      expect(guideEvents().map(([e]) => e)).toEqual(['paper_guide_send', 'paper_guide_open']);
   });

   it('the picker: that it showed, then what they tapped', async () => {
      await show('short_history-plain');
      await tap('paper-how');
      await tap('guide-pick-bpi');
      expect(guideEvents().map(([e, p]) => [e, p.group ?? p.guide, p.pick ?? null])).toEqual([
         ['paper_guide_pick', 'app', null],
         ['paper_guide_pick', 'app', 'bpi'],
         ['paper_guide_open', 'bpi', null]
      ]);
   });

   it('the password guide says which button; ways to choose from open on no step', async () => {
      await show('locked_pdf-gcash');
      await tap('paper-how');
      await tap('app-guide-send');
      expect(guideEvents().at(-1)?.[1]).toMatchObject({ guide: 'pdf_gcash', button: 'password' });
      await show('wrong_paper-not-payslip');
      await tap('paper-how');
      await tap('guide-pick-payslip_none');
      expect(guideEvents().at(-1)?.[1]).toMatchObject({ guide: 'payslip_none', step: null });
   });

   it('only ids and numbers: no words, no names, nothing else', async () => {
      await show('old_history-payslip');
      await tap('paper-how');
      await tap('guide-pick-payslip_site');
      act(() => onSeen([...host.querySelectorAll('[data-testid=app-guide] li')]));
      await tap('app-guide-send');
      const fields = ['place', 'paper', 'code', 'variant', 'guide', 'step', 'steps', 'button', 'group', 'pick'];
      expect(guideEvents().length).toBeGreaterThan(5);
      for (const [event, props] of guideEvents())
         for (const [key, value] of Object.entries(props)) {
            expect(fields, event).toContain(key);
            expect(value === null || typeof value === 'number' || /^[a-z_]+$/.test(String(value)), `${event}.${key}`).toBe(true);
         }
   });
});

describe('the two buttons', () => {
   const open = async () => {
      await show('wrong_paper-gscore');
      await tap('paper-how');
   };
   const picture = () => host.querySelector('[data-pic^=press_]')?.getAttribute('data-pic');
   it('Android and iPhone: their own, nothing to choose', async () => {
      phone('Mozilla/5.0 (Linux; Android 14)');
      await open();
      expect(picture()).toBe('press_android');
      expect(at('app-guide-press')?.textContent).toContain('power and volume down');
      expect(at('app-guide-phone')).toBeNull();
      phone('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)');
      await tap('app-guide-back');
      await tap('paper-how');
      expect(picture()).toBe('press_iphone');
      expect(at('app-guide-press')?.textContent).toContain('side button and volume up');
   });
   it('not known: Android first, the other one a tap away and back', async () => {
      phone('Mozilla/5.0 (X11; Linux x86_64)');
      await open();
      expect(picture()).toBe('press_android');
      expect(at('app-guide-phone')?.textContent).toBe('iPhone?');
      await tap('app-guide-phone');
      expect(picture()).toBe('press_iphone');
      expect(at('app-guide-phone')?.textContent).toBe('Android?');
   });
});
