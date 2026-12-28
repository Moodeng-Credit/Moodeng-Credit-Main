import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFirstTouch, recordSignupSource } from '@/lib/attribution';

const rpc = vi.hoisted(() => vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ error: null })));
// Only the sign-up source calls (a ?src visit also counts a post-link click).
const sourceCalls = () => rpc.mock.calls.filter(([name]) => name === 'record_signup_source');
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

const visit = (url: string) => window.history.replaceState({}, '', url);

describe('attribution', () => {
   beforeEach(() => {
      window.localStorage.clear();
      rpc.mockClear();
   });

   it('keeps the ?src tag of the first visit and saves it once for the new account', () => {
      visit('/?src=FB-Bonds-Oct8&utm_campaign=Bonds');
      captureFirstTouch();
      visit('/?src=other');
      captureFirstTouch(); // a later tagged visit doesn't replace the first tagged one
      recordSignupSource('user-1');
      recordSignupSource('user-1');
      expect(sourceCalls()).toHaveLength(1);
      expect(sourceCalls()[0][1]).toMatchObject({ p_source: 'fb-bonds-oct8', p_campaign: 'bonds', p_landing: '/' });
   });

   it('a tagged visit replaces an earlier untagged one', () => {
      visit('/about');
      captureFirstTouch();
      visit('/?src=poster-qc-mall');
      captureFirstTouch();
      recordSignupSource('user-2');
      expect(sourceCalls()[0][1]).toMatchObject({ p_source: 'poster-qc-mall' });
   });

   it('keeps the site they came from when a Facebook browser handed them on, or by Facebook’s own click mark', () => {
      const referrer = (url: string) => {
         window.localStorage.clear();
         visit(url);
         captureFirstTouch();
         return (JSON.parse(window.localStorage.getItem('md_first_touch')!) as { referrer: string | null }).referrer;
      };
      expect(referrer('/sign-up?ia=1&rf=instagram.com')).toBe('instagram.com');
      expect(referrer('/sign-up?fbclid=abc')).toBe('facebook.com');
      expect(referrer('/sign-up?rf=%3Cscript%3E')).toBeNull();
      expect(referrer('/sign-up')).toBeNull();
   });
});

// An ad's visitor on a phone: home page → phone home page → Facebook's "open in Chrome" screen → sign-up in Chrome.
// On 2026-12-29 the tag was lost twice on that way, so 9 of 10 sign-ups of an ad looked like they came from nowhere.
describe('the ad tag on its way from Facebook to a new account', () => {
   const file = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
   const inline = (html: string, has: string) => {
      const found = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((code) => code.includes(has));
      expect(found).toBeDefined();
      return found!;
   };
   const FB =
      'Mozilla/5.0 (Linux; Android 15; Pixel 7; wv) AppleWebKit/537.36 Chrome/155.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/540.0.0.0;]';
   const realAgent = navigator.userAgent;

   beforeEach(() => window.localStorage.clear());
   afterEach(() => {
      vi.unstubAllGlobals();
      document.body.innerHTML = '';
      Object.defineProperty(navigator, 'userAgent', { value: realAgent, configurable: true });
   });

   it('the phone home page keeps it in its address and saves it', () => {
      visit('/landing/old-mobile.html?utm_source=fb&utm_campaign=777&fbclid=abc&theme=professional');
      vi.stubGlobal('matchMedia', () => ({ matches: false }));
      new Function(inline(file('public/landing/old-mobile.html'), 'mobile-professional'))();
      expect(window.location.search).toBe('?utm_source=fb&utm_campaign=777&fbclid=abc');
      expect(window.location.href).not.toContain('theme');
      new Function(file('public/landing/first-touch.js'))();
      expect(JSON.parse(window.localStorage.getItem('md_first_touch')!)).toMatchObject({
         src: 'fb',
         campaign: '777',
         referrer: 'facebook.com'
      });
   });

   it('“Open in Chrome” hands it on, and the app in Chrome saves it on the account', async () => {
      Object.defineProperty(navigator, 'userAgent', { value: FB, configurable: true });
      Object.defineProperty(document, 'execCommand', { value: vi.fn(() => true), configurable: true });
      vi.stubGlobal(
         'fetch',
         vi.fn(async () => ({ ok: true, json: async () => true }))
      );
      visit('/landing/');
      window.localStorage.setItem('md_first_touch', JSON.stringify({ src: 'fb', campaign: '777', referrer: null }));
      new Function(file('public/landing/open-in-browser.js'))();
      for (let i = 0; i < 6; i++) await Promise.resolve();
      const open = document.querySelector<HTMLAnchorElement>('a[data-iab-open]')!;
      const address = new URL(
         open
            .getAttribute('href')!
            .replace(/^intent:/, 'https:')
            .replace(/#Intent.*$/, '')
      );
      expect(address.pathname).toBe('/sign-up');

      // Chrome: its own storage, nothing saved yet.
      window.localStorage.clear();
      rpc.mockClear();
      visit(`${address.pathname}${address.search}`);
      captureFirstTouch();
      recordSignupSource('user-3');
      expect(sourceCalls()[0][1]).toMatchObject({ p_source: 'fb', p_campaign: '777', p_referrer: 'facebook.com' });
   });
});
