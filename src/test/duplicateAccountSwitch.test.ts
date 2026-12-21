// duplicate_account_help off (the default): the server answers has_other false, so the sign-up gate renders
// NOTHING (empty markup, on every page) and the dashboard / cash-out hook gives null, which leaves the
// dashboard stack and /withdraw exactly as before. On: the gate shows the card, "This isn't me" hides it and
// tells the server, and the hook gives the money waiting. A failing or missing RPC = off.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DuplicateAccountGate } from '@/components/DuplicateAccountGate';
import { useOtherAccountCashout } from '@/components/OtherAccountCashout';

import { clearOtherAccountCache } from '@/hooks/useOtherAccount';

import type { OtherAccount } from '@/lib/otherAccount';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fx = vi.hoisted(() => {
   const OFF = { has_other: false, method: null, phone_last4: null, amount_usdc: 0 };
   const state = {
      answer: OFF as unknown,
      error: null as null | { message: string },
      calls: [] as Array<{ fn: string; args: unknown }>,
      user: {
         id: 'u-new',
         userRole: 'borrower',
         loanAccessStatus: 'none',
         hasMessengerLink: true,
         whatsappVerified: false,
         hasVerifiedContact: true
      } as Record<string, unknown> | null,
      pathname: '/dashboard',
      locale: 'en'
   };
   const client = {
      rpc: (fn: string, args?: unknown) => {
         state.calls.push({ fn, args });
         if (fn === 'duplicate_account_not_me') return Promise.resolve({ data: { ok: true }, error: null });
         return Promise.resolve(state.error ? { data: null, error: state.error } : { data: state.answer, error: null });
      },
      auth: { signInWithOAuth: vi.fn(async () => ({ error: null })) }
   };
   return { OFF, state, client };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => fx.client }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/store/slices/authSlice', () => ({ logoutUser: () => ({ type: 'auth/logout' }) }));
vi.mock('react-redux', () => ({
   useDispatch: () => () => Promise.resolve(),
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: fx.state.user } })
}));
vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: fx.state.pathname, search: '' }) }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: fx.state.locale }) }));

let container: HTMLDivElement;
let root: Root;
const flush = async () => {
   for (let i = 0; i < 4; i++) await act(async () => Promise.resolve());
};
const mount = async (el: ReturnType<typeof h>) => {
   await act(async () => root.render(el));
   await flush();
   return container.innerHTML;
};
let hookOut: OtherAccount | null | 'unset' = 'unset';
const Probe = ({ ownEmpty }: { ownEmpty: boolean }) => {
   hookOut = useOtherAccountCashout(ownEmpty);
   return null;
};

beforeEach(() => {
   clearOtherAccountCache();
   window.sessionStorage.clear();
   fx.state.answer = fx.OFF;
   fx.state.error = null;
   fx.state.calls = [];
   fx.state.pathname = '/dashboard';
   fx.state.locale = 'en';
   fx.state.user = {
      id: 'u-new',
      userRole: 'borrower',
      loanAccessStatus: 'none',
      hasMessengerLink: true,
      whatsappVerified: false,
      hasVerifiedContact: true
   };
   hookOut = 'unset';
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('switch off = nothing changes', () => {
   for (const path of ['/dashboard', '/screen', '/withdraw', '/onboarding/connect']) {
      it(`gate renders nothing on ${path}`, async () => {
         fx.state.pathname = path;
         expect(await mount(h(DuplicateAccountGate))).toBe('');
      });
   }
   it('gate renders nothing when the RPC fails or is missing', async () => {
      fx.state.error = { message: 'Could not find the function public.my_other_account' };
      fx.state.answer = { has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 15 };
      expect(await mount(h(DuplicateAccountGate))).toBe('');
   });
   it('cash-out hook is null (dashboard stack and /withdraw render as before)', async () => {
      expect(await mount(h(Probe, { ownEmpty: true }))).toBe('');
      expect(hookOut).toBeNull();
   });
   it('signed out, lenders, approved and rejected accounts never ask', async () => {
      for (const user of [
         null,
         { id: 'l', userRole: 'lender' },
         { id: 'a', loanAccessStatus: 'approved' },
         { id: 'r', loanAccessStatus: 'rejected' }
      ]) {
         clearOtherAccountCache();
         fx.state.calls = [];
         fx.state.user = user;
         fx.state.answer = { has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 15 };
         expect(await mount(h(DuplicateAccountGate))).toBe('');
         expect(
            fx.state.calls.filter((c) => c.fn === 'my_other_account' && (c.args as { p_context: string }).p_context === 'signup')
         ).toHaveLength(0);
      }
   });
});

describe('switch on', () => {
   it('sign-up card shows, and asks the server with the signup context', async () => {
      fx.state.answer = { has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 0 };
      const html = await mount(h(DuplicateAccountGate));
      expect(html).toContain('You already have a Moodeng account');
      expect(html).toContain('••••1234');
      expect(fx.state.calls[0]).toEqual({ fn: 'my_other_account', args: { p_context: 'signup' } });
   });
   it('Filipino when the app is in Filipino', async () => {
      fx.state.locale = 'fil';
      fx.state.answer = { has_other: true, method: 'facebook', phone_last4: null, amount_usdc: 0 };
      const html = await mount(h(DuplicateAccountGate));
      expect(html).toContain('May Moodeng account ka na');
      expect(html).toContain('gamit ang Facebook');
   });
   it('not on the sign-in pages or the team pages', async () => {
      fx.state.answer = { has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 0 };
      for (const path of ['/sign-in', '/sign-up', '/admin/user/x', '/auth/confirm']) {
         fx.state.pathname = path;
         expect(await mount(h(DuplicateAccountGate))).toBe('');
      }
   });
   it('"This isn\'t me" hides it and tells the server', async () => {
      fx.state.answer = { has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 0 };
      await mount(h(DuplicateAccountGate));
      const notMe = [...container.querySelectorAll('button')].find((b) => b.textContent === 'This isn’t me');
      expect(notMe).toBeTruthy();
      await act(async () => notMe!.click());
      await flush();
      expect(container.innerHTML).toBe('');
      expect(fx.state.calls.some((c) => c.fn === 'duplicate_account_not_me')).toBe(true);
      // The gate remounts on every page: it stays gone, even while the server still says yes.
      act(() => root.unmount());
      root = createRoot(container);
      fx.state.pathname = '/screen';
      expect(await mount(h(DuplicateAccountGate))).toBe('');
   });
   it('a known answer shows on the next page at once (no blink, no second call)', async () => {
      fx.state.answer = { has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 0 };
      await mount(h(DuplicateAccountGate));
      act(() => root.unmount());
      root = createRoot(container);
      fx.state.pathname = '/screen';
      await act(async () => root.render(h(DuplicateAccountGate)));
      expect(container.innerHTML).toContain('You already have a Moodeng account');
      expect(fx.state.calls.filter((c) => c.fn === 'my_other_account')).toHaveLength(1);
   });
   it('cash-out hook gives the money waiting, only when this account is empty', async () => {
      fx.state.answer = { has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 15 };
      await mount(h(Probe, { ownEmpty: true }));
      expect(hookOut).toEqual({ hasOther: true, method: 'phone', phoneLast4: '1234', amountUsdc: 15 });
      clearOtherAccountCache();
      fx.state.calls = [];
      await mount(h(Probe, { ownEmpty: false }));
      expect(hookOut).toBeNull();
      expect(fx.state.calls).toHaveLength(0);
   });
   it('no money on the other account = no cash-out card', async () => {
      fx.state.answer = { has_other: true, method: 'phone', phone_last4: '1234', amount_usdc: 0 };
      await mount(h(Probe, { ownEmpty: true }));
      expect(hookOut).toBeNull();
   });
});
