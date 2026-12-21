// TEST ONLY (Admin → Test lab → "Statement photo reader", statementPhotoRead.ts): cut a phone screenshot of a
// statement into overlapping horizontal strips ("bands"), optionally enlarged 2×, so each strip can go to the AI as
// its own picture with bigger print. Page edges are not looked for: the strips are fixed slices of the screenshot.
//
// Library: ImageScript (deno.land/x/imagescript), pure WebAssembly + JS, no native code, so it runs in a Supabase
// Edge Function (2 s CPU, ~256 MB). It decodes JPEG and PNG and encodes JPEG; it can't read WebP. Its own resize is
// nearest-neighbour only, so the 2× enlargement here is our own Catmull-Rom (bicubic) filter. Nothing live uses this.
import { decode, Image } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';

import { BAND_COUNT, BAND_JPEG_QUALITY, BAND_OVERLAP, bandBoxes } from './bandBoxes.ts';

export { BAND_COUNT, BAND_JPEG_QUALITY, BAND_OVERLAP, type BandBox, bandBoxes } from './bandBoxes.ts';

/**
 * CPU guards (an Edge Function worker gets 2 s of CPU). Measured on an Apple-silicon Mac: two 720×1612 Messenger
 * screenshots take ~170 ms to cut and ~470 ms to cut and enlarge; two 1440×3224 originals ~310 ms and ~1,470 ms.
 * So enlarging is only offered for pictures up to 1080 px wide and 3 megapixels in all; cutting up to 12 megapixels.
 * Past these the arm returns an error instead of being stopped half way with no answer.
 */
export const MAX_ENLARGE_WIDTH = 1080;
export const MAX_ENLARGE_PIXELS = 3_000_000;
export const MAX_CUT_PIXELS = 12_000_000;

/** Why these pictures can't be cut (scale 1) or cut and enlarged (scale 2) within the CPU guards, else null. Pure. */
export const bandGuard = (sizes: Array<{ width: number; height: number } | null>, scale: 1 | 2): string | null => {
   if (sizes.some((s) => !s)) return 'a picture is not a JPEG or PNG (WebP can’t be cut into strips)';
   const pixels = sizes.reduce((n, s) => n + s!.width * s!.height, 0);
   if (scale === 2) {
      const wide = sizes.find((s) => s!.width > MAX_ENLARGE_WIDTH);
      if (wide)
         return `a picture is ${wide!.width} px wide; enlarging 2× is only done up to ${MAX_ENLARGE_WIDTH} px (CPU limit). Send the Messenger-size copy.`;
      if (pixels > MAX_ENLARGE_PIXELS)
         return `${(pixels / 1e6).toFixed(1)} megapixels in all; enlarging 2× is only done up to ${MAX_ENLARGE_PIXELS / 1e6} (CPU limit). Send fewer photos.`;
   } else if (pixels > MAX_CUT_PIXELS) {
      return `${(pixels / 1e6).toFixed(1)} megapixels in all; cutting is only done up to ${MAX_CUT_PIXELS / 1e6} (CPU limit). Send fewer photos.`;
   }
   return null;
};

export type BandImage = { mime: 'image/jpeg'; bytes: Uint8Array; width: number; height: number; top: number; index: number };

/** What kind of picture the bytes are, from their first bytes (the mime a browser sends can be wrong). Pure. */
export const sniffImage = (bytes: Uint8Array): 'jpeg' | 'png' | 'webp' | 'gif' | null => {
   if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
   if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
   if (
      bytes.length >= 12 &&
      String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
   )
      return 'webp';
   if (bytes.length >= 3 && String.fromCharCode(...bytes.subarray(0, 3)) === 'GIF') return 'gif';
   return null;
};

// Catmull-Rom weights for the 4 source pixels around a sample at fraction t past the second one.
const cubicWeights = (t: number): [number, number, number, number] => {
   const t2 = t * t;
   const t3 = t2 * t;
   return [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2];
};
// Exactly 2×, pixel centres aligned: output 2i samples the source at i − 0.25 (3/4 past i − 1), output 2i+1 at i + 0.25.
const EVEN = cubicWeights(0.75);
const ODD = cubicWeights(0.25);

/**
 * RGBA pixels w×h → RGBA pixels 2w×2h, bicubic (Catmull-Rom), edges clamped. Pure; separable (rows, then columns),
 * so it costs about 16 multiply-adds per output channel.
 */
export const upscale2x = (src: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8ClampedArray => {
   const W = w * 2;
   const H = h * 2;
   const mid = new Float32Array(W * h * 4);
   const cx = (x: number) => (x < 0 ? 0 : x >= w ? w - 1 : x);
   for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      const out = y * W * 4;
      for (let i = 0; i < w; i++) {
         const a = row + cx(i - 2) * 4;
         const b = row + cx(i - 1) * 4;
         const c = row + i * 4;
         const d = row + cx(i + 1) * 4;
         const e = row + cx(i + 2) * 4;
         const o0 = out + i * 8;
         for (let ch = 0; ch < 4; ch++) {
            mid[o0 + ch] = EVEN[0] * src[a + ch] + EVEN[1] * src[b + ch] + EVEN[2] * src[c + ch] + EVEN[3] * src[d + ch];
            mid[o0 + 4 + ch] = ODD[0] * src[b + ch] + ODD[1] * src[c + ch] + ODD[2] * src[d + ch] + ODD[3] * src[e + ch];
         }
      }
   }
   const dst = new Uint8ClampedArray(W * H * 4);
   const ry = (y: number) => (y < 0 ? 0 : y >= h ? h - 1 : y) * W * 4;
   for (let j = 0; j < h; j++) {
      const a = ry(j - 2);
      const b = ry(j - 1);
      const c = ry(j);
      const d = ry(j + 1);
      const e = ry(j + 2);
      const even = 2 * j * W * 4;
      const odd = even + W * 4;
      for (let k = 0; k < W * 4; k++) {
         dst[even + k] = EVEN[0] * mid[a + k] + EVEN[1] * mid[b + k] + EVEN[2] * mid[c + k] + EVEN[3] * mid[d + k];
         dst[odd + k] = ODD[0] * mid[b + k] + ODD[1] * mid[c + k] + ODD[2] * mid[d + k] + ODD[3] * mid[e + k];
      }
   }
   return dst;
};

/**
 * One screenshot → its strips as JPEGs (each `scale` 1 or 2 times its size), plus how long the image work took
 * (decode, crop, enlarge, encode; all CPU, no waiting). Throws a plain message for pictures it can't open (WebP).
 */
export const cutBands = async (
   bytes: Uint8Array,
   opts: { scale?: 1 | 2; count?: number; overlap?: number; quality?: number } = {}
): Promise<{ bands: BandImage[]; width: number; height: number; ms: number }> => {
   const kind = sniffImage(bytes);
   if (kind !== 'jpeg' && kind !== 'png') throw new Error(`can't cut a ${kind ?? 'unknown'} picture into strips (JPEG or PNG only)`);
   const t0 = performance.now();
   const image = await decode(bytes);
   if (!(image instanceof Image)) throw new Error('can’t cut an animated picture into strips');
   const scale = opts.scale ?? 1;
   const bands: BandImage[] = [];
   for (const [index, box] of bandBoxes(image.height, opts.count ?? BAND_COUNT, opts.overlap ?? BAND_OVERLAP).entries()) {
      // Strips are full width, so a strip is one run of the pixel buffer: no copy of the whole picture per strip.
      const pixels = image.bitmap.subarray(box.top * image.width * 4, (box.top + box.height) * image.width * 4);
      const band = new Image(image.width * scale, box.height * scale);
      band.bitmap.set(scale === 2 ? upscale2x(pixels, image.width, box.height) : pixels);
      const jpeg = await band.encodeJPEG(opts.quality ?? BAND_JPEG_QUALITY);
      bands.push({ mime: 'image/jpeg', bytes: jpeg, width: band.width, height: band.height, top: box.top, index });
   }
   return { bands, width: image.width, height: image.height, ms: Math.round(performance.now() - t0) };
};
