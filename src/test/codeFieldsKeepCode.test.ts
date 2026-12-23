// The one-time-code boxes: "1234 5678" pasted from an email is taken whole, and a dropped connection is not a wrong code.
import { act, createElement, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NETWORK_ERROR_MESSAGE } from '@/lib/otpErrors';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ unwrap: vi.fn(), verifyOtpCode: vi.fn(), confirmEmailChange: vi.fn(), verifyRecovery: vi.fn() }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('react-redux', () => ({
   useDispatch: () => () => ({ unwrap: h.unwrap }),
   useSelector: (fn: (s: unknown) => unknown) =>
      fn({ auth: { user: { id: 'u1', email: 'guest_abc123@moodeng.app', hasVerifiedContact: true, loanAccessStatus: 'approved' } } })
}));
vi.mock('@/hooks/usePreKycGate', () => ({ usePreKycGate: () => ({ isGated: false, isLoading: false }) }));
vi.mock('@/store/slices/authSlice', () => ({
   verifyOtpCode: h.verifyOtpCode,
   requestOtpCode: vi.fn(),
   confirmEmailChange: h.confirmEmailChange,
   convertedGuestNeedsPassword: () => Promise.resolve(false),
   fetchUser: vi.fn(),
   getGuestPendingEmail: () => Promise.resolve('juan@example.com'),
   GuestEmailTakenError: class GuestEmailTakenError extends Error {
      name = 'GuestEmailTakenError';
   },
   resendGuestEmail: vi.fn(),
   setGuestPassword: vi.fn()
}));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      auth: { resetPasswordForEmail: async () => ({ error: null }), verifyOtp: h.verifyRecovery },
      rpc: async () => ({ data: true, error: null })
   })
}));
vi.mock('@/lib/postSignInPath', () => ({ getPostSignInPath: vi.fn(async () => '/dashboard') }));
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }));

const { default: AuthVerifyCodePage } = await import('@/app/auth/verify-code/page');
const { default: ForgotPasswordPage } = await import('@/app/forgot-password/page');
const { GuestAccountGate } = await import('@/components/GuestAccountGate');

const DROPPED = { message: 'Failed to fetch' };
const REFUSED = { message: 'Token has expired or is invalid' };

let container: HTMLDivElement;
let root: Root;
const render = async (element: ReactElement, url = '/') => {
   await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [url] }, element)));
   await act(async () => Promise.resolve());
};
const box = (selector: string) => container.querySelector(selector) as HTMLInputElement;
const type = async (input: HTMLInputElement, value: string) => {
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const submit = (input: HTMLInputElement) =>
   act(async () => {
      input.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
   });
const alert = () => container.querySelector('[role="alert"]')?.textContent;

beforeEach(() => {
   Object.values(h).forEach((mock) => mock.mockReset());
   container = document.body.appendChild(document.createElement('div'));
   root = createRoot(container);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
   sessionStorage.clear();
   localStorage.clear();
});

describe('/auth/verify-code', () => {
   it('a dropped connection keeps the code and resubmits nothing by itself; a refused code is cleared', async () => {
      await render(createElement(AuthVerifyCodePage), '/auth/verify-code?email=new.user%40example.com');
      const input = box('#verification-code');
      expect(input.hasAttribute('maxlength')).toBe(false);
      h.unwrap.mockRejectedValue(DROPPED);
      await type(input, '1234 5678');
      expect(h.verifyOtpCode).toHaveBeenCalledWith({ channel: 'email', email: 'new.user@example.com', token: '12345678' });
      expect(container.textContent).toContain(NETWORK_ERROR_MESSAGE);
      expect(input.value).toBe('12345678');
      await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(h.verifyOtpCode).toHaveBeenCalledTimes(1);
      // The same code typed again checks itself again.
      await type(input, '1234567');
      await type(input, '12345678');
      expect(h.verifyOtpCode).toHaveBeenCalledTimes(2);

      h.unwrap.mockRejectedValue(REFUSED);
      await submit(input);
      expect(h.verifyOtpCode).toHaveBeenCalledTimes(3);
      expect(input.value).toBe('');
   });
});

describe('guest "confirm your email"', () => {
   it('says which it was, and keeps the code', async () => {
      await render(createElement(GuestAccountGate));
      const input = box('#guest-code');
      await type(input, '1234 5678');
      expect(input.value).toBe('12345678');
      h.unwrap.mockRejectedValue(DROPPED);
      await submit(input);
      expect(alert()).toBe(NETWORK_ERROR_MESSAGE);
      expect(input.value).toBe('12345678');
      h.unwrap.mockRejectedValue(REFUSED);
      await submit(input);
      expect(alert()).toBe('That code is wrong or expired. Tap "Send a new code".');
   });
});

describe('/forgot-password', () => {
   it('says which it was, whether Supabase returns the error or throws it', async () => {
      await render(createElement(ForgotPasswordPage), '/forgot-password?email=juan%40example.com');
      await type(box('input[type="email"]'), 'juan@example.com');
      await submit(box('input[type="email"]'));
      const input = box('#reset-code');
      await type(input, '1234 5678');
      expect(input.value).toBe('12345678');
      h.verifyRecovery.mockResolvedValue({ error: DROPPED });
      await submit(input);
      expect(alert()).toBe(NETWORK_ERROR_MESSAGE);
      h.verifyRecovery.mockRejectedValue(new TypeError('Load failed'));
      await submit(input);
      expect(alert()).toBe(NETWORK_ERROR_MESSAGE);
      h.verifyRecovery.mockResolvedValue({ error: REFUSED });
      await submit(input);
      expect(alert()).toBe('That code is invalid or expired. Check the latest email or request a new code.');
   });
});
