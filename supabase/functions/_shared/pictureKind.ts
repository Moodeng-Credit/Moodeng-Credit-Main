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
// A JPEG is read from its own numbers: it already stores every 8×8 block as one middle grey and the differences from it, so
// nothing is unpacked. A camera photo that lost its camera data can come close to the rule, but its light is uneven (30 grey
// levels and more between the quarters of the page, a drawn page has 0–1): only a page with even light is called drawn.
//
//   pictureLook     the answer for one file: drawn, plain or unread. PNG, and JPEG saved at high quality
//   hasCameraData   a JPEG that says it came out of a camera: a photo, so pictureLook leaves it alone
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

// ---- JPEG, read from its own numbers ----

export type JpegHead = {
   width: number;
   height: number;
   /** Baseline or extended sequential, Huffman (SOF0/SOF1). */
   sequential: boolean;
   components: number;
   /** 1–100, worked out from the luma quantization table. */
   quality: number;
};

type JpegPart = { id: number; h: number; v: number; table: number };
type JpegFrame = { marker: number; precision: number; width: number; height: number; parts: JpegPart[] };
type JpegScan = { parts: Array<{ part: number; dc: number; ac: number }>; at: number };
type JpegWalk = {
   frame: JpegFrame | null;
   /** The steps the numbers were rounded to, in the order they are stored in the file. */
   steps: Array<Uint16Array | undefined>;
   /** The Huffman tables as they stand in the file: 0–3 for DC, 4–7 for AC. */
   codes: Array<Uint8Array | undefined>;
   /** Tiles of the scan (see readJpegMiddle) between two restart marks, 0 = no such marks. */
   restart: number;
   scan: JpegScan | null;
};

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];

const jpegFrame = (marker: number, s: Uint8Array): JpegFrame | null => {
   const n = s[5];
   if (s.length < 6 || !n || s.length < 6 + 3 * n) return null;
   const frame: JpegFrame = { marker, precision: s[0], height: u16be(s, 1), width: u16be(s, 3), parts: [] };
   for (let p = 6; p < 6 + 3 * n; p += 3) frame.parts.push({ id: s[p], h: s[p + 1] >> 4, v: s[p + 1] & 15, table: s[p + 2] });
   return frame.width && frame.height ? frame : null;
};

/** Reads the segments up to the first scan, or up to the first one with luma in it. It ends quietly where the file is broken. */
const jpegWalk = (b: Uint8Array, toLuma: boolean): JpegWalk | null => {
   if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
   const out: JpegWalk = { frame: null, steps: [], codes: [], restart: 0, scan: null };
   let i = 2;
   while (i + 4 <= b.length && b[i] === 0xff) {
      const marker = b[i + 1];
      if (marker === 0xff) {
         i++; // padding between two segments
         continue;
      }
      if (marker === 0xd9) break;
      const end = i + 2 + u16be(b, i + 2);
      if (end < i + 4 || end > b.length) break;
      const s = b.subarray(i + 4, end);
      i = end;
      if (marker === 0xdb) {
         for (let p = 0; p < s.length; ) {
            const wide = s[p] >> 4 ? 2 : 1;
            const id = s[p++] & 15;
            if (p + 64 * wide > s.length) break;
            const table = new Uint16Array(64);
            for (let k = 0; k < 64; k++, p += wide) table[k] = wide === 2 ? u16be(s, p) : s[p];
            out.steps[id] = table;
         }
      } else if (marker === 0xc4) {
         for (let p = 0; p + 17 <= s.length; ) {
            let values = 0;
            for (let k = 1; k <= 16; k++) values += s[p + k];
            if (p + 17 + values > s.length) break;
            out.codes[((s[p] >> 4) & 1) * 4 + (s[p] & 3)] = s.subarray(p + 1, p + 17 + values);
            p += 17 + values;
         }
      } else if (marker === 0xdd && s.length >= 2) {
         out.restart = u16be(s, 0);
      } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8 && marker !== 0xcc) {
         if (out.frame) break;
         out.frame = jpegFrame(marker, s);
         if (!out.frame) break;
      } else if (marker === 0xda) {
         if (!toLuma) break;
         const frame = out.frame;
         const n = s[0];
         if (!frame || !n || s.length < 1 + 2 * n) break;
         const parts = Array.from({ length: n }, (_, k) => ({
            part: frame.parts.findIndex((c) => c.id === s[1 + 2 * k]),
            dc: s[2 + 2 * k] >> 4,
            ac: s[2 + 2 * k] & 15
         }));
         if (parts.some((c) => c.part < 0)) break;
         if (parts.some((c) => c.part === 0)) {
            out.scan = { parts, at: end };
            break;
         }
         // A scan with colour only: on to the next mark that is not a restart.
         while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && (b[i + 1] < 0xd0 || b[i + 1] > 0xd7))) i++;
      }
   }
   return out;
};

/** The luma table printed in the JPEG standard (Annex K), which is quality 50. */
const STANDARD_LUMA = [
   [16, 11, 10, 16, 24, 40, 51, 61],
   [12, 12, 14, 19, 26, 58, 60, 55],
   [14, 13, 16, 24, 40, 57, 69, 56],
   [14, 17, 22, 29, 51, 87, 80, 62],
   [18, 22, 37, 56, 68, 109, 103, 77],
   [24, 35, 55, 64, 81, 104, 113, 92],
   [49, 64, 78, 87, 103, 121, 120, 101],
   [72, 92, 95, 98, 112, 100, 103, 99]
];
const STANDARD_LUMA_SUM = STANDARD_LUMA.flat().reduce((n, v) => n + v, 0);

const qualityOf = (steps: Uint16Array): number => {
   const sum = steps.reduce((n, v) => n + v, 0);
   if (sum <= 64) return 100; // nothing was rounded away (the sum below would say 99)
   const scale = (100 * sum) / STANDARD_LUMA_SUM;
   return Math.min(100, Math.max(1, Math.round(scale <= 100 ? (200 - scale) / 2 : 5000 / scale)));
};

/** Size, kind and quality of a JPEG, or null for anything that is not a JPEG with a sound header. Pure. */
export const jpegHead = (b: Uint8Array): JpegHead | null => {
   const walk = jpegWalk(b, false);
   const frame = walk?.frame;
   const steps = frame && walk.steps[frame.parts[0].table];
   if (!frame || !steps) return null;
   const sequential = frame.marker === 0xc0 || frame.marker === 0xc1;
   return { width: frame.width, height: frame.height, sequential, components: frame.parts.length, quality: qualityOf(steps) };
};

/** Codes up to this many bits are found in one step. */
const FAST_BITS = 9;
type Codes = {
   /** By the next 9 bits: the code's length × 256 + its value. 0 = the code is longer. */
   fast: Uint16Array;
   /** For the longer ones, by length: the last code of that length (-1 = none), and where its values start, less the first code. */
   last: Int32Array;
   from: Int32Array;
   values: Uint8Array;
};

const jpegCodes = (table: Uint8Array | undefined): Codes | null => {
   if (!table) return null;
   const values = table.subarray(16);
   const out: Codes = { fast: new Uint16Array(1 << FAST_BITS), last: new Int32Array(17).fill(-1), from: new Int32Array(17), values };
   let code = 0;
   let k = 0;
   for (let bits = 1; bits <= 16; bits++) {
      const n = table[bits - 1];
      if (code + n > 1 << bits) return null;
      out.from[bits] = k - code;
      if (n) out.last[bits] = code + n - 1;
      for (let j = 0; j < n; j++, code++, k++) {
         if (bits > FAST_BITS) continue;
         const start = code << (FAST_BITS - bits);
         out.fast.fill((bits << 8) | values[k], start, start + (1 << (FAST_BITS - bits)));
      }
      code <<= 1;
   }
   return out;
};

/** The code of more than 9 bits that the low `have` bits of `bits` start with: its length × 256 + its value. 0 = there is none. */
const longCode = (c: Codes, bits: number, have: number): number => {
   for (let n = FAST_BITS + 1; n <= 16; n++) {
      const code = (bits >>> (have - n)) & ((1 << n) - 1);
      if (code <= c.last[n]) return (n << 8) | c.values[code + c.from[n]];
   }
   return 0;
};

/** Copies the packed data from `from` up to the next mark, without the 0 that follows every 0xff in it. */
const jpegData = (b: Uint8Array, from: number, into: Uint8Array): { length: number; mark: number } => {
   let length = 0;
   for (let at = from; ; ) {
      const ff = b.indexOf(0xff, at);
      const stuffed = ff >= 0 && b[ff + 1] === 0;
      const end = ff < 0 ? b.length : stuffed ? ff + 1 : ff;
      into.set(b.subarray(at, end), length);
      length += end - at;
      if (!stuffed) return { length, mark: end };
      at = ff + 2;
   }
};

/** Smooth, plus how unevenly the light falls: the spread, in grey levels, between the four quarters of the middle. */
export type JpegSmooth = Smooth & { light: number };

/** The brightest tenth of each quarter starts at some grey: how far these four are apart. `greys` = 4 × 256 counts. */
const lightSpread = (greys: Uint32Array): number => {
   const tops: number[] = [];
   for (let q = 0; q < 4; q++) {
      const counts = greys.subarray(q * 256, q * 256 + 256);
      const need = 0.9 * counts.reduce((n, v) => n + v, 0);
      if (!need) continue;
      let grey = 0;
      for (let seen = counts[0]; seen < need; seen += counts[grey]) grey++;
      tops.push(grey);
   }
   return Math.max(...tops) - Math.min(...tops);
};

const readJpegMiddle = (b: Uint8Array, whole: boolean): { smooth: JpegSmooth | null; stopped: boolean } | null => {
   const walk = jpegWalk(b, true);
   const frame = walk?.frame;
   const scan = walk?.scan;
   if (!frame || !scan || (frame.marker !== 0xc0 && frame.marker !== 0xc1) || frame.precision !== 8 || frame.parts.length > 4) return null;
   if (frame.parts.some((c) => c.h < 1 || c.h > 4 || c.v < 1 || c.v > 4)) return null;
   const { width, height } = frame;
   const luma = frame.parts[0];
   const steps = walk.steps[luma.table];
   if (!steps || steps.includes(0)) return null;
   const hMax = Math.max(...frame.parts.map((c) => c.h));
   const vMax = Math.max(...frame.parts.map((c) => c.v));
   // Luma stored smaller than the picture: its blocks are not 8×8 pixels of it.
   if (luma.h !== hMax || luma.v !== vMax) return null;

   // The blocks that lie fully inside the same middle as for a PNG.
   const cw = Math.min(width, MIDDLE);
   const ch = Math.min(height, MIDDLE);
   const x0 = Math.floor((width - cw) / 2);
   const y0 = Math.floor((height - ch) / 2);
   const left = Math.ceil(x0 / 8);
   const top = Math.ceil(y0 / 8);
   const right = Math.floor((x0 + cw) / 8);
   const bottom = Math.floor((y0 + ch) / 8);
   const blocks = Math.max(0, right - left) * Math.max(0, bottom - top);
   if (blocks < MIN_BLOCKS) return null;
   const midCol = (left + right) / 2;
   const midRow = (top + bottom) / 2;

   // A scan of one part has its blocks row by row. With more parts they come in groups: some of each part for one small tile.
   const single = scan.parts.length === 1;
   const h = single ? 1 : hMax;
   const v = single ? 1 : vMax;
   const units: Array<{ part: number; luma: boolean; x: number; y: number; dc: Codes; ac: Codes }> = [];
   for (const s of scan.parts) {
      const dc = s.dc < 4 ? jpegCodes(walk.codes[s.dc]) : null;
      const ac = s.ac < 4 ? jpegCodes(walk.codes[4 + s.ac]) : null;
      if (!dc || !ac) return null;
      const { h: across, v: down } = frame.parts[s.part];
      for (let y = 0; y < (single ? 1 : down); y++) {
         for (let x = 0; x < (single ? 1 : across); x++) units.push({ part: s.part, luma: s.part === 0, x, y, dc, ac });
      }
   }
   const tilesAcross = Math.ceil(width / (8 * h));
   const tilesDown = Math.ceil(bottom / v); // the rows under the middle are not read
   const tooFlat = whole ? Infinity : DRAWN_FLAT_MAX * blocks;

   const before = new Int32Array(4); // the last DC of each part: the next one is stored as the difference
   const greys = new Uint32Array(4 * 256);
   let flat = 0;
   let nearFlat = 0;

   // The next bits of the file are the low `have` bits of `bits`. There are always 16 or more of them before a code is looked up.
   const data = new Uint8Array(b.length);
   let part = jpegData(b, scan.at, data);
   let at = 0;
   let bits = 0;
   let have = 0;

   let toRestart = walk.restart || Infinity;
   let restarts = 0;
   for (let ty = 0; ty < tilesDown; ty++) {
      for (let tx = 0; tx < tilesAcross; tx++) {
         if (toRestart === 0) {
            let mark = part.mark;
            while (b[mark + 1] === 0xff) mark++;
            if (b[mark + 1] !== 0xd0 + (restarts++ & 7)) return null;
            part = jpegData(b, mark + 2, data);
            at = have = 0;
            before.fill(0);
            toRestart = walk.restart;
         }
         toRestart--;
         for (let u = 0; u < units.length; u++) {
            const unit = units[u];
            const { fast } = unit.ac;

            if (have < 16) for (; have <= 24; have += 8) bits = (bits << 8) | data[at++];
            const first = unit.dc.fast[(bits >>> (have - FAST_BITS)) & 511] || longCode(unit.dc, bits, have);
            let size = first & 255;
            if (!first || size > 15) return null;
            have -= first >> 8;
            if (size) {
               if (have < size) for (; have <= 24; have += 8) bits = (bits << 8) | data[at++];
               have -= size;
               const d = (bits >>> have) & ((1 << size) - 1);
               before[unit.part] += d < 1 << (size - 1) ? d - (1 << size) + 1 : d;
            }

            // The sum of the squares of the other 63 numbers is 64 times the variance of the block.
            let squares = 0;
            for (let k = 1; k < 64; k++) {
               if (have < 16) for (; have <= 24; have += 8) bits = (bits << 8) | data[at++];
               const found = fast[(bits >>> (have - FAST_BITS)) & 511] || longCode(unit.ac, bits, have);
               if (!found) return null;
               have -= found >> 8;
               const value = found & 255;
               size = value & 15;
               if (!size) {
                  if (value !== 0xf0) break; // nothing but zeros from here on
                  k += 15;
                  continue;
               }
               k += value >> 4;
               if (k > 63) return null;
               if (have < size) for (; have <= 24; have += 8) bits = (bits << 8) | data[at++];
               have -= size;
               if (squares < 64) {
                  const d = (bits >>> have) & ((1 << size) - 1);
                  const n = (d < 1 << (size - 1) ? d - (1 << size) + 1 : d) * steps[k];
                  squares += n * n;
               }
            }
            if (at * 8 - have > part.length * 8) return null; // it used bits that are not in the file

            if (!unit.luma) continue;
            const col = tx * h + unit.x;
            const row = ty * v + unit.y;
            if (col < left || col >= right || row < top || row >= bottom) continue;
            if (squares < 64) nearFlat++;
            if (squares === 0 && ++flat > tooFlat) return { smooth: null, stopped: true };
            const grey = Math.min(255, Math.max(0, Math.round(128 + (before[0] * steps[0]) / 8)));
            greys[(row < midRow ? 0 : 512) + (col < midCol ? 0 : 256) + grey]++;
         }
      }
   }
   return { smooth: { flat: flat / blocks, nearFlat: nearFlat / blocks, blocks, light: lightSpread(greys) }, stopped: false };
};

/**
 * How smooth the middle of a JPEG is, read from the file's own numbers. Null = this file is not read (not sequential Huffman,
 * broken, cut off before the middle is complete, too small to tell). stopped = it was clear early that it cannot be drawn
 * (too many flat blocks), so the rest was not read and smooth is null; `whole` reads on. Never throws.
 */
export const jpegMiddleSmooth = (b: Uint8Array, o: { whole?: boolean } = {}): { smooth: JpegSmooth | null; stopped: boolean } | null => {
   try {
      return readJpegMiddle(b, o.whole === true);
   } catch {
      return null;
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

/** Under this quality the look is gone (measured on drawn pages saved again as JPEG). */
export const JPEG_MIN_QUALITY = 92;
export const JPEG_MAX_BYTES = 4_000_000;
/** How unevenly the light may fall on a drawn page (theirs: 0–1). A camera photo without its camera data: 30 and more. */
export const JPEG_EVEN_LIGHT = 4;

const jpegLook = (b: Uint8Array): PictureLook => {
   const head = jpegHead(b);
   if (!head) return { kind: 'unread', bytesPerPixel: null, smooth: null };
   const pixels = head.width * head.height;
   const bytesPerPixel = b.length / pixels;
   if (hasCameraData(b)) return { kind: 'plain', bytesPerPixel, smooth: null };
   const readable = head.sequential && head.quality >= JPEG_MIN_QUALITY && b.length <= JPEG_MAX_BYTES && pixels <= MAX_PIXELS;
   const middle = readable ? jpegMiddleSmooth(b) : null;
   if (!middle) return { kind: 'unread', bytesPerPixel, smooth: null };
   const { smooth } = middle;
   // Stopped early: too much of it is perfectly flat, as in a real screenshot.
   if (!smooth) return { kind: 'plain', bytesPerPixel, smooth: null };
   return { kind: isDrawn(smooth) && smooth.light < JPEG_EVEN_LIGHT ? 'drawn' : 'plain', bytesPerPixel, smooth };
};

/** Does this file look like a page drawn by an image generator? PNG and JPEG: anything else is 'unread'. Never throws. */
export const pictureLook = async (b: Uint8Array): Promise<PictureLook> => {
   if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpegLook(b);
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
