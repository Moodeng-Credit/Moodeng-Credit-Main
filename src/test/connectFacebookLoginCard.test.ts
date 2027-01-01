import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// Dashboard "Next time, just tap Facebook": existing (phone/email/Google) accounts attach Facebook so
// "Continue with Facebook" opens THEIR account instead of making an empty one.
const h = vi.hoisted(() => ({
   identities: [{ provider: 'phone' }] as Array<{ provider: string }>,
   readServerAuthUser: vi.fn(),
   linkIdentity: vi.fn(async () => ({ data: {}, error: null as Error | null })),
   showToast: vi.fn(),
   inApp: { isInApp: false, appName: null as string | null, os: 'ios' }
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: {
         linkIdentity: h.linkIdentity
      }
   })
}));
vi.mock('@/store/slices/authSlice', () => ({ readServerAuthUser: h.readServerAuthUser }));
vi.mock('@/lib/authRedirect', () => ({ getAuthRedirectUrl: () => 'https://moodeng.app/auth/confirm' }));
vi.mock('@/lib/inAppBrowser', () => ({ detectInAppBrowser: () => h.inApp }));
vi.mock('react-redux', () => ({
   useSelector: (select: (state: unknown) => unknown) => select({ auth: { user: { id: 'u1' } } })
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: h.showToast }) }));

const { ConnectFacebookLoginCard } = await import('@/components/account/ConnectFacebookLoginCard');
const { usePhoneOnlyAccount } = await import('@/components/account/usePhoneOnlyAccount');
const { markFacebookConnectPending, rememberFacebookConnectError, isFacebookTakenError, isPhoneOnlyAccount } =
   await import('@/lib/facebookConnect');

let container: HTMLDivElement;
let root: Root;

async function render(language: 'en' | 'fil' = 'en', urgent = false) {
   await act(async () => root.render(createElement(ConnectFacebookLoginCard, { language, urgent })));
   await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
   });
}

const button = (label: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label);

describe('ConnectFacebookLoginCard', () => {
   beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      h.identities = [{ provider: 'phone' }];
      h.inApp = { isInApp: false, appName: null, os: 'ios' };
      h.linkIdentity.mockClear();
      h.readServerAuthUser.mockReset();
      h.readServerAuthUser.mockImplementation(async () => ({ user: { id: 'u1', identities: h.identities }, error: null }));
      h.showToast.mockClear();
      sessionStorage.clear();
      localStorage.clear();
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   it('phone account in a normal browser: one Connect button that links Facebook to this account', async () => {
      await render();
      expect(container.textContent).toContain('Next time, just tap Facebook');
      await act(async () => button('Connect')?.click());
      expect(h.linkIdentity).toHaveBeenCalledWith({
         provider: 'facebook',
         options: { redirectTo: 'https://moodeng.app/auth/confirm', scopes: 'email,public_profile' }
      });
   });

   it('hidden once Facebook is connected, for guests, and inside TikTok (Facebook blocks login there)', async () => {
      h.identities = [{ provider: 'phone' }, { provider: 'facebook' }];
      await render();
      expect(container.textContent).toBe('');
      h.identities = [];
      await render();
      expect(container.textContent).toBe('');
      h.identities = [{ provider: 'email' }];
      h.inApp = { isInApp: true, appName: 'TikTok', os: 'android' };
      await render();
      expect(container.textContent).toBe('');
   });

   it('shows inside Messenger, in Filipino when the dashboard is in Filipino', async () => {
      h.inApp = { isInApp: true, appName: 'Messenger', os: 'android' };
      await render('fil');
      expect(container.textContent).toContain('Sa susunod, i-tap lang ang Facebook');
   });

   it('back from Facebook and connected: a success toast, card gone', async () => {
      markFacebookConnectPending();
      h.identities = [{ provider: 'phone' }, { provider: 'facebook' }];
      await render();
      expect(h.showToast).toHaveBeenCalledWith('success', 'Facebook connected', 'Next time, tap Continue with Facebook.');
      expect(container.textContent).toBe('');
   });

   it('uses the answer the page already has, but asks the server now when back from Facebook', async () => {
      await render();
      expect(h.readServerAuthUser).toHaveBeenLastCalledWith(undefined);
      act(() => root.unmount());
      root = createRoot(container);
      markFacebookConnectPending();
      await render();
      expect(h.readServerAuthUser).toHaveBeenLastCalledWith({ maxAgeMs: 0 });
   });

   it('stays hidden when the server does not say who is signed in', async () => {
      h.readServerAuthUser.mockImplementation(async () => ({ user: null, error: new Error('no session') }));
      await render();
      expect(container.textContent).toBe('');
   });

   it('back from Facebook but it belongs to another account: says so instead of silently doing nothing', async () => {
      markFacebookConnectPending();
      rememberFacebookConnectError('Identity is already linked to another user');
      await render();
      expect(container.textContent).toContain('This Facebook is already on another Moodeng account');
      expect(sessionStorage.length).toBe(0);
   });

   it('link refused before leaving (e.g. manual linking off): error on the card, button usable again', async () => {
      h.linkIdentity.mockResolvedValueOnce({ data: {}, error: new Error('Manual linking is disabled') });
      await render();
      await act(async () => button('Connect')?.click());
      expect(container.textContent).toContain('Facebook didn’t connect. Please try again.');
      expect(button('Connect')).toBeTruthy();
      expect(sessionStorage.length).toBe(0);
   });

   it('"Not now" hides it for a week on this device', async () => {
      await render();
      await act(async () => (container.querySelector('button[aria-label="Not now"]') as HTMLButtonElement).click());
      expect(container.textContent).toBe('');
      await render();
      expect(container.textContent).toBe('');
   });

   it('only remembers a returned error while a connect is in flight', () => {
      rememberFacebookConnectError('access_denied');
      expect(sessionStorage.length).toBe(0);
      expect(isFacebookTakenError('Identity is already linked to another user')).toBe(true);
      expect(isFacebookTakenError('access_denied')).toBe(false);
   });
   // A text code is their only way in (George, 2027-01-01): the card says so, at the top of the home page.
   it('phone-only account, urgent card: says why in plain words, one Facebook button that links this account', async () => {
      await render('en', true);
      expect(container.textContent).toContain('Add Facebook to keep your account');
      expect(container.textContent).toContain('Text codes are ending for your security. A lost number would lock you out.');
      expect(container.textContent).not.toContain('Next time, just tap Facebook');
      await act(async () => button('Add Facebook')?.click());
      expect(h.linkIdentity).toHaveBeenCalledWith({
         provider: 'facebook',
         options: { redirectTo: 'https://moodeng.app/auth/confirm', scopes: 'email,public_profile' }
      });
   });

   it('urgent card in Filipino, and gone once Facebook is on the account', async () => {
      await render('fil', true);
      expect(container.textContent).toContain('I-add ang Facebook para hindi mawala ang account mo');
      expect(button('I-add ang Facebook')).toBeTruthy();
      act(() => root.unmount());
      root = createRoot(container);
      h.identities = [{ provider: 'phone' }, { provider: 'facebook' }];
      await render('en', true);
      expect(container.textContent).toBe('');
   });

   it('urgent card: "Not now" hides it for a day, not a week, and the week-long tip stays apart', async () => {
      await render('en', true);
      await act(async () => (container.querySelector('button[aria-label="Not now"]') as HTMLButtonElement).click());
      expect(container.textContent).toBe('');
      const at = Number(localStorage.getItem('moodeng:fb-connect-later:u1'));
      expect(at).toBeGreaterThan(0);
      expect(localStorage.getItem('moodeng:fb-connect-dismissed:u1')).toBeNull();
      // Two days later it is back.
      localStorage.setItem('moodeng:fb-connect-later:u1', String(Date.now() - 2 * 24 * 60 * 60 * 1000));
      act(() => root.unmount());
      root = createRoot(container);
      await render('en', true);
      expect(container.textContent).toContain('Add Facebook to keep your account');
   });

   it('isPhoneOnlyAccount: only when every way in is a text code', () => {
      expect(isPhoneOnlyAccount([{ provider: 'phone' }])).toBe(true);
      expect(isPhoneOnlyAccount([{ provider: 'phone' }, { provider: 'facebook' }])).toBe(false);
      expect(isPhoneOnlyAccount([{ provider: 'phone' }, { provider: 'email' }])).toBe(false);
      expect(isPhoneOnlyAccount([{ provider: 'email' }])).toBe(false);
      expect(isPhoneOnlyAccount([])).toBe(false);
      expect(isPhoneOnlyAccount(null)).toBe(false);
   });

   it('isPhoneOnlyAccount: the placeholder address from a Messenger sign-in link is not a way in', () => {
      const placeholder = { provider: 'email', identity_data: { email: 'phone_1b2c3d4e000040008000123456789abc@moodeng.app' } };
      expect(isPhoneOnlyAccount([{ provider: 'phone' }, placeholder])).toBe(true);
      expect(isPhoneOnlyAccount([{ provider: 'phone' }, placeholder, { provider: 'facebook' }])).toBe(false);
      // A real address is a way in, and so is one that only looks similar.
      expect(isPhoneOnlyAccount([{ provider: 'phone' }, { provider: 'email', identity_data: { email: 'someone@example.com' } }])).toBe(
         false
      );
      expect(isPhoneOnlyAccount([{ provider: 'phone' }, { provider: 'email', identity_data: { email: 'phone_abc@moodeng.app' } }])).toBe(
         false
      );
      expect(
         isPhoneOnlyAccount([
            { provider: 'phone' },
            { provider: 'google', identity_data: { email: 'phone_1b2c3d4e000040008000123456789abc@moodeng.app' } }
         ])
      ).toBe(false);
      // The placeholder alone is no account we know how to help.
      expect(isPhoneOnlyAccount([placeholder])).toBe(false);
   });

   it('usePhoneOnlyAccount: null until the server answers, then true or false; false when it cannot say', async () => {
      const seen: Array<boolean | null> = [];
      const Probe = () => {
         seen.push(usePhoneOnlyAccount('u1'));
         return null;
      };
      await act(async () => root.render(createElement(Probe)));
      await act(async () => {
         await new Promise((r) => setTimeout(r, 0));
      });
      expect(seen[0]).toBeNull();
      expect(seen[seen.length - 1]).toBe(true);
      act(() => root.unmount());
      root = createRoot(container);
      seen.length = 0;
      h.readServerAuthUser.mockImplementation(async () => {
         throw new Error('offline');
      });
      await act(async () => root.render(createElement(Probe)));
      await act(async () => {
         await new Promise((r) => setTimeout(r, 0));
      });
      expect(seen[seen.length - 1]).toBe(false);
   });
});
