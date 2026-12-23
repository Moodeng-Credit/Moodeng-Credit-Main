import { describe, expect, it } from 'vitest';

import { describeOtpError, isNetworkError, NETWORK_ERROR_MESSAGE } from '@/lib/otpErrors';

describe('isNetworkError', () => {
   it('knows each browser\'s "no connection" message, as an Error or the plain object a thunk throws', () => {
      expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true); // Chrome
      expect(isNetworkError(new TypeError('Load failed'))).toBe(true); // Safari
      expect(isNetworkError(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(true); // Firefox
      expect(isNetworkError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' })).toBe(true);
   });

   it('is false when the server did answer, and for anything without a message', () => {
      for (const message of ['Invalid login credentials', 'Token has expired or is invalid', 'Email not confirmed', '']) {
         expect(isNetworkError({ message }), message).toBe(false);
      }
      for (const nothing of [null, undefined, 'Failed to fetch', 42, {}]) expect(isNetworkError(nothing)).toBe(false);
   });

   it('describeOtpError says the same words', () => {
      expect(describeOtpError({ message: 'Failed to fetch' }, 'email').message).toBe(NETWORK_ERROR_MESSAGE);
      expect(NETWORK_ERROR_MESSAGE).toBe('Could not reach the server. Check your connection and try again.');
   });
});
