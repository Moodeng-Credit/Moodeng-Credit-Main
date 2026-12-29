// @vitest-environment node
// The Vercel picture cutter (api/image-strips.ts) with real sharp, on the made-up statement screenshots.
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { bandBoxes as apiBoxes } from '../../api/_bandBoxes';
import { checkStripsKey, cutStrips, handleStrips } from '../../api/image-strips';

const FIXTURE = 'supabase/functions/_shared/fixtures/statement-photo/';
const shot = (n: 1 | 2) => readFileSync(`${FIXTURE}gcash-statement-shot${n}.jpg`);

describe('Vercel image strips', () => {
   it('cuts the same strips as the Supabase cutter (the two bandBoxes files are byte-identical)', () => {
      expect(readFileSync('api/_bandBoxes.ts', 'utf8')).toBe(readFileSync('supabase/functions/_shared/bandBoxes.ts', 'utf8'));
      expect(apiBoxes(1612).length).toBe(4);
   });

   it('cuts a 720×1612 screenshot into 4 overlapping strips, and 2× doubles them (ms reported)', async () => {
      const times: Record<string, number> = {};
      for (const scale of [1, 2] as const) {
         let ms = 0;
         for (const n of [1, 2] as const) {
            const out = await cutStrips(shot(n), { scale });
            ms += out.ms;
            expect(out.strips).toHaveLength(4);
            const boxes = apiBoxes(1612);
            expect(out.strips.map((s) => s.top)).toEqual(boxes.map((b) => b.top));
            for (let i = 1; i < 4; i++) {
               const overlap = boxes[i - 1].top + boxes[i - 1].height - boxes[i].top;
               expect(overlap / boxes[i].height).toBeGreaterThan(0.1);
               expect(overlap / boxes[i].height).toBeLessThan(0.14);
            }
            const meta = await sharp(Buffer.from(out.strips[0].data, 'base64')).metadata();
            expect([meta.width, meta.height]).toEqual([720 * scale, boxes[0].height * scale]);
            expect(out.strips[0].width).toBe(720 * scale);
         }
         times[`scale ${scale}`] = ms;
      }
      console.log(`sharp, two fixture screenshots: ${JSON.stringify(times)} ms`);
   }, 60_000);

   it('is closed by default: no secret set → 503; missing or wrong key → 401', async () => {
      expect(checkStripsKey('x', undefined)).toEqual({ status: 503, error: 'not set up' });
      expect(checkStripsKey(undefined, 'made-up-secret')).toEqual({ status: 401, error: 'unauthorized' });
      expect(checkStripsKey('wrong', 'made-up-secret')).toEqual({ status: 401, error: 'unauthorized' });
      expect(checkStripsKey('made-up-secret', 'made-up-secret')).toBeNull();
      const body = { mime: 'image/jpeg', image: shot(1).toString('base64') };
      expect((await handleStrips({ method: 'POST', key: 'made-up-secret', size: 10, body }, undefined)).status).toBe(503);
      expect((await handleStrips({ method: 'POST', size: 10, body }, 'made-up-secret')).status).toBe(401);
      expect((await handleStrips({ method: 'GET', key: 'made-up-secret', size: 0, body: null }, 'made-up-secret')).status).toBe(405);
   });

   it('answers a good request and refuses bad ones', async () => {
      const ok = await handleStrips(
         {
            method: 'POST',
            key: 'made-up-secret',
            size: 200_000,
            body: { mime: 'image/jpeg', image: shot(2).toString('base64'), bands: 4, overlap: 0.12, scale: 2 }
         },
         'made-up-secret'
      );
      expect(ok.status).toBe(200);
      expect((ok.body.strips as unknown[]).length).toBe(4);
      expect(ok.body.quality).toBe(92);
      expect(ok.body.note).toBeNull();
      const bad = (body: unknown, size = 10) => handleStrips({ method: 'POST', key: 'made-up-secret', size, body }, 'made-up-secret');
      expect((await bad({ mime: 'application/pdf', image: 'x' })).status).toBe(400);
      expect((await bad({ mime: 'image/jpeg', image: 'x', scale: 3 })).status).toBe(400);
      expect((await bad({ mime: 'image/jpeg', image: 'x' }, 5 * 1024 * 1024)).status).toBe(413);
      expect((await bad({ mime: 'image/jpeg', image: Buffer.from('not a picture').toString('base64') })).status).toBe(422);
   }, 60_000);

   it('goes by what the picture really is, not the type the caller claims', async () => {
      const send = (mime: string, image: Buffer) =>
         handleStrips(
            { method: 'POST', key: 'made-up-secret', size: image.length, body: { mime, image: image.toString('base64') } },
            'made-up-secret'
         );
      const plain = () => sharp({ create: { width: 60, height: 120, channels: 3, background: '#ffcc00' } });
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="120"><rect width="60" height="120"/></svg>');
      for (const other of [svg, await plain().gif().toBuffer(), await plain().tiff().toBuffer()]) {
         const out = await send('image/png', other);
         expect(out.status).toBe(422);
         expect(out.body.error).toBe('only JPEG, PNG or WebP pictures');
      }
      expect((await send('image/png', await plain().png().toBuffer())).status).toBe(200);
      expect((await send('image/webp', await plain().webp().toBuffer())).status).toBe(200);
      // A real JPEG with the wrong label still works.
      expect((await send('image/png', shot(1))).status).toBe(200);
   }, 60_000);
});
