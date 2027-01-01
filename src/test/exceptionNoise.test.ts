// Only errors of our own reach the error list (src/lib/analytics/exceptionNoise.ts). Made-up events, in the shape PostHog sends.
import type { CaptureResult } from 'posthog-js';
import { describe, expect, it } from 'vitest';

import { dropExceptionsNotOurs } from '@/lib/analytics/exceptionNoise';

const error = (value: string, frames?: string[], type = 'Error') =>
   ({
      event: '$exception',
      properties: { $exception_list: [{ type, value, ...(frames ? { stacktrace: { frames: frames.map((filename) => ({ filename })) } } : {}) }] }
   }) as unknown as CaptureResult;
const isKept = (event: CaptureResult) => dropExceptionsNotOurs(event) !== null;
const OURS = 'https://moodeng.app/assets/index-abc.js';

describe('errors that are not ours', () => {
   it.each([
      ['the browser hides it', error('Script error.')],
      ['the browser hides it, other words', error('Script error')],
      ['Facebook’s own script', error('Error invoking postMessage: Java object is gone', ['iabjs://navigation_performance_logger_android'])],
      ['the same without where', error('Error invoking postMessage: Java object is gone')],
      ['any other script Facebook put in the page', error('x is undefined', ['iabjs://something_else'], 'TypeError')],
      ['the Meta pixel', error('boom', ['https://connect.facebook.net/en_US/fbevents.js'])],
      ['Clarity', error('boom', ['https://scripts.clarity.ms/0.8.60/clarity.js', 'https://www.clarity.ms/tag/abc'])],
      ['Telegram’s button', error('boom', ['https://telegram.org/js/telegram-widget.js?22'])],
      ['an extension', error('boom', ['chrome-extension://abc/inject.js'])],
      ['a dropped line', error('Failed to fetch', undefined, 'TypeError')]
   ])('%s: left out', (_what, event) => expect(isKept(event)).toBe(false));

   it.each([
      ['our own error', error('x is undefined', [OURS], 'TypeError')],
      ['ours, with an outside script in the way', error('boom', ['https://connect.facebook.net/en_US/fbevents.js', OURS])],
      ['a sentence that only mentions it', error('The upload ended with: Script error. Try again')],
      ['"Script error." thrown by us', error('Script error.', [OURS])],
      ['another address that looks like theirs', error('boom', ['https://notclarity.ms.example.com/a.js'])],
      ['ours without where it happened', error('Could not save')]
   ])('%s: kept', (_what, event) => expect(isKept(event)).toBe(true));

   it('leaves every other event alone', () => {
      const event = { event: '$pageview', properties: {} } as unknown as CaptureResult;
      expect(dropExceptionsNotOurs(event)).toBe(event);
      expect(dropExceptionsNotOurs(null)).toBeNull();
   });
});
