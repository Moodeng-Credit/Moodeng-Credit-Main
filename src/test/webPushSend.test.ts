// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { type PushSubscriptionKeys, sendWebPush, type VapidKeys } from '../../supabase/functions/_shared/webPush';

const base64Url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

let keys: VapidKeys;
let device: PushSubscriptionKeys;

beforeAll(async () => {
   const signing = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
   keys = {
      publicKey: base64Url(new Uint8Array(await crypto.subtle.exportKey('raw', signing.publicKey))),
      privateKey: (await crypto.subtle.exportKey('jwk', signing.privateKey)).d ?? '',
      subject: 'mailto:test@example.test'
   };
   const client = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
   device = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/made-up-device',
      p256dh: base64Url(new Uint8Array(await crypto.subtle.exportKey('raw', client.publicKey))),
      auth: base64Url(crypto.getRandomValues(new Uint8Array(16)))
   };
});

afterEach(() => {
   vi.unstubAllGlobals();
   vi.restoreAllMocks();
});

const stubFetch = (answer: () => Promise<Response>) => {
   const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => answer());
   vi.stubGlobal('fetch', fetchMock);
   return fetchMock;
};

describe('sendWebPush', () => {
   it.each(['https://evil.test/x', 'http://fcm.googleapis.com/x', 'not a url'])(
      'never posts to %s, and keeps the row',
      async (endpoint) => {
         const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
         const fetchMock = stubFetch(async () => new Response(null, { status: 201 }));
         expect(await sendWebPush({ ...device, endpoint }, '{}', { keys })).toMatchObject({ ok: false, status: 0, expired: false });
         expect(fetchMock).not.toHaveBeenCalled();
         expect(warn).toHaveBeenCalledOnce();
      }
   );

   it('posts to a real push service with a time limit and without following redirects', async () => {
      const fetchMock = stubFetch(async () => new Response(null, { status: 201 }));
      expect(await sendWebPush(device, '{}', { keys })).toEqual({ ok: true, status: 201, expired: false });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(device.endpoint);
      expect(init.redirect).toBe('manual');
      expect(init.signal).toBeInstanceOf(AbortSignal);
   });

   it('a malformed device key costs that device only: it resolves instead of throwing', async () => {
      const fetchMock = stubFetch(async () => new Response(null, { status: 201 }));
      expect(await sendWebPush({ ...device, p256dh: 'AAAA' }, '{}', { keys })).toMatchObject({ ok: false, expired: false });
      expect(await sendWebPush({ ...device, auth: '%%%' }, '{}', { keys })).toMatchObject({ ok: false, expired: false });
      expect(fetchMock).not.toHaveBeenCalled();
   });

   it('a push service that times out is a failed push, not a dead device', async () => {
      stubFetch(async () => {
         throw new DOMException('The operation timed out.', 'TimeoutError');
      });
      expect(await sendWebPush(device, '{}', { keys })).toMatchObject({ ok: false, status: 0, expired: false });
   });

   it('a redirect is a failed push; 404 and 410 are still a dead device', async () => {
      stubFetch(async () => new Response(null, { status: 302, headers: { location: 'https://evil.test/' } }));
      expect(await sendWebPush(device, '{}', { keys })).toMatchObject({ ok: false, status: 302, expired: false });
      for (const status of [404, 410]) {
         stubFetch(async () => new Response('gone', { status }));
         expect(await sendWebPush(device, '{}', { keys })).toMatchObject({ ok: false, status, expired: true });
      }
   });

   it('a broken VAPID key still throws loudly', async () => {
      stubFetch(async () => new Response(null, { status: 201 }));
      // Another push service than above: the signed token is kept per service, so a used one would not sign again.
      const endpoint = 'https://web.push.apple.com/made-up-device';
      await expect(sendWebPush({ ...device, endpoint }, '{}', { keys: { ...keys, privateKey: 'broken' } })).rejects.toThrow(
         'VAPID_PRIVATE_KEY'
      );
   });
});
