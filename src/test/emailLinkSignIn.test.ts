// Links that sign in (/auth/confirm, /reset-password): only a one-time code or token_hash does it, and an account that is
// already open in this browser is never swapped without a tap. Made-up tokens only.
import { act, createElement, StrictMode } from 'react';

import { readFileSync } from 'node:fs';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeSession = {
   access_token: string;
   refresh_token: string;
   user: { id: string; email?: string; app_metadata?: { provider?: string } };
};
const sessionOf = (id: string): FakeSession => ({
   access_token: `a-${id}`,
   refresh_token: `r-${id}`,
   user: { id, email: `${id}@example.com` }
});

const h = vi.hoisted(() => ({
   current: null as unknown,
   readError: null as unknown,
   clearPrevious: vi.fn(),
   link: null as unknown,
   linkError: null as null | { message: string },
   mainVerify: vi.fn(),
   throwawayVerify: vi.fn(),
   throwawaySignOut: vi.fn(async () => ({ error: null })),
   setSession: vi.fn(),
   exchange: vi.fn()
}));

vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      auth: {
         getSession: async () => (h.readError ? { data: { session: null }, error: h.readError } : { data: { session: h.current }, error: null }),
         onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
         verifyOtp: h.mainVerify,
         setSession: h.setSession,
         exchangeCodeForSession: h.exchange
      }
   }),
   createThrowawayAuthClient: () => ({ auth: { verifyOtp: h.throwawayVerify, signOut: h.throwawaySignOut } })
}));
vi.mock('react-redux', () => {
   // the same function every time, like the real one: the page's effect runs again when it changes
   const dispatch = () => ({ unwrap: async () => ({ userRole: 'borrower' }) });
   return { useDispatch: () => dispatch };
});
vi.mock('@/store/slices/authSlice', () => ({ fetchUser: () => ({}), clearPreviousAccountData: h.clearPrevious }));
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/components/Loading', () => ({ default: () => createElement('p', null, 'loading') }));

const { default: AuthConfirmPage } = await import('@/app/auth/confirm/page');
const { default: ResetPasswordPage } = await import('@/app/reset-password/page');

function Where() {
   const location = useLocation();
   return createElement('p', null, `at ${location.pathname}${location.search}`);
}

describe('sign-in links', () => {
   let box: HTMLDivElement;
   let root: Root;
   let opened = 0;

   const open = async (address: string) => {
      const url = address.replace('token_hash=abc', `token_hash=abc${++opened}`);
      window.history.replaceState(null, '', url);
      const page = url.startsWith('/reset-password') ? ResetPasswordPage : AuthConfirmPage;
      await act(async () => {
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: [url], key: ++opened },
               createElement(
                  Routes,
                  null,
                  createElement(Route, { path: url.split(/[?#]/)[0], element: createElement(StrictMode, null, createElement(page)) }),
                  createElement(Route, { path: '*', element: createElement(Where) })
               )
            )
         );
      });
      await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
      return box.textContent ?? '';
   };
   const tap = async (label: string) => {
      const button = [...box.querySelectorAll('button')].find((b) => b.textContent === label);
      expect(button, label).toBeTruthy();
      await act(async () => button?.click());
      await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
      return box.textContent ?? '';
   };

   beforeEach(() => {
      vi.clearAllMocks();
      sessionStorage.clear();
      localStorage.clear();
      h.current = null;
      h.readError = null;
      h.link = sessionOf('new');
      h.linkError = null;
      const verify = async () =>
         h.linkError ? { data: { session: null }, error: h.linkError } : { data: { session: h.link }, error: null };
      h.throwawayVerify.mockImplementation(verify);
      h.mainVerify.mockImplementation(async () => {
         const out = await verify();
         if (out.data.session) h.current = out.data.session;
         return out;
      });
      h.setSession.mockImplementation(async (tokens: { access_token: string }) => {
         h.current = sessionOf(tokens.access_token.slice(2));
         return { error: null };
      });
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
      window.history.replaceState(null, '', '/');
   });

   it.each([
      ['/auth/confirm#access_token=a-x&refresh_token=r-x&type=email_change', 'at /auth-success?type=confirmed'],
      ['/auth/confirm#access_token=a-x&refresh_token=r-x&type=recovery', 'Request a new reset code']
   ])('session tokens in the hash sign nobody in: %s', async (url, shown) => {
      expect(await open(url)).toContain(shown);
      expect(h.setSession).not.toHaveBeenCalled();
   });

   it('session tokens in the hash leave the open account alone', async () => {
      h.current = sessionOf('mine');
      expect(await open('/auth/confirm#access_token=a-x&refresh_token=r-x')).toBe('at /dashboard');
      await open('/reset-password#access_token=a-x&refresh_token=r-x&type=recovery');
      expect(h.setSession).not.toHaveBeenCalled();
      expect(h.current).toEqual(sessionOf('mine'));
   });

   it('nobody signed in: an email link signs in at once', async () => {
      expect(await open('/auth/confirm?token_hash=abc&type=email')).toBe('at /dashboard');
      expect(h.mainVerify).toHaveBeenCalledWith({ token_hash: expect.stringMatching(/^abc/), type: 'email' });
      expect(h.throwawayVerify).not.toHaveBeenCalled();
   });

   it('nobody signed in: a reset link opens the form', async () => {
      expect(await open('/reset-password?token_hash=abc&type=recovery')).toContain('This reset link is ready');
      expect(h.mainVerify).toHaveBeenCalledTimes(1);
   });

   it('nobody signed in: a one-time ?code= is exchanged as before', async () => {
      h.exchange.mockImplementation(async () => {
         h.current = sessionOf('new');
         return { data: { session: h.current }, error: null };
      });
      expect(await open('/auth/confirm?code=abc')).toBe('at /dashboard');
      expect(h.exchange).toHaveBeenCalledWith('abc');
   });

   it('the same account (a guest confirming their email): no question', async () => {
      h.current = sessionOf('new');
      expect(await open('/auth/confirm?token_hash=abc&type=email_change')).toBe('at /dashboard');
      expect(h.setSession).toHaveBeenCalledWith({ access_token: 'a-new', refresh_token: 'r-new' });
      expect(h.clearPrevious).not.toHaveBeenCalled();
      expect(await open('/reset-password?token_hash=abc&type=recovery')).toContain('This reset link is ready');
   });

   it.each([
      ['/auth/confirm?token_hash=abc&type=email', 'at /dashboard'],
      ['/auth/confirm?token_hash=abc&type=recovery', 'at /reset-password'],
      ['/reset-password?token_hash=abc&type=recovery', 'This reset link is ready']
   ])('another account: asks first, Continue switches: %s', async (url, after) => {
      h.current = sessionOf('mine');
      const asked = await open(url);
      expect(asked).toContain('Switch account?');
      expect(asked).toContain('new@example.com');
      expect(h.mainVerify).not.toHaveBeenCalled();
      expect(h.throwawayVerify).toHaveBeenCalledTimes(1);
      expect(h.setSession).not.toHaveBeenCalled();
      expect(h.clearPrevious).not.toHaveBeenCalled();
      expect(await tap('Continue')).toContain(after);
      expect(h.current).toEqual(sessionOf('new'));
      expect(h.clearPrevious).toHaveBeenCalledTimes(1);
      expect(h.clearPrevious.mock.invocationCallOrder[0]).toBeGreaterThan(h.setSession.mock.invocationCallOrder[0]);
      // the pages write this after the old data is gone
      expect(sessionStorage.getItem('moodeng_password_recovery_ready')).toBe(url.includes('type=recovery') ? '1' : null);
   });

   it('signed in but the session could not be renewed (no connection): asks too', async () => {
      h.current = sessionOf('mine');
      h.readError = new AuthRetryableFetchError('Failed to fetch', 0);
      expect(await open('/auth/confirm?token_hash=abc&type=email')).toContain('Switch account?');
      expect(h.mainVerify).not.toHaveBeenCalled();
      expect(h.setSession).not.toHaveBeenCalled();
   });

   it('an old session that can no longer be renewed counts as nobody signed in', async () => {
      h.readError = new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found');
      h.mainVerify.mockImplementation(async () => {
         h.readError = null;
         h.current = h.link;
         return { data: { session: h.link }, error: null };
      });
      expect(await open('/auth/confirm?token_hash=abc&type=email')).toBe('at /dashboard');
      expect(h.throwawayVerify).not.toHaveBeenCalled();
   });

   it.each(['/auth/confirm?token_hash=abc&type=email', '/reset-password?token_hash=abc&type=recovery'])(
      'another account: Cancel keeps the open one: %s',
      async (url) => {
         h.current = sessionOf('mine');
         await open(url);
         expect(await tap('Cancel')).toBe('at /dashboard');
         expect(h.setSession).not.toHaveBeenCalled();
         expect(h.throwawaySignOut).toHaveBeenCalledWith({ scope: 'local' });
         expect(h.clearPrevious).not.toHaveBeenCalled();
         expect(h.current).toEqual(sessionOf('mine'));
      }
   );

   it('a used link: still in their account when signed in', async () => {
      h.linkError = { message: 'Email link is invalid or has expired' };
      h.current = sessionOf('mine');
      expect(await open('/auth/confirm?token_hash=abc&type=email')).toBe('at /dashboard');
   });

   it('a used link with nobody signed in says so', async () => {
      h.linkError = { message: 'Email link is invalid or has expired' };
      expect(await open('/auth/confirm?token_hash=abc&type=email')).toContain('This link did not work');
   });
});

describe('the client a link is tried on', () => {
   it('stores nothing and is not the signed-in client', async () => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://made-up.supabase.co');
      vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'made-up-key');
      const fetchMock = vi.fn(
         async () =>
            new Response(
               JSON.stringify({
                  access_token: 'a.b.c',
                  refresh_token: 'made-up',
                  expires_in: 3600,
                  token_type: 'bearer',
                  user: { id: 'u-1' }
               }),
               { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
      );
      vi.stubGlobal('fetch', fetchMock);
      try {
         const real = await vi.importActual<typeof import('@/lib/supabase/client')>('@/lib/supabase/client');
         const main = real.getSupabaseBrowserClient();
         const before = [document.cookie, JSON.stringify(localStorage)];
         const throwaway = real.createThrowawayAuthClient();
         expect(throwaway).not.toBe(main);
         const { data, error } = await throwaway.auth.verifyOtp({ token_hash: 'abc', type: 'email' });
         expect([error, data.session?.user.id]).toEqual([null, 'u-1']);
         expect([document.cookie, JSON.stringify(localStorage)]).toEqual(before);
         expect((await main.auth.getSession()).data.session).toBeNull();
      } finally {
         vi.unstubAllGlobals();
         vi.unstubAllEnvs();
      }
   });
});

describe('what the account before left in this browser', () => {
   it('goes, except payments still to be recorded and where they were going', async () => {
      const real = await vi.importActual<typeof import('@/store/slices/authSlice')>('@/store/slices/authSlice');
      localStorage.setItem('persist:root', 'old');
      localStorage.setItem('abcdefgh.openfort.account', 'old');
      localStorage.setItem('moodeng.pendingBasePayments.v1', '[1]');
      localStorage.setItem('moodeng:auth-next', 'next');
      sessionStorage.setItem('moodeng_password_recovery_ready', '1');
      real.clearPreviousAccountData();
      expect([localStorage.getItem('persist:root'), localStorage.getItem('abcdefgh.openfort.account')]).toEqual([null, null]);
      expect(sessionStorage.getItem('moodeng_password_recovery_ready')).toBeNull();
      expect(localStorage.getItem('moodeng.pendingBasePayments.v1')).toBe('[1]');
      expect(localStorage.getItem('moodeng:auth-next')).toBe('next');
   });
});

describe('the landing page', () => {
   const html = readFileSync('public/landing/index.html', 'utf8');
   const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('isAuthReturn')) ?? '';
   const goesTo = (search: string, hash: string) => {
      const replace = vi.fn();
      new Function('window', script)({ location: { search, hash, replace }, matchMedia: () => ({ matches: false }) });
      return replace.mock.calls[0]?.[0] ?? null;
   };

   it('hands codes, email links and errors to /auth/confirm, and no session tokens', () => {
      const code = 'c'.repeat(36);
      expect(goesTo(`?code=${code}`, '')).toBe(`/auth/confirm?code=${code}`);
      expect(goesTo('?token_hash=abc&type=email', '')).toBe('/auth/confirm?token_hash=abc&type=email');
      expect(goesTo('', '#error_code=otp_expired')).toBe('/auth/confirm#error_code=otp_expired');
      expect(goesTo('', '#error_description=expired')).toBe('/auth/confirm#error_description=expired');
      expect(goesTo('', '#access_token=a&refresh_token=b')).toBeNull();
   });
});
