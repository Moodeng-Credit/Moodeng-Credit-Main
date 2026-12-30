import { assert, assertAlmostEquals, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { hasCameraData, isDrawn, jpegHead, jpegMiddleSmooth, pictureLook, pngHead, pngMiddleGrey, PNG_DENSE_BYTES_PER_PIXEL, type Smooth, smoothness } from './pictureKind.ts';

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

// ---- JPEG ----

/** The 64 numbers of a block as they stand in the file: the DC, then [place 1–63, number] for the others. */
const block = (dc: number, ...ac: Array<[number, number]>) => {
   const out = new Array<number>(64).fill(0);
   out[0] = dc;
   for (const [k, v] of ac) out[k] = v;
   return out;
};

// The Huffman tables of the JPEG standard (Annex K.3): how many codes of 1–16 bits, then their values.
const DC_LUMA = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, ...Array.from({ length: 12 }, (_, i) => i)];
const DC_CHROMA = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, ...Array.from({ length: 12 }, (_, i) => i)];
const hex = (s: string) => s.match(/../g)!.map((v) => parseInt(v, 16));
const AC_LUMA = [
   ...[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
   ...hex('01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a'),
   ...hex('434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aa'),
   ...hex('b2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa')
];
/** Value → [code, bits]. */
const codesOf = (table: number[]) => {
   const out = new Map<number, [number, number]>();
   let code = 0;
   let k = 16;
   for (let bits = 1; bits <= 16; bits++, code <<= 1) for (let j = 0; j < table[bits - 1]; j++) out.set(table[k++], [code++, bits]);
   return out;
};

const ONES = new Array<number>(64).fill(1);
// The luma table of the standard (Annex K.1), row by row: only its sum counts here.
// deno-fmt-ignore
const STANDARD = [
   16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
   18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99
];
/** The luma table a normal program writes for this quality (50 and up). */
const stepsFor = (quality: number) => STANDARD.map((v) => Math.max(1, Math.floor((v * (200 - 2 * quality) + 50) / 100)));

type JpegOptions = {
   sampling?: '444' | '420' | 'grey';
   steps?: number[];
   wideSteps?: boolean;
   restart?: number;
   sof?: number;
   precision?: number;
   /** Colour in a scan of its own, before the luma. */
   apart?: boolean;
   /** Segments to put in front, such as camera data. */
   extra?: Uint8Array;
};

/** A JPEG from the numbers of its luma blocks. The colour blocks are all grey. */
const writeJpeg = (width: number, height: number, luma: (col: number, row: number) => number[], o: JpegOptions = {}) => {
   const grey = o.sampling === 'grey';
   const side = o.sampling === '420' ? 2 : 1;
   const steps = o.steps ?? ONES;
   const segment = (marker: number, body: number[]) => new Uint8Array([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]);
   const dc = [codesOf(DC_LUMA), codesOf(DC_CHROMA)];
   const ac = codesOf(AC_LUMA);

   const scan = (parts: number[]) => {
      const out: number[] = [];
      let bits = 0;
      let have = 0;
      const put = (value: number, n: number) => {
         for (let i = n - 1; i >= 0; i--) {
            bits = (bits << 1) | ((value >> i) & 1);
            if (++have < 8) continue;
            out.push(bits);
            if (bits === 0xff) out.push(0);
            bits = have = 0;
         }
      };
      const number = (v: number, size: number) => put(v < 0 ? v + (1 << size) - 1 : v, size);
      const sizeOf = (v: number) => (v ? Math.floor(Math.log2(Math.abs(v))) + 1 : 0);
      const last = [0, 0, 0];
      const write = (part: number, b: number[]) => {
         const diff = b[0] - last[part];
         last[part] = b[0];
         put(...dc[part ? 1 : 0].get(sizeOf(diff))!);
         number(diff, sizeOf(diff));
         let zeros = 0;
         for (let k = 1; k < 64; k++) {
            if (!b[k]) {
               zeros++;
               continue;
            }
            for (; zeros > 15; zeros -= 16) put(...ac.get(0xf0)!);
            put(...ac.get(zeros * 16 + sizeOf(b[k]))!);
            number(b[k], sizeOf(b[k]));
            zeros = 0;
         }
         if (zeros) put(...ac.get(0)!);
      };
      const tile = parts.length > 1 ? side : 1;
      const pixels = 8 * (parts.length === 1 && parts[0] > 0 ? side : tile);
      const across = Math.ceil(width / pixels);
      const count = across * Math.ceil(height / pixels);
      for (let t = 0; t < count; t++) {
         if (o.restart && t && t % o.restart === 0) {
            while (have) put(1, 1);
            out.push(0xff, 0xd0 + ((t / o.restart - 1) & 7));
            last.fill(0);
         }
         for (const part of parts) {
            if (part) write(part, block(0));
            else for (let y = 0; y < tile; y++) for (let x = 0; x < tile; x++) write(0, luma((t % across) * tile + x, Math.floor(t / across) * tile + y));
         }
      }
      while (have) put(1, 1);
      return concat([segment(0xda, [parts.length, ...parts.flatMap((p) => [p + 1, p ? 0x10 : 0]), 0, 63, 0]), Uint8Array.from(out)]);
   };

   const parts = grey ? [0] : [0, 1, 2];
   return concat([
      new Uint8Array([0xff, 0xd8]),
      ...(o.extra ? [o.extra] : []),
      segment(0xdb, o.wideSteps ? [0x10, ...steps.flatMap((v) => [v >> 8, v & 255])] : [0, ...steps]),
      segment(0xdb, [1, ...ONES]),
      segment(o.sof ?? 0xc0, [
         ...[o.precision ?? 8, height >> 8, height & 255, width >> 8, width & 255, parts.length],
         ...parts.flatMap((p) => [p + 1, p ? 0x11 : side * 17, p ? 1 : 0])
      ]),
      segment(0xc4, [0x00, ...DC_LUMA, 0x10, ...AC_LUMA]),
      segment(0xc4, [0x01, ...DC_CHROMA]),
      ...(o.restart ? [segment(0xdd, [o.restart >> 8, o.restart & 255])] : []),
      ...(o.apart ? [scan([1]), scan([2]), scan([0])] : [scan(parts)]),
      new Uint8Array([0xff, 0xd9])
   ]);
};

const whole = (b: Uint8Array) => jpegMiddleSmooth(b, { whole: true })?.smooth;
/** The DC number (with steps of 1) of a block of this grey. */
const dcOf = (grey: number) => (grey - 128) * 8;
const even = (...ac: Array<[number, number]>) => () => block(dcOf(240), ...ac);

Deno.test('jpegHead: size, parts, kind and quality', () => {
   const page = even([1, 1]);
   assertEquals(jpegHead(writeJpeg(170, 165, page)), { width: 170, height: 165, sequential: true, components: 3, quality: 100 });
   assertEquals(jpegHead(writeJpeg(170, 165, page, { sampling: 'grey', sof: 0xc1 }))?.components, 1);
   assertEquals(jpegHead(writeJpeg(170, 165, page, { sof: 0xc1 }))?.sequential, true);
   assertEquals(jpegHead(writeJpeg(170, 165, page, { sof: 0xc2 }))?.sequential, false);
   assertEquals(jpegHead(writeJpeg(170, 165, page, { sof: 0xc9 }))?.sequential, false);
   assertEquals(jpegHead(writeJpeg(170, 165, page, { steps: STANDARD }))?.quality, 50);
   for (const quality of [60, 80, 90, 91, 92, 93, 95]) {
      for (const wideSteps of [false, true]) {
         assertAlmostEquals(jpegHead(writeJpeg(170, 165, page, { steps: stepsFor(quality), wideSteps }))!.quality, quality, 1, `quality ${quality}`);
      }
   }
   assertEquals(jpegHead(writeJpeg(170, 165, page, { steps: STANDARD.map((v) => v * 20), wideSteps: true }))?.quality, 3);
});

Deno.test('jpegHead: not a JPEG, or no sound header, is null', async () => {
   assertEquals(jpegHead(new Uint8Array(0)), null);
   assertEquals(jpegHead(text('%PDF-1.4 and some more words')), null);
   assertEquals(jpegHead(await writePng(8, 8, new Uint8Array(64), { colourType: 0 })), null);
   assertEquals(jpegHead(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xd9])), null);
   const good = writeJpeg(170, 165, even());
   assertEquals(jpegHead(good.subarray(0, 100)), null); // cut off before the size
   assertEquals(jpegHead(concat([good.subarray(0, 2), good.subarray(2 + 2 * 69)])), null); // no steps
});

Deno.test('jpegMiddleSmooth: the rule for one block', () => {
   const shares = (steps: number, ...ac: Array<[number, number]>) => {
      const s = whole(writeJpeg(160, 160, even(...ac), { steps: ONES.map(() => steps) }))!;
      assertEquals(s.blocks, 400);
      return [s.flat, s.nearFlat];
   };
   assertEquals(shares(1), [1, 1]);
   assertEquals(shares(1, [1, 1]), [0, 1]);
   assertEquals(shares(1, [63, -1]), [0, 1]); // the last place, after three runs of 16 zeros
   assertEquals(shares(4, [5, 3]), [0, 0]); // 144
   assertEquals(shares(1, [1, 7], [2, -3], [20, 2], [40, -1]), [0, 1]); // 63
   assertEquals(shares(1, [17, -8]), [0, 0]); // 64 is not under 64
   assertEquals(shares(1, [1, 7], [2, 3], [20, 2], [40, 1], [41, 1]), [0, 0]); // 64 too
   assertEquals(shares(1, [3, 1000], [62, -1023]), [0, 0]); // the longest numbers
});

/** Flat, nearly flat and rough blocks by place, with other greys and all kinds of numbers. */
const mixed = (seed: number) => {
   const made = new Map<string, number[]>();
   const random = seeded(seed);
   return (col: number, row: number) => {
      const key = `${col},${row}`;
      const kind = (col * 7 + row * 3) % 10;
      const b =
         made.get(key) ??
         (kind < 2
            ? block(wobble(random, 1000))
            : kind < 7
            ? block(wobble(random, 1000), [1 + Math.floor(random() * 63), 1 + Math.floor(random() * 7)])
            : block(wobble(random, 1000), ...Array.from({ length: 63 }, (_, i): [number, number] => [i + 1, wobble(random, 1 << Math.floor(random() * 10))]), [9, 8]));
      made.set(key, b);
      return b;
   };
};
const sharesOf = (luma: (col: number, row: number) => number[], [left, right]: number[], [top, bottom]: number[]) => {
   let flat = 0;
   let near = 0;
   const blocks = (right - left) * (bottom - top);
   for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
         const squares = luma(col, row).reduce((n, v, k) => (k ? n + v * v : 0), 0);
         if (!squares) flat++;
         if (squares < 64) near++;
      }
   }
   return { flat: flat / blocks, nearFlat: near / blocks, blocks };
};

Deno.test('jpegMiddleSmooth: the same numbers for every way to store the page', () => {
   const luma = mixed(30);
   const [w, h] = [213, 187]; // 26 × 23 whole blocks, and a rest
   const expected = sharesOf(luma, [0, 26], [0, 23]);
   assert(expected.flat > 0.15 && expected.nearFlat > 0.6 && expected.nearFlat < 0.8, 'the fixture itself');
   const plain = whole(writeJpeg(w, h, luma))!;
   assertEquals({ flat: plain.flat, nearFlat: plain.nearFlat, blocks: plain.blocks }, expected);
   for (const sampling of ['444', '420', 'grey'] as const) {
      for (const restart of [0, 1, 3, 1000]) {
         for (const apart of sampling === 'grey' ? [false] : [false, true]) {
            assertEquals(whole(writeJpeg(w, h, luma, { sampling, restart, apart })), plain, `${sampling}, restart ${restart}, apart ${apart}`);
         }
      }
   }
});

Deno.test('jpegMiddleSmooth: only the middle of a big picture, and nothing under it is read', () => {
   const [w, h] = [1703, 1851]; // cut 51 from the left and 125 from the top: columns 7–205, rows 16–214
   const inside = (col: number, row: number) => col >= 7 && col < 206 && row >= 16 && row < 215;
   for (const sampling of ['444', '420', 'grey'] as const) {
      const b = writeJpeg(w, h, (col, row) => (inside(col, row) ? block(dcOf(240), [2, 1]) : block(dcOf(100))), { sampling });
      const expected = { flat: 0, nearFlat: 1, blocks: 199 * 199, light: 0 };
      assertEquals(whole(b), expected, sampling);
      const turned = whole(writeJpeg(w, h, (col, row) => (inside(col, row) ? block(0) : block(0, [2, 9])), { sampling }));
      assertEquals([turned?.flat, turned?.nearFlat], [1, 1], sampling);
      assertEquals(whole(b.subarray(0, b.length - 200)), expected, `${sampling}, the end is missing`);
   }
});

Deno.test('jpegMiddleSmooth: how even the light is', () => {
   const light = (grey: (col: number, row: number) => number) => whole(writeJpeg(320, 320, (col, row) => block(dcOf(grey(col, row)), [1, 1])))!.light;
   assertEquals(light(() => 240), 0);
   assertEquals(light((col) => (col < 20 ? 250 : 200)), 50);
   assertEquals(light((_, row) => (row < 20 ? 180 : 210)), 30);
   assertEquals(light((col, row) => (col >= 20 && row >= 20 ? 215 : 250)), 35);
   assertEquals(light((col, row) => ((col + row) % 2 ? 20 : 250)), 0); // dark print does not count: the paper is the same
   assertEquals(light((col) => (col < 20 ? 300 : 255)), 0); // over white is white
});

Deno.test('jpegMiddleSmooth: stops as soon as it cannot be drawn', () => {
   const b = writeJpeg(320, 320, (col, row) => ((col + row) % 10 ? block(dcOf(240), [1, 1]) : block(dcOf(240))));
   assertEquals(jpegMiddleSmooth(b), { smooth: null, stopped: true });
   assertEquals(jpegMiddleSmooth(b, { whole: true }), { smooth: { flat: 0.1, nearFlat: 1, blocks: 1600, light: 0 }, stopped: false });
   assertEquals(jpegMiddleSmooth(b.subarray(0, Math.floor(b.length / 2))), { smooth: null, stopped: true }); // the rest was not needed
   // 32 of 1,600 is the limit itself: read to the end. One more: stopped.
   const some = (n: number) => jpegMiddleSmooth(writeJpeg(320, 320, (col, row) => (row * 40 + col < n ? block(0) : block(0, [1, 1]))));
   assertEquals(some(32)?.smooth?.flat, 0.02);
   assertEquals(some(33)?.stopped, true);
});

Deno.test('jpegMiddleSmooth: what it does not read is null, never an error', () => {
   const luma = mixed(31);
   const good = writeJpeg(168, 168, luma, { restart: 7 });
   assert(whole(good));
   assertEquals(whole(writeJpeg(168, 168, luma, { sof: 0xc2 })), undefined);
   assertEquals(whole(writeJpeg(168, 168, luma, { precision: 12, sof: 0xc1 })), undefined);
   assertEquals(whole(writeJpeg(160, 152, luma)), undefined); // 380 blocks
   for (let n = 0; n < good.length - 2; n += n < good.length - 40 ? 37 : 1) assertEquals(jpegMiddleSmooth(good.subarray(0, n), { whole: true }), null, `cut off at ${n}`);
   const gone = writeJpeg(168, 168, luma);
   for (const cut of [0.3, 0.6, 0.9]) {
      const n = Math.floor(gone.length * cut);
      assertEquals(jpegMiddleSmooth(concat([gone.subarray(0, n), new Uint8Array([0xff, 0xd9])]), { whole: true }), null, `ends at ${cut}`);
   }
   assertEquals(jpegMiddleSmooth(noiseBytes(5000, 32)), null);
   assertEquals(jpegMiddleSmooth(new Uint8Array(0)), null);
   // Any one byte wrong, in the header or the data: whatever the answer, never an error.
   const small = writeJpeg(160, 160, even([1, 1]), { sampling: '420', restart: 9 });
   for (let i = 0; i < small.length; i++) {
      for (const v of [0, 0x7f, 0xff]) {
         const b = small.slice();
         b[i] = v;
         jpegHead(b);
         jpegMiddleSmooth(b);
      }
   }
});

Deno.test('pictureLook: JPEG', async () => {
   const drawn = even([1, 1], [4, -2]);
   const page = writeJpeg(320, 320, drawn, { sampling: '420' });
   const look = await pictureLook(page);
   assertEquals(look, { kind: 'drawn', bytesPerPixel: page.length / (320 * 320), smooth: { flat: 0, nearFlat: 1, blocks: 1600, light: 0 } as Smooth });

   // The same page out of a camera: not opened.
   const file = exifJpeg(true, [{ tag: MAKE, value: 'Some Phone Maker' }]);
   const camera = await pictureLook(writeJpeg(320, 320, drawn, { extra: file.subarray(2, file.length - 2) }));
   assertEquals([camera.kind, camera.smooth], ['plain', null]);
   assert(camera.bytesPerPixel! > 0);

   const light = (right: number) => pictureLook(writeJpeg(320, 320, (col) => block(dcOf(col < 20 ? 250 : right), [1, 1])));
   assertEquals((await light(200)).kind, 'plain');
   assert((await light(200)).smooth !== null, 'it was looked at');
   assertEquals((await light(247)).kind, 'drawn');
   assertEquals((await light(246)).kind, 'plain'); // 4 is not under 4

   const screenshot = await pictureLook(writeJpeg(320, 320, (col, row) => (row % 5 ? block(dcOf(255)) : block(dcOf(200), [1 + (col % 60), 90]))));
   assertEquals([screenshot.kind, screenshot.smooth], ['plain', null]);
   const rough = await pictureLook(writeJpeg(320, 320, even([1, 20], [30, 9])));
   assertEquals([rough.kind, rough.smooth?.nearFlat], ['plain', 0]);

   const unread = async (b: Uint8Array) => {
      const l = await pictureLook(b);
      assertEquals([l.kind, l.smooth], ['unread', null]);
      return l.bytesPerPixel;
   };
   assert(await unread(writeJpeg(320, 320, drawn, { steps: stepsFor(80) })));
   assert(await unread(writeJpeg(320, 320, drawn, { sof: 0xc2 })));
   assert(await unread(page.subarray(0, Math.floor(page.length / 2))));
   assert(await unread(writeJpeg(80, 80, drawn)));
   assert(await unread(concat([page, new Uint8Array(4_000_000)]))); // too heavy
   const size = page.findIndex((v, i) => v === 0xff && page[i + 1] === 0xc0) + 5;
   assert(await unread(concat([page.subarray(0, size), new Uint8Array([20, 0, 20, 0]), page.subarray(size + 4)]))); // says 5120 × 5120
});
