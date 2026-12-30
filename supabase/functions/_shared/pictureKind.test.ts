import { assert, assertAlmostEquals, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { hasCameraData, isDrawn, pictureLook, pngHead, pngMiddleGrey, PNG_DENSE_BYTES_PER_PIXEL, smoothness } from './pictureKind.ts';

// ---- Pictures made in code. Every "random" number comes from a seed, so a test never changes by itself. ----

const seeded = (seed: number) => {
   let s = seed >>> 0;
   return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
   };
};
/** A whole number from -n to n. */
const wobble = (random: () => number, n: number) => Math.floor(random() * (2 * n + 1)) - n;

const concat = (parts: Uint8Array[]) => {
   const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
   let o = 0;
   for (const p of parts) {
      out.set(p, o);
      o += p.length;
   }
   return out;
};
const u32 = (n: number) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
const text = (s: string) => new TextEncoder().encode(s);
const crc32 = (b: Uint8Array) => {
   let c = 0xffffffff;
   for (const v of b) {
      c ^= v;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
   }
   return ~c >>> 0;
};
const chunk = (type: string, data: Uint8Array) => {
   const body = concat([text(type), data]);
   return concat([u32(data.length), body, u32(crc32(body))]);
};
const deflate = async (raw: Uint8Array) =>
   new Uint8Array(await new Response(new Blob([new Uint8Array(raw)]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

type PngOptions = {
   colourType: number;
   bitDepth?: number;
   filter?: (y: number) => number;
   idats?: number;
   palette?: Uint8Array;
   interlace?: number;
};

/** A PNG from the raw bytes of its rows. */
const writePng = async (width: number, height: number, pixels: Uint8Array, o: PngOptions) => {
   const bitDepth = o.bitDepth ?? 8;
   const bpp = Math.max(1, (CHANNELS[o.colourType] * bitDepth) / 8);
   const row = Math.ceil((width * CHANNELS[o.colourType] * bitDepth) / 8);
   assertEquals(pixels.length, row * height, 'the fixture itself');
   const raw = new Uint8Array(height * (row + 1));
   for (let y = 0; y < height; y++) {
      const filter = o.filter?.(y) ?? 0;
      raw[y * (row + 1)] = filter;
      for (let x = 0; x < row; x++) {
         const at = y * row + x;
         const a = x >= bpp ? pixels[at - bpp] : 0;
         const b = y ? pixels[at - row] : 0;
         const c = x >= bpp && y ? pixels[at - row - bpp] : 0;
         const p = a + b - c;
         const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
         const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
         raw[y * (row + 1) + 1 + x] = pixels[at] - [0, a, b, Math.floor((a + b) / 2), paeth][filter];
      }
   }
   const data = await deflate(raw);
   const n = o.idats ?? 1;
   const step = Math.ceil(data.length / n);
   return concat([
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', concat([u32(width), u32(height), new Uint8Array([bitDepth, o.colourType, 0, 0, o.interlace ?? 0])])),
      ...(o.palette ? [chunk('PLTE', o.palette)] : []),
      ...Array.from({ length: n }, (_, i) => chunk('IDAT', data.subarray(i * step, (i + 1) * step))),
      chunk('IEND', new Uint8Array(0))
   ]);
};

const greyOf = (r: number, g: number, b: number) => Math.floor((299 * r + 587 * g + 114 * b + 500) / 1000);
const noiseBytes = (n: number, seed: number) => {
   const random = seeded(seed);
   return Uint8Array.from({ length: n }, () => Math.floor(random() * 256));
};
const fill = (n: number, f: (i: number) => number) => Uint8Array.from({ length: n }, (_, i) => f(i));

// ---- smoothness ----

Deno.test('smoothness: a flat page, a page with a tiny wobble, strong noise', () => {
   assertEquals(smoothness(new Uint8Array(200 * 200).fill(255), 200, 200), { flat: 1, nearFlat: 1, blocks: 625 });

   const r1 = seeded(1);
   const drawn = smoothness(fill(200 * 200, () => 240 + wobble(r1, 1)), 200, 200)!;
   assert(drawn.flat < 0.001 && drawn.nearFlat > 0.99, JSON.stringify(drawn));
   assert(isDrawn(drawn));

   const r2 = seeded(2);
   const noisy = smoothness(fill(200 * 200, () => 128 + wobble(r2, 20)), 200, 200)!;
   assert(noisy.flat === 0 && noisy.nearFlat < 0.001, JSON.stringify(noisy));
   assert(!isDrawn(noisy));
});

Deno.test('smoothness: too small, and sides that are not a multiple of 8', () => {
   assertEquals(smoothness(new Uint8Array(160 * 152), 160, 152), null); // 380 blocks
   assertEquals(smoothness(new Uint8Array(160 * 160), 160, 160)?.blocks, 400);
   // The 7 pixels left over on the right and below are noise, and must not count.
   const random = seeded(3);
   const page = fill(167 * 167, (i) => (i % 167 < 160 && Math.floor(i / 167) < 160 ? 200 : Math.floor(random() * 256)));
   assertEquals(smoothness(page, 167, 167), { flat: 1, nearFlat: 1, blocks: 400 });
});

Deno.test('smoothness: just under and just over a variance of 1', () => {
   // k of the 64 pixels are 2 higher: the variance is 4·(k/64)·(1 − k/64), which is 1 at k = 32.
   const page = (k: number) => fill(160 * 160, (i) => ((Math.floor(i / 160) % 8) * 8 + (i % 8) < k ? 102 : 100));
   assertEquals(smoothness(page(31), 160, 160), { flat: 0, nearFlat: 1, blocks: 400 });
   assertEquals(smoothness(page(32), 160, 160), { flat: 0, nearFlat: 0, blocks: 400 }); // exactly 1 is not under 1
   // One more pixel at another height: just over.
   const over = page(32).map((v, i) => ((Math.floor(i / 160) % 8) * 8 + (i % 8) === 63 ? 99 : v));
   assertEquals(smoothness(over, 160, 160)?.nearFlat, 0);
});

// ---- PNG ----

Deno.test('pngHead reads a sound header only', async () => {
   const png = await writePng(5, 3, new Uint8Array(15), { colourType: 0 });
   assertEquals(pngHead(png), { width: 5, height: 3, bitDepth: 8, colourType: 0, interlaced: false });
   assertEquals(pngHead(png.subarray(0, 20)), null);
   assertEquals(pngHead(text('%PDF-1.4 and some more words to be long enough')), null);
   assertEquals(pngHead(png.map((v, i) => (i >= 16 && i < 20 ? 0 : v))), null); // no width
   assertEquals(pngHead(png.map((v, i) => (i === 25 ? 5 : v))), null); // a colour type that does not exist
});

Deno.test('every colour type comes back as the pixels written', async () => {
   const [w, h] = [37, 23]; // odd sizes
   const n = w * h;
   for (const [colourType, bitDepth] of [[0, 8], [2, 8], [4, 8], [6, 8], [0, 16], [2, 16], [4, 16], [6, 16]]) {
      const channels = CHANNELS[colourType];
      const sample = bitDepth / 8;
      const px = noiseBytes(n * channels * sample, colourType * 100 + bitDepth);
      const at = (i: number, c: number) => px[(i * channels + c) * sample]; // 16 bits: the high byte
      const grey = fill(n, (i) => (channels >= 3 ? greyOf(at(i, 0), at(i, 1), at(i, 2)) : at(i, 0)));
      const png = await writePng(w, h, px, { colourType, bitDepth, filter: (y) => y % 5 });
      assertEquals(await pngMiddleGrey(png), { grey, width: w, height: h }, `colour type ${colourType}, ${bitDepth} bits`);
   }
});

Deno.test('a palette picture comes back as grey', async () => {
   const palette = noiseBytes(256 * 3, 7);
   const px = noiseBytes(40 * 30, 8);
   const grey = px.map((v) => greyOf(palette[v * 3], palette[v * 3 + 1], palette[v * 3 + 2]));
   const png = await writePng(40, 30, px, { colourType: 3, palette });
   assertEquals(await pngMiddleGrey(png), { grey, width: 40, height: 30 });
});

Deno.test('each row filter, and pixel data in 3 chunks', async () => {
   const [w, h] = [51, 34];
   const px = noiseBytes(w * h * 3, 9);
   const grey = fill(w * h, (i) => greyOf(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]));
   for (let filter = 0; filter < 5; filter++) {
      const png = await writePng(w, h, px, { colourType: 2, filter: () => filter, idats: 3 });
      assertEquals((await pngMiddleGrey(png))?.grey, grey, `filter ${filter}`);
   }
   const wrong = await writePng(w, h, px, { colourType: 2, filter: (y) => (y === 4 ? 5 : 0) });
   assertEquals(await pngMiddleGrey(wrong), null);
});

Deno.test('only the middle 1600 × 1600 of a big picture', async () => {
   const [w, h] = [1703, 1651]; // cut 51 from the left, 25 from the top
   const value = (x: number, y: number) => (x * 7 + y * 13 + (x >> 8) * 31 + (y >> 8) * 57) & 255;
   const png = await writePng(w, h, fill(w * h, (i) => value(i % w, Math.floor(i / w))), { colourType: 0, filter: (y) => y % 5 });
   const middle = (await pngMiddleGrey(png))!;
   assertEquals([middle.width, middle.height], [1600, 1600]);
   assert(middle.grey.every((v, i) => v === value((i % 1600) + 51, Math.floor(i / 1600) + 25)));
});

Deno.test('a long picture is not read to its end', async () => {
   const [w, h] = [40, 6000]; // the middle ends at row 3800
   const px = noiseBytes(w * h, 10);
   const png = await writePng(w, h, px, { colourType: 0 });
   const cut = png.subarray(0, Math.floor(png.length * 0.8));
   assertEquals((await pngMiddleGrey(cut))?.grey, px.slice(w * 2200, w * 3800));
});

Deno.test('pictures we do not read are null, never an error', async () => {
   const px = noiseBytes(64 * 64, 11);
   const good = await writePng(64, 64, px, { colourType: 0 });
   assertEquals(await pngMiddleGrey(await writePng(64, 64, px, { colourType: 0, interlace: 1 })), null);
   assertEquals(await pngMiddleGrey(await writePng(64, 64, px.subarray(0, 32 * 64), { colourType: 0, bitDepth: 4 })), null);
   assertEquals(await pngMiddleGrey(await writePng(64, 64, px, { colourType: 3 })), null); // no palette
   assertEquals(await pngMiddleGrey(good.subarray(0, Math.floor(good.length / 2))), null);
   assertEquals(await pngMiddleGrey(good.subarray(0, 33)), null); // nothing after the header
   assertEquals(await pngMiddleGrey(text('not a picture at all, just a few words')), null);
   assertEquals(await pngMiddleGrey(new Uint8Array(0)), null);
   assertEquals(await pngMiddleGrey(concat([good.subarray(0, 33), noiseBytes(500, 12)])), null);
   assertEquals(await pngMiddleGrey(concat([good.subarray(0, 33), chunk('IDAT', noiseBytes(500, 13))])), null);
   // Says 5000 × 5000: too big, whatever is in it.
   assertEquals(await pngMiddleGrey(concat([good.subarray(0, 16), u32(5000), u32(5000), good.subarray(24)])), null);
});

// ---- the answer ----

Deno.test('a drawn page: tiny wobble everywhere', async () => {
   const random = seeded(20);
   const png = await writePng(320, 320, fill(320 * 320 * 3, () => 245 + wobble(random, 1)), { colourType: 2 });
   const look = await pictureLook(png);
   assert(look.bytesPerPixel! >= PNG_DENSE_BYTES_PER_PIXEL, `the fixture itself: ${look.bytesPerPixel}`);
   assertAlmostEquals(look.bytesPerPixel!, png.length / (320 * 320));
   assertEquals(look.kind, 'drawn');
});

Deno.test('a noisy photo is plain', async () => {
   const random = seeded(21);
   const look = await pictureLook(await writePng(320, 320, fill(320 * 320 * 3, () => 128 + wobble(random, 25)), { colourType: 2 }));
   assertEquals(look.kind, 'plain');
   assert(look.smooth !== null, 'it was looked at');
});

Deno.test('a flat screenshot is plain without being opened', async () => {
   const px = fill(320 * 320 * 3, (i) => (Math.floor(i / 960) % 40 < 4 ? 30 : 255));
   const look = await pictureLook(await writePng(320, 320, px, { colourType: 2 }));
   assert(look.bytesPerPixel! < PNG_DENSE_BYTES_PER_PIXEL);
   assertEquals([look.kind, look.smooth], ['plain', null]);
});

Deno.test('half exactly flat, half tiny wobble is plain', async () => {
   const random = seeded(22);
   // The see-through channel is noise, which we do not look at: it only makes the file big enough to be opened.
   const px = fill(320 * 320 * 4, (i) => (i % 4 === 3 ? Math.floor(random() * 256) : i < 320 * 160 * 4 ? 245 : 245 + wobble(random, 1)));
   const look = await pictureLook(await writePng(320, 320, px, { colourType: 6 }));
   assert(look.bytesPerPixel! >= PNG_DENSE_BYTES_PER_PIXEL);
   assertEquals(look.kind, 'plain');
   assertAlmostEquals(look.smooth!.flat, 0.5, 0.01);
   assert(look.smooth!.nearFlat > 0.95);
});

Deno.test('what we cannot read is unread', async () => {
   const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]);
   assertEquals(await pictureLook(jpeg), { kind: 'unread', bytesPerPixel: null, smooth: null });
   const tiny = await pictureLook(await writePng(64, 64, noiseBytes(64 * 64, 23), { colourType: 0 }));
   assertEquals([tiny.kind, tiny.smooth], ['unread', null]); // too small to tell
   const woven = await pictureLook(await writePng(320, 320, noiseBytes(320 * 320, 24), { colourType: 0, interlace: 1 }));
   assertEquals(woven.kind, 'unread');
});

// ---- camera data ----

type Tag = { tag: number; value: string | [number, number] };

/** A JPEG (header only) with the given EXIF tags in the main list and in the photo list. */
const exifJpeg = (little: boolean, main: Tag[], photo: Tag[] = []) => {
   const t = new Uint8Array(600);
   const view = new DataView(t.buffer);
   t.set(text(little ? 'II' : 'MM'));
   view.setUint16(2, 42, little);
   view.setUint32(4, 8, little);
   let free = 300; // longer values go from here on
   const write = (start: number, tags: Tag[], pointer?: number) => {
      view.setUint16(start, tags.length + (pointer ? 1 : 0), little);
      let p = start + 2;
      for (const { tag, value } of tags) {
         view.setUint16(p, tag, little);
         if (typeof value === 'string') {
            const bytes = text(value + '\0');
            view.setUint16(p + 2, 2, little);
            view.setUint32(p + 4, bytes.length, little);
            if (bytes.length > 4) view.setUint32(p + 8, free, little);
            t.set(bytes, bytes.length > 4 ? free : p + 8);
            free += bytes.length > 4 ? bytes.length : 0;
         } else {
            view.setUint16(p + 2, 5, little);
            view.setUint32(p + 4, 1, little);
            view.setUint32(p + 8, free, little);
            view.setUint32(free, value[0], little);
            view.setUint32(free + 4, value[1], little);
            free += 8;
         }
         p += 12;
      }
      if (pointer) {
         view.setUint16(p, 0x8769, little);
         view.setUint16(p + 2, 4, little);
         view.setUint32(p + 4, 1, little);
         view.setUint32(p + 8, pointer, little);
      }
   };
   write(8, main, photo.length ? 150 : undefined);
   if (photo.length) write(150, photo);
   const segment = (marker: number, body: Uint8Array) =>
      concat([new Uint8Array([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
   return concat([
      new Uint8Array([0xff, 0xd8]),
      segment(0xe0, text('JFIF\0')),
      segment(0xe1, text('http://ns.adobe.com/xap/1.0/\0')), // another APP1 first, as many phones write it
      segment(0xe1, concat([text('Exif\0\0'), t])),
      new Uint8Array([0xff, 0xd9])
   ]);
};

const MAKE = 0x010f;
const SOFTWARE = 0x0131;
const EXPOSURE = 0x829a;
const F_NUMBER = 0x829d;

Deno.test('camera data in both byte orders', () => {
   for (const little of [true, false]) {
      assert(hasCameraData(exifJpeg(little, [{ tag: MAKE, value: 'Some Phone Maker' }])));
      assert(hasCameraData(exifJpeg(little, [{ tag: MAKE, value: 'LG' }]))); // short: sits in the entry itself
      assert(hasCameraData(exifJpeg(little, [], [{ tag: EXPOSURE, value: [1, 50] }])));
      assert(hasCameraData(exifJpeg(little, [], [{ tag: F_NUMBER, value: [18, 10] }])));
      assert(hasCameraData(exifJpeg(little, [{ tag: SOFTWARE, value: 'MediaTek Camera Application' }])));
      assert(!hasCameraData(exifJpeg(little, [{ tag: SOFTWARE, value: 'Picasa' }])));
      assert(!hasCameraData(exifJpeg(little, [{ tag: MAKE, value: '\0\0\0\0\0\0\0' }])));
      assert(!hasCameraData(exifJpeg(little, [{ tag: MAKE, value: '  ' }])));
   }
});

Deno.test('no camera data, or broken data, is false', async () => {
   assert(!hasCameraData(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xd9])));
   assert(!hasCameraData(new Uint8Array(0)));
   assert(!hasCameraData(await writePng(8, 8, new Uint8Array(64), { colourType: 0 })));
   const good = exifJpeg(true, [{ tag: MAKE, value: 'Some Phone Maker' }], [{ tag: EXPOSURE, value: [1, 50] }]);
   assert(hasCameraData(good));
   for (let n = 0; n < good.length - 2; n++) assert(!hasCameraData(good.subarray(0, n)), `cut off at ${n}`);
   // Any one byte wrong: whatever the answer, never an error.
   for (let i = 0; i < good.length; i++) for (const v of [0, 0x7f, 0xff]) hasCameraData(good.map((old, k) => (k === i ? v : old)));
});
