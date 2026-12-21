import { assert, assertEquals, assertMatch, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { decode } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';

import { BAND_COUNT, bandBoxes, bandGuard, cutBands, sniffImage, upscale2x } from './imageBands.ts';

const FIXTURE = new URL('./fixtures/statement-photo/', import.meta.url);

Deno.test('bandBoxes: 4 equal strips from top to bottom, neighbours overlapping by ~12%', () => {
   const boxes = bandBoxes(1612);
   assertEquals(boxes.length, BAND_COUNT);
   assertEquals(boxes[0].top, 0);
   const last = boxes[boxes.length - 1];
   assertEquals(last.top + last.height, 1612);
   for (let i = 1; i < boxes.length; i++) {
      const overlap = boxes[i - 1].top + boxes[i - 1].height - boxes[i].top;
      assert(overlap > 0.1 * boxes[i].height && overlap < 0.14 * boxes[i].height, `overlap ${overlap}`);
      assertEquals(boxes[i].height, boxes[0].height);
   }
});

Deno.test('bandBoxes: every pixel row is in a strip; one strip = the whole picture; nothing for no height', () => {
   for (const h of [10, 999, 3224]) {
      const boxes = bandBoxes(h, 5, 0.2);
      for (let y = 0; y < h; y++)
         assert(
            boxes.some((b) => y >= b.top && y < b.top + b.height),
            `row ${y} of ${h}`
         );
   }
   assertEquals(bandBoxes(500, 1), [{ top: 0, height: 500 }]);
   assertEquals(bandBoxes(0), []);
});

Deno.test('sniffImage: by the first bytes, not the name', () => {
   assertEquals(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'jpeg');
   assertEquals(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
   assertEquals(sniffImage(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
   assertEquals(sniffImage(new Uint8Array([1, 2, 3])), null);
});

Deno.test('upscale2x: doubles both sides, keeps flat colour flat, keeps an edge in place', () => {
   const w = 3;
   const h = 2;
   const flat = new Uint8ClampedArray(w * h * 4).fill(200);
   const big = upscale2x(flat, w, h);
   assertEquals(big.length, w * 2 * h * 2 * 4);
   assert(big.every((v) => v === 200));
   // Left half black, right half white: the enlarged picture is black on the far left and white on the far right.
   const edge = new Uint8ClampedArray(4 * 1 * 4);
   for (let x = 0; x < 4; x++) for (let c = 0; c < 4; c++) edge[x * 4 + c] = x < 2 ? 0 : 255;
   const out = upscale2x(edge, 4, 1);
   assertEquals(out[0], 0);
   assertEquals(out[(8 - 1) * 4], 255);
});

Deno.test('cutBands: the Messenger-size fixture → 4 JPEG strips, 2× = twice the size, with the time it took', async () => {
   const bytes = await Deno.readFile(new URL('gcash-statement-shot1.jpg', FIXTURE));
   const one = await cutBands(bytes);
   assertEquals([one.width, one.height], [720, 1612]);
   assertEquals(one.bands.length, 4);
   assert(one.ms >= 0);
   const strip = await decode(one.bands[0].bytes);
   assertEquals([strip.width, strip.height], [720, one.bands[0].height]);
   const two = await cutBands(bytes, { scale: 2 });
   assertEquals(
      two.bands.map((b) => [b.width, b.height]),
      one.bands.map((b) => [b.width * 2, b.height * 2])
   );
   assertEquals(sniffImage(two.bands[3].bytes), 'jpeg');
});

Deno.test('cutBands: WebP is refused in plain words', async () => {
   await assertRejects(() => cutBands(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), Error, 'JPEG or PNG only');
});

Deno.test('bandGuard: Messenger screenshots pass; a full-size original is refused for 2× only; WebP refused', () => {
   const small = { width: 720, height: 1612 };
   const full = { width: 1440, height: 3224 };
   assertEquals(bandGuard([small, small], 2), null);
   assertEquals(bandGuard([full, full], 1), null);
   assertMatch(bandGuard([full], 2) ?? '', /1440 px wide/);
   assertMatch(bandGuard([small, small, small], 2) ?? '', /megapixels/);
   assertMatch(bandGuard([small, null], 1) ?? '', /WebP/);
});
