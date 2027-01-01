// @vitest-environment node
// The picture cutter (cloudflare/imageStrips.ts) with a made-up Images binding that writes down what it is asked.
// The real binding only exists on Cloudflare.
import { describe, expect, it } from 'vitest';

import { checkStripsKey, type ImagesBinding, imageStrips, MAX_REQUEST_BYTES, MAX_RESPONSE_BYTES } from '../../cloudflare/imageStrips';
import worker from '../../cloudflare/worker';
import { bandBoxes } from '../../supabase/functions/_shared/bandBoxes';

const KEY = 'made-up-secret';
const PICTURE = 'a made-up picture';
type Cut = { stream: ReadableStream; read: string; transforms: Record<string, unknown>[]; output?: { format: string; quality: number } };

const fakeImages = (
   info: { format: string; width?: number; height?: number } | Error = { format: 'image/jpeg', width: 720, height: 1612 },
   sizeAt: (quality: number) => number = () => 3
) => {
   const cuts: Cut[] = [];
   const images: ImagesBinding = {
      info: async (stream) => {
         await new Response(stream).text();
         if (info instanceof Error) throw info;
         return info;
      },
      input: (stream) => {
         const cut: Cut = { stream, read: '', transforms: [] };
         cuts.push(cut);
         const picture: ReturnType<ImagesBinding['input']> = {
            transform: (how) => {
               cut.transforms.push(how);
               return picture;
            },
            output: async (as) => {
               cut.output = as;
               // A stream that was used before would throw here.
               cut.read = await new Response(stream).text();
               return { response: () => new Response(new Uint8Array(sizeAt(as.quality)).fill(7)) };
            }
         };
         return picture;
      }
   };
   return { images, cuts };
};

const good = { mime: 'image/jpeg', image: Buffer.from(PICTURE).toString('base64') };
const post = (body: unknown, headers: Record<string, string> = { 'x-strips-key': KEY }) =>
   new Request('https://moodeng.app/api/image-strips', {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body)
   });
const ask = async (body: unknown, images = fakeImages().images) => {
   const res = await imageStrips(post(body), { IMAGES: images, IMAGE_STRIPS_SECRET: KEY });
   return { status: res.status, headers: res.headers, body: await res.json() };
};

describe('who may use the picture cutter', () => {
   it('is closed without a secret, and refuses a wrong or missing key', () => {
      expect(checkStripsKey(KEY, undefined)).toEqual({ status: 503, error: 'not set up' });
      expect(checkStripsKey(KEY, '  ')).toEqual({ status: 503, error: 'not set up' });
      expect(checkStripsKey(null, KEY)).toEqual({ status: 401, error: 'unauthorized' });
      expect(checkStripsKey('wrong', KEY)).toEqual({ status: 401, error: 'unauthorized' });
      expect(checkStripsKey(KEY, `${KEY}\n`)).toBeNull();
   });
   it('checks the key before it reads the body', async () => {
      const { images, cuts } = fakeImages();
      for (const [secret, headers, status, error] of [
         [undefined, { 'x-strips-key': KEY }, 503, 'not set up'],
         [KEY, {}, 401, 'unauthorized'],
         [KEY, { 'x-strips-key': 'wrong' }, 401, 'unauthorized']
      ] as const) {
         const request = post(good, headers);
         const res = await imageStrips(request, { IMAGES: images, IMAGE_STRIPS_SECRET: secret });
         expect(res.status).toBe(status);
         expect(await res.json()).toEqual({ error });
         expect(request.bodyUsed).toBe(false);
      }
      expect(cuts).toEqual([]);
   });
   it('takes POST only', async () => {
      const res = await imageStrips(new Request('https://moodeng.app/api/image-strips'), { IMAGES: fakeImages().images });
      expect(res.status).toBe(405);
      expect(await res.json()).toEqual({ error: 'POST only' });
   });
});

describe('what the picture cutter refuses', () => {
   it('a request over 4 MB, whether or not it says its size', async () => {
      const big = post('x'.repeat(MAX_REQUEST_BYTES + 1));
      expect(big.headers.get('Content-Length')).toBeNull();
      const said = post(good, { 'x-strips-key': KEY, 'Content-Length': String(MAX_REQUEST_BYTES + 1) });
      expect(said.headers.get('Content-Length')).toBe(String(MAX_REQUEST_BYTES + 1));
      for (const request of [big, said]) {
         const res = await imageStrips(request, { IMAGES: fakeImages().images, IMAGE_STRIPS_SECRET: KEY });
         expect(res.status).toBe(413);
         expect(await res.json()).toEqual({ error: 'request over 4 MB' });
      }
   });
   it.each([
      ['{not json', 'body must be JSON'],
      ['', 'mime must be image/jpeg, image/png or image/webp'],
      ['null', 'mime must be image/jpeg, image/png or image/webp'],
      [{ ...good, mime: 'application/pdf' }, 'mime must be image/jpeg, image/png or image/webp'],
      [{ mime: 'image/png' }, 'image (base64) missing'],
      [{ ...good, bands: 9 }, 'bands must be 1 to 8'],
      [{ ...good, bands: 1.5 }, 'bands must be 1 to 8'],
      [{ ...good, overlap: 0.6 }, 'overlap must be 0 to 0.5'],
      [{ ...good, scale: 3 }, 'scale must be 1 or 2']
   ])('400 for %j', async (body, error) => {
      expect(await ask(body)).toMatchObject({ status: 400, body: { error } });
   });
   it('a picture that is not JPEG, PNG or WebP, whatever the caller calls it', async () => {
      for (const format of ['image/gif', 'image/svg+xml', 'image/avif'])
         expect(await ask(good, fakeImages({ format, width: 60, height: 120 }).images)).toMatchObject({
            status: 422,
            body: { error: 'only JPEG, PNG or WebP pictures' }
         });
      for (const format of ['image/png', 'image/webp', 'jpeg', 'png', 'webp'])
         expect((await ask(good, fakeImages({ format, width: 60, height: 120 }).images)).status).toBe(200);
   });
   it('a picture that is too large, has no size, or can’t be read', async () => {
      const { images, cuts } = fakeImages({ format: 'image/png', width: 8000, height: 5001 });
      expect(await ask(good, images)).toMatchObject({ status: 422, body: { error: 'the picture is over 40 million pixels' } });
      expect(cuts).toEqual([]);
      expect((await ask(good, fakeImages({ format: 'image/png', width: 8000, height: 5000 }).images)).status).toBe(200);
      expect((await ask(good, fakeImages({ format: 'image/png' }).images)).status).toBe(422);
      const broken = await ask(good, fakeImages(new Error('x'.repeat(500))).images);
      expect(broken.status).toBe(422);
      expect(broken.body.error).toHaveLength(200);
   });
});

describe('what the picture cutter cuts', () => {
   // 1612 pixels tall, 4 strips, 12% overlap: the strips the Supabase cutter makes.
   const boxes = [
      { top: 0, height: 443 },
      { top: 390, height: 443 },
      { top: 779, height: 443 },
      { top: 1169, height: 443 }
   ];
   it('uses the strip boxes of the Supabase cutter', () => {
      expect(bandBoxes(1612)).toEqual(boxes);
   });
   it.each([1, 2] as const)('exact strips at scale %i, plainly enlarged, never by an AI', async (scale) => {
      const { images, cuts } = fakeImages();
      const out = await ask({ ...good, bands: 4, overlap: 0.12, scale }, images);
      expect(out.status).toBe(200);
      expect(out.headers.get('Content-Type')).toBe('application/json');
      expect(out.headers.get('Cache-Control')).toBe('no-store');
      expect(out.body).toEqual({
         strips: boxes.map((b) => ({ mime: 'image/jpeg', data: 'BwcH', top: b.top, height: b.height * scale, width: 720 * scale })),
         ms: expect.any(Number),
         quality: 92,
         note: null
      });
      expect(cuts.map((c) => c.transforms)).toEqual(
         boxes.map((b) => [
            { trim: { mode: 'area', left: 0, top: b.top, width: 720, height: b.height } },
            ...(scale === 2 ? [{ width: 1440, height: b.height * 2, fit: 'squeeze' }] : [])
         ])
      );
      // `upscale` is Cloudflare's AI enlarging: it can invent digits.
      expect(JSON.stringify(cuts.map((c) => c.transforms))).not.toContain('upscale');
      expect(cuts.every((c) => c.output?.format === 'image/jpeg' && c.output.quality === 92)).toBe(true);
      // Each strip got the whole picture, in a stream of its own.
      expect(cuts.map((c) => c.read)).toEqual(Array(4).fill(PICTURE));
      expect(new Set(cuts.map((c) => c.stream)).size).toBe(4);
   });
   it('follows the number of strips and the overlap it is asked for', async () => {
      const out = await ask({ ...good, bands: 2, overlap: 0 });
      expect(out.body.strips.map((s: { top: number; height: number }) => [s.top, s.height])).toEqual([
         [0, 806],
         [806, 806]
      ]);
   });
   it('lowers the quality only when the answer would be too big, and says so', async () => {
      // Base64 makes it a third bigger: four strips of 900,000 bytes are 4.8 MB, of 600,000 bytes 3.2 MB.
      const { images, cuts } = fakeImages(undefined, (quality) => (quality > 78 ? 900_000 : 600_000));
      const out = await ask(good, images);
      expect(out).toMatchObject({ status: 200, body: { quality: 78, note: expect.stringContaining('stepped down to 78') } });
      expect(JSON.stringify(out.body).length).toBeLessThan(MAX_RESPONSE_BYTES);
      expect([...new Set(cuts.map((c) => c.output?.quality))]).toEqual([92, 85, 78]);
      const never = await ask(good, fakeImages(undefined, () => 900_000).images);
      expect(never).toMatchObject({ status: 422, body: { error: expect.stringContaining('too big to send back') } });
   });
});

describe('the worker', () => {
   const env = {
      ASSETS: { fetch: async () => new Response('no', { status: 404 }) },
      IMAGES: fakeImages().images,
      IMAGE_STRIPS_SECRET: KEY
   };
   it('sends /api/image-strips to the cutter', async () => {
      const res = await worker.fetch(post(good), env);
      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Type')).toBe('application/json');
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect((await res.json()).strips).toHaveLength(4);
      expect((await worker.fetch(new Request('https://moodeng.app/api/image-strips'), env)).status).toBe(405);
   });
   it('knows no other /api/ address', async () => {
      for (const path of ['/api/', '/api/other', '/api/image-strips/more'])
         expect((await worker.fetch(new Request(`https://moodeng.app${path}`, { method: 'POST' }), env)).status).toBe(404);
   });
});
