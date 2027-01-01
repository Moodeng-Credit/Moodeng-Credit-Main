import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// /auth/verify-code checks email codes (sign-up confirmation or passwordless sign-in) and SMS codes.
// Tapping "Confirm Email" in the email (often in another browser) uses up the same one-time token,
// so the code then fails in the tab left behind. That tab must point to the log-in instead of a dead end.
const auth = vi.hoisted(() => ({
   // Off in the app since 2027-01-02; the older text-code tests keep it on.
   smsCodes: true,
   verifyOtpCode: vi.fn((args: unknown) => ({ type: 'verifyOtpCode', args })),
   requestOtpCode: vi.fn((args: unknown) => ({ type: 'requestOtpCode', args })),
   unwrap: vi.fn()
}));
vi.mock('@/store/slices/authSlice', () => ({ verifyOtpCode: auth.verifyOtpCode, requestOtpCode: auth.requestOtpCode }));
vi.mock('@/lib/phoneAuth', async (original) => ({
   ...(await original<typeof import('@/lib/phoneAuth')>()),
   areSmsCodesOn: () => auth.smsCodes
}));
vi.mock('react-redux', () => ({ useDispatch: () => () => ({ unwrap: auth.unwrap }) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseBrowserConfigured: () => true }));
vi.mock('@/lib/postSignInPath', () => ({ getPostSignInPath: vi.fn(async () => '/dashboard') }));
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }));

const { stashCodeTarget } = await import('@/lib/authPaths');
const { default: AuthVerifyCodePage, describeRefusedCode } = await import('@/app/auth/verify-code/page');

function Where() {
   const location = useLocation();
   return createElement('p', { 'data-testid': 'where' }, `${location.pathname}${location.search}`);
}

describe('describeRefusedCode', () => {
   it('tells an expired code from a wrong one by when it was sent', () => {
      const sentAt = 1_000_000;
      expect(describeRefusedCode(true, sentAt, sentAt + 60_000)).toBe('That code is wrong. Look at the newest text from Unisoft.');
      expect(describeRefusedCode(true, sentAt, sentAt + 11 * 60_000)).toBe('This code expired. Tap Resend for a new one.');
      expect(describeRefusedCode(false, sentAt, sentAt + 30 * 60_000)).toBe('That code is wrong. Check the latest email from Moodeng.');
      expect(describeRefusedCode(false, null)).toBe('That code is wrong. Check the latest email from Moodeng.');
   });
});

describe('/auth/verify-code', () => {
   let container: HTMLDivElement;
   let root: Root;

   const render = async (url: string | { pathname: string; state: unknown }) => {
      await act(async () => {
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: [url] },
               createElement(
                  Routes,
                  null,
                  createElement(Route, { path: '/auth/verify-code', element: createElement(AuthVerifyCodePage) }),
                  createElement(Route, { path: '*', element: createElement(Where) })
               )
            )
         );
      });
   };
   const typeCode = async (value: string) => {
      const input = container.querySelector('#verification-code') as HTMLInputElement;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      await act(async () => {
         setValue?.call(input, value);
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
   };
   const where = () => container.querySelector('[data-testid="where"]')?.textContent;

   beforeEach(() => {
      auth.smsCodes = true;
      auth.verifyOtpCode.mockClear();
      auth.requestOtpCode.mockClear();
      auth.unwrap.mockReset();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      sessionStorage.clear();
      localStorage.clear();
      vi.useRealTimers();
   });

   it('an old link: the real router hands over what start-up took out of the address', async () => {
      window.history.replaceState(null, '', '/auth/verify-code?phone=%2B639170000000');
      stashCodeTarget();
      await act(async () => root.render(createElement(BrowserRouter, null, createElement(AuthVerifyCodePage))));
      expect(window.location.search).toBe('');
      expect(container.textContent).toContain('0917 000 0000');
      window.history.replaceState(null, '', '/');
   });

   it('shows the number or email handed over by the page before, with a plain address', async () => {
      await render({ pathname: '/auth/verify-code', state: { phone: '+639170000000' } });
      expect(container.textContent).toContain('Check your texts');
      expect(container.textContent).toContain('0917 000 0000');
      await act(async () => root.unmount());
      root = createRoot(container);
      await render({ pathname: '/auth/verify-code', state: { email: 'ana@example.com' } });
      expect(container.textContent).toContain('ana@example.com');
   });

   it('opened in another browser, nothing known: the empty box takes a number too, and the text code works', async () => {
      await render('/auth/verify-code');
      const box = () => container.querySelector('#verification-email') as HTMLInputElement;
      const code = () => container.querySelector('#verification-code') as HTMLInputElement;
      const type = async (value: string) => {
         const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
         await act(async () => {
            setValue?.call(box(), value);
            box().dispatchEvent(new Event('input', { bubbles: true }));
         });
      };
      expect(container.querySelector('label[for="verification-email"]')?.textContent).toBe('Email or mobile number');
      const resend = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Resend code'));
      await act(async () => resend?.click());
      expect(container.textContent).toContain('Enter your email or number');
      expect(auth.requestOtpCode).not.toHaveBeenCalled();

      await type('0917 000 000');
      expect([container.querySelector('h1')?.textContent, code().placeholder]).toEqual(['Check your email', '00000000']);
      // the number is complete: the text version, and the box is still there
      await type('0917 000 0000');
      expect([container.querySelector('h1')?.textContent, code().placeholder]).toEqual(['Check your texts', '000000']);
      expect(box().value).toBe('0917 000 0000');
      // it was the start of an email
      await type('09170000000@example.com');
      expect([container.querySelector('h1')?.textContent, code().placeholder]).toEqual(['Check your email', '00000000']);

      await type('0917 000 0000');
      auth.unwrap.mockResolvedValue({ user: { id: 'u1', userRole: null }, isNewUser: false });
      await typeCode('123456');
      expect(auth.verifyOtpCode).toHaveBeenCalledTimes(1);
      expect(auth.verifyOtpCode).toHaveBeenCalledWith({ channel: 'sms', phone: '+639170000000', token: '123456' });
      expect(where()).toBe('/onboarding/role');
   });

   it('… and an email typed there still gets the 8-digit email code', async () => {
      await render('/auth/verify-code');
      const box = container.querySelector('#verification-email') as HTMLInputElement;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, 'Ana@example.com');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      auth.unwrap.mockResolvedValue({ user: { id: 'u1', userRole: null }, isNewUser: false });
      await typeCode('12345678');
      expect(auth.verifyOtpCode).toHaveBeenCalledWith({ channel: 'email', email: 'ana@example.com', token: '12345678' });
   });

   it('email: shows the address big with Change, and says the code or the button works', async () => {
      await render('/auth/verify-code?email=new.user%40example.com');
      expect(container.textContent).toContain('Check your email');
      expect(container.textContent).toContain('new.user@example.com');
      expect(container.textContent).toContain('Change');
      expect(container.textContent).toContain('Type the 8-digit code below, or tap Confirm Email in the latest Moodeng email.');
      expect((container.querySelector('#verification-code') as HTMLInputElement).placeholder).toBe('00000000');
      expect(container.textContent).not.toContain('Already tapped Confirm Email');
   });

   it('email: the 8th digit checks the code by itself; a refused code says wrong and offers the log-in', async () => {
      await render('/auth/verify-code?email=new.user%40example.com');
      auth.unwrap.mockRejectedValue({ message: 'Token has expired or is invalid', code: 'otp_expired' });
      await typeCode('12345678');
      expect(auth.verifyOtpCode).toHaveBeenCalledTimes(1);
      expect(auth.verifyOtpCode).toHaveBeenCalledWith({ channel: 'email', email: 'new.user@example.com', token: '12345678' });
      expect(container.textContent).toContain('That code is wrong. Check the latest email from Moodeng.');
      expect(container.textContent).toContain('Already tapped Confirm Email in the email? Your account is ready.');
      const link = Array.from(container.querySelectorAll('a')).find((a) => a.textContent === 'Log in');
      expect(link?.getAttribute('href')).toBe('/sign-in');
   });

   it('no text codes (the app today): an old "enter the code from the text" page leads to the Messenger link', async () => {
      auth.smsCodes = false;
      await render('/auth/verify-code?phone=%2B639171234567');
      expect(where()).toBe('/auth/messenger');
      expect(auth.requestOtpCode).not.toHaveBeenCalled();
   });

   it('no text codes: an email code page is as before', async () => {
      auth.smsCodes = false;
      await render('/auth/verify-code?email=maria%40example.com');
      expect(container.querySelector('#verification-code')).not.toBeNull();
   });

   it('SMS: the number big in local format, the sender line, a 6-digit box that submits itself', async () => {
      await render('/auth/verify-code?phone=%2B639171234567');
      expect(container.textContent).toContain('Check your texts');
      expect(container.textContent).toContain('0917 123 4567');
      expect(container.textContent).toContain('Look for a text from Unisoft.');
      expect(container.textContent).toContain('Never share it with anyone.');
      expect(container.textContent).toContain('Usually under a minute.');
      expect(container.querySelector('#verification-email')).toBeNull();
      expect((container.querySelector('#verification-code') as HTMLInputElement).placeholder).toBe('000000');

      auth.unwrap.mockResolvedValue({ user: { id: 'u1', userRole: null }, isNewUser: true });
      await typeCode('123456');
      expect(auth.verifyOtpCode).toHaveBeenCalledWith({ channel: 'sms', phone: '+639171234567', token: '123456' });
      expect(where()).toBe('/auth-success?type=created&new=1');
   });

   it('an existing account with no role goes to the role screen, not "Account created"', async () => {
      await render('/auth/verify-code?phone=%2B639171234567');
      auth.unwrap.mockResolvedValue({ user: { id: 'u1', userRole: null }, isNewUser: false });
      await typeCode('123456');
      expect(where()).toBe('/onboarding/role');
   });

   it('SMS: resend asks for a new text to the same number (same mode) and locks for 60s', async () => {
      localStorage.setItem(
         'moodeng:pending-code',
         JSON.stringify({
            channel: 'sms',
            target: '+639171234567',
            mode: 'signup',
            sentAt: Date.now(),
            expiresAt: Date.now() + 600_000,
            resends: 0
         })
      );
      await render('/auth/verify-code?phone=%2B639171234567');
      auth.unwrap.mockResolvedValue({ channel: 'sms' });
      const resend = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Resend code'));
      await act(async () => resend?.click());
      expect(auth.requestOtpCode).toHaveBeenCalledWith({ channel: 'sms', phone: '+639171234567', mode: 'signup' });
      expect(container.textContent).toContain('New code sent. Use the newest text from Unisoft.');
      expect(container.textContent).toMatch(/Resend in \d+s/);
      expect(JSON.parse(localStorage.getItem('moodeng:pending-code') ?? '{}').resends).toBe(1);
   });

   it('waiting help: tips after 30s; after two resends, Messenger, Facebook or email instead', async () => {
      const sentAt = Date.now() - 45_000;
      localStorage.setItem(
         'moodeng:pending-code',
         JSON.stringify({ channel: 'sms', target: '+639171234567', mode: 'signin', sentAt, expiresAt: sentAt + 600_000, resends: 2 })
      );
      await render('/auth/verify-code?phone=%2B639171234567');
      expect(container.textContent).toContain('Not here yet? Look for a text from Unisoft, check your signal and Messages › Spam.');
      expect(container.textContent).toContain('No code yet?');
      expect(container.textContent).toContain('Get help on Messenger');
      expect(container.textContent).toContain('Use Facebook instead');
      expect(container.textContent).toContain('Get it by email');
   });

   it('waiting help: after a minute the way out shows without any resend; not before', async () => {
      const recent = Date.now() - 20_000;
      localStorage.setItem(
         'moodeng:pending-code',
         JSON.stringify({
            channel: 'sms',
            target: '+639171234567',
            mode: 'signin',
            sentAt: recent,
            expiresAt: recent + 600_000,
            resends: 0
         })
      );
      await render('/auth/verify-code?phone=%2B639171234567');
      expect(container.textContent).not.toContain('No code yet?');
      act(() => root.unmount());
      root = createRoot(container);
      const old = Date.now() - 65_000;
      localStorage.setItem(
         'moodeng:pending-code',
         JSON.stringify({ channel: 'sms', target: '+639171234567', mode: 'signin', sentAt: old, expiresAt: old + 600_000, resends: 0 })
      );
      await render('/auth/verify-code?phone=%2B639171234567');
      expect(container.textContent).toContain('No code yet?');
      expect(container.textContent).toContain('Get help on Messenger');
   });

   it('a killed page comes back: no URL params, the saved code target is used', async () => {
      localStorage.setItem(
         'moodeng:pending-code',
         JSON.stringify({
            channel: 'sms',
            target: '+639171234567',
            mode: 'signin',
            sentAt: Date.now(),
            expiresAt: Date.now() + 600_000,
            resends: 0
         })
      );
      await render('/auth/verify-code');
      expect(container.textContent).toContain('Check your texts');
      expect(container.textContent).toContain('0917 123 4567');
   });

   it('ignores a ?phone= that is not a PH mobile number (falls back to email)', async () => {
      await render('/auth/verify-code?phone=%2B971501234567');
      expect(container.textContent).toContain('Check your email');
      expect(container.querySelector('#verification-email')).not.toBeNull();
   });
});
