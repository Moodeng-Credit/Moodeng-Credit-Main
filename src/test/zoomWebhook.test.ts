// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
   classifyZoomEvent,
   hmacSha256Hex,
   isZoomDownloadUrl,
   readTextUpTo,
   verifyZoomSignature
} from '../../supabase/functions/zoom-webhook/lib';

const validation = (plainToken: unknown) =>
   classifyZoomEvent({ event: 'endpoint.url_validation', payload: { plainToken: plainToken as string } });

describe('Zoom endpoint validation', () => {
   it.each(['abc', 'qgg8vlvZRS6UYooatFL8Aw', 'x'.repeat(256)])('answers a short plain token: %s', (token) => {
      expect(validation(token)).toEqual({ kind: 'validation', plainToken: token });
   });

   it.each([['v0:1790000000:{"event":"x"}'], ['a:b'], [''], ['x'.repeat(257)], [['v0:1:{}']], [{}], [123], [null], [undefined]])(
      'never hashes anything else: %j',
      (token) => {
         expect(validation(token)).toEqual({ kind: 'ignore' });
      }
   );

   it('cannot be used to get the signature of a made-up event', async () => {
      const forged = '{"event":"recording.transcript_completed"}';
      const signingString = `v0:1790000000:${forged}`;
      // What makes it dangerous: the hash of this string IS a valid signature.
      const signature = `v0=${await hmacSha256Hex('test-secret', signingString)}`;
      expect(await verifyZoomSignature('test-secret', '1790000000', forged, signature, 1790000000 * 1000)).toBe(true);
      expect(validation(signingString)).toEqual({ kind: 'ignore' });
      expect(validation([signingString])).toEqual({ kind: 'ignore' });
   });
});

describe('isZoomDownloadUrl', () => {
   it.each(['https://zoom.us/rec/x', 'https://us06web.zoom.us/x?y=1'])('allows %s', (url) => {
      expect(isZoomDownloadUrl(url)).toBe(true);
   });

   it.each(['http://zoom.us/x', 'https://evilzoom.us/x', 'https://zoom.us.evil.test/x', 'https://zoom.us@evil.test/x', 'x', undefined])(
      'refuses %s',
      (url) => {
         expect(isZoomDownloadUrl(url)).toBe(false);
      }
   );
});

describe('readTextUpTo', () => {
   const streamed = (chunks: Uint8Array[], headers: Record<string, string> = {}) =>
      new Response(
         new ReadableStream({
            start(controller) {
               for (const chunk of chunks) controller.enqueue(chunk);
               controller.close();
            }
         }),
         { headers }
      );

   it('returns the text when it fits, also when a letter is split over two chunks', async () => {
      const bytes = new TextEncoder().encode('Señora: opo');
      expect(await readTextUpTo(streamed([bytes.slice(0, 3), bytes.slice(3)]), bytes.length)).toBe('Señora: opo');
      expect(await readTextUpTo(new Response(null), 10)).toBe('');
   });

   it('returns null when it is too big, with or without a length header', async () => {
      const bytes = new Uint8Array(6).fill(65);
      expect(await readTextUpTo(streamed([bytes, bytes]), 10)).toBeNull();
      expect(await readTextUpTo(streamed([bytes, bytes], { 'content-length': '12' }), 10)).toBeNull();
   });
});
