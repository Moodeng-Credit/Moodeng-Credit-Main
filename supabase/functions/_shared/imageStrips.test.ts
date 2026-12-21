// Fake fetch only: Vercel is never called; the key is a made-up string.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { encodeBase64 } from 'https://deno.land/std@0.224.0/encoding/base64.ts';

import { IMAGE_STRIPS_URL, localCutter, stripsFor, vercelCutter } from './imageStrips.ts';

const FIXTURE = new URL('./fixtures/statement-photo/', import.meta.url);
const shot = () => Deno.readFile(new URL('gcash-statement-shot1.jpg', FIXTURE));
const b64 = (bytes: Uint8Array) => encodeBase64(bytes);

// What api/image-strips.ts answers, built from the local cut so the strips are real pictures.
const vercelAnswer = async (scale: 1 | 2) => {
   const local = await localCutter.cut(await shot(), 'image/jpeg', scale);
   return new Response(
      JSON.stringify({
         strips: local.strips.map((s) => ({ mime: s.mime, data: b64(s.bytes), top: s.top, height: s.height, width: s.width })),
         ms: 140,
         quality: 92,
         note: null
      }),
      { headers: { 'Content-Type': 'application/json' } }
   );
};

Deno.test('vercel: posts the picture with the key header and the shared strip settings; reads the strips back', async () => {
   const seen: Array<{ url: string; init: RequestInit }> = [];
   const fake = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return await vercelAnswer(2);
   }) as unknown as typeof fetch;
   const out = await vercelCutter('made-up-key', { fetchImpl: fake }).cut(await shot(), 'image/jpeg', 2);
   assertEquals(seen[0].url, IMAGE_STRIPS_URL);
   assertEquals((seen[0].init.headers as Record<string, string>)['x-strips-key'], 'made-up-key');
   const body = JSON.parse(String(seen[0].init.body));
   assertEquals([body.mime, body.bands, body.overlap, body.scale], ['image/jpeg', 4, 0.12, 2]);
   assert(!String(seen[0].init.body).includes('made-up-key'));
   assertEquals(out.strips.length, 4);
   assertEquals(out.strips[0].width, 1440);
   assertEquals(out.ms, 140);
});

Deno.test('stripsFor: Vercel works → cut on Vercel, no Supabase picture time', async () => {
   const fake = (() => vercelAnswer(1)) as unknown as typeof fetch;
   const run = await stripsFor(await shot(), 'image/jpeg', 1, { prefer: 'vercel', key: 'made-up-key', fetchImpl: fake });
   assertEquals([run.on, run.fallback, run.vercel_ms, run.supabase_ms], ['vercel', null, 140, 0]);
   assertEquals(run.strips.length, 4);
});

Deno.test('stripsFor: Vercel says 401 → cut here, with the reason', async () => {
   const fake = (() => Promise.resolve(new Response('{"error":"unauthorized"}', { status: 401 }))) as unknown as typeof fetch;
   const run = await stripsFor(await shot(), 'image/jpeg', 1, { prefer: 'vercel', key: 'wrong-key', fetchImpl: fake });
   assertEquals(run.on, 'supabase');
   assertStringIncludes(run.fallback ?? '', 'Vercel 401');
   assert(run.supabase_ms > 0);
   assertEquals(run.strips.length, 4);
});

Deno.test('stripsFor: Vercel too slow → "Vercel timed out", cut here', async () => {
   const fake = ((_u: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
         init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;
   const run = await stripsFor(await shot(), 'image/jpeg', 1, { prefer: 'vercel', key: 'made-up-key', fetchImpl: fake, timeoutMs: 30 });
   assertEquals([run.on, run.fallback], ['supabase', 'Vercel timed out']);
});

Deno.test('stripsFor: no key yet, or Supabase chosen → cut here without calling Vercel', async () => {
   let called = 0;
   const fake = (() => {
      called++;
      return vercelAnswer(1);
   }) as unknown as typeof fetch;
   const noKey = await stripsFor(await shot(), 'image/jpeg', 1, { prefer: 'vercel', key: null, fetchImpl: fake });
   assertEquals([noKey.on, noKey.fallback], ['supabase', 'no key (image_strips_secret not set up)']);
   const chosen = await stripsFor(await shot(), 'image/jpeg', 1, { prefer: 'supabase', key: 'made-up-key', fetchImpl: fake });
   assertEquals([chosen.on, chosen.fallback], ['supabase', null]);
   assertEquals(called, 0);
});

Deno.test('stripsFor: too big to cut here and Vercel failed → one error with both reasons', async () => {
   const fake = (() => Promise.resolve(new Response('down', { status: 502 }))) as unknown as typeof fetch;
   await assertRejects(
      () =>
         stripsFor(new Uint8Array([0xff, 0xd8, 0xff]), 'image/jpeg', 2, {
            prefer: 'vercel',
            key: 'k',
            fetchImpl: fake,
            localGuard: 'a picture is 1440 px wide'
         }),
      Error,
      'Vercel 502: down; and here: a picture is 1440 px wide'
   );
});
