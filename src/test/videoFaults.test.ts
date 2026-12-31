// What stopped the video, and the one thing to do: the words and the taps, without a screen.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { allowTaps, deniedFault, readAllowed, VIDEO_FAULT_IDS, videoFault } from '@/lib/videoFaults';

const CHROME = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const SAFARI =
   'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const chrome = { isInApp: false, os: 'android', appName: null } as const;
const facebook = { isInApp: true, os: 'android', appName: 'Facebook' } as const;
const safari = { isInApp: false, os: 'ios', appName: null } as const;

describe('video faults', () => {
   it('every failure has a picture that exists and short words in both languages, and none hints at a way without a video', () => {
      for (const id of VIDEO_FAULT_IDS)
         for (const lang of ['en', 'fil'] as const) {
            const f = videoFault(id, lang);
            expect(existsSync(`public${f.picture}`), id).toBe(true);
            expect(f.title.length, f.title).toBeLessThanOrEqual(46);
            expect(f.send.length, f.send).toBeLessThanOrEqual(92);
            expect(`${f.title} ${f.send}`).not.toMatch(/\btype\b|i-type|skip|laktaw|without|instead|na lang|\blater\b|mamaya/i);
         }
   });
   it('which one is blocked', () => {
      expect(deniedFault('granted', 'denied')).toBe('mic');
      expect(deniedFault('denied', 'granted')).toBe('camera');
      expect(deniedFault('denied', 'denied')).toBe('both');
      expect(deniedFault('unknown', 'unknown')).toBe('both');
      expect(deniedFault('unknown', 'denied')).toBe('both');
      expect(deniedFault('prompt', 'granted')).toBe('ask');
      expect(deniedFault('granted', 'granted')).toBe('phone');
   });
   it('a browser without permissions says "unknown", never throws', async () => {
      Object.defineProperty(navigator, 'permissions', { configurable: true, value: undefined });
      expect(await readAllowed('camera')).toBe('unknown');
   });
   it('the exact taps on this phone', () => {
      expect(allowTaps('mic', chrome, CHROME, 'en')?.menu).toEqual(['Permissions', 'Microphone', 'Allow']);
      expect(allowTaps('phone', chrome, CHROME, 'en')?.menu).toEqual([
         'Settings',
         'Apps',
         'Chrome',
         'Permissions',
         'Camera + Microphone',
         'Allow'
      ]);
      expect(allowTaps('mic', facebook, CHROME, 'fil')).toEqual({
         start: 'Sa phone mo:',
         menu: ['Settings', 'Apps', 'Facebook', 'Permissions', 'Microphone', 'Allow']
      });
      expect(allowTaps('both', safari, SAFARI, 'en')?.menu[0]).toBe('Website Settings');
   });
   it('says no taps where it does not know them, or where nothing is blocked', () => {
      expect(allowTaps('mic', { isInApp: true, os: 'android', appName: null }, CHROME, 'en')).toBeNull();
      expect(allowTaps('mic', { isInApp: false, os: 'other', appName: null }, CHROME, 'en')).toBeNull();
      for (const id of ['ask', 'silent', 'slow', 'not_sent'] as const) expect(allowTaps(id, chrome, CHROME, 'en')).toBeNull();
   });
});
