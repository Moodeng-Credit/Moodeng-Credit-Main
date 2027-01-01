import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// George, 2026-12-28: "Who invited you?" is not the first screen of sign-up any more. A small link opens it, a link with a
// code still brings the code. (Account settings has the code box for later: inviteCodeSettings.test.ts.)
const rewards = vi.hoisted(() => ({ wasReferred: false, calls: 0 }));
vi.mock('react-redux', () => ({
   useDispatch: () => () => undefined,
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: { id: 'u1' }, isAuthChecked: true } })
}));
vi.mock('@/hooks/useSignedInRedirect', () => ({ useSignedInRedirect: () => false }));
vi.mock('@/lib/privacyConsent', async (original) => ({
   ...(await original<typeof import('@/lib/privacyConsent')>()),
   usePrivacyConsent: () => ({ needed: false, version: '', done: () => undefined })
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToastByConfig: () => undefined }) }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args?: { p_text?: string }) => {
         if (fn === 'suggest_invite_code')
            return { data: args?.p_text === 'IRISH' ? [{ code: 'IRISH', inviter: 'Irish' }] : [], error: null };
         if (fn === 'get_my_rewards') {
            rewards.calls += 1;
            return { data: { wasReferred: rewards.wasReferred }, error: null };
         }
         return { data: null, error: null };
      }
   })
}));

const { LocalizationProvider } = await import('@/i18n/LocalizationProvider');
const { default: SignUpPage } = await import('@/views/signup/SignUpPage');
const { readParkedTeamCode } = await import('@/lib/preScreening');

let box: HTMLDivElement;
let root: Root;
const button = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const wait = (ms = 0) => act(async () => new Promise((done) => setTimeout(done, ms)));

beforeEach(() => {
   window.localStorage.clear();
   window.history.replaceState(null, '', '/sign-up');
   rewards.wasReferred = false;
   rewards.calls = 0;
   box = document.createElement('div');
   document.body.appendChild(box);
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
});

describe('sign-up', () => {
   const open = async (path = '/sign-up', questionsDone = true) => {
      if (questionsDone) {
         window.localStorage.setItem('md_about_you_done', String(Date.now()));
         window.localStorage.setItem('md_household_pledge_done', String(Date.now()));
      }
      await act(async () =>
         root.render(
            createElement(MemoryRouter, { initialEntries: [path] }, createElement(LocalizationProvider, null, createElement(SignUpPage)))
         )
      );
   };

   it('does not start with "Who invited you?"', async () => {
      await open('/sign-up', false);
      expect(box.textContent).not.toContain('Who invited you?');
   });

   it('the small link opens it, a typed code is kept, and they are back on sign-up without the link', async () => {
      await open();
      await act(async () => button('Have an invite code?')?.click());
      expect(box.textContent).toContain('Who invited you?');
      const input = box.querySelector('input') as HTMLInputElement;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'irish');
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await wait(300);
      expect(box.textContent).toContain('Irish invited you!');
      await act(async () => button('Continue')?.click());
      expect(readParkedTeamCode()).toBe('IRISH');
      expect(window.location.search).toBe('?ref=IRISH');
      expect(box.textContent).not.toContain('Who invited you?');
      expect(button('Have an invite code?')).toBeUndefined();
      expect(box.textContent).toContain('Already have an account?');
   });

   it('a link with a code still brings it, and nothing is asked', async () => {
      await open('/sign-up?ref=IRISH');
      expect(readParkedTeamCode()).toBe('IRISH');
      expect(button('Have an invite code?')).toBeUndefined();
   });
});
