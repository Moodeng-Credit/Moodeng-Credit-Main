// SIGN-UP PAYROLL PATH, review P9, mounted: the real IntakeFlow for a made-up borrower. A link typed as the company is
// refused on the card with its own line (the server's rule, one rule); a company name with a dot is a name; a save the
// server refuses keeps them on the card with "That didn't save. Try again."; an unstamped row saves as before.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeFlow from '@/app/screen/intake/IntakeFlow';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string) =>
      Promise.resolve(
         fn === 'my_statement_state'
            ? { data: { required: false, stale: false, last_at: null, reason: null, source_hint: null, min_days: 28 }, error: null }
            : { data: null, error: null }
      );
   const client = new Proxy({} as Record<string, unknown>, { get: (_t, p) => (p === 'rpc' ? rpc : chain) });
   return { client };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/lib/intake/interviewApi', () => ({}));

const api = vi.hoisted(() => ({
   saveIntakeCard: vi.fn(),
   saveIntakeCardsInOrder: vi.fn(),
   saveIntakeCardSure: vi.fn(async () => true)
}));
vi.mock('@/lib/intake/api', async (orig) => ({
   ...(await orig<object>()),
   saveIntakeCard: api.saveIntakeCard,
   saveIntakeCardsInOrder: api.saveIntakeCardsInOrder,
   saveIntakeCardSure: api.saveIntakeCardSure
}));

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
};
const settle = async (ms = 60) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const tap = async (text: string) => {
   await settle(400);
   const el = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
   expect(el, `button "${text}"`).toBeTruthy();
   await act(async () => el!.click());
};
const type = async (testId: string, text: string) => {
   const input = container.querySelector(`[data-testid="${testId}"] input, input[data-testid="${testId}"]`) as HTMLInputElement;
   expect(input, testId).toBeTruthy();
   const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
   await act(async () => {
      set.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
   })) as unknown as typeof window.matchMedia;
   api.saveIntakeCardSure.mockResolvedValue(true);
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const TOKEN = 'p'.repeat(32);
const STAMPED = { rules: { payroll: true } };
const open = async (reads: Record<string, unknown> = STAMPED) => {
   await mount(
      h(IntakeFlow, {
         token: TOKEN,
         boot: { answers: { work: 'job' }, reads },
         locale: 'en',
         onFinish: vi.fn(),
         onExitBack: vi.fn()
      } as never)
   );
   await settle();
};

describe('payroll path cards: refusals are said, refused saves are never dropped (review P9)', () => {
   it('a link as the company: the line under the field, the card stays, nothing is saved', async () => {
      await open();
      await tap('Call center or BPO');
      await type('intake-company', 'bit.ly/northwind');
      await tap('Next');
      await settle();
      expect(container.textContent).toContain('Type the company’s name, not a link.');
      expect(container.querySelector('[data-testid="intake-company"]')).toBeTruthy();
      expect(api.saveIntakeCardSure).not.toHaveBeenCalled();
   });

   it('"OnlineJobs.ph" is a name: saved and waited for, then the next card', async () => {
      await open();
      await tap('Virtual assistant');
      await type('intake-company', 'OnlineJobs.ph');
      await tap('Next');
      await settle(200);
      expect(api.saveIntakeCardSure).toHaveBeenCalledWith(TOKEN, 'jobkind', { v: 'va', company: 'OnlineJobs.ph' });
      expect(container.querySelector('[data-testid="intake-company"]')).toBeNull();
      expect(container.textContent).not.toContain('That didn’t save. Try again.');
   });

   it('the server refuses the save: "That didn’t save. Try again." and the card stays; the next try goes on', async () => {
      api.saveIntakeCardSure.mockResolvedValueOnce(false);
      await open();
      await tap('Call center or BPO');
      await type('intake-company', 'Northwind Contact Co.');
      await tap('Next');
      await settle(200);
      expect(container.textContent).toContain('That didn’t save. Try again.');
      expect(container.querySelector('[data-testid="intake-company"]')).toBeTruthy();
      await tap('Next');
      await settle(200);
      expect(api.saveIntakeCardSure).toHaveBeenCalledTimes(2);
      expect(container.querySelector('[data-testid="intake-company"]')).toBeNull();
      expect(container.textContent).not.toContain('That didn’t save. Try again.');
   });

   it('Back while the save is still out: its late answer neither moves on nor marks the card before', async () => {
      let answer: (ok: boolean) => void = () => {};
      await mount(h(IntakeFlow, { token: TOKEN, boot: { answers: {}, reads: STAMPED }, locale: 'en', onFinish: vi.fn(), onExitBack: vi.fn() } as never));
      await settle();
      await tap('Start');
      await tap('I have a job');
      await settle(800);
      api.saveIntakeCardSure.mockImplementationOnce(() => new Promise<boolean>((r) => (answer = (ok) => r(ok))));
      await tap('Call center or BPO');
      await type('intake-company', 'Northwind Contact Co.');
      await tap('Next');
      await settle(100);
      await tap('Back');
      await settle(300);
      const before = container.textContent;
      expect(before).toContain('I have a job');
      await act(async () => answer(true));
      await settle(300);
      expect(container.textContent).toBe(before);
      expect(container.querySelector('[data-testid="intake-company"]')).toBeNull();
   });

   it('an unstamped row: answers are saved as before (fire and forget), never waited for', async () => {
      await mount(
         h(IntakeFlow, { token: TOKEN, boot: { answers: {}, reads: {} }, locale: 'en', onFinish: vi.fn(), onExitBack: vi.fn() } as never)
      );
      await settle();
      await tap('Start');
      await tap('I have a job');
      await settle(800);
      expect(api.saveIntakeCard).toHaveBeenCalledWith(TOKEN, 'work', 'job');
      expect(api.saveIntakeCardSure).not.toHaveBeenCalled();
   });
});
