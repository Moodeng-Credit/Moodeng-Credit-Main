// GIF → PNG, first frame only, no dependencies (Deno's CompressionStream does the zlib part).
//
// Messenger hands some screenshots over as GIFs (long GCash history screens, 2026-12-01), and the income-doc AI
// read is only proven on JPEG/PNG/WebP. Transparent pixels become white, like a screenshot on a white page.

const crcTable = (() => {
   const t = new Uint32Array(256);
   for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
   }
   return t;
})();

const crc32 = (parts: Uint8Array[]) => {
   let c = 0xffffffff;
   for (const p of parts) for (let i = 0; i < p.length; i++) c = crcTable[(c ^ p[i]) & 0xff] ^ (c >>> 8);
   return (c ^ 0xffffffff) >>> 0;
};

const u32 = (n: number) => new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);

const chunk = (type: string, data: Uint8Array) => {
   const t = new TextEncoder().encode(type);
   return [u32(data.length), t, data, u32(crc32([t, data]))];
};

const concat = (parts: Uint8Array[]) => {
   const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
   let o = 0;
   for (const p of parts) {
      out.set(p, o);
      o += p.length;
   }
   return out;
};

const zlib = async (raw: Uint8Array<ArrayBuffer>) =>
   new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

/** RGB pixels (3 bytes each, row by row) → PNG bytes. */
export const encodePngRgb = async (width: number, height: number, rgb: Uint8Array): Promise<Uint8Array> => {
   const raw = new Uint8Array(height * (width * 3 + 1));
   for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1); // filter 0
   const ihdr = concat([u32(width), u32(height), new Uint8Array([8, 2, 0, 0, 0])]);
   return concat([
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      ...chunk('IHDR', ihdr),
      ...chunk('IDAT', await zlib(raw)),
      ...chunk('IEND', new Uint8Array(0))
   ]);
};

export const isGif = (b: Uint8Array) => b.length > 13 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;

/** LZW-decode one GIF image's data into palette indexes. */
const lzw = (minSize: number, data: Uint8Array, count: number): Uint8Array => {
   const out = new Uint8Array(count);
   const clear = 1 << minSize;
   const end = clear + 1;
   const prefix = new Int16Array(4096);
   const suffix = new Uint8Array(4096);
   const stack = new Uint8Array(4097);
   let size = minSize + 1;
   let next = clear + 2;
   let old = -1;
   let first = 0;
   let bits = 0;
   let acc = 0;
   let pos = 0;
   let o = 0;
   for (let i = 0; i < clear; i++) suffix[i] = i;
   while (o < count) {
      while (bits < size) {
         if (pos >= data.length) return out;
         acc |= data[pos++] << bits;
         bits += 8;
      }
      const code = acc & ((1 << size) - 1);
      acc >>>= size;
      bits -= size;
      if (code === clear) {
         size = minSize + 1;
         next = clear + 2;
         old = -1;
         continue;
      }
      if (code === end) break;
      if (old === -1) {
         out[o++] = suffix[code];
         old = code;
         first = code;
         continue;
      }
      let sp = 0;
      let c = code;
      if (code >= next) {
         stack[sp++] = first;
         c = old;
      }
      while (c > clear) {
         stack[sp++] = suffix[c];
         c = prefix[c];
      }
      first = suffix[c];
      stack[sp++] = first;
      while (sp > 0 && o < count) out[o++] = stack[--sp];
      if (next < 4096) {
         prefix[next] = old;
         suffix[next] = first;
         next++;
         if (next === 1 << size && size < 12) size++;
      }
      old = code;
   }
   return out;
};

/** The first frame of a GIF as PNG bytes, or null when it isn't a GIF we can read. */
export const gifToPng = async (b: Uint8Array): Promise<Uint8Array | null> => {
   try {
      if (!isGif(b)) return null;
      const W = b[6] | (b[7] << 8);
      const H = b[8] | (b[9] << 8);
      if (!W || !H || W * H > 40_000_000) return null;
      let p = 13;
      let global: Uint8Array | null = null;
      if (b[10] & 0x80) {
         const n = 3 * (1 << ((b[10] & 7) + 1));
         global = b.subarray(p, p + n);
         p += n;
      }
      let transparent = -1;
      while (p < b.length) {
         const id = b[p++];
         if (id === 0x21) {
            const label = b[p++];
            if (label === 0xf9 && b[p] >= 4) transparent = b[p + 1] & 1 ? b[p + 4] : -1;
            while (p < b.length && b[p] !== 0) p += b[p] + 1;
            p++;
            continue;
         }
         if (id !== 0x2c) return null; // trailer (0x3b) before any image, or junk
         const left = b[p] | (b[p + 1] << 8);
         const top = b[p + 2] | (b[p + 3] << 8);
         const w = b[p + 4] | (b[p + 5] << 8);
         const h = b[p + 6] | (b[p + 7] << 8);
         const packed = b[p + 8];
         p += 9;
         let palette = global;
         if (packed & 0x80) {
            const n = 3 * (1 << ((packed & 7) + 1));
            palette = b.subarray(p, p + n);
            p += n;
         }
         if (!palette) return null;
         const minSize = b[p++];
         if (minSize < 2 || minSize > 11) return null;
         const blocks: Uint8Array[] = [];
         while (p < b.length && b[p] !== 0) {
            blocks.push(b.subarray(p + 1, p + 1 + b[p]));
            p += b[p] + 1;
         }
         const idx = lzw(minSize, concat(blocks), w * h);
         // Interlaced: rows arrive in 4 passes (0, 4, 2, 1 with steps 8, 8, 4, 2).
         const rowOf: number[] = [];
         if (packed & 0x40) {
            for (const [start, step] of [
               [0, 8],
               [4, 8],
               [2, 4],
               [1, 2]
            ])
               for (let y = start; y < h; y += step) rowOf.push(y);
         } else for (let y = 0; y < h; y++) rowOf.push(y);
         const rgb = new Uint8Array(W * H * 3).fill(255);
         for (let r = 0; r < h; r++) {
            const y = top + rowOf[r];
            if (y >= H) continue;
            for (let x = 0; x < w; x++) {
               const X = left + x;
               if (X >= W) continue;
               const i = idx[r * w + x];
               if (i === transparent) continue;
               const d = (y * W + X) * 3;
               rgb[d] = palette[i * 3] ?? 255;
               rgb[d + 1] = palette[i * 3 + 1] ?? 255;
               rgb[d + 2] = palette[i * 3 + 2] ?? 255;
            }
         }
         return await encodePngRgb(W, H, rgb);
      }
      return null;
   } catch {
      return null;
   }
};
