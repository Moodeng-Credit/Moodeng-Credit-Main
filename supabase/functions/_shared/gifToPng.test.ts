import { assertEquals } from 'jsr:@std/assert@1';

import { gifToPng, isGif } from './gifToPng.ts';

const hex = (h: string) => new Uint8Array(h.match(/../g)!.map((b) => parseInt(b, 16)));

// 5×3 synthetic GIF: pixel (x, y) = [red, green, blue, white, black][(x + y) % 5].
const GIF =
   '47494638376105000300a200000000000000ffff000000ff00ffffff00000000000000000021f90404000000002c0000000005000300000308281304db82019500003b';
const COLORS = [
   [255, 0, 0],
   [0, 255, 0],
   [0, 0, 255],
   [255, 255, 255],
   [0, 0, 0]
];

/** PNG (RGB, filter 0 rows as encodePngRgb writes them) → width, height, pixels. */
const readPng = async (png: Uint8Array) => {
   const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
   let p = 8;
   let w = 0;
   let h = 0;
   const idat: Uint8Array<ArrayBuffer>[] = [];
   while (p < png.length) {
      const n = view.getUint32(p);
      const type = new TextDecoder().decode(png.subarray(p + 4, p + 8));
      const data = png.subarray(p + 8, p + 8 + n);
      if (type === 'IHDR') {
         w = view.getUint32(p + 8);
         h = view.getUint32(p + 12);
      }
      if (type === 'IDAT') idat.push(new Uint8Array(data));
      p += 12 + n;
   }
   const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
   const px = (x: number, y: number) => Array.from(raw.subarray(y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 1 + x * 3 + 3));
   return { w, h, px };
};

Deno.test('gifToPng: first frame, exact colours', async () => {
   const png = await gifToPng(hex(GIF));
   if (!png) throw new Error('no png');
   const { w, h, px } = await readPng(png);
   assertEquals([w, h], [5, 3]);
   for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) assertEquals(px(x, y), COLORS[(x + y) % 5], `pixel ${x},${y}`);
});

Deno.test('gifToPng: not a GIF → null', async () => {
   assertEquals(isGif(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), false);
   assertEquals(await gifToPng(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
   assertEquals(await gifToPng(hex(GIF).subarray(0, 20)), null); // cut short
});
