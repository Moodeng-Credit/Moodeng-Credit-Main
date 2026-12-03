import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// /sign-up and /sign-in inside Facebook/Messenger's browser: the passwordless code form (email, or a
// PH phone once SMS is on) leads, Google is only a small "open in Chrome" line, and PostHog gets
// signup/signin_inapp_email_* events.
const analytics = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock('posthog-js', () => ({ default: { capture: analytics.capture } }));
const where = vi.hoisted(() => ({ inPh: false }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => where.inPh }));

// The register/login thunks never settle here: we only care that the form was submitted.
vi.mock('react-redux', () => ({ useDispatch: () => () => ({ unwrap: () => new Promise(() => {}) }) }));
vi.mock('@/store/slices/authSlice', () => ({
   registerUser: vi.fn(() => ({ type: 'registerUser' })),
   requestOtpCode: vi.fn(() => ({ type: 'requestOtpCode' })),
   registerWithGoogle: vi.fn(),
   registerWithTelegram: vi.fn(),
   loginUser: vi.fn(() => ({ type: 'loginUser' })),
   loginWithGoogle: vi.fn(),
   loginWithTelegram: vi.fn()
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({
   useToast: () => ({ showToast: vi.fn(), showToastByConfig: vi.fn() })
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ auth: { signInWithOAuth: vi.fn() }, rpc: vi.fn() }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('@/lib/postSignInPath', () => ({ getPostSignInPath: vi.fn() }));
// Signed out here (useSignedInRedirect has its own test).
vi.mock('@/hooks/useSignedInRedirect', () => ({ useSignedInRedirect: () => false }));
vi.mock('@/components/LineLoginButton', () => ({ default: () => null }));
vi.mock('@/components/TikTokLoginButton', () => ({ default: () => null }));
vi.mock('@/components/auth/TelegramLoginTile', () => ({ default: () => null }));

const { default: SignUpPage } = await import('@/views/signup/SignUpPage');
const { default: SignInPage } = await import('@/views/signin/SignInPage');

const FB_ANDROID_UA =
   'Mozilla/5.0 (Linux; Android 13; SM-A145F Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.40.82;]';
const MESSENGER_IOS_UA =
   'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/460.0.0.37.111;]';
const CHROME_ANDROID_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36';

const events = () => analytics.capture.mock.calls.map(([name]) => name as string);

describe('email first inside Facebook/Messenger', () => {
   let container: HTMLDivElement;
   let root: Root;
   const originalUA = navigator.userAgent;

   const render = async (page: () => JSX.Element, ua: string) => {
      Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
      await act(async () => {
         root.render(createElement(MemoryRouter, null, createElement(page)));
      });
   };
   const buttonWithText = (text: string) =>
      Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(text)) ?? null;
   const isBefore = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
   const type = async (input: HTMLInputElement, value: string) => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      await act(async () => {
         setValue?.call(input, value);
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
   };
   const submit = async () => {
      const form = container.querySelector('form') as HTMLFormElement;
      await act(async () => {
         form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
   };

   beforeEach(() => {
      // These tests are about the sign-up form, so skip the "Who invited you?" screen before it.
      window.localStorage.setItem('md_code_step', String(Date.now()));
      window.localStorage.setItem('md_about_you_done', String(Date.now()));
      window.localStorage.setItem('md_household_pledge_done', String(Date.now()));
      vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id');
      vi.stubEnv('PROD', true);
      analytics.capture.mockClear();
      where.inPh = false;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.unstubAllEnvs();
      Object.defineProperty(window.navigator, 'userAgent', { value: originalUA, configurable: true });
   });

   it('/sign-up in Facebook: one bold Continue with Facebook, the email code form behind "Use phone or email"', async () => {
      await render(SignUpPage, FB_ANDROID_UA);
      const firstControl = container.querySelector('button, a, input');
      expect(firstControl?.textContent).toContain('Continue with Facebook');
      expect(firstControl?.className).toContain('bg-[#1877F2]');
      expect(container.textContent).toContain('One tap with Facebook.');
      expect(container.textContent).toContain('We never post or message your friends.');
      expect(container.querySelector('form')).toBeNull();
      await act(async () => buttonWithText('Use phone or email')?.click());
      expect(container.querySelector('form input[type="email"]')).not.toBeNull();
      expect(buttonWithText('Continue')).not.toBeNull();
      expect(container.textContent).not.toContain('Sign Up with Google');
   });

   it('/sign-up in Facebook on a phone that last used a code: the form shows straight away, Facebook not bold', async () => {
      window.localStorage.setItem('moodeng:last-auth-method', 'phone');
      await render(SignUpPage, FB_ANDROID_UA);
      expect(container.querySelector('form')).not.toBeNull();
      expect(buttonWithText('Continue with Facebook')?.className).not.toContain('bg-[#1877F2]');
      expect(container.textContent).toContain('No password needed.');
      window.localStorage.removeItem('moodeng:last-auth-method');
   });

   it('/sign-up in Facebook with the kill switch off: the code form, nothing else (no Google, Telegram/LINE, tour or company lines)', async () => {
      vi.stubEnv('VITE_FACEBOOK_LOGIN_ENABLED', 'false');
      await render(SignUpPage, FB_ANDROID_UA);
      expect(container.textContent).toContain('Sign up to Moodeng');
      expect(container.querySelector('input[type="password"]')).toBeNull();
      const continueButton = buttonWithText('Continue');
      expect(continueButton).not.toBeNull();
      // The code form (its field, then Continue) comes before any sign-in provider.
      const firstControl = container.querySelector('button, a, input');
      expect(firstControl && container.querySelector('form')?.contains(firstControl)).toBe(true);
      expect(container.textContent).toContain("Used Google before? Type your Gmail and we'll email you a code.");
      expect(container.textContent).not.toContain('Signed up with Telegram or LINE?');
      expect(container.textContent).not.toContain('Google sign-in works in');
      expect(container.textContent).not.toContain('Take a tour first');
      expect(container.textContent).not.toContain('Building Credit Asia LLC');
      expect(container.querySelector('a[href="/academy"]')?.textContent).toBe('How it works');
      expect(container.textContent).not.toContain('Sign Up with Google');
      expect(container.querySelector('path[fill="#4285F4"]')).toBeNull();
      expect(analytics.capture).toHaveBeenCalledWith('signup_inapp_email_shown', { app: 'Facebook', os: 'android' });
   });

   it('/sign-up in Messenger: submitting the email form is tracked', async () => {
      await render(SignUpPage, MESSENGER_IOS_UA);
      await act(async () => buttonWithText('Use phone or email')?.click());
      await type(container.querySelector('input[type="email"]') as HTMLInputElement, 'new.user@example.com');
      await submit();
      expect(analytics.capture).toHaveBeenCalledWith('signup_inapp_email_submitted', { app: 'Messenger', os: 'ios' });
   });

   const googleTile = (label: string) => container.querySelector(`button[aria-label="${label}"]`);

   it('/sign-up in Chrome: Facebook first, Google a small tile under it, then email; no in-app events', async () => {
      await render(SignUpPage, CHROME_ANDROID_UA);
      const facebook = buttonWithText('Continue with Facebook');
      const google = googleTile('Sign Up with Google');
      const email = buttonWithText('Sign Up with Email');
      expect(container.querySelector('button, a, input')).toBe(facebook);
      expect(facebook && google && email && isBefore(facebook, google) && isBefore(google, email)).toBe(true);
      expect(container.textContent).not.toContain('8-digit code');
      expect(events()).toEqual([]);
   });

   it('/sign-in in Facebook: Continue with Facebook, then the code form (no Google line, password link, tour or company lines)', async () => {
      await render(SignInPage, FB_ANDROID_UA);
      expect(container.querySelector('form')).not.toBeNull();
      const facebook = buttonWithText('Continue with Facebook') as HTMLButtonElement;
      expect(container.querySelector('button, a, input')).toBe(facebook);
      expect(isBefore(facebook, container.querySelector('form') as HTMLFormElement)).toBe(true);
      expect(container.textContent).not.toContain('Google sign-in works in');
      expect(container.textContent).not.toContain('Sign In with Google');
      expect(container.textContent).not.toContain('Take a tour first');
      expect(container.textContent).not.toContain('Building Credit Asia LLC');
      expect(analytics.capture).toHaveBeenCalledWith('signin_inapp_email_shown', { app: 'Facebook', os: 'android' });

      expect(container.querySelector('input[type="password"]')).toBeNull();
      expect(buttonWithText('password')).toBeNull();
      await type(container.querySelector('input[type="email"]') as HTMLInputElement, 'me@example.com');
      await submit();
      expect(analytics.capture).toHaveBeenCalledWith('signin_inapp_email_submitted', { app: 'Facebook', os: 'android' });
   });

   it('/sign-in in Chrome: bold Facebook, "or your email", the email box with an arrow, tiles under it', async () => {
      await render(SignInPage, CHROME_ANDROID_UA);
      const facebook = buttonWithText('Continue with Facebook') as HTMLButtonElement;
      expect(container.querySelector('button, a, input')).toBe(facebook);
      expect(facebook.className).toContain('bg-[#1877F2]');
      expect(container.textContent).toContain('or your email');
      const box = container.querySelector('#otp-input') as HTMLInputElement;
      expect(box.type).toBe('email');
      expect(isBefore(facebook, box)).toBe(true);
      const google = googleTile('Sign In with Google') as HTMLButtonElement;
      expect(isBefore(box, google)).toBe(true);
      // The box sends with an arrow inside it: no full-width button, no label, no "Use email instead" step.
      expect((container.querySelector('button[aria-label="Email me a code"]') as HTMLButtonElement).type).toBe('submit');
      expect(buttonWithText('Send code')).toBeNull();
      expect(buttonWithText('Use email instead')).toBeNull();
      // Outside the Philippines the email box doesn't offer a phone number (SMS is PH-only).
      expect(buttonWithText('phone number')).toBeNull();
      expect(container.textContent).toContain('Welcome back');
      expect(container.textContent).not.toContain('Remember Me');
      expect(container.textContent).not.toContain('Take a tour first');
      expect(container.textContent).not.toContain('Colorado');
      expect(container.textContent).toContain('Need help?');
      await act(async () => buttonWithText('password')?.click());
      expect(container.querySelector('input[type="password"]')).not.toBeNull();
      expect(buttonWithText('Use a code instead')).not.toBeNull();
      expect(events()).toEqual([]);
   });

   it('/sign-in in Chrome on a phone that last used email: Facebook steps back to the white button', async () => {
      window.localStorage.setItem('moodeng:last-auth-method', 'email');
      try {
         await render(SignInPage, CHROME_ANDROID_UA);
         expect((container.querySelector('#otp-input') as HTMLInputElement).type).toBe('email');
         expect(buttonWithText('Continue with Facebook')?.className).not.toContain('bg-[#1877F2]');
      } finally {
         window.localStorage.removeItem('moodeng:last-auth-method');
      }
   });

   it('/sign-in in Chrome, in the Philippines: Facebook, then the +63 box with an arrow inside, Google tile under it', async () => {
      where.inPh = true;
      await render(SignInPage, CHROME_ANDROID_UA);
      const phone = container.querySelector('#otp-input') as HTMLInputElement;
      expect(phone.type).toBe('tel');
      expect(container.textContent).toContain('+63');
      expect(container.textContent).toContain('or your number');
      // The number box sends with an arrow inside it: no full-width "Text me a code" button, no label or helper.
      const arrow = container.querySelector('button[aria-label="Text me a code"]') as HTMLButtonElement;
      expect(arrow.type).toBe('submit');
      expect(buttonWithText('Text me a code')).toBeNull();
      // The label stays for screen readers only.
      expect(container.querySelector('label[for="otp-input"]')?.className).toBe('sr-only');
      expect(container.querySelector('input[type="password"]')).toBeNull();
      const facebook = buttonWithText('Continue with Facebook') as HTMLButtonElement;
      expect(facebook.className).toContain('bg-[#1877F2]');
      // Philippines: no LINE or TikTok tiles (Telegram stays on sign-in for the few who used it).
      expect(container.querySelector('[data-line]')).toBeNull();
      expect(container.querySelector('button, a, input')).toBe(facebook);
      expect(isBefore(facebook, phone)).toBe(true);
      expect(container.querySelectorAll('button[aria-label="Continue with Facebook"]')).toHaveLength(0);
      const google = googleTile('Sign In with Google') as HTMLButtonElement;
      expect(isBefore(phone, google)).toBe(true);
      // A Globe number shows "Globe ✓" inside the box.
      await type(phone, '0917 123 4567');
      expect(container.textContent).toContain('Globe ✓');
      // Password sign-in is one step away, on the email screen.
      expect(buttonWithText('password')).toBeNull();
      await act(async () => (buttonWithText('email') as HTMLButtonElement).click());
      expect(buttonWithText('password')).not.toBeNull();
   });

   it('/sign-in in the Philippines on a phone that last used its number: Facebook steps back to the white button', async () => {
      where.inPh = true;
      window.localStorage.setItem('moodeng:last-auth-method', 'phone');
      try {
         await render(SignInPage, CHROME_ANDROID_UA);
         expect(container.querySelector('button[aria-label="Text me a code"]')).not.toBeNull();
         expect(buttonWithText('Continue with Facebook')?.className).not.toContain('bg-[#1877F2]');
      } finally {
         window.localStorage.removeItem('moodeng:last-auth-method');
      }
   });

   it('/sign-up in the Philippines: bold Facebook, "Use phone number" opens the +63 box, Google the only tile', async () => {
      where.inPh = true;
      await render(SignUpPage, CHROME_ANDROID_UA);
      const facebook = buttonWithText('Continue with Facebook') as HTMLButtonElement;
      expect(container.querySelector('button, a, input')).toBe(facebook);
      expect(facebook.className).toContain('bg-[#1877F2]');
      expect(container.querySelector('#otp-input')).toBeNull();
      expect(googleTile('Sign Up with Google')).not.toBeNull();
      expect(container.querySelector('[data-line]')).toBeNull();
      await act(async () => buttonWithText('Use phone number')?.click());
      expect((container.querySelector('#otp-input') as HTMLInputElement).type).toBe('tel');
      expect(buttonWithText('Continue')).not.toBeNull();
   });
});
