import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { detectInAppBrowser } from '@/lib/inAppBrowser';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// The passwordless form: ONE field with a 🇵🇭 +63 / ✉️ pill. Phone first for visitors in the
// Philippines (or whatever they used last time); letters/@ switch to email, digits to phone; a
// non-PH number moves them to email; sign-in never creates an account.
const h = vi.hoisted(() => ({
   capture: vi.fn(),
   requestOtpCode: vi.fn((args: unknown) => ({ type: 'requestOtpCode', args })),
   startGuestSignup: vi.fn((args: unknown) => ({ type: 'startGuestSignup', args })),
   unwrap: vi.fn(),
   rpc: vi.fn(),
   inPh: true,
   messengerSigninOn: false,
   // Text codes: OFF in the app since 2027-01-02. The older tests keep them on; "a number at log-in" tests today's app.
   smsCodes: true,
   // New accounts by text code: the app has this OFF since 2027-01-02. The older tests below keep it on, so the phone box's own
   // behaviour stays covered for the day it is switched back; "new accounts: no phone number" tests today's app.
   smsSignup: true
}));
vi.mock('posthog-js', () => ({ default: { capture: h.capture } }));
vi.mock('react-redux', () => ({ useDispatch: () => () => ({ unwrap: h.unwrap }) }));
vi.mock('@/store/slices/authSlice', () => ({
   requestOtpCode: h.requestOtpCode,
   startGuestSignup: h.startGuestSignup,
   GuestEmailTakenError: class GuestEmailTakenError extends Error {
      name = 'GuestEmailTakenError';
   }
}));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: h.rpc }) }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => h.inPh }));
vi.mock('@/lib/phoneAuth', async (original) => {
   const real = await original<typeof import('@/lib/phoneAuth')>();
   return { ...real, areSmsCodesOn: () => h.smsCodes, isSmsSignupEnabled: () => h.smsSignup && real.isSmsLoginEnabled() };
});
vi.mock('@/lib/messengerSignin', async (original) => ({
   ...(await original<typeof import('@/lib/messengerSignin')>()),
   useMessengerSigninOn: () => h.messengerSigninOn
}));

const { PasswordlessAuthForm, pickInitialChannel } = await import('@/components/auth/PasswordlessAuthForm');

const CHROME_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36';
const FB_UA =
   'Mozilla/5.0 (Linux; Android 13; SM-A145F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.40.82;]';
const INSTAGRAM_UA =
   'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0';

function Where() {
   const location = useLocation();
   return createElement(
      'p',
      { 'data-testid': 'where' },
      `${location.pathname}${location.search}`,
      location.state ? ` ${JSON.stringify(location.state)}` : ''
   );
}

describe('pickInitialChannel', () => {
   const base = { smsEnabled: true, inPhilippines: false };
   it('last used phone/email wins, then the Philippines guess', () => {
      expect(pickInitialChannel({ ...base, lastUsed: 'phone' })).toBe('sms');
      expect(pickInitialChannel({ ...base, inPhilippines: true, lastUsed: 'email' })).toBe('email');
      expect(pickInitialChannel({ ...base, inPhilippines: true, lastUsed: 'google' })).toBe('email');
      expect(pickInitialChannel({ ...base, inPhilippines: true, lastUsed: 'telegram' })).toBe('sms');
      expect(pickInitialChannel({ ...base, inPhilippines: true })).toBe('sms');
      expect(pickInitialChannel(base)).toBe('email');
   });
   it('explicit choices beat the guesses; no SMS means email', () => {
      expect(pickInitialChannel({ ...base, method: 'phone', lastUsed: 'email' })).toBe('sms');
      expect(pickInitialChannel({ ...base, initialChannel: 'sms' })).toBe('sms');
      expect(pickInitialChannel({ ...base, initialEmail: 'a@b.co', lastUsed: 'phone' })).toBe('email');
      expect(pickInitialChannel({ smsEnabled: false, inPhilippines: true, lastUsed: 'phone' })).toBe('email');
   });
});

describe('PasswordlessAuthForm', () => {
   let container: HTMLDivElement;
   let root: Root;

   const render = async (props: { mode: 'signin' | 'signup'; ua?: string; initialChannel?: 'sms' | 'email'; at?: string }) => {
      const inApp = detectInAppBrowser(props.ua ?? CHROME_UA);
      await act(async () => {
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: [props.at ?? '/sign-up'] },
               createElement(
                  Routes,
                  null,
                  createElement(Route, {
                     path: '/sign-up',
                     element: createElement(PasswordlessAuthForm, { mode: props.mode, inApp, initialChannel: props.initialChannel })
                  }),
                  createElement(Route, { path: '/auth/verify-code', element: createElement(Where) }),
                  createElement(Route, { path: '/sign-in', element: createElement(PasswordlessAuthForm, { mode: props.mode, inApp }) }),
                  createElement(Route, { path: '/auth/messenger', element: createElement(Where) }),
                  createElement(Route, { path: '/auth-success', element: createElement(Where) })
               )
            )
         );
      });
   };
   const input = () => container.querySelector('#otp-input') as HTMLInputElement;
   const type = async (value: string) => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      await act(async () => {
         setValue?.call(input(), value);
         input().dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
         await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      });
   };
   const submit = async () => {
      await act(async () => {
         container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
   };
   const button = (text: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
   const where = () => container.querySelector('[data-testid="where"]')?.textContent;

   beforeEach(() => {
      vi.stubEnv('PROD', true);
      vi.stubEnv('VITE_SMS_LOGIN_ENABLED', 'true');
      h.capture.mockClear();
      h.requestOtpCode.mockClear();
      h.startGuestSignup.mockClear();
      h.unwrap.mockReset();
      h.rpc.mockReset();
      h.inPh = true;
      h.smsSignup = true;
      h.smsCodes = true;
      localStorage.clear();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.unstubAllEnvs();
      localStorage.clear();
      sessionStorage.clear();
   });

   it('in the Philippines: one phone field with the 🇵🇭 +63 pill, "0917 123 4567", no password, no tabs', async () => {
      await render({ mode: 'signup' });
      expect(input().type).toBe('tel');
      expect(input().placeholder).toBe('0917 123 4567');
      expect(container.querySelector('svg rect[fill="#0038A8"]')).not.toBeNull(); // 🇵🇭 flag
      expect(container.textContent).toContain('+63');
      expect(container.textContent).toContain("Globe, TM or DITO number. We'll text you a code.");
      expect(button('email')).toBeDefined();
      expect(container.querySelector('[role="tablist"]')).toBeNull();
      expect(container.querySelector('input[type="password"]')).toBeNull();
      expect(container.querySelector('button[type="submit"]')?.textContent).toBe('Continue');
   });

   it('the pill and the link switch between phone and email', async () => {
      await render({ mode: 'signup' });
      await act(async () => (container.querySelector('button[aria-label^="Using phone"]') as HTMLButtonElement).click());
      expect(input().type).toBe('email');
      expect(container.textContent).toContain('✉️');
      await act(async () => button('phone number')?.click());
      expect(input().type).toBe('tel');
   });

   it('typing a letter or @ in the phone field switches to email, keeping what was typed', async () => {
      await render({ mode: 'signup' });
      await type('maria');
      expect(input().type).toBe('email');
      expect(input().value).toBe('maria');
   });

   it('typing digits in the email field switches to phone', async () => {
      h.inPh = false;
      await render({ mode: 'signup' });
      expect(input().type).toBe('email');
      await type('0917');
      expect(input().type).toBe('tel');
      expect(input().value).toBe('0917');
   });

   it('Facebook/Messenger: plain helper lines, no Telegram/LINE line (other in-app browsers keep it)', async () => {
      await render({ mode: 'signup', ua: FB_UA });
      expect(container.textContent).toContain("Globe, TM or DITO number. We'll text you a code.");
      expect(container.textContent).not.toContain('Signed up with Telegram or LINE?');
      await act(async () => button('email')?.click());
      expect(container.textContent).toContain("Used Google before? Type your Gmail and we'll email you a code.");
      act(() => root.unmount());
      root = createRoot(container);
      await render({ mode: 'signup', ua: INSTAGRAM_UA });
      expect(container.textContent).toContain('Signed up with Telegram or LINE?');
   });

   it('SMS off (?sms=0): email only, no pill switch or phone link', async () => {
      localStorage.setItem('moodeng:sms-login-test', '0');
      await render({ mode: 'signup' });
      expect(input().type).toBe('email');
      expect(button('phone number')).toBeUndefined();
      await type('0917');
      expect(input().type).toBe('email');
   });

   it('pasting a non-PH number says so, switches to email and focuses it (and stays on email)', async () => {
      await render({ mode: 'signup' });
      await type('+971 50 123 4567');
      expect(container.textContent).toContain('SMS codes work for Philippine numbers only. Use your email instead');
      expect(input().type).toBe('email');
      expect(document.activeElement).toBe(input());
      expect(h.capture).toHaveBeenCalledWith('sms_non_ph_redirected', { source: 'input', mode: 'signup', in_app_browser: null });
      await type('7');
      expect(input().type).toBe('email');
      expect(h.requestOtpCode).not.toHaveBeenCalled();
   });

   it('sign-up texts a code to the E.164 number (creating the account) and goes to the code screen', async () => {
      h.unwrap.mockResolvedValue({ channel: 'sms' });
      await render({ mode: 'signup', ua: FB_UA });
      await type('0917 123 4567');
      await submit();
      expect(h.requestOtpCode).toHaveBeenCalledWith({ channel: 'sms', phone: '+639171234567', mode: 'signup' });
      expect(where()).toBe('/auth/verify-code {"phone":"+639171234567"}');
      expect(JSON.parse(localStorage.getItem('moodeng:pending-code') ?? '{}')).toMatchObject({
         channel: 'sms',
         target: '+639171234567',
         mode: 'signup'
      });
      expect(h.capture).toHaveBeenCalledWith('otp_requested', {
         channel: 'sms',
         new_user: null,
         mode: 'signup',
         in_app_browser: 'Facebook'
      });
   });

   it('sign-in with a number that has no account offers Create account / Use email instead', async () => {
      h.unwrap.mockRejectedValueOnce({ message: 'Signups not allowed for otp', code: 'otp_disabled' });
      await render({ mode: 'signin' });
      await type('09171234567');
      await submit();
      expect(h.requestOtpCode).toHaveBeenLastCalledWith({ channel: 'sms', phone: '+639171234567', mode: 'signin' });
      expect(container.textContent).toContain('No Moodeng account uses this number.');
      expect(button('Use email instead')).toBeDefined();
      h.unwrap.mockResolvedValueOnce({ channel: 'sms' });
      await act(async () => button('Create account')?.click());
      expect(h.requestOtpCode).toHaveBeenLastCalledWith({ channel: 'sms', phone: '+639171234567', mode: 'signup' });
      expect(where()).toBe('/auth/verify-code {"phone":"+639171234567"}');
   });

   it('an incomplete number is not sent', async () => {
      await render({ mode: 'signup' });
      await type('0917 12');
      await submit();
      expect(h.requestOtpCode).not.toHaveBeenCalled();
      expect(container.textContent).toContain('Enter a Philippine mobile number, like 0917 123 4567.');
   });

   it('the hook refusing the number also moves them to email', async () => {
      h.unwrap.mockRejectedValue({ message: 'SMS codes work for Philippine numbers only. Use your email instead.', status: 400 });
      await render({ mode: 'signup' });
      await type('09171234567');
      await submit();
      expect(input().type).toBe('email');
      expect(h.capture).toHaveBeenCalledWith('sms_non_ph_redirected', { source: 'hook', mode: 'signup', in_app_browser: null });
   });

   describe('a sign-in text that cannot be sent: the link on Messenger', () => {
      const offer = () => [...container.querySelectorAll('a')].find((a) => a.textContent === 'Get a sign-in link on Messenger');
      const noText = { message: 'Text codes are not available right now. Use your email instead.', status: 500 };
      afterEach(() => {
         h.messengerSigninOn = false;
      });

      it('switched on: offered, and it opens the Messenger page', async () => {
         h.messengerSigninOn = true;
         h.unwrap.mockRejectedValue(noText);
         await render({ mode: 'signin' });
         expect(offer()).toBeUndefined();
         await type('09171234567');
         await submit();
         expect(offer()?.getAttribute('href')).toBe('/auth/messenger');
      });

      it('switched off: not offered', async () => {
         h.unwrap.mockRejectedValue(noText);
         await render({ mode: 'signin' });
         await type('09171234567');
         await submit();
         expect(offer()).toBeUndefined();
      });

      it('never at sign-up, for a number with no account, or for a number from another country', async () => {
         h.messengerSigninOn = true;
         h.unwrap.mockRejectedValue(noText);
         await render({ mode: 'signup' });
         await type('09171234567');
         await submit();
         expect(offer()).toBeUndefined();

         h.unwrap.mockRejectedValue({ message: 'Signups not allowed for otp', code: 'otp_disabled', status: 422 });
         await render({ mode: 'signin' });
         await type('09171234567');
         await submit();
         expect(offer()).toBeUndefined();

         h.unwrap.mockRejectedValue({ message: 'SMS codes work for Philippine numbers only. Use your email instead.', status: 400 });
         await render({ mode: 'signin', initialChannel: 'sms' });
         await type('09171234567');
         await submit();
         expect(offer()).toBeUndefined();
      });

      it('typing something else takes the offer away', async () => {
         h.messengerSigninOn = true;
         h.unwrap.mockRejectedValue({ message: 'Wait a minute before asking for another code.', status: 429 });
         await render({ mode: 'signin' });
         await type('09171234567');
         await submit();
         expect(offer()).toBeDefined();
         await type('0917123456');
         expect(offer()).toBeUndefined();
      });
   });

   describe('a number at log-in: the link on Messenger, never a text (the app today)', () => {
      beforeEach(() => {
         h.smsSignup = false;
         h.smsCodes = false;
      });

      it('the real switch is off, and the number box stays on log-in', async () => {
         const real = await vi.importActual<typeof import('@/lib/phoneAuth')>('@/lib/phoneAuth');
         expect(real.areSmsCodesOn()).toBe(false);
         expect(real.isSmsLoginEnabled()).toBe(true);
      });

      it('goes straight on to the Messenger page with the number, and asks for no text', async () => {
         await render({ mode: 'signin', at: '/sign-in' });
         expect(container.textContent).toContain('We send a sign-in link to your Messenger.');
         expect(container.textContent).not.toMatch(/text you|Text me/);
         await type('09171234567');
         expect(button('Get my sign-in link')).toBeDefined();
         await submit();
         expect(h.requestOtpCode).not.toHaveBeenCalled();
         expect(where()).toBe('/auth/messenger {"phone":"+639171234567","ask":true}');
      });

      it('a Smart number works too: the link needs no network', async () => {
         await render({ mode: 'signin', at: '/sign-in' });
         await type('09181234567');
         expect(container.textContent).not.toContain('Smart');
         await submit();
         expect(where()).toBe('/auth/messenger {"phone":"+639181234567","ask":true}');
      });

      it('a half-typed number goes nowhere, and an email still gets its code', async () => {
         await render({ mode: 'signin', at: '/sign-in' });
         await type('0917123');
         await submit();
         expect(container.textContent).toContain('Enter a Philippine mobile number, like 0917 123 4567.');
         h.unwrap.mockResolvedValueOnce({ channel: 'email' });
         await type('maria@example.com');
         await submit();
         expect(h.requestOtpCode).toHaveBeenCalledWith({ channel: 'email', email: 'maria@example.com', mode: 'signin' });
      });
   });

   describe('new accounts: no phone number (the app today)', () => {
      beforeEach(() => {
         h.smsSignup = false;
      });

      it('the real switch is off', async () => {
         const real = await vi.importActual<typeof import('@/lib/phoneAuth')>('@/lib/phoneAuth');
         expect(real.SMS_SIGNUP_ON).toBe(false);
         expect(real.isSmsSignupEnabled()).toBe(false);
         expect(real.isSmsLoginEnabled()).toBe(true);
      });

      it('sign-up in the Philippines: the email box, no +63 pill and no way to switch to a phone number', async () => {
         await render({ mode: 'signup' });
         expect(input().type).toBe('email');
         expect(container.textContent).not.toContain('+63');
         expect(container.textContent).not.toContain('Mobile number');
         expect(button('Use phone number instead')).toBeUndefined();
         // Asked for a phone box by the screen or the address: still email.
         act(() => root.unmount());
         root = createRoot(container);
         await render({ mode: 'signup', initialChannel: 'sms' });
         expect(input().type).toBe('email');
      });

      it('a number typed at sign-up stays in the email box, and sending it says what to type instead', async () => {
         await render({ mode: 'signup' });
         await type('09171234567');
         expect(input().type).toBe('email');
         await submit();
         expect(h.requestOtpCode).not.toHaveBeenCalled();
         expect(container.textContent).toContain('Please type your email. A phone number works only for logging in.');
      });

      it('an email at sign-up still gets its code', async () => {
         h.unwrap.mockResolvedValueOnce({ channel: 'email', emailExists: false });
         await render({ mode: 'signup' });
         await type('new.person@example.com');
         await submit();
         expect(h.requestOtpCode).toHaveBeenCalledWith({ channel: 'email', email: 'new.person@example.com', mode: 'signup' });
      });

      it('sign-in keeps the phone box, and a number with no account is sent to the sign-up page, never texted a new account', async () => {
         h.unwrap.mockRejectedValueOnce({ message: 'Signups not allowed for otp', code: 'otp_disabled' });
         await render({ mode: 'signin', at: '/sign-in' });
         expect(input().type).toBe('tel');
         await type('09171234567');
         await submit();
         expect(h.requestOtpCode).toHaveBeenLastCalledWith({ channel: 'sms', phone: '+639171234567', mode: 'signin' });
         expect(container.textContent).toContain('No Moodeng account uses this number.');
         await act(async () => button('Create account')?.click());
         // No second request (no text, no new account): they are on the sign-up page now.
         expect(h.requestOtpCode).toHaveBeenCalledTimes(1);
         expect(container.textContent).not.toContain('No Moodeng account uses this number.');
      });
   });

   it('emails a code (lower-cased), tracks new_user from email_exists, and goes to the code screen', async () => {
      h.inPh = false;
      h.unwrap.mockResolvedValue({ channel: 'email' });
      h.rpc.mockResolvedValue({ data: false, error: null });
      await render({ mode: 'signin', ua: INSTAGRAM_UA });
      await type(' Maria@Example.com ');
      await submit();
      expect(h.requestOtpCode).toHaveBeenCalledWith({ channel: 'email', email: 'maria@example.com', mode: 'signin' });
      expect(where()).toBe('/auth/verify-code {"email":"maria@example.com"}');
      expect(h.rpc).toHaveBeenCalledWith('email_exists', { p_email: 'maria@example.com' });
      expect(h.capture).toHaveBeenCalledWith('otp_requested', {
         channel: 'email',
         new_user: true,
         mode: 'signin',
         in_app_browser: 'Instagram'
      });
   });

   it('starts with what they used last time', async () => {
      localStorage.setItem('moodeng:last-auth-method', 'email');
      await render({ mode: 'signin' });
      expect(input().type).toBe('email');
      expect(container.querySelector('button[type="submit"]')?.textContent).toBe('Email me a code');
   });

   it('sign-in buttons can open it on a given mode', async () => {
      h.inPh = false;
      await render({ mode: 'signin', initialChannel: 'sms' });
      expect(input().type).toBe('tel');
      expect(container.querySelector('button[type="submit"]')?.textContent).toBe('Text me a code');
   });

   const guestSwitch = (on: boolean) =>
      h.rpc.mockImplementation((name: string) =>
         Promise.resolve(name === 'get_guest_signup_enabled' ? { data: on, error: null } : { data: false, error: null })
      );

   it('Facebook login on (default): no guest accounts in Facebook, the email box sends a real code', async () => {
      guestSwitch(true);
      h.unwrap.mockResolvedValue({ channel: 'email' });
      await render({ mode: 'signup', ua: FB_UA, initialChannel: 'email' });
      expect(container.textContent).not.toContain('No code needed now.');
      await type('new.person@example.com');
      await submit();
      expect(h.startGuestSignup).not.toHaveBeenCalled();
      expect(h.requestOtpCode).toHaveBeenCalledWith({ channel: 'email', email: 'new.person@example.com', mode: 'signup' });
   });

   it('guest sign-up on, Facebook login switched off, in Facebook: Continue creates the guest account (no code) and opens onboarding', async () => {
      vi.stubEnv('VITE_FACEBOOK_LOGIN_ENABLED', 'false');
      guestSwitch(true);
      h.unwrap.mockResolvedValue({ user: {}, username: 'new' });
      await render({ mode: 'signup', ua: FB_UA, initialChannel: 'email' });
      expect(container.textContent).toContain('Used Google before? Type the same Gmail. No code needed now.');
      await type('new.person@example.com');
      await submit();
      expect(h.startGuestSignup).toHaveBeenCalledWith({ email: 'new.person@example.com' });
      expect(h.requestOtpCode).not.toHaveBeenCalled();
      expect(where()).toBe('/auth-success?type=created&new=1');
   });

   it('guest sign-up: an email that already has an account offers a sign-in code', async () => {
      vi.stubEnv('VITE_FACEBOOK_LOGIN_ENABLED', 'false');
      guestSwitch(true);
      h.unwrap.mockRejectedValueOnce({ name: 'GuestEmailTakenError', message: 'taken' });
      await render({ mode: 'signup', ua: FB_UA, initialChannel: 'email' });
      await type('old@example.com');
      await submit();
      expect(container.textContent).toContain('This email already has a Moodeng account');
      h.unwrap.mockResolvedValue({ channel: 'email' });
      await act(async () => button('Email me a code')?.click());
      expect(h.requestOtpCode).toHaveBeenCalledWith({ channel: 'email', email: 'old@example.com', mode: 'signin' });
   });

   it('phone network: a Globe number gets a green check, a Smart number gets one line and "Sign up with email"', async () => {
      await render({ mode: 'signup' });
      await type('0956 000 0000');
      expect(container.textContent).toContain("Globe or TM number · we'll text you a code");
      await type('0918 123 4567');
      expect(container.textContent).toContain("Smart number · we can't text Smart yet");
      expect(container.querySelector('button[type="submit"]')).toBeNull();
      await act(async () => button('Sign up with email')?.click());
      expect(input().type).toBe('email');
      expect(input().value).toBe('');
      expect(container.querySelector('[role="alert"]')).toBeNull();
   });

   it('phone sign-up in Facebook texts a code even with guest sign-up on (email stays no-code)', async () => {
      guestSwitch(true);
      h.unwrap.mockResolvedValue({ channel: 'sms' });
      await render({ mode: 'signup', ua: FB_UA });
      expect(container.textContent).toContain("Globe, TM or DITO number. We'll text you a code.");
      await type('0956 000 0000');
      await submit();
      expect(h.requestOtpCode).toHaveBeenCalledWith({ channel: 'sms', phone: '+639560000000', mode: 'signup' });
      expect(h.startGuestSignup).not.toHaveBeenCalled();
      expect(where()).toBe('/auth/verify-code {"phone":"+639560000000"}');
   });

   it('guest sign-up off (or outside an in-app browser): sign-up still sends a code', async () => {
      guestSwitch(false);
      h.unwrap.mockResolvedValue({ channel: 'email' });
      await render({ mode: 'signup', ua: FB_UA, initialChannel: 'email' });
      await type('a@example.com');
      await submit();
      expect(h.startGuestSignup).not.toHaveBeenCalled();
      expect(h.requestOtpCode).toHaveBeenCalled();
   });
});
