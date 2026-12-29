import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { refusedPushEndpoint } from './pushEndpoint.ts';
import { sendWebPush } from './webPush.ts';

Deno.test('real push services are allowed, anything else is refused by host', () => {
   assertEquals(refusedPushEndpoint('https://fcm.googleapis.com/fcm/send/x'), null);
   assertEquals(refusedPushEndpoint('https://web.push.apple.com/x'), null);
   assertEquals(refusedPushEndpoint('https://evil.test/device-key'), 'unknown push host (evil.test)');
   assertEquals(refusedPushEndpoint('http://fcm.googleapis.com/x'), 'not https (fcm.googleapis.com)');
   assertEquals(refusedPushEndpoint('x'), 'not a URL');
});

Deno.test('a refused endpoint resolves as a failed push that keeps the row', async () => {
   const keys = { publicKey: 'x', privateKey: 'x', subject: 'mailto:test@example.test' };
   const result = await sendWebPush({ endpoint: 'https://evil.test/x', p256dh: 'x', auth: 'x' }, '{}', { keys });
   assertEquals([result.ok, result.status, result.expired], [false, 0, false]);
});
