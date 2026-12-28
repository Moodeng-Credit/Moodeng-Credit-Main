import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The home page's own copy of the "open Moodeng in Chrome / Safari" screen (public/landing/open-in-browser.js,
// plain script, no build). It must record what happened after the tap, like the app's screen does:
// "tapped but never arrived" has two causes, the browser didn't open or it did and they left there.
const SCRIPT = readFileSync(resolve(process.cwd(), 'public/landing/open-in-browser.js'), 'utf8');

const FB_ANDROID =
   'Mozilla/5.0 (Linux; Android 15; Pixel 7 Build/AP4A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/155.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/540.0.0.0;]';
const FB_IOS =
   'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/23G83 [FBAN/FBIOS;FBAV/582.0.0.26.106;FBSN/iOS]';

type Sent = { event: string; properties: Record<string, unknown> };

describe('home page "open in Chrome / Safari" screen: what happened after the tap', () => {
   const originalUserAgent = navigator.userAgent;
   let sent: Sent[];

   const settle = async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
   };
   const start = async (ua: string) => {
      Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
      window.history.replaceState(null, '', '/');
      new Function(SCRIPT)();
      await settle();
   };
   const results = () => sent.filter((s) => s.event === 'iab_prompt_open_result').map((s) => s.properties);

   beforeEach(() => {
      sent = [];
      window.localStorage.clear();
      document.body.innerHTML = '';
      Object.defineProperty(document, 'execCommand', { value: vi.fn(() => true), configurable: true });
      vi.stubGlobal(
         'fetch',
         vi.fn(async (url: string, init?: { body?: string }) => {
            if (String(url).includes('posthog')) sent.push(JSON.parse(init?.body ?? '{}') as Sent);
            return { ok: true, json: async () => true };
         })
      );
   });

   afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      delete (document as unknown as { visibilityState?: string }).visibilityState;
      Object.defineProperty(navigator, 'userAgent', { value: originalUserAgent, configurable: true });
      document.body.innerHTML = '';
      document.documentElement.style.overflow = '';
   });

   const tapOpenInChrome = async (pageStays: boolean) => {
      await start(FB_ANDROID);
      const open = document.querySelector<HTMLAnchorElement>('a[data-iab-open]:not([data-via])');
      expect(open?.textContent).toContain('Open in Chrome');
      open?.addEventListener('click', (event) => event.preventDefault());
      vi.useFakeTimers();
      Object.defineProperty(document, 'visibilityState', { value: pageStays ? 'visible' : 'hidden', configurable: true });
      open?.click();
      await settle();
      expect(results()).toEqual([]);
      vi.advanceTimersByTime(1500);
   };

   it('Android: Chrome did not open, so it records "still here" and shows the ⋮ steps', async () => {
      await tapOpenInChrome(true);
      expect(results()).toEqual([
         expect.objectContaining({ os: 'android', app: 'Facebook', via: 'button', result: 'still_here', link_copied: true })
      ]);
      expect(document.querySelector('[data-iab-pointer]')?.textContent).toContain('Chrome didn’t open?');
   });

   it('Android: Chrome took over, so it records "left the page" and shows no steps', async () => {
      await tapOpenInChrome(false);
      expect(results()).toEqual([
         expect.objectContaining({ os: 'android', app: 'Facebook', via: 'button', result: 'left_page', link_copied: true })
      ]);
      expect(document.querySelector('[data-iab-pointer]')).toBeNull();
   });

   it('iPhone: records that the menu steps showed, and whether the link was copied', async () => {
      Object.defineProperty(document, 'execCommand', { value: vi.fn(() => false), configurable: true });
      await start(FB_IOS);
      document.querySelector<HTMLButtonElement>('button[data-iab-safari]')?.click();
      await settle();
      expect(results()).toEqual([
         expect.objectContaining({ os: 'ios', app: 'Facebook', via: 'safari_button', result: 'guide_shown', link_copied: false })
      ]);
      expect(document.querySelector('[data-iab-pointer]')).not.toBeNull();
   });

   it('the screen itself is unchanged: same title, same two buttons', async () => {
      await start(FB_ANDROID);
      const screen = document.querySelector('[data-iab-prompt]');
      expect(screen?.querySelector('h1')?.textContent).toBe('For the best experience, open Moodeng in Chrome');
      expect(Array.from(screen?.querySelectorAll('a[data-iab-open]:not([data-via]), button') ?? []).map((el) => el.textContent)).toEqual([
         'Open in Chrome',
         'Continue here'
      ]);
   });
});
