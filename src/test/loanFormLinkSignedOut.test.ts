import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// "Send my request" from Messenger, opened signed out: a returning borrower got the public board, its "Sign Up" and the
// "Who invited you?" question (2026-12-26). Now: sign-in, then back to the form. The plain board stays public.
const auth = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock('react-redux', () => ({ useSelector: (pick: (s: unknown) => unknown) => pick({ auth: auth.state }) }));
vi.mock('@/components/Loading', () => ({ default: () => 'LOADING' }));

const { default: LoanFormLink } = await import('@/components/LoanFormLink');
const { shouldAskInviteCodeSignedOut } = await import('@/lib/inviteCodeStep');
const { setLastUsedAuth } = await import('@/lib/lastUsedAuth');

const SignIn = () => {
   const from = (useLocation().state as { from?: { pathname: string; search: string } } | null)?.from;
   return createElement('p', null, `SIGN-IN back to ${from?.pathname}${from?.search}`);
};

describe('a link to their own loan form', () => {
   let box: HTMLDivElement;
   let root: Root;
   const open = async (path: string, state: Record<string, unknown>) => {
      auth.state = { user: { id: '' }, username: null, isAuthChecked: true, isLoading: false, ...state };
      await act(async () =>
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: [path] },
               createElement(
                  Routes,
                  null,
                  createElement(Route, { path: '/request-board', element: createElement(LoanFormLink, null, 'BOARD') }),
                  createElement(Route, { path: '/sign-in', element: createElement(SignIn) })
               )
            )
         )
      );
      return box.textContent;
   };
   beforeEach(() => {
      box = document.createElement('div');
      root = createRoot(box);
   });
   afterEach(() => act(() => root.unmount()));

   it.each(['/request-board?applyLoan=1', '/request-board?continue=1', '/request-board?applyLoan=1&amount=15'])(
      'signed out, %s: sign-in, then back here',
      async (path) => expect(await open(path, {})).toBe(`SIGN-IN back to ${path}`)
   );
   it('waits for the sign-in check first', async () => {
      expect(await open('/request-board?applyLoan=1', { isAuthChecked: false })).toBe('LOADING');
      expect(await open('/request-board?applyLoan=1', { isLoading: true })).toBe('LOADING');
   });
   it('signed in: the form as before', async () =>
      expect(await open('/request-board?applyLoan=1', { user: { id: 'u1' }, username: 'maria' })).toBe('BOARD'));
   it.each(['/request-board', '/request-board?highlight=abc', '/request-board?tour=1', '/request-board?applyLoan=0'])(
      'the public board stays public: %s',
      async (path) => expect(await open(path, {})).toBe('BOARD')
   );
});

describe('the "Have an invite code?" link on sign-up', () => {
   beforeEach(() => window.localStorage.clear());
   it('a new person sees it', () => expect(shouldAskInviteCodeSignedOut()).toBe(true));
   it('not on a phone someone signed in on before', () => {
      setLastUsedAuth('facebook');
      expect(shouldAskInviteCodeSignedOut()).toBe(false);
   });
});
