// Tells a page drawn by an image generator from a real screenshot, by looking at the pixels. Plain code, no AI.
// It is for the payslip drawn by ChatGPT with the hidden stamp taken out, which fileForensics.ts cannot see.
//
// What it rests on (2,499 real pictures measured, December 2026). Cut the picture into blocks of 8×8 pixels:
//   a real screenshot     many blocks where all 64 pixels are exactly the same (30–85%)
//   a page by ChatGPT     almost none exactly the same (0–0.3%), yet most are nearly the same (38–68%)
//   a camera photo        none exactly the same either, but it is a JPEG and carries camera data
// So a drawn page is smooth like a page, but nowhere perfectly flat. That rule picked 7 of the 2,499, among them
// 5 of the 6 known ChatGPT files, with no clear false alarm.
//
//   pictureLook     the answer for one file: drawn, plain or unread. PNG only for now
//   hasCameraData   a JPEG that says it came out of a camera (for the later JPEG step, not used by pictureLook)
//
// It decides nothing. It is used in the AI line of the three lines on a file (fileChecks.ts), as a look for the team. Try it
// on real papers with scripts/picture-kind/trial.ts.

/** Share of 8×8 blocks that are one single grey (flat) and that are nearly one grey (nearFlat, standard deviation under 1). */
export type Smooth = { flat: number; nearFlat: number; blocks: number };

/** With fewer blocks than this (about 160×160 pixels) the shares say nothing. */
const MIN_BLOCKS = 400;

/** How smooth a grey picture is (one byte per pixel, row by row). Null when it is too small to tell. Pure. */
export const smoothness = (grey: Uint8Array, width: number, height: number): Smooth | null => {
   const across = Math.floor(width / 8);
   const down = Math.floor(height / 8);
   const blocks = across * down;
   if (blocks < MIN_BLOCKS || grey.length < width * height) return null;
   let flat = 0;
   let nearFlat = 0;
   for (let by = 0; by < down; by++) {
      for (let bx = 0; bx < across; bx++) {
         let sum = 0;
         let squares = 0;
         let row = by * 8 * width + bx * 8;
         for (let y = 0; y < 8; y++, row += width) {
            for (let i = row; i < row + 8; i++) {
               const v = grey[i];
               sum += v;
               squares += v * v;
            }
         }
         // The variance times 4096 (64 × 64), so everything stays a whole number. 0 = all 64 pixels are the same.
         const spread = 64 * squares - sum * sum;
         if (spread === 0) flat++;
         if (spread < 4096) nearFlat++;
      }
   }
   return { flat: flat / blocks, nearFlat: nearFlat / blocks, blocks };
};

const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

export type PngHead = { width: number; height: number; bitDepth: number; colourType: number; interlaced: boolean };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The bit depths PNG allows for each colour type: 0 grey, 2 RGB, 3 palette, 4 grey + alpha, 6 RGB + alpha. */
const PNG_DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

/** Size and pixel kind from the PNG header, or null for anything that is not a PNG with a sound header. Pure. */
export const pngHead = (b: Uint8Array): PngHead | null => {
   if (b.length < 33 || PNG_SIGNATURE.some((v, i) => b[i] !== v)) return null;
   if (u32be(b, 8) !== 13 || ascii(b, 12, 4) !== 'IHDR') return null;
   const width = u32be(b, 16);
   const height = u32be(b, 20);
   const bitDepth = b[24];
   const colourType = b[25];
   if (!width || !height || width > 0x7fffffff || height > 0x7fffffff) return null;
   if (!PNG_DEPTHS[colourType]?.includes(bitDepth) || b[26] !== 0 || b[27] !== 0 || b[28] > 1) return null;
   return { width, height, bitDepth, colourType, interlaced: b[28] === 1 };
};

const greyOf = (r: number, g: number, b: number) => ((299 * r + 587 * g + 114 * b + 500) / 1000) | 0;

/** The longest side we measure, in pixels. */
const MIDDLE = 1600;
const MAX_PIXELS = 12_000_000;
/** The packed data goes in by small pieces, so that stopping early really saves the work. */
const PIECE = 16 * 1024;

/** The packed pixel data (all IDAT chunks) and the palette as grey, or null when there is no pixel data. */
const pngParts = (b: Uint8Array): { data: Uint8Array[]; palette: Uint8Array | null } | null => {
   const data: Uint8Array[] = [];
   let palette: Uint8Array | null = null;
   for (let p = 8; p + 8 <= b.length; ) {
      const length = u32be(b, p);
      const type = ascii(b, p + 4, 4);
      const body = b.subarray(p + 8, p + 8 + length);
      if (type === 'IEND') break;
      if (type === 'IDAT') data.push(body);
      if (type === 'PLTE' && body.length === length && length > 0 && length <= 768 && length % 3 === 0) {
         palette = new Uint8Array(256);
         for (let i = 0; i < length / 3; i++) palette[i] = greyOf(body[i * 3], body[i * 3 + 1], body[i * 3 + 2]);
      }
      p += 12 + length;
   }
   return data.length ? { data, palette } : null;
};

const inflated = (parts: Uint8Array[]) => {
   let part = 0;
   let at = 0;
   const packed = new ReadableStream<Uint8Array<ArrayBuffer>>(
      {
         pull(controller) {
            while (part < parts.length && at >= parts[part].length) {
               part++;
               at = 0;
            }
            if (part >= parts.length) return controller.close();
            controller.enqueue(parts[part].slice(at, at + PIECE));
            at += PIECE;
         }
      },
      { highWaterMark: 0 }
   );
   return packed.pipeThrough(new DecompressionStream('deflate')).getReader();
};

/**
 * Undo a row's PNG filter in place. Both rows start with `bpp` zero bytes (the "pixel to the left" of the first one).
 * False for a filter that does not exist.
 */
const unfilter = (filter: number, cur: Uint8Array, prev: Uint8Array, bpp: number): boolean => {
   const end = cur.length;
   if (filter === 0) return true;
   if (filter === 1) {
      for (let i = bpp; i < end; i++) cur[i] += cur[i - bpp];
      return true;
   }
   if (filter === 2) {
      for (let i = bpp; i < end; i++) cur[i] += prev[i];
      return true;
   }
   if (filter === 3) {
      for (let i = bpp; i < end; i++) cur[i] += (cur[i - bpp] + prev[i]) >> 1;
      return true;
   }
   if (filter === 4) {
      for (let i = bpp; i < end; i++) {
         const left = cur[i - bpp];
         const up = prev[i];
         const corner = prev[i - bpp];
         let toLeft = up - corner;
         let toUp = left - corner;
         let toCorner = toLeft + toUp;
         if (toLeft < 0) toLeft = -toLeft;
         if (toUp < 0) toUp = -toUp;
         if (toCorner < 0) toCorner = -toCorner;
         cur[i] += toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
      }
      return true;
   }
   return false;
};

/**
 * The middle of a PNG as grey, at most 1600 × 1600 pixels, never resized. Unpacking stops at the last row we need, so a
 * long screenshot is not read to its end. Null = this kind of PNG is not read (interlaced, broken, too big). Never throws.
 */
export const pngMiddleGrey = async (b: Uint8Array): Promise<{ grey: Uint8Array; width: number; height: number } | null> => {
   const head = pngHead(b);
   if (!head || head.interlaced || head.bitDepth < 8 || head.width * head.height > MAX_PIXELS) return null;
   const parts = pngParts(b);
   const palette = head.colourType === 3 ? parts?.palette : null;
   if (!parts || (head.colourType === 3 && !palette)) return null;

   const width = Math.min(head.width, MIDDLE);
   const height = Math.min(head.height, MIDDLE);
   const x0 = Math.floor((head.width - width) / 2);
   const y0 = Math.floor((head.height - height) / 2);
   const grey = new Uint8Array(width * height);

   // With 16 bits a sample is two bytes, the high one first: that is the one we use.
   const sample = head.bitDepth / 8;
   const colour = head.colourType === 2 || head.colourType === 6;
   const bpp = sample * ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head.colourType] ?? 1);
   const rowBytes = head.width * bpp;
   let cur = new Uint8Array(bpp + rowBytes);
   let prev = new Uint8Array(bpp + rowBytes);
   let filter = -1; // -1 = the next byte is the row's filter
   let filled = 0;
   let y = 0;
   let out = 0;

   const reader = inflated(parts.data);
   try {
      while (y < y0 + height) {
         const { done, value } = await reader.read();
         if (done) return null;
         for (let at = 0; at < value.length && y < y0 + height; ) {
            if (filter < 0) {
               filter = value[at++];
               continue;
            }
            const take = Math.min(rowBytes - filled, value.length - at);
            cur.set(value.subarray(at, at + take), bpp + filled);
            at += take;
            filled += take;
            if (filled < rowBytes) break;
            if (!unfilter(filter, cur, prev, bpp)) return null;
            if (y >= y0) {
               let i = bpp + x0 * bpp;
               if (colour) for (let x = 0; x < width; x++, i += bpp) grey[out++] = greyOf(cur[i], cur[i + sample], cur[i + 2 * sample]);
               else if (palette) for (let x = 0; x < width; x++, i += bpp) grey[out++] = palette[cur[i]];
               else for (let x = 0; x < width; x++, i += bpp) grey[out++] = cur[i];
            }
            [cur, prev] = [prev, cur];
            filter = -1;
            filled = 0;
            y++;
         }
      }
      return { grey, width, height };
   } catch {
      return null;
   } finally {
      await reader.cancel().catch(() => {});
   }
};

export type PictureLook = {
   /** 'drawn' = smooth like a page but nowhere perfectly flat. 'plain' = nothing found. 'unread' = we do not read this kind of file. */
   kind: 'drawn' | 'plain' | 'unread';
   bytesPerPixel: number | null;
   smooth: Smooth | null;
};

/** A drawn page has fewer exactly flat blocks than this (ChatGPT's: 0–0.3%, a real screenshot: 30% and more). */
export const DRAWN_FLAT_MAX = 0.02;
/** …and at least this many nearly flat ones (ChatGPT's: 38–68%). A photo has fewer. */
export const DRAWN_NEAR_FLAT_MIN = 0.35;
/** A true screenshot packs to 0.4 bytes a pixel or less, the drawn ones took 0.8–2.1. Under this we do not open the picture. */
export const PNG_DENSE_BYTES_PER_PIXEL = 0.45;

/** Smooth like a page, but nowhere perfectly flat. Pure. */
export const isDrawn = (s: Smooth): boolean => s.flat < DRAWN_FLAT_MAX && s.nearFlat >= DRAWN_NEAR_FLAT_MIN;

/** Does this file look like a page drawn by an image generator? PNG only: anything else is 'unread'. Never throws. */
export const pictureLook = async (b: Uint8Array): Promise<PictureLook> => {
   const head = pngHead(b);
   if (!head) return { kind: 'unread', bytesPerPixel: null, smooth: null };
   const bytesPerPixel = b.length / (head.width * head.height);
   // A drawn picture cannot pack this well. Saying so here keeps 95% of the screenshots free of any work.
   if (bytesPerPixel < PNG_DENSE_BYTES_PER_PIXEL) return { kind: 'plain', bytesPerPixel, smooth: null };
   const middle = await pngMiddleGrey(b);
   const smooth = middle && smoothness(middle.grey, middle.width, middle.height);
   if (!smooth) return { kind: 'unread', bytesPerPixel, smooth: null };
   return { kind: isDrawn(smooth) ? 'drawn' : 'plain', bytesPerPixel, smooth };
};

type ExifTag = { at: number; bytes: number };

const EXIF_TYPE_BYTES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

/** Camera marks in the EXIF block `t` (it starts at "II" or "MM"). Anything pointing outside the block is skipped. */
const exifHasCamera = (t: Uint8Array): boolean => {
   const order = t.length >= 8 ? ascii(t, 0, 2) : '';
   if (order !== 'II' && order !== 'MM') return false;
   const little = order === 'II';
   const view = new DataView(t.buffer, t.byteOffset, t.byteLength);
   if (view.getUint16(2, little) !== 42) return false;

   const tagsAt = (start: number) => {
      const tags = new Map<number, ExifTag>();
      if (start < 8 || start + 2 > t.length) return tags;
      const count = view.getUint16(start, little);
      for (let n = 0, p = start + 2; n < count && p + 12 <= t.length; n++, p += 12) {
         const bytes = (EXIF_TYPE_BYTES[view.getUint16(p + 2, little)] ?? 0) * view.getUint32(p + 4, little);
         // Up to 4 bytes sit in the entry itself, more sit elsewhere in the block.
         const at = bytes <= 4 ? p + 8 : view.getUint32(p + 8, little);
         if (bytes > 0 && at + bytes <= t.length) tags.set(view.getUint16(p, little), { at, bytes });
      }
      return tags;
   };
   const words = (tag: ExifTag | undefined) =>
      tag ? new TextDecoder('latin1').decode(t.subarray(tag.at, tag.at + tag.bytes)).replaceAll('\0', ' ').trim() : '';

   const main = tagsAt(view.getUint32(4, little));
   if (words(main.get(0x010f)) || /camera/i.test(words(main.get(0x0131)))) return true;
   const pointer = main.get(0x8769);
   if (!pointer || pointer.bytes !== 4) return false;
   const photo = tagsAt(view.getUint32(pointer.at, little));
   return photo.has(0x829a) || photo.has(0x829d);
};

/**
 * True when a JPEG says it came out of a camera: EXIF Make, exposure time or f-number, or a Software tag with "Camera" in it.
 * False for anything else, broken data too. Pure.
 */
export const hasCameraData = (b: Uint8Array): boolean => {
   if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return false;
   let i = 2;
   while (i + 4 <= b.length && b[i] === 0xff) {
      const marker = b[i + 1];
      if (marker === 0xff) {
         i++; // padding between two segments
         continue;
      }
      if (marker === 0xda || marker === 0xd9) return false; // the pixels start here, or the file ends
      const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
      if (end < i + 4 || end > b.length) return false;
      if (marker === 0xe1 && end - i >= 10 && ascii(b, i + 4, 6) === 'Exif\0\0') return exifHasCamera(b.subarray(i + 10, end));
      i = end;
   }
   return false;
};
