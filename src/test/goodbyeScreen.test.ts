// Turned down for good: who gets the goodbye screen, what stays open, and what it says. Made-up borrowers only.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import GoodbyeScreen from '@/components/goodbye/GoodbyeScreen';

import { isGoodbye, isOpenAfterGoodbye, showsGoodbye } from '@/lib/goodbyeGate';

import { CLOSED_WORDS } from '../../supabase/functions/_shared/closedWords';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = vi.hoisted(() => ({ fetch: vi.fn(), plan: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}), isSupabaseBrowserConfigured: () => false }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/hooks/useOldLoanPlan', () => ({ useOldLoanPlan: account.plan }));
vi.mock('@/app/documents/closedAccount', async (original) => ({
   ...(await original<typeof import('@/app/documents/closedAccount')>()),
   fetchClosedAccount: account.fetch
}));

const turnedDown = { id: 'u', userRole: 'borrower', loanAccessStatus: 'rejected' } as const;

describe('who gets the goodbye screen', () => {
   it('a borrower turned down for good, also before they picked a role', () => {
      expect(isGoodbye(turnedDown)).toBe(true);
      expect(isGoodbye({ ...turnedDown, userRole: null })).toBe(true);
   });

   it.each(['none', 'pending', 'approved'] as const)('never with status %s, so a later yes opens the app again', (loanAccessStatus) => {
      expect(isGoodbye({ ...turnedDown, loanAccessStatus })).toBe(false);
   });

   it('never a lender, an affiliate, someone signed out, or someone who can ask again on a day', () => {
      expect(isGoodbye({ ...turnedDown, userRole: 'lender' })).toBe(false);
      expect(isGoodbye({ ...turnedDown, userRole: 'affiliate' })).toBe(false);
      expect(isGoodbye(null)).toBe(false);
      expect(isGoodbye({ ...turnedDown, loanAccessRetryAt: '2027-01-20T00:00:00Z' })).toBe(false);
   });
});

describe('which pages', () => {
   it.each([
      '/',
      '/dashboard',
      '/request-board',
      '/history',
      '/account',
      '/papers',
      '/continue',
      '/onboarding/connect',
      '/onboarding/verify',
      '/game',
      '/spin',
      '/refer'
   ])('%s shows the goodbye', (page) => expect(showsGoodbye(turnedDown, page)).toBe(true));

   // Paying back, their own money, asking us, their data, signing in and out, the team's links.
   it.each([
      '/repay',
      '/withdraw',
      '/withdraw/face-check',
      '/onboarding/wallet',
      '/onboarding/wallet/connected',
      '/onboarding/wallet/face-check',
      '/verify-world-id',
      '/account-restricted',
      '/support',
      '/support/guides/repay',
      '/help',
      '/data-deletion',
      '/privacy',
      '/terms',
      '/sign-out',
      '/sign-in',
      '/auth/confirm',
      '/proof/abc',
      '/admin'
   ])('%s stays open', (page) => {
      expect(isOpenAfterGoodbye(page)).toBe(true);
      expect(showsGoodbye(turnedDown, page)).toBe(false);
   });

   it('a page that only starts with the same letters is not open', () => {
      expect(isOpenAfterGoodbye('/helpers')).toBe(false);
      expect(isOpenAfterGoodbye('/sender')).toBe(false);
   });
});

let container: HTMLDivElement;
let root: Root;
const show = async () => {
   await act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client: new QueryClient() },
            h(
               MemoryRouter,
               { initialEntries: ['/dashboard'] },
               h(
                  Routes,
                  null,
                  h(Route, { path: '/dashboard', element: h(GoodbyeScreen) }),
                  h(Route, { path: '/repay', element: 'REPAY PAGE' })
               )
            )
         )
      )
   );
   return container.textContent ?? '';
};
const buttons = () => [...container.querySelectorAll('button')].map((b) => b.textContent);
const links = () => [...container.querySelectorAll('a')].map((a) => a.textContent);

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   account.fetch.mockReset();
   account.plan.mockReset().mockReturnValue(null);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('the goodbye screen', () => {
   it.each(['applied', 'repaid'] as const)('%s: the agreed words, a kind wish, and nothing that leads back into the app', async (kind) => {
      account.fetch.mockResolvedValue({ kind, retryAt: null });
      const text = await show();
      expect(text).toContain(CLOSED_WORDS[kind].title);
      for (const line of CLOSED_WORDS[kind].lines) expect(text).toContain(line);
      expect(text).toContain('Take care of yourself.');
      expect(text).not.toMatch(/not approved|team decision|sorry|rejected|failed|not this time|later|try again/i);
      expect(buttons()).toEqual([]);
      expect(links()).toEqual(['Contact us', 'Delete my account', 'Sign out']);
      const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
      expect(hrefs.slice(1)).toEqual(['/data-deletion', '/sign-out']);
   });

   it('still owing: one button, to pay', async () => {
      account.fetch.mockResolvedValue({ kind: 'owing', retryAt: null });
      const text = await show();
      expect(text).toContain('Please repay your current loan');
      expect(text).not.toContain("don't owe");
      expect(links()).toEqual(['Contact us', 'Sign out']);
      expect(buttons()).toEqual(['Repay my loan']);
      await act(async () => container.querySelector('button')?.click());
      expect(container.textContent).toBe('REPAY PAGE');
   });

   it('an old loan still being paid off: how much is left', async () => {
      account.plan.mockImplementation((on: boolean) =>
         on ? { status: 'active', owed: 20, paid: 5, left: 15, perLoan: 1, extra: 1, limit: 15, borrow: 15, contract: null } : null
      );
      account.fetch.mockResolvedValue({ kind: 'old_loan', retryAt: null });
      expect(await show()).toContain('$15');
      expect(container.querySelector('[data-testid="old-loan-closed"]')).toBeTruthy();
      expect(links()).toEqual(['Contact us', 'Sign out']);
   });

   it('could not be read: the careful words, and the way to pay is still there', async () => {
      account.fetch.mockResolvedValue(null);
      expect(await show()).toContain('If you have a loan with us, please repay it');
      expect(buttons()).toEqual(['Repay my loan']);
   });

   it('no answer in five seconds: the careful words, and a later answer never swaps them', async () => {
      vi.useFakeTimers();
      try {
         let answer: (value: unknown) => void = () => undefined;
         account.fetch.mockReturnValue(new Promise((resolve) => (answer = resolve)));
         await show();
         expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
         expect(container.textContent).not.toContain('Take care');
         await act(async () => vi.advanceTimersByTime(5000));
         expect(container.textContent).toContain(CLOSED_WORDS.unknown.title);
         await act(async () => answer({ kind: 'repaid', retryAt: null }));
         expect(container.textContent).toContain(CLOSED_WORDS.unknown.title);
      } finally {
         vi.useRealTimers();
      }
   });
});
