// The password form on /sign-in: a dropped connection is not a wrong password, and an empty box says so.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NETWORK_ERROR_MESSAGE } from '@/lib/otpErrors';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ unwrap: vi.fn(), toast: vi.fn() }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => false }));
vi.mock('react-redux', () => ({ useDispatch: () => () => ({ unwrap: h.unwrap }) }));
vi.mock('@/store/slices/authSlice', () => ({
   requestOtpCode: vi.fn(),
   loginUser: vi.fn(() => ({ type: 'loginUser' })),
   loginWithGoogle: vi.fn(),
   loginWithTelegram: vi.fn()
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn(), showToastByConfig: h.toast }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ auth: { signInWithOAuth: vi.fn() }, rpc: async () => ({ data: true, error: null }) }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('@/lib/postSignInPath', () => ({ getPostSignInPath: vi.fn() }));
vi.mock('@/hooks/useSignedInRedirect', () => ({ useSignedInRedirect: () => false }));
vi.mock('@/components/LineLoginButton', () => ({ default: () => null }));
vi.mock('@/components/TikTokLoginButton', () => ({ default: () => null }));
vi.mock('@/components/auth/TelegramLoginTile', () => ({ default: () => null }));

const { default: SignInPage } = await import('@/views/signin/SignInPage');

let container: HTMLDivElement;
let root: Root;
const box = (autoComplete: string) => container.querySelector<HTMLInputElement>(`form input[autocomplete="${autoComplete}"]`);
const type = async (input: HTMLInputElement | null, value: string) => {
   const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
   await act(async () => {
      setValue?.call(input, value);
      input?.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const submit = () =>
   act(async () => {
      box('current-password')?.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
   });
const alerts = () => [...container.querySelectorAll('[role="alert"]')].map((a) => a.textContent);

beforeEach(async () => {
   h.unwrap.mockReset();
   h.toast.mockReset();
   window.localStorage.clear();
   container = document.body.appendChild(document.createElement('div'));
   root = createRoot(container);
   await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ['/sign-in'] }, createElement(SignInPage))));
   if (!box('current-password')) {
      const toPassword = [...container.querySelectorAll('button')].find((b) => /password/i.test(b.textContent ?? ''));
      await act(async () => toPassword?.click());
   }
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('sign in with a password', () => {
   it('no connection: says so, keeps the password, and uses up no attempt', async () => {
      h.unwrap.mockRejectedValue({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' });
      const email = container.querySelector<HTMLInputElement>('form input');
      await type(email, 'juan@example.com');
      await type(box('current-password'), 'secret123');
      for (let i = 0; i < 6; i += 1) await submit();
      expect(h.unwrap).toHaveBeenCalledTimes(6);
      expect(alerts()).toEqual([NETWORK_ERROR_MESSAGE]);
      expect(container.textContent).not.toMatch(/attempt|incorrect/i);
      expect(box('current-password')?.value).toBe('secret123');
      expect(h.toast).not.toHaveBeenCalled();
   });

   it('empty boxes: a message at the box, and nothing is sent', async () => {
      const email = container.querySelector<HTMLInputElement>('form input');
      expect(email?.form?.noValidate).toBe(true);
      await submit();
      expect(alerts()).toHaveLength(1);
      expect(email?.getAttribute('aria-invalid')).toBe('true');
      const described = email?.getAttribute('aria-describedby');
      expect(described && document.getElementById(described)?.textContent).toBe(alerts()[0]);
      await type(email, 'juan@example.com');
      await submit();
      expect(alerts()).toEqual(['Enter your password']);
      expect(box('current-password')?.getAttribute('aria-invalid')).toBe('true');
      await type(box('current-password'), 'x');
      expect(alerts()).toEqual([]);
      expect(h.unwrap).not.toHaveBeenCalled();
   });
});
