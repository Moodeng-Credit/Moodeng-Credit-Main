// Clarity and the Meta pixels stay away from pages whose address is a key. Made-up addresses; the real libraries were run
// against the same steps by hand (nothing was sent).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Win = Window & { fbq?: { queue: ArrayLike<unknown>[]; instance?: unknown }; [name: string]: unknown };
const win = window as unknown as Win;
const pixelScript = readFileSync('public/meta-pixel.js', 'utf8');
const push = window.history.pushState;
const replace = window.history.replaceState;

/** Meta's settings for both pixels are in. */
const settingsIn = () => {
   if (win.fbq) win.fbq.instance = { configsLoaded: { '1126927369695411': true, '1757884122709419': true } };
};

/** A full page load at this address, with the pixel's settings in at once. */
const load = async (path: string) => {
   vi.resetModules();
   push.call(window.history, null, '', path);
   document.head.innerHTML = '<script></script>';
   delete win.fbq;
   delete window.clarity;
   new Function('window', 'document', pixelScript)(window, document);
   settingsIn();
   vi.advanceTimersByTime(300);
   const { initClarity } = await import('@/lib/analytics/clarity');
   const { watchAddress } = await import('@/lib/analytics/trackers');
   const { trackMetaEvent, trackNewAccount } = await import('@/lib/metaPixel');
   initClarity();
   watchAddress();
   return { trackMetaEvent, trackNewAccount };
};
const go = (path: string) => {
   window.history.pushState(null, '', path);
   vi.advanceTimersByTime(300);
};
const events = () =>
   (win.fbq?.queue ?? [])
      .map((c) => Array.from(c))
      .filter((c) => c[0] === 'track')
      .map((c) => c[1]);
const loaded = (what: string) => document.querySelectorAll(`script[src*="${what}"]`).length;

beforeEach(() => {
   vi.useFakeTimers();
   vi.stubEnv('PROD', true);
   vi.stubEnv('VITE_PUBLIC_CLARITY_ID', 'madeupid00');
});
afterEach(() => {
   window.history.pushState = push;
   window.history.replaceState = replace;
   window.sessionStorage.clear();
   window.localStorage.clear();
   vi.useRealTimers();
   vi.unstubAllEnvs();
   Reflect.deleteProperty(window, 'clarity');
   Reflect.deleteProperty(navigator, 'globalPrivacyControl');
});

describe('who may see which page', () => {
   it('a normal page: both load, one PageView a screen, none for a change of the same page', async () => {
      await load('/sign-up');
      expect([loaded('clarity.ms'), loaded('fbevents')]).toEqual([1, 1]);
      go('/dashboard');
      window.history.replaceState({ a: 1 }, '', '/dashboard');
      window.history.replaceState({ a: 1 }, '', '/dashboard#top');
      expect(events()).toEqual(['PageView', 'PageView']);
      expect(document.querySelector('meta[name="referrer"]')).toBeNull();
   });

   it('a private link: neither loads, and the next page is told only that they came from us', async () => {
      await load('/proof/made-up-key');
      expect([loaded('clarity.ms'), loaded('fbevents')]).toEqual([0, 0]);
      expect(document.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('strict-origin');
   });

   it('sign-in with Google comes back on a key: the sign-up is counted once, on the page after it, and Clarity starts there', async () => {
      const { trackNewAccount } = await load('/auth/confirm?code=made-up');
      const now = new Date().toISOString();
      trackNewAccount('u1', now);
      expect(loaded('fbevents')).toBe(0);
      window.history.replaceState(null, '', '/onboarding/role');
      settingsIn();
      vi.advanceTimersByTime(300);
      trackNewAccount('u1', now);
      expect(events()).toEqual(['PageView', 'CompleteRegistration']);
      expect([loaded('clarity.ms'), loaded('fbevents')]).toEqual([1, 1]);
   });

   it('an email in the address: the pixels wait for the next page, and nothing is lost', async () => {
      const { trackMetaEvent } = await load('/sign-up');
      go('/auth/verify-code?email=ana%40example.com');
      trackMetaEvent('CompleteRegistration');
      expect(events()).toEqual(['PageView']);
      go('/onboarding/role');
      expect(events()).toEqual(['PageView', 'PageView', 'CompleteRegistration']);
   });

   it('a key comes into the address: Clarity is told to stop before it does', async () => {
      await load('/onboarding/connect');
      const seen: string[] = [];
      window.clarity = Object.assign(
         (...args: unknown[]) => void seen.push(`${args[0]} on ${window.location.pathname}${window.location.search}`),
         { v: '1' }
      );
      window.history.replaceState(null, '', '/onboarding/connect?fbcode=MDNG-ABC123');
      expect(seen).toEqual(['stop on /onboarding/connect']);
   });

   it('… and one that is still loading finds nothing to start with', async () => {
      await load('/onboarding/connect');
      window.history.replaceState(null, '', '/onboarding/connect?fbcode=MDNG-ABC123');
      window.clarity = vi.fn();
      expect(vi.isMockFunction(window.clarity)).toBe(false);
      expect(() => window.clarity?.('event', 'x')).not.toThrow();
   });

   it('… and one that restarts itself after a page change does not start on the key', async () => {
      const sign = () => (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl;
      await load('/onboarding/connect');
      expect(sign()).not.toBe(true);
      // what Clarity leaves behind for 250 ms: its waiting list, without `v`
      window.clarity = vi.fn();
      window.history.replaceState(null, '', '/onboarding/connect?fbcode=MDNG-ABC123');
      expect(sign()).toBe(true);
   });

   it('a sign-up link from the pre-screening: the token is saved, leaves the address, and Clarity runs', async () => {
      const token = '0123456789abcdef'.repeat(2);
      const { capturePreScreeningToken, readPreScreening } = await import('@/lib/preScreening');
      push.call(window.history, null, '', `/sign-up?ps=${token}&utm_source=fb#a`);
      capturePreScreeningToken();
      expect(readPreScreening()).toEqual({ token, done: true });
      const address = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      expect(address).toBe('/sign-up?utm_source=fb#a');
      await load(address);
      go('/auth/verify-code');
      expect([loaded('clarity.ms'), loaded('fbevents')]).toEqual([1, 1]);
   });

   it('… not saved (no storage): it stays in the address, and they stay away', async () => {
      const other = 'fedcba9876543210'.repeat(2);
      const { capturePreScreeningToken } = await import('@/lib/preScreening');
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
         throw new Error('blocked');
      });
      push.call(window.history, null, '', `/sign-up?ps=${other}`);
      capturePreScreeningToken();
      vi.restoreAllMocks();
      expect(window.location.search).toBe(`?ps=${other}`);
      await load(`/sign-up?ps=${other}`);
      expect([loaded('clarity.ms'), loaded('fbevents')]).toEqual([0, 0]);
   });

   it('a private page left behind in this tab: Back would show it to Clarity, so it does not start, also after a reload', async () => {
      await load('/screen-interview/made-up-key');
      go('/dashboard');
      expect([loaded('clarity.ms'), loaded('fbevents')]).toEqual([0, 1]);
      window.history.pushState = push;
      window.history.replaceState = replace;
      await load('/dashboard');
      expect(loaded('clarity.ms')).toBe(0);
   });

   it('the app starts them this way', () => {
      const main = readFileSync('src/main.tsx', 'utf8');
      expect(main).toMatch(/initClarity\(\);[\s\S]{0,140}watchAddress\(\);/);
      expect(main.indexOf('watchAddress();')).toBeLessThan(main.indexOf('resolveFbCodeAddress(window'));
      for (const first of ['stashCompanyLink();', 'capturePreScreeningToken();', 'stashCodeTarget();']) {
         expect(main.indexOf(first)).toBeGreaterThan(-1);
         expect(main.indexOf(first)).toBeLessThan(main.indexOf('initClarity();'));
      }
      expect(readFileSync('index.html', 'utf8')).not.toMatch(/fbevents|clarity\.ms/);
   });
});
