import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProtectedRoute } from '@/components/ProtectedRoute';

import { clearMfaPass } from '@/lib/mfaPass';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Level = { data: { currentLevel: string; nextLevel: string } | null; error: Error | null };
const auth = vi.hoisted(() => ({
   answers: [] as Array<(level: unknown) => void>,
   listeners: [] as Array<(event: string, session: null) => void>
}));
vi.mock('@/lib/supabase/client', () => {
   const client = {
      auth: {
         mfa: { getAuthenticatorAssuranceLevel: () => new Promise((resolve) => auth.answers.push(resolve)) },
         onAuthStateChange: (callback: (event: string, session: null) => void) => {
            auth.listeners.push(callback);
            return { data: { subscription: { unsubscribe: () => undefined } } };
         }
      }
   };
   return { isSupabaseBrowserConfigured: () => true, getSupabaseBrowserClient: () => client };
});

const PASS: Level = { data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null };
const NEEDS_CODE: Level = { data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null };

let host: HTMLDivElement;
let root: Root | null = null;
const close = () => {
   act(() => root?.unmount());
   root = null;
};
/** Opens a protected screen fresh, as going to another page does. */
const open = async (userId = 'u1') => {
   close();
   root = createRoot(host);
   const authState = { user: { id: userId }, username: `${userId}-name`, isLoading: false, isAuthChecked: true };
   const store = configureStore({ reducer: { auth: () => authState } });
   const screen = createElement(ProtectedRoute, null, 'the screen');
   const routes = createElement(
      Routes,
      null,
      createElement(Route, { path: '/dashboard', element: screen }),
      createElement(Route, { path: '/mfa-challenge', element: 'enter your code' })
   );
   await act(async () =>
      root?.render(createElement(Provider, { store, children: createElement(MemoryRouter, { initialEntries: ['/dashboard'] }, routes) }))
   );
};
const answer = (level: Level) => act(async () => auth.answers.shift()?.(level));
const authEvent = (event: string) => act(async () => auth.listeners.forEach((listener) => listener(event, null)));
const isWaiting = () => host.querySelector('[role="status"]') !== null && !host.textContent?.includes('the screen');

beforeEach(() => {
   clearMfaPass();
   auth.answers = [];
   host = document.createElement('div');
   document.body.appendChild(host);
});
afterEach(() => {
   close();
   host.remove();
});

describe('ProtectedRoute: two-step sign-in check', () => {
   it('the first check blocks the screen until it passes', async () => {
      await open();
      expect(isWaiting()).toBe(true);
      await answer(PASS);
      expect(host.textContent).toBe('the screen');
   });

   it('after a pass the next screen opens at once, and is still checked', async () => {
      await open();
      await answer(PASS);
      await open();
      expect(host.textContent).toBe('the screen');
      expect(auth.answers).toHaveLength(1);
   });

   it('a needed code still redirects, on the first screen and after a remembered pass', async () => {
      await open();
      await answer(NEEDS_CODE);
      expect(host.textContent).toBe('enter your code');
      await open();
      expect(isWaiting()).toBe(true);
      await answer(PASS);
      await open();
      await answer(NEEDS_CODE);
      expect(host.textContent).toBe('enter your code');
      // ...and that also drops the remembered pass.
      await open();
      expect(isWaiting()).toBe(true);
   });

   it.each(['SIGNED_OUT', 'SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED', 'MFA_CHALLENGE_VERIFIED', 'INITIAL_SESSION'])(
      '%s clears the pass',
      async (event) => {
         await open();
         await answer(PASS);
         await authEvent(event);
         await open();
         expect(isWaiting()).toBe(true);
      }
   );

   it('another person on the same phone waits for their own check', async () => {
      await open('u1');
      await answer(PASS);
      await open('u2');
      expect(isWaiting()).toBe(true);
      await answer(PASS);
      await open('u1');
      expect(isWaiting()).toBe(true);
   });

   it('a check that started before an auth event is not remembered', async () => {
      await open();
      await authEvent('SIGNED_IN');
      await answer(PASS);
      expect(host.textContent).toBe('the screen');
      await open();
      expect(isWaiting()).toBe(true);
   });

   it('a check that failed lets them in this once, as before, and is not remembered', async () => {
      await open();
      await answer({ data: null, error: new Error('offline') });
      expect(host.textContent).toBe('the screen');
      await open();
      expect(isWaiting()).toBe(true);
   });
});
