import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// /auth/messenger reached from the log-in box: the number was typed there, so the page asks by itself, once.
const h = vi.hoisted(() => ({ ask: vi.fn<(phone: string) => Promise<boolean>>() }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('react-redux', () => ({ useDispatch: () => vi.fn() }));
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }));
vi.mock('@/store/slices/authSlice', () => ({ clearPreviousAccountData: vi.fn(), fetchUser: vi.fn() }));
vi.mock('@/lib/postSignInPath', () => ({ getPostSignInPath: vi.fn() }));
vi.mock('@/lib/messengerSignin', async (original) => ({
   ...(await original<typeof import('@/lib/messengerSignin')>()),
   askForMessengerSigninLink: h.ask
}));

const { default: MessengerSignInPage } = await import('@/app/auth/messenger/page');

describe('/auth/messenger', () => {
   let host: HTMLDivElement;
   let root: Root;
   const show = async (state?: unknown) => {
      await act(async () => {
         root.render(
            createElement(MemoryRouter, { initialEntries: [{ pathname: '/auth/messenger', state }] }, createElement(MessengerSignInPage))
         );
      });
   };
   const text = () => host.textContent ?? '';

   beforeEach(() => {
      h.ask.mockReset();
      h.ask.mockResolvedValue(true);
      sessionStorage.clear();
      localStorage.clear();
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });

   it('from the log-in box: asks at once, one time, and says what to do next', async () => {
      await show({ phone: '+639171234567', ask: true });
      expect(h.ask).toHaveBeenCalledTimes(1);
      expect(h.ask).toHaveBeenCalledWith('+639171234567');
      expect(text()).toContain('Now send us hi on Messenger');
      const ways = [...host.querySelectorAll('a')];
      expect(ways.find((a) => a.textContent === 'Open Messenger')?.getAttribute('href')).toContain('m.me');
      expect(ways.find((a) => a.textContent === 'Use Facebook or email')?.getAttribute('href')).toBe('/sign-in?with=facebook');
   });

   it('no connection: the form with their number still in it, and what went wrong', async () => {
      h.ask.mockResolvedValue(false);
      await show({ phone: '+639171234567', ask: true });
      expect(text()).toContain('That did not go through.');
      expect(host.querySelector<HTMLInputElement>('#messenger-signin-phone')?.value).toBe('0917 123 4567');
   });

   it('opened any other way: nothing is asked until they tap', async () => {
      await show({ phone: '+639171234567' });
      expect(h.ask).not.toHaveBeenCalled();
      await act(async () => {
         host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(h.ask).toHaveBeenCalledTimes(1);
      expect(text()).toContain('Now send us hi on Messenger');
   });

   it('a number that is not a Philippine mobile is never asked for', async () => {
      await show({ phone: '+971501234567', ask: true });
      expect(h.ask).not.toHaveBeenCalled();
      expect(host.querySelector('#messenger-signin-phone')).not.toBeNull();
   });

   it('the words never mention a text code', async () => {
      await show();
      expect(text()).not.toMatch(/text code|text you/i);
   });
});
