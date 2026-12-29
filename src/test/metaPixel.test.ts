import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { holdsKeyOrContact } from '@/lib/analytics/secretAddress';
import { trackNewAccount } from '@/lib/metaPixel';

const now = Date.parse('2026-10-22T12:00:00Z');
const minutesAgo = (m: number) => new Date(now - m * 60 * 1000).toISOString();

describe('metaPixel', () => {
   const fbq = vi.fn();

   beforeEach(() => {
      window.localStorage.clear();
      fbq.mockClear();
      (window as Window & { fbq?: unknown }).fbq = fbq;
   });

   it('sends CompleteRegistration once for an account created moments ago', () => {
      trackNewAccount('user-1', minutesAgo(2), now);
      trackNewAccount('user-1', minutesAgo(2), now);
      expect(fbq).toHaveBeenCalledTimes(1);
      expect(fbq).toHaveBeenCalledWith('track', 'CompleteRegistration', undefined);
   });

   it('skips existing accounts signing in again', () => {
      trackNewAccount('user-2', minutesAgo(60 * 24), now);
      trackNewAccount('user-3', '', now);
      expect(fbq).not.toHaveBeenCalled();
   });

   it('does nothing when the pixel is blocked', () => {
      delete (window as Window & { fbq?: unknown }).fbq;
      expect(() => trackNewAccount('user-4', minutesAgo(1), now)).not.toThrow();
   });
});

describe('public/meta-pixel.js', () => {
   const G = '1126927369695411';
   const UBRIDGE = '1757884122709419';
   const script = readFileSync('public/meta-pixel.js', 'utf8');

   /** What Meta's script would find waiting for it: null = it was not even asked for. */
   const callsOn = (path: string, referrer = '') => {
      const url = new URL(path, 'https://moodeng.app');
      const asked: string[] = [];
      const fakeWindow = { location: { href: url.href, pathname: url.pathname } } as {
         fbq?: { queue: ArrayLike<unknown>[]; instance?: unknown };
         moodengPixelStart?: () => boolean;
      };
      const fakeDocument = {
         referrer,
         createElement: () => ({}),
         getElementsByTagName: () => [{ parentNode: { insertBefore: (tag: { src: string }) => asked.push(tag.src) } }]
      };
      new Function('window', 'document', script)(fakeWindow, fakeDocument);
      const queue = fakeWindow.fbq?.queue ?? [];
      const ids = [G, UBRIDGE].map((id) => [id, true]);
      if (fakeWindow.fbq) fakeWindow.fbq.instance = { configsLoaded: Object.fromEntries(ids) };
      vi.advanceTimersByTime(300);
      return asked.length ? queue.map((c) => Array.from(c)) : null;
   };
   beforeEach(() => void vi.useFakeTimers());
   afterEach(() => void vi.useRealTimers());

   it('starts both pixels before the first PageView on public and sign-up pages', () => {
      for (const path of [
         '/',
         '/how-it-works',
         '/sign-up?fbclid=x&utm_source=fb',
         '/onboarding/connect',
         '/auth-success',
         '/dashboard',
         '/sender'
      ])
         expect(callsOn(path)).toEqual([
            ['init', G],
            ['init', UBRIDGE],
            ['track', 'PageView']
         ]);
   });

   it('keeps the U-Bridge pixel off team pages', () => {
      for (const path of ['/admin', '/admin/user/1', '/unsubscribe'])
         expect(callsOn(path)).toEqual([
            ['init', G],
            ['track', 'PageView']
         ]);
   });

   it('loads nothing where the address, or the page before, is a key or holds an email or phone: the same addresses as secretAddress.ts', () => {
      const held = [
         '/proof/abc',
         '/send/abc?l=fil',
         '/partner/abc',
         '/screen-interview/abc',
         '/guide/history/abc',
         '/fb/MDNG-ABC123',
         '/r/7KQ2-M4XD',
         '/company#madeupsecret',
         '/company/?a=1#madeupsecret',
         '/sign-in?next=%2Fcompany%23madeupsecret',
         '/onboarding/connect?ref=MDNG-ABC123',
         '/auth/confirm?code=abc',
         '/auth/confirm?type=email&token_hash=abc%3D',
         '/auth/line/callback?state=abc',
         '/reset-password?code=abc',
         '/unsubscribe?u=1&t=abc',
         '/dashboard?fbcode=MDNG-ABC123',
         '/sign-up?ps=abc',
         '/sign-in#access_token=abc',
         '/sign-in?next=%2Fproof%2Fabc',
         '/auth/verify-code?email=ana%40example.com',
         '/auth/verify-code?phone=%2B639170000000',
         '/sign-up?email=ana@example.com'
      ];
      const open = [
         '/',
         '/proof',
         '/guide/history',
         '/r',
         '/repay/abc',
         '/refer/abc',
         '/sign-up?code=ANA10',
         '/invite/ANA10',
         '/screen/TEAM1',
         '/auth/verify-code',
         '/admin/proof-requests',
         '/company',
         '/company?a=1',
         '/company-news#top'
      ];
      for (const [paths, hold] of [
         [held, true],
         [open, false]
      ] as const)
         for (const path of paths) {
            const address = `https://moodeng.app${path}`;
            expect([path, holdsKeyOrContact(address)]).toEqual([path, hold]);
            expect([path, callsOn(path) === null]).toEqual([path, hold]);
            expect([path, callsOn('/dashboard', address) === null]).toEqual([path, hold]);
         }
   });

   it('an event waits for Meta: never handed over while Meta would only keep it for a later page', () => {
      type Fbq = {
         queue: ArrayLike<unknown>[];
         instance?: { configsLoaded?: Record<string, boolean> };
         callMethod?: (...args: unknown[]) => void;
      };
      const open = () => {
         const w: { location: { href: string; pathname: string }; fbq?: Fbq } = {
            location: { href: 'https://moodeng.app/sign-up', pathname: '/sign-up' }
         };
         const d = {
            referrer: '',
            createElement: () => ({}),
            getElementsByTagName: () => [{ parentNode: { insertBefore: () => undefined } }]
         };
         new Function('window', 'document', script)(w, d);
         const sent: string[] = [];
         const arrive = (instance: Fbq['instance']) => {
            if (!w.fbq) return;
            w.fbq.instance = instance;
            w.fbq.callMethod = (...args) => {
               if (args[0] === 'track') sent.push(`${args[1]} on ${w.location.pathname}`);
            };
         };
         return { w, sent, arrive };
      };
      // the script never comes
      const none = open();
      vi.advanceTimersByTime(60_000);
      expect(Array.from(none.w.fbq?.queue ?? []).map((c) => c[0])).toEqual(['init', 'init']);
      // the script is there, its settings need more than 15 seconds, and meanwhile they moved to a private page
      const late = open();
      late.arrive({ configsLoaded: {} });
      vi.advanceTimersByTime(20_000);
      expect(late.sent).toEqual([]);
      late.w.location = { href: 'https://moodeng.app/proof/abc', pathname: '/proof/abc' };
      late.arrive({ configsLoaded: { [G]: true, [UBRIDGE]: true } });
      vi.advanceTimersByTime(5_000);
      expect(late.sent).toEqual([]);
      // Meta changed its script and keeps no such list: as before, after 15 seconds
      const changed = open();
      changed.arrive(undefined);
      vi.advanceTimersByTime(14_000);
      expect(changed.sent).toEqual([]);
      vi.advanceTimersByTime(2_000);
      expect(changed.sent).toEqual(['PageView on /sign-up']);
   });
});
