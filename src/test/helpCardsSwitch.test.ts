// "Help Moodeng say yes" mounted, with Supabase mocked and a made-up borrower. Switch off: nothing rendered and no
// call to the server at all. Switch on: nothing until the answer lands, then the cards; "Not now" hides the card at
// once and saves it on the server; the "Why?" sheet opens with 3 lines at most.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import HelpMoodengSayYes from '@/views/dashboard-v2/components/HelpMoodengSayYes';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const calls: Array<{ fn: string; args: unknown }> = [];
   let answer: unknown = null;
   let release: (() => void) | null = null;
   const rpc = (fn: string, args?: unknown) => {
      calls.push({ fn, args });
      if (fn === 'evidence_dashboard_not_now') return Promise.resolve({ data: { ok: true }, error: null });
      return new Promise((resolve) => {
         const done = () => resolve({ data: answer, error: null });
         if (release === null) done();
         else release = done;
      });
   };
   return {
      calls,
      setAnswer: (a: unknown) => {
         answer = a;
      },
      hold: () => {
         release = () => undefined;
      },
      letGo: () => {
         const r = release;
         release = null;
         r?.();
      },
      client: { rpc }
   };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => true }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const SWITCHES = { signup: false, business: false, appsRecording: false, dashboard: false };
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitches: () => SWITCHES }));

const USER = '00000000-0000-0000-0000-0000000000a1';
const ANSWER = {
   on: true,
   month: '2026-11',
   pay_lands: 'gcash',
   sent_app: null,
   history: false,
   payslip: 'half',
   bill: false,
   gscore: false,
   job: true,
   job_start: true,
   pay: true,
   hidden: []
};

let container: HTMLDivElement;
let root: Root;
const mount = async () => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () =>
      root.render(h(QueryClientProvider, { client }, h(MemoryRouter, null, h(HelpMoodengSayYes, { userId: USER, language: 'en' }))))
   );
};
const settle = async () => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
   });
};
const click = async (el: Element | null | undefined) => {
   expect(el).toBeTruthy();
   await act(async () => {
      (el as HTMLElement).click();
   });
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   supa.calls.length = 0;
   supa.setAnswer(ANSWER);
   SWITCHES.dashboard = false;
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('Help Moodeng say yes (switch evidence_dashboard)', () => {
   it('switch off: renders nothing and never calls the server', async () => {
      await mount();
      await settle();
      expect(container.innerHTML).toBe('');
      expect(supa.calls).toEqual([]);
   });

   it('switch on: nothing until the answer lands, then two cards', async () => {
      SWITCHES.dashboard = true;
      supa.hold();
      await mount();
      await settle();
      expect(container.innerHTML).toBe('');
      expect(supa.calls.map((c) => c.fn)).toEqual(['evidence_dashboard_cards']);
      await act(async () => supa.letGo());
      await settle();
      const text = container.textContent ?? '';
      expect(text).toContain('Help Moodeng say yes');
      expect(text).toContain('Send your GCash history for November');
      expect(text).toContain('Send the other half of November');
      expect(text).toContain('We never post it or show it to anyone outside our team.');
      expect(container.querySelectorAll('[data-testid^="help-card-"]')).toHaveLength(2);
      expect(container.querySelector('[data-testid="help-card-history"] a')?.getAttribute('href')).toBe(
         '/documents?again=1&send=wallet_history'
      );
      // No meter, count or bar anywhere
      expect(text).not.toMatch(/\d+\s*of\s*\d+/);
      expect(container.querySelector('progress, [role="progressbar"], meter')).toBeNull();
   });

   it('"Not now" hides that card at once and saves it', async () => {
      SWITCHES.dashboard = true;
      await mount();
      await settle();
      const notNow = [...container.querySelectorAll('[data-testid="help-card-other_half"] button')].find(
         (b) => b.textContent === 'Not now'
      );
      await click(notNow);
      await settle();
      expect(container.querySelector('[data-testid="help-card-other_half"]')).toBeNull();
      expect(container.querySelector('[data-testid="help-card-history"]')).not.toBeNull();
      expect(supa.calls.find((c) => c.fn === 'evidence_dashboard_not_now')?.args).toEqual({ p_card: 'other_half' });
   });

   it('"Why?" opens a short sheet', async () => {
      SWITCHES.dashboard = true;
      await mount();
      await settle();
      const why = [...container.querySelectorAll('[data-testid="help-card-history"] button')].find((b) => b.textContent === 'Why?');
      await click(why);
      const sheet = container.querySelector('[data-testid="help-why-sheet"]');
      expect(sheet).not.toBeNull();
      expect(sheet?.querySelectorAll('li').length).toBeLessThanOrEqual(3);
      await click([...(sheet?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Close'));
      expect(container.querySelector('[data-testid="help-why-sheet"]')).toBeNull();
   });

   it('switch on but the server says off (e.g. Indonesia track): nothing', async () => {
      SWITCHES.dashboard = true;
      supa.setAnswer({ on: false });
      await mount();
      await settle();
      expect(container.innerHTML).toBe('');
   });
});
