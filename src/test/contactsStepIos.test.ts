import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// iPhone: the Messenger card must be a real m.me link the borrower taps (iOS opens Messenger in place),
// never window.open from script, which leaves a new Safari tab they have to back out of.
const supa = vi.hoisted(() => ({
   rpc: vi.fn(async (fn: string) => (fn === 'start_contact_verification' ? { data: 'MDNG-IOS123', error: null } : { data: null, error: null })),
   maybeSingle: vi.fn(async () => ({ data: { whatsapp_verified_at: null, messenger_verified_at: null } }))
}));

vi.mock('@/hooks/usePushNotifications', () => ({
   usePushNotifications: () => ({
      isSupported: false,
      permission: 'unsupported',
      isSubscribed: false,
      isBusy: false,
      enable: async () => 'unsupported',
      disable: async () => undefined
   })
}));

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: supa.maybeSingle }) }) }),
      rpc: supa.rpc,
      functions: { invoke: vi.fn() },
      // ContactsStep's live subscription (Supabase Realtime): a no-op channel here.
      channel: () => ({
         on(this: object) {
            return this;
         },
         subscribe(this: object) {
            return this;
         }
      }),
      removeChannel: vi.fn(async () => 'ok')
   })
}));

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

describe('ContactsStep on iPhone', () => {
   let container: HTMLDivElement;
   let root: Root;
   let openSpy: ReturnType<typeof vi.spyOn>;
   const originalUA = navigator.userAgent;

   beforeEach(() => {
      Object.defineProperty(window.navigator, 'userAgent', { value: IPHONE_UA, configurable: true });
      window.sessionStorage.clear();
      supa.rpc.mockClear();
      openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });

   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      openSpy.mockRestore();
      Object.defineProperty(window.navigator, 'userAgent', { value: originalUA, configurable: true });
   });

   it('prepares the code up front and opens Messenger from a tapped m.me link, not a new tab', async () => {
      const { default: ContactsStep } = await import('@/views/dashboard/components/ContactsStep');
      await act(async () => {
         root.render(createElement(ContactsStep, { userId: 'user-1', source: 'connect', onBack: vi.fn(), onContinue: vi.fn() }));
      });
      await act(async () => {
         await Promise.resolve();
         await Promise.resolve();
      });

      expect(supa.rpc).toHaveBeenCalledWith('start_contact_verification', { p_channel: 'messenger' });
      const link = Array.from(container.querySelectorAll('a')).find((a) => a.textContent?.includes('Connect Messenger'));
      expect(link?.getAttribute('href')).toContain('m.me/');
      // The code is written in the message box: all that is left is Send.
      expect(link?.getAttribute('href')).toContain('&text=MDNG-IOS123');
      expect(link?.textContent).toContain('Just tap Send.');
      expect(link?.getAttribute('target')).toBeNull();

      await act(async () => {
         // jsdom doesn't navigate; the borrower's tap is what iOS hands to Messenger.
         link?.addEventListener('click', (e) => e.preventDefault(), { once: true });
         link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
         await Promise.resolve();
      });
      expect(openSpy).not.toHaveBeenCalled();
      // Back in Safari: the code is on the screen to paste, and the second tap is the same kind of link (#2713).
      expect(container.textContent).toContain('MDNG-IOS123');
      expect(container.textContent).toContain('Tap Send in our chat.');
      expect(container.textContent).toContain('Is the box empty? Paste the code first.');
      const again = Array.from(container.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Open Messenger');
      expect(again?.getAttribute('href')).toContain('m.me/');
      expect(again?.getAttribute('href')).toContain('&text=MDNG-IOS123');
      expect(again?.getAttribute('target')).toBeNull();
   });

   it.each([
      // Instagram goes straight to Messenger (the code is in the link); TikTok copies the code on a card first.
      ['Instagram', 'Instagram 330.0.0.0', ['Connect Messenger']],
      ['TikTok', 'musical_ly_35.0.0 BytedanceWebview/d8a21c6', ['Connect Messenger', 'Copy code & open Messenger']]
   ])('inside %s: when Messenger does not open, the card with the code and our Facebook page shows', async (_app, ua, taps) => {
      Object.defineProperty(window.navigator, 'userAgent', {
         value: `Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ${ua}`,
         configurable: true
      });
      const { default: ContactsStep } = await import('@/views/dashboard/components/ContactsStep');
      await act(async () => {
         root.render(createElement(ContactsStep, { userId: 'user-1', source: 'connect', onBack: vi.fn(), onContinue: vi.fn() }));
      });
      const settle = () =>
         act(async () => {
            await new Promise((r) => setTimeout(r, 20));
         });
      const tap = async (words: string) => {
         const el = Array.from(container.querySelectorAll('a, button')).find((x) => x.textContent?.includes(words));
         expect(el, words).toBeTruthy();
         el?.addEventListener('click', (e) => e.preventDefault(), { once: true });
         await act(async () => {
            el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
         });
         await settle();
      };
      await settle();
      for (const words of taps) await tap(words);
      const card = () => container.querySelector('[data-testid="messenger-didnt-open"]');
      expect(card()).toBeNull();
      await tap('Open Messenger');
      await act(async () => {
         await new Promise((r) => setTimeout(r, 3_100));
      });
      expect(card()?.textContent).toContain('MDNG-IOS123');
      expect(card()?.querySelector('a')?.getAttribute('href')).toContain('facebook.com/');
   });
});
