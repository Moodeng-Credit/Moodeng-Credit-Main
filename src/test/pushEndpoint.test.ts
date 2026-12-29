import { describe, expect, it } from 'vitest';

import { refusedPushEndpoint } from '../../supabase/functions/_shared/pushEndpoint';

describe('refusedPushEndpoint', () => {
   it.each([
      'https://fcm.googleapis.com/fcm/send/x',
      'https://web.push.apple.com/x',
      'https://updates.push.services.mozilla.com/wpush/v2/x',
      'https://wns2-par02p.notify.windows.com/w/?token=x'
   ])('allows a real push service: %s', (endpoint) => {
      expect(refusedPushEndpoint(endpoint)).toBeNull();
   });

   it.each([
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com.evil.test/x',
      'https://evilfcm.googleapis.com/x',
      'https://evilpush.apple.com/x',
      'https://fcm.googleapis.com@evil.test/x',
      'https://127.0.0.1/x',
      'x',
      '',
      null,
      undefined
   ])('refuses anything else: %s', (endpoint) => {
      expect(refusedPushEndpoint(endpoint)).toEqual(expect.any(String));
   });

   it('names the host only, never the path (it is a device key)', () => {
      expect(refusedPushEndpoint('https://evil.test/device-key?k=secret-part')).toBe('unknown push host (evil.test)');
      expect(refusedPushEndpoint('http://evil.test/device-key')).toBe('not https (evil.test)');
   });
});
