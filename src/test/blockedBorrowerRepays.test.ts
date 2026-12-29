import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { configureStore } from '@reduxjs/toolkit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProtectedRoute } from '@/components/ProtectedRoute';

vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => false,
   getSupabaseBrowserClient: () => {
      throw new Error('not used');
   }
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement;
let root: Root;

beforeEach(() => {
   box = document.createElement('div');
   document.body.appendChild(box);
   root = createRoot(box);
});

afterEach(() => {
   act(() => root.unmount());
   box.remove();
});

const open = async (accountStatus: string, pathname: string, state?: unknown) => {
   const auth = { user: { id: 'u1', accountStatus }, username: 'tester', isLoading: false, isAuthChecked: true };
   const store = configureStore({ reducer: { auth: () => auth } });
   await act(async () => {
      root.render(
         h(Provider, {
            store,
            children: h(
               MemoryRouter,
               { initialEntries: [{ pathname, state }] },
               h(
                  Routes,
                  null,
                  h(Route, { path: '/account-restricted', element: 'restricted' }),
                  h(Route, { path: '*', element: h(ProtectedRoute, { children: 'the page' }) })
               )
            )
         })
      );
   });
   return box.textContent;
};

describe('a restricted account on a protected page', () => {
   it('blocked: Repay opens', async () => {
      expect(await open('blocked', '/repay')).toBe('the page');
   });

   it('blocked: a step on the way to Repay opens', async () => {
      expect(await open('blocked', '/onboarding/wallet', { returnTo: 'repay' })).toBe('the page');
   });

   it('blocked: every other page goes to the restricted page', async () => {
      expect(await open('blocked', '/dashboard')).toBe('restricted');
      expect(await open('blocked', '/onboarding/wallet')).toBe('restricted');
   });

   it('banned: Repay goes to the restricted page', async () => {
      expect(await open('banned', '/repay')).toBe('restricted');
   });

   it('active: pages open', async () => {
      expect(await open('active', '/dashboard')).toBe('the page');
   });
});
