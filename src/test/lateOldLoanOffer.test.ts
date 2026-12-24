import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A borrower whose loan is late is kept on /account-restricted and never sees Home, where "OK, close it" is
// (2026-12-24: two people in the old loan plan could not say yes). The offer has to stand on this page too.

const rpc = vi.fn();
let late = 16.5;
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: (...a: unknown[]) => rpc(...a) }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/hooks/useDefaultedBorrowerSupport', () => ({
   useDefaultedBorrowerSupport: () => ({ support: { overdueAmount: late, openAmount: late }, isLoading: false, error: null, checked: true })
}));
vi.mock('@/hooks/useRepayWalletUsdc', () => ({ useRepayWalletUsdc: () => 0 }));
vi.mock('@/components/creditRecord/RecordLinkOffRow', () => ({ default: () => null }));
vi.mock('@/views/dashboard-v2/components/WrongNetworkCard', () => ({ default: () => null }));
const { default: AccountRestrictedPage } = await import('@/app/account-restricted/page');

const plan = { status: 'offered', owed: 16.5, paid: 0, left: 16.5, per_loan: 1, extra: 0, limit: 15, borrow: 15 };

describe('the late page and the old loan offer', () => {
   let box: HTMLDivElement;
   let root: Root;
   const assign = vi.fn();
   const realLocation = window.location;

   beforeEach(() => {
      late = 16.5;
      rpc.mockReset();
      assign.mockReset();
      Object.defineProperty(window, 'location', {
         configurable: true,
         value: { href: realLocation.href, hostname: 'moodeng.app', search: '', pathname: '/account-restricted', assign }
      });
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
   });

   // `yes`: null = the server refuses it.
   const answer = (data: unknown, yes: unknown = { ...plan, status: 'active', extra: 1 }) =>
      rpc.mockImplementation(async (name: string) =>
         name === 'accept_old_loan_plan' ? { data: yes, error: yes ? null : { message: 'no' } } : { data, error: null }
      );
   const show = async (accountStatus = 'active') => {
      const store = configureStore({
         reducer: {
            auth: () => ({ user: { id: 'u1', accountStatus }, username: 'test.person', isAuthChecked: true }),
            loans: () => ({ userLoansFetchedAt: null })
         }
      });
      const page = createElement(
         Routes,
         null,
         createElement(Route, { path: '/account-restricted', element: createElement(AccountRestrictedPage) }),
         createElement(Route, { path: '/repay', element: 'REPAY PAGE' })
      );
      await act(async () =>
         root.render(
            createElement(
               Provider,
               { store } as never,
               createElement(
                  QueryClientProvider,
                  { client: new QueryClient() },
                  createElement(MemoryRouter, { initialEntries: ['/account-restricted'] }, page)
               )
            )
         )
      );
      await act(async () => new Promise((done) => setTimeout(done, 0)));
   };
   const press = (label: string) =>
      act(async () => {
         const button = [...box.querySelectorAll('button')].find((b) => b.textContent === label);
         if (!button) throw new Error(`no "${label}" button`);
         button.click();
      });

   it('shows the offer instead of the late loan card, and their yes takes them Home', async () => {
      answer(plan);
      await show();
      expect(box.textContent).toContain("Let's close your old loan");
      expect(box.textContent).toContain('Borrow $15, pay back $17.50');
      expect(box.textContent).not.toContain('No USDC yet');
      await press('OK, close it');
      expect(rpc).toHaveBeenCalledWith('accept_old_loan_plan');
      expect(assign).toHaveBeenCalledExactlyOnceWith('/dashboard');
      // Not a word about a late loan while Home opens.
      expect(box.textContent).toBe('');
   });

   it('says before the yes when it lowers their limit', async () => {
      answer({ ...plan, limit: 35 });
      await show();
      expect(box.textContent).toContain('Your limit starts again at $15.');
   });

   it('they can still repay, or write to us', async () => {
      answer(plan);
      await show();
      expect(box.textContent).toContain('Message Support');
      await press('Repay Now');
      expect(box.textContent).toBe('REPAY PAGE');
      expect(rpc).not.toHaveBeenCalledWith('accept_old_loan_plan');
   });

   it('a failed yes stays on the offer', async () => {
      answer(plan, null);
      await show();
      await press('OK, close it');
      expect(box.querySelector('[role=alert]')?.textContent).toBe('That did not work. Try again.');
      expect(assign).not.toHaveBeenCalled();
   });

   it.each([
      ['no plan', null],
      ['a plan already started, another loan late', { ...plan, status: 'active', extra: 1 }]
   ])('%s: the late page as it always was', async (_name, data) => {
      answer(data);
      await show();
      expect(box.textContent).toContain('No USDC yet');
      expect(box.textContent).toContain('$16.50');
      expect(box.textContent).not.toContain('OK, close it');
   });

   it('a blocked account is not offered a new loan', async () => {
      answer(plan);
      await show('blocked');
      expect(box.textContent).not.toContain('OK, close it');
      expect(rpc).not.toHaveBeenCalledWith('my_old_loan_plan', expect.anything());
   });
});
