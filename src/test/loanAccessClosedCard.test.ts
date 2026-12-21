// The closed card on the sign-up screen and in the loan form: the same words as the proof of income page, picked
// from their own loans. Made-up borrowers only.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LoanAccessRejectedCard } from '@/views/dashboard/components/ConnectStep';

import { CLOSED_WORDS } from '../../supabase/functions/_shared/closedWords';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}), isSupabaseBrowserConfigured: () => false }));
vi.mock('@/app/documents/closedAccount', async (original) => ({
   ...(await original<typeof import('@/app/documents/closedAccount')>()),
   fetchClosedAccount: account.fetch
}));

let container: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const show = async (retryAt: string | null = null) => {
   await act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client: new QueryClient() },
            h(
               MemoryRouter,
               { initialEntries: ['/onboarding/connect'] },
               h(
                  Routes,
                  null,
                  h(Route, { path: '/onboarding/connect', element: h(LoanAccessRejectedCard, { onClose, retryAt }) }),
                  h(Route, { path: '/repay', element: 'REPAY PAGE' })
               )
            )
         )
      )
   );
   return container.textContent ?? '';
};
const tap = async (label: string) => {
   const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label);
   expect(button, label).toBeTruthy();
   await act(async () => button?.click());
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   onClose.mockReset();
   account.fetch.mockReset();
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('closed card, sign-up and loan form', () => {
   it.each(['repaid', 'applied', 'unknown'] as const)('%s: the agreed words, and Got it closes it', async (kind) => {
      account.fetch.mockResolvedValue({ kind, retryAt: null });
      const text = await show();
      expect(text).toContain(CLOSED_WORDS[kind].title);
      for (const line of CLOSED_WORDS[kind].lines) expect(text).toContain(line);
      expect(text).not.toMatch(/not approved|team decision|sorry|rejected|not this time/i);
      expect(text).not.toContain('Repay my loan');
      await tap('Got it');
      expect(onClose).toHaveBeenCalledTimes(1);
   });

   it('still owing: a way to repay, and never told they owe nothing', async () => {
      account.fetch.mockResolvedValue({ kind: 'owing', retryAt: null });
      const text = await show();
      expect(text).toContain('Please repay your current loan');
      expect(text).not.toContain("don't owe");
      await tap('Repay my loan');
      expect(container.textContent).toBe('REPAY PAGE');
   });

   it('could not be read: the careful words', async () => {
      account.fetch.mockResolvedValue(null);
      expect(await show()).toContain('If you have a loan with us, please repay it');
   });

   it('still reading: no words yet, so they never change in front of them', async () => {
      account.fetch.mockReturnValue(new Promise(() => undefined));
      expect(await show()).toBe('');
      expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
   });

   it('no answer in five seconds: the careful words, and a later answer never swaps them', async () => {
      vi.useFakeTimers();
      try {
         let answer: (value: unknown) => void = () => undefined;
         account.fetch.mockReturnValue(new Promise((resolve) => (answer = resolve)));
         expect(await show()).toBe('');
         await act(async () => vi.advanceTimersByTime(5000));
         expect(container.textContent).toContain(CLOSED_WORDS.unknown.title);
         await act(async () => answer({ kind: 'repaid', retryAt: null }));
         expect(container.textContent).toContain(CLOSED_WORDS.unknown.title);
      } finally {
         vi.useRealTimers();
      }
   });

   it('closed only for now: the day they can ask again', async () => {
      account.fetch.mockResolvedValue({ kind: 'applied', retryAt: null });
      const text = await show(new Date(Date.now() + 20 * 864e5).toISOString());
      expect(text).toContain('You can ask again from');
      expect(text).not.toContain(CLOSED_WORDS.applied.title);
   });
});
