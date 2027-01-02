import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// moodeng.app/continue from the Messenger bot. On Android Messenger opens it in a browser that isn't
// signed in; the page used to say "go back to where you started", and people gave up there.
// Signed out, it now shows the code sign-in (mobile number first in the Philippines),
// and remembers /continue so signing in comes back here and on to their next step. Signed in, it
// sends them on with the pre-screening answer too, so pre-screening people go to /screen.
const auth = vi.hoisted(() => ({ user: null as null | { id: string; userRole: string } }));
const nav = vi.hoisted(() => ({ navigate: vi.fn() }));
const returnPath = vi.hoisted(() => ({ fn: vi.fn(async () => '/screen') }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => true }));
vi.mock('react-redux', () => ({
   useDispatch: () => () => ({ unwrap: () => new Promise(() => {}) }),
   useSelector: (pick: (s: unknown) => unknown) =>
      pick({ auth: { user: auth.user, username: auth.user ? 'maria' : null, isAuthChecked: true, isLoading: false } })
}));
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => nav.navigate }));
vi.mock('@/store/slices/authSlice', () => ({ requestOtpCode: vi.fn(() => ({ type: 'requestOtpCode' })) }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn(), showToastByConfig: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: vi.fn() }), isSupabaseBrowserConfigured: () => true }));
const prescreen = { on_path: true, status: 'none' as const };
vi.mock('@/hooks/usePreKycGate', () => ({ usePreKycGate: () => ({ isGated: true, isLoading: false, v2: null, prescreen }) }));
vi.mock('@/hooks/useSignedInRedirect', () => ({ getSignedInReturnPath: returnPath.fn }));

const { default: ContinuePage } = await import('@/views/onboarding/ContinuePage');
const { takeNextPath } = await import('@/lib/authNext');

describe('/continue', () => {
   let container: HTMLDivElement;
   let root: Root;

   const render = async (path = '/continue?via=bot') => {
      await act(async () => {
         root.render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(ContinuePage)));
      });
   };

   beforeEach(() => {
      auth.user = null;
      nav.navigate.mockClear();
      returnPath.fn.mockClear();
      window.localStorage.clear();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   it('signed out: the code sign-in is on the page, and signing in comes back to /continue', async () => {
      await render();
      expect(container.textContent).toContain('Sign in to continue');
      expect(container.querySelector('form input')).not.toBeNull();
      expect(container.textContent).toContain('Facebook');
      // Facebook first: one tap back in, above the code form.
      const facebook = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Continue with Facebook'));
      expect(facebook).toBeTruthy();
      expect(
         facebook!.compareDocumentPosition(container.querySelector('form') as HTMLFormElement) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(container.textContent).not.toContain('Go back to where you started');
      expect(takeNextPath()).toBe('/continue?via=bot');
   });

   // 2027-01-03: the bot's link opened in Messenger's browser, and the Facebook button made a Google person a second account.
   const facebookButton = () =>
      Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Continue with Facebook'));
   const inMessenger = () =>
      vi
         .spyOn(window.navigator, 'userAgent', 'get')
         .mockReturnValue(
            'Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 Chrome/159.0.0.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/459.0.0.50.69;]'
         );

   it('account with Google, inside Messenger: opens Chrome, no Facebook button, email code as the other way', async () => {
      const ua = inMessenger();
      await render('/continue?via=bot&how=google');
      expect(container.textContent).toContain('Your account is with Google');
      expect(container.querySelector('a[href^="intent://"]')?.textContent).toBe('Open in Chrome');
      expect(facebookButton()).toBeUndefined();
      expect(container.querySelector('form input[type="email"]')).not.toBeNull();
      expect(takeNextPath()).toBe('/continue?via=bot&how=google');
      ua.mockRestore();
   });

   it('account with a number or an email: no Facebook button, and that box is open', async () => {
      await render('/continue?via=bot&how=phone');
      expect(facebookButton()).toBeUndefined();
      expect(container.querySelector('form input[type="tel"]')).not.toBeNull();
      act(() => root.unmount());
      root = createRoot(container);
      await render('/continue?via=bot&how=email');
      expect(facebookButton()).toBeUndefined();
      expect(container.querySelector('form input[type="email"]')).not.toBeNull();
   });

   it('account with Facebook, or a way we do not know: as before', async () => {
      for (const how of ['facebook', 'nonsense']) {
         await render(`/continue?via=bot&how=${how}`);
         expect(facebookButton()).toBeTruthy();
         expect(container.textContent).toContain('Sign in to continue');
      }
   });

   it('signed in: straight to their next step, with the pre-screening answer', async () => {
      auth.user = { id: 'u1', userRole: 'borrower' };
      await render();
      expect(returnPath.fn).toHaveBeenCalledWith(auth.user, true, null, prescreen);
      expect(nav.navigate).toHaveBeenCalledWith('/screen', { replace: true });
      expect(takeNextPath()).toBeNull();
   });
});
