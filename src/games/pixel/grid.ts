// Pixel art drawn by code: a small grid of whole pixels with a few fill tools, turned once into a canvas
// and then only copied. No smoothing anywhere, so every picture keeps hard pixel edges.
// Pictures made here are drawn by the games onto a low-resolution stage (stage.ts) and scaled up as one image.

const CLEAR = 0;
const PACK = new Map<string, number>();

/** '#rgb' / '#rrggbb' → one 32-bit pixel as ImageData stores it (little-endian ABGR, opaque). */
export function pack(hex: string): number {
   let v = PACK.get(hex);
   if (v !== undefined) return v;
   let h = hex.replace('#', '');
   if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
   const n = parseInt(h, 16);
   const r = (n >> 16) & 255;
   const g = (n >> 8) & 255;
   const b = n & 255;
   v = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
   PACK.set(hex, v);
   return v;
}

/** Mix two colours (t = 0 → a, 1 → b). Used for shading and outlines. */
export function mix(a: string, b: string, t: number): string {
   const pa = pack(a);
   const pb = pack(b);
   const ch = (s: number) => Math.round((((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t) as number);
   const r = ch(0);
   const g = ch(8);
   const bl = ch(16);
   return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

export type Point = readonly [number, number];

export class Grid {
   readonly w: number;
   readonly h: number;
   /** One packed pixel per cell; 0 = clear. */
   readonly px: Uint32Array;

   constructor(w: number, h: number) {
      this.w = Math.max(1, Math.round(w));
      this.h = Math.max(1, Math.round(h));
      this.px = new Uint32Array(this.w * this.h);
   }

   has(x: number, y: number): boolean {
      return x >= 0 && y >= 0 && x < this.w && y < this.h && this.px[y * this.w + x] !== CLEAR;
   }

   /** The packed pixel at (x, y), 0 when clear or outside. */
   at(x: number, y: number): number {
      return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x] : CLEAR;
   }

   set(x: number, y: number, c: string | null): this {
      const i = Math.round(x);
      const j = Math.round(y);
      if (i >= 0 && j >= 0 && i < this.w && j < this.h) this.px[j * this.w + i] = c ? pack(c) : CLEAR;
      return this;
   }

   rect(x: number, y: number, w: number, h: number, c: string | null): this {
      const x0 = Math.max(0, Math.round(x));
      const y0 = Math.max(0, Math.round(y));
      const x1 = Math.min(this.w, Math.round(x + w));
      const y1 = Math.min(this.h, Math.round(y + h));
      const v = c ? pack(c) : CLEAR;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) this.px[j * this.w + i] = v;
      return this;
   }

   /** Filled ellipse; a pixel is in when its centre is. `only` = paint only over pixels already filled. */
   ellipse(cx: number, cy: number, rx: number, ry: number, c: string | null, only = false): this {
      if (rx <= 0 || ry <= 0) return this;
      const v = c ? pack(c) : CLEAR;
      const y0 = Math.max(0, Math.floor(cy - ry));
      const y1 = Math.min(this.h - 1, Math.ceil(cy + ry));
      const x0 = Math.max(0, Math.floor(cx - rx));
      const x1 = Math.min(this.w - 1, Math.ceil(cx + rx));
      for (let j = y0; j <= y1; j++) {
         const dy = (j + 0.5 - cy) / ry;
         for (let i = x0; i <= x1; i++) {
            const dx = (i + 0.5 - cx) / rx;
            if (dx * dx + dy * dy > 1) continue;
            const k = j * this.w + i;
            if (only && this.px[k] === CLEAR) continue;
            this.px[k] = v;
         }
      }
      return this;
   }

   /** A line of round dots `thick` pixels wide. */
   line(x0: number, y0: number, x1: number, y1: number, c: string | null, thick = 1): this {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2));
      for (let s = 0; s <= n; s++) {
         const x = x0 + ((x1 - x0) * s) / n;
         const y = y0 + ((y1 - y0) * s) / n;
         if (thick <= 1) this.set(Math.floor(x), Math.floor(y), c);
         else this.ellipse(x, y, thick / 2, thick / 2, c);
      }
      return this;
   }

   /** Filled polygon (even-odd), pixel centres. */
   poly(pts: readonly Point[], c: string | null): this {
      if (pts.length < 3) return this;
      const v = c ? pack(c) : CLEAR;
      let ymin = Infinity;
      let ymax = -Infinity;
      for (const p of pts) {
         ymin = Math.min(ymin, p[1]);
         ymax = Math.max(ymax, p[1]);
      }
      const xs: number[] = [];
      for (let j = Math.max(0, Math.floor(ymin)); j <= Math.min(this.h - 1, Math.ceil(ymax)); j++) {
         const y = j + 0.5;
         xs.length = 0;
         for (let k = 0; k < pts.length; k++) {
            const a = pts[k];
            const b = pts[(k + 1) % pts.length];
            if (a[1] <= y === b[1] <= y) continue;
            xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
         }
         xs.sort((p, q) => p - q);
         for (let k = 0; k + 1 < xs.length; k += 2) {
            const i0 = Math.max(0, Math.ceil(xs[k] - 0.5));
            const i1 = Math.min(this.w - 1, Math.floor(xs[k + 1] - 0.5));
            for (let i = i0; i <= i1; i++) this.px[j * this.w + i] = v;
         }
      }
      return this;
   }

   /** Copy another grid onto this one (clear pixels are skipped); flip mirrors it left to right. */
   blit(src: Grid, dx: number, dy: number, flip = false): this {
      const ox = Math.round(dx);
      const oy = Math.round(dy);
      for (let j = 0; j < src.h; j++) {
         const y = oy + j;
         if (y < 0 || y >= this.h) continue;
         for (let i = 0; i < src.w; i++) {
            const v = src.px[j * src.w + (flip ? src.w - 1 - i : i)];
            if (v === CLEAR) continue;
            const x = ox + i;
            if (x >= 0 && x < this.w) this.px[y * this.w + x] = v;
         }
      }
      return this;
   }

   /** Swap one colour for another everywhere. */
   swap(from: string, to: string | null): this {
      const a = pack(from);
      const b = to ? pack(to) : CLEAR;
      for (let i = 0; i < this.px.length; i++) if (this.px[i] === a) this.px[i] = b;
      return this;
   }

   /**
    * A one-pixel outline around the shape, painted on the clear pixels that touch it (so leave a 1 px margin).
    * `c` = one colour, or a function of the touching pixel's colour (a darker shade of it reads softer).
    */
   outline(c: string | ((near: number) => number), diagonal = false): this {
      const src = this.px.slice();
      const w = this.w;
      const h = this.h;
      const fixed = typeof c === 'string' ? pack(c) : 0;
      for (let j = 0; j < h; j++)
         for (let i = 0; i < w; i++) {
            const k = j * w + i;
            if (src[k] !== CLEAR) continue;
            let near = 0;
            if (i > 0 && src[k - 1]) near = src[k - 1];
            else if (i < w - 1 && src[k + 1]) near = src[k + 1];
            else if (j > 0 && src[k - w]) near = src[k - w];
            else if (j < h - 1 && src[k + w]) near = src[k + w];
            else if (diagonal) {
               if (i > 0 && j > 0 && src[k - w - 1]) near = src[k - w - 1];
               else if (i < w - 1 && j > 0 && src[k - w + 1]) near = src[k - w + 1];
               else if (i > 0 && j < h - 1 && src[k + w - 1]) near = src[k + w - 1];
               else if (i < w - 1 && j < h - 1 && src[k + w + 1]) near = src[k + w + 1];
            }
            if (near) this.px[k] = typeof c === 'string' ? fixed : c(near);
         }
      return this;
   }

   /** A new grid with `m` clear pixels added on every side (room for an outline). */
   pad(m = 1): Grid {
      const g = new Grid(this.w + m * 2, this.h + m * 2);
      return g.blit(this, m, m);
   }

   /** The smallest box holding every filled pixel, or null when empty. */
   bounds(): { x: number; y: number; w: number; h: number } | null {
      let x0 = this.w;
      let y0 = this.h;
      let x1 = -1;
      let y1 = -1;
      for (let j = 0; j < this.h; j++)
         for (let i = 0; i < this.w; i++)
            if (this.px[j * this.w + i]) {
               if (i < x0) x0 = i;
               if (i > x1) x1 = i;
               if (j < y0) y0 = j;
               if (j > y1) y1 = j;
            }
      return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
   }

   /** A canvas holding this picture at 1 pixel per cell, or null where there is no canvas (tests, old browsers). */
   toCanvas(): HTMLCanvasElement | null {
      if (typeof document === 'undefined') return null;
      try {
         const cv = document.createElement('canvas');
         cv.width = this.w;
         cv.height = this.h;
         const x = cv.getContext('2d');
         if (!x) return null;
         const im = x.createImageData(this.w, this.h);
         new Uint32Array(im.data.buffer).set(this.px);
         x.putImageData(im, 0, 0);
         return cv;
      } catch {
         return null;
      }
   }
}

/** A darker, slightly purple shade of a packed pixel: the soft outline colour for whatever it touches. */
export function shadeOf(near: number, keep = 0.42): number {
   const r = Math.round((near & 255) * keep + 30 * (1 - keep));
   const g = Math.round(((near >> 8) & 255) * keep + 20 * (1 - keep));
   const b = Math.round(((near >> 16) & 255) * keep + 46 * (1 - keep));
   return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/**
 * Pixel art written as text: one string per row, one character per pixel, '.' or ' ' = clear, any other
 * character looked up in `pal`. Rows may be ragged; the widest sets the width.
 */
export function fromRows(rows: readonly string[], pal: Readonly<Record<string, string>>): Grid {
   const w = rows.reduce((m, r) => Math.max(m, r.length), 1);
   const g = new Grid(w, rows.length);
   rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
         const ch = row[i];
         if (ch === '.' || ch === ' ') continue;
         const c = pal[ch];
         if (c) g.set(i, j, c);
      }
   });
   return g;
}

/** A finished picture: its canvas (null without one), size, and where its feet / anchor point is. */
export type Frame = { cv: HTMLCanvasElement | null; w: number; h: number; ax: number; ay: number };

const FRAMES = new Map<string, Frame>();
/** Make a picture once per key and keep it. `ax`, `ay` default to bottom centre (feet). */
export function frame(key: string, make: () => Grid, ax?: number, ay?: number): Frame {
   let f = FRAMES.get(key);
   if (!f) {
      const g = make();
      f = { cv: g.toCanvas(), w: g.w, h: g.h, ax: ax ?? Math.floor(g.w / 2), ay: ay ?? g.h };
      FRAMES.set(key, f);
   }
   return f;
}

/** Draw a frame with its anchor at (x, y), whole pixels only. flip mirrors it about the anchor. */
export function put(x2d: CanvasRenderingContext2D, f: Frame, x: number, y: number, flip = false): void {
   if (!f.cv) return;
   const px = Math.round(x);
   const py = Math.round(y);
   if (!flip) x2d.drawImage(f.cv, px - f.ax, py - f.ay);
   else {
      x2d.save();
      x2d.translate(px, 0);
      x2d.scale(-1, 1);
      x2d.drawImage(f.cv, -(f.w - f.ax), py - f.ay);
      x2d.restore();
   }
}
