import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const rpc = vi.hoisted(() => vi.fn<(fn: string, args?: unknown) => Promise<{ data: unknown; error: null }>>(async () => ({ data: null, error: null })));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

// moodeng.app/fb/<code>: the phone page the desktop QR opens. iPhone gets the m.me link with the code;
// Android gets copy-and-paste into the app chat (m.me never reaches Messenger from Android Chrome).
const IPHONE_UA =
   'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';

describe('MessengerHandoff', () => {
   let container: HTMLDivElement;
   let root: Root;
   const originalUA = navigator.userAgent;

   beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      Object.defineProperty(window.navigator, 'userAgent', { value: originalUA, configurable: true });
   });

   const renderAt = async (path: string, ua: string) => {
      Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
      const { default: MessengerHandoff } = await import('@/views/onboarding/MessengerHandoff');
      await act(async () => {
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: [path] },
               createElement(Routes, null, createElement(Route, { path: '/fb/:code', element: createElement(MessengerHandoff) }))
            )
         );
      });
   };

   it('iPhone: one tapped m.me link carrying the code', async () => {
      await renderAt('/fb/MDNG-ABC123', IPHONE_UA);
      const link = Array.from(container.querySelectorAll('a')).find((a) => a.textContent?.includes('Open Messenger'));
      expect(link?.getAttribute('href')).toContain('m.me/');
      expect(link?.getAttribute('href')).toContain('mdng_code=MDNG-ABC123&text=MDNG-ABC123');
      expect(container.textContent).toContain('Is the box empty? Paste the code first.');
      await act(async () => {
         link?.addEventListener('click', (e) => e.preventDefault(), { once: true });
         link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
         await Promise.resolve();
      });
      // The tap time too: someone who only says hi is matched by it.
      expect(rpc).toHaveBeenCalledWith('mark_messenger_chat_opened_by_code', { p_code: 'MDNG-ABC123' });
   });

   it('iPhone, switch messenger_no_sendpulse on: the link carries the code alone, no SendPulse flow id', async () => {
      const { resetMessengerLinkStyle } = await import('@/lib/messengerLinkStyle');
      resetMessengerLinkStyle();
      rpc.mockImplementation(async (fn: string) => ({ data: fn === 'messenger_link_style' ? 'own' : null, error: null }));
      try {
         await renderAt('/fb/MDNG-ABC123', IPHONE_UA);
         await act(async () => {
            await Promise.resolve();
         });
         const link = Array.from(container.querySelectorAll('a')).find((a) => a.textContent?.includes('Open Messenger'));
         expect(link?.getAttribute('href')).toMatch(/^https:\/\/m\.me\/\d+\?ref=MDNG-ABC123&text=MDNG-ABC123$/);
      } finally {
         rpc.mockImplementation(async () => ({ data: null, error: null }));
         resetMessengerLinkStyle();
      }
   });

   it('Android: opens our chat and stamps the tap by code for the timing match, code as backup', async () => {
      await renderAt('/fb/mdng-abc123', ANDROID_UA);
      expect(container.textContent).toContain('MDNG-ABC123');
      const link = Array.from(container.querySelectorAll('a')).find((a) => a.textContent?.includes('Open Messenger'));
      expect(link?.getAttribute('href')).toMatch(/^fb-messenger:\/\/user-thread\//);
      await act(async () => {
         link?.addEventListener('click', (e) => e.preventDefault(), { once: true });
         link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
         await Promise.resolve();
      });
      expect(rpc).toHaveBeenCalledWith('mark_messenger_chat_opened_by_code', { p_code: 'MDNG-ABC123' });
   });

   it('opened in Safari from Facebook\'s browser (?from=fb): sends them back to Facebook, not a computer', async () => {
      await renderAt('/fb/MDNG-ABC123?from=fb', IPHONE_UA);
      expect(container.textContent).toContain('go back to Moodeng in Facebook');
      expect(container.textContent).not.toContain('computer');
   });

   it('shows Connected on the phone once the code is verified', async () => {
      rpc.mockImplementation(async (fn: string) => ({ data: fn === 'messenger_code_verified' ? true : null, error: null }));
      await renderAt('/fb/MDNG-ABC123', IPHONE_UA);
      await act(async () => {
         await Promise.resolve();
         await Promise.resolve();
      });
      expect(rpc).toHaveBeenCalledWith('messenger_code_verified', { p_code: 'MDNG-ABC123' });
      expect(container.textContent).toContain('Connected!');
      expect(container.querySelector('a')).toBeNull();
      rpc.mockImplementation(async () => ({ data: null, error: null }));
   });

   it('rejects a malformed code instead of building a link from it', async () => {
      await renderAt('/fb/not-a-code', IPHONE_UA);
      expect(container.textContent).toContain('This link doesn');
      expect(container.querySelector('a')).toBeNull();
   });
});
