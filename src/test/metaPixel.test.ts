import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

   const callsOn = (path: string) => {
      const fbq = vi.fn();
      const fakeWindow = { fbq, location: { pathname: path } };
      new Function('window', 'document', 'fbq', script)(fakeWindow, document, fbq);
      return fbq.mock.calls;
   };

   it('starts both pixels before the first PageView on public and sign-up pages', () => {
      for (const path of ['/', '/how-it-works', '/onboarding/connect', '/auth-success', '/dashboard', '/sender']) {
         expect(callsOn(path)).toEqual([
            ['init', G],
            ['init', UBRIDGE],
            ['track', 'PageView']
         ]);
      }
   });

   it('keeps the U-Bridge pixel off private links and team pages', () => {
      for (const path of [
         '/proof/abc',
         '/send/abc',
         '/partner/abc',
         '/screen-interview/abc',
         '/guide/history/abc',
         '/admin',
         '/admin/user/1'
      ]) {
         expect(callsOn(path)).toEqual([
            ['init', G],
            ['track', 'PageView']
         ]);
      }
   });
});
