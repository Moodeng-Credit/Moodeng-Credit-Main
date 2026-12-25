// The pixel stage: a scene is drawn small (whole "art pixels") into a hidden canvas and copied to the screen
// as one image with hard edges. Everything in a scene then shares one pixel grid, moving things step in
// whole pixels, and a cheap phone fills a fraction of the screen's real pixels per frame.
// Words and numbers are drawn afterwards on the screen canvas itself, so they stay sharp.

import type { Frame } from '@/games/pixel/grid';

export type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): { cv: HTMLCanvasElement; x: Ctx } | null {
   if (typeof document === 'undefined') return null;
   try {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const x = cv.getContext('2d');
      if (!x) return null;
      x.imageSmoothingEnabled = false;
      return { cv, x };
   } catch {
      return null;
   }
}

export type Stage = {
   /** Draw a scene `unit` screen units per art pixel over (0, 0, W, H) of the screen context. */
   scene: (x: Ctx, W: number, H: number, unit: number, draw: (c: Ctx, w: number, h: number) => void) => void;
   /**
    * A picture that rarely changes (a background): painted once per key + size, then only copied.
    * Returns null where there is no canvas; then paint straight into the scene instead.
    */
   layer: (key: string, w: number, h: number, paint: (c: Ctx, w: number, h: number) => void) => HTMLCanvasElement | null;
};

/**
 * One stage per game view. Where no hidden canvas can be made (tests, very old browsers) the scene is drawn
 * straight onto the screen context, scaled up: same picture, soft edges.
 */
export function createStage(): Stage {
   let buf: { cv: HTMLCanvasElement; x: Ctx } | null | undefined;
   const layers = new Map<string, { cv: HTMLCanvasElement; w: number; h: number }>();
   return {
      scene(x, W, H, unit, draw) {
         const w = Math.max(1, Math.ceil(W / unit));
         const h = Math.max(1, Math.ceil(H / unit));
         if (buf === undefined) buf = makeCanvas(w, h);
         if (!buf) {
            x.save();
            x.scale(unit, unit);
            draw(x, w, h);
            x.restore();
            return;
         }
         if (buf.cv.width !== w || buf.cv.height !== h) {
            buf.cv.width = w;
            buf.cv.height = h;
            buf.x.imageSmoothingEnabled = false;
         }
         buf.x.setTransform(1, 0, 0, 1, 0, 0);
         buf.x.globalAlpha = 1;
         buf.x.globalCompositeOperation = 'source-over';
         buf.x.clearRect(0, 0, w, h);
         draw(buf.x, w, h);
         const smooth = x.imageSmoothingEnabled;
         x.imageSmoothingEnabled = false;
         x.drawImage(buf.cv, 0, 0, w, h, 0, 0, w * unit, h * unit);
         x.imageSmoothingEnabled = smooth;
      },
      layer(key, w, h, paint) {
         const have = layers.get(key);
         if (have && have.w === w && have.h === h) return have.cv;
         const made = makeCanvas(w, h);
         if (!made) return null;
         paint(made.x, w, h);
         layers.set(key, { cv: made.cv, w, h });
         return made.cv;
      }
   };
}

/**
 * A frame drawn soft, like a plush toy: squashed or stretched from the feet and leaning (the head leads or
 * lags), in bands of whole pixels. sx / sy = 1 and lean = 0 is a plain copy. lean = pixels the top shifts.
 */
export function putSoft(c: Ctx, f: Frame, x: number, y: number, sx = 1, sy = 1, lean = 0, flip = false): void {
   if (!f.cv) return;
   const px = Math.round(x);
   const py = Math.round(y);
   const w = Math.max(1, Math.round(f.w * sx));
   const h = Math.max(1, Math.round(f.ay * sy));
   const below = f.h - f.ay;
   const left = px - Math.round(f.ax * sx);
   c.save();
   if (flip) {
      c.translate(px * 2, 0);
      c.scale(-1, 1);
   }
   if (!lean && w === f.w && h === f.ay) c.drawImage(f.cv, left, py - f.ay);
   else {
      const band = 2;
      for (let j = 0; j < h; j += band) {
         // j counts down from the top of the drawn picture; rows nearer the feet shift less
         const s0 = (j / h) * f.ay;
         const s1 = (Math.min(h, j + band) / h) * f.ay;
         const up = 1 - (j + band / 2) / h;
         c.drawImage(f.cv, 0, s0, f.w, Math.max(0.5, s1 - s0), left + Math.round(lean * up), py - h + j, w, Math.min(band, h - j));
      }
      if (below > 0) c.drawImage(f.cv, 0, f.ay, f.w, below, left, py, w, below);
   }
   c.restore();
}

/** A soft round shadow on the ground under something, in art pixels. */
export function shadow(c: Ctx, x: number, y: number, rx: number, ry = Math.max(1, rx * 0.3), alpha = 0.22): void {
   c.fillStyle = `rgba(30,22,52,${alpha})`;
   c.beginPath();
   c.ellipse(Math.round(x), Math.round(y), Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
   c.fill();
}
