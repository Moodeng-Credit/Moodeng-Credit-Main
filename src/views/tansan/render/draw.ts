// Canvas drawing helpers shared by the four game renderers (prototype sprite / pill / label / stalk / cover).
// Drawing only: nothing here reads input or changes a sim.

import { ASSET } from '@/views/tansan/config';

const IMGS = new Map<string, HTMLImageElement>();
/** One shared image per file; `onLoad` redraws a still frame when it arrives. */
export function img(name: string, onLoad?: () => void): HTMLImageElement | null {
   if (typeof Image === 'undefined') return null;
   let i = IMGS.get(name);
   if (!i) {
      i = new Image();
      i.decoding = 'async';
      i.src = ASSET(name);
      IMGS.set(name, i);
   }
   if (onLoad && !i.complete) i.addEventListener('load', onLoad, { once: true });
   return i;
}
export const ready = (i: HTMLImageElement | null | undefined): i is HTMLImageElement => Boolean(i && i.complete && i.naturalWidth > 0);
export const preload = (names: string[]) => names.forEach((n) => img(n));

export const FONT = 'ui-rounded,"SF Pro Rounded","Nunito","Segoe UI",system-ui,sans-serif';
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export type Ctx = CanvasRenderingContext2D;

/** Image standing on (cx, by), h tall, optional flip/squash and rotation. */
export function sprite(x: Ctx, i: HTMLImageElement | null, cx: number, by: number, h: number, sx = 1, sy = 1, rot = 0) {
   if (!ready(i)) return;
   const w = (h * i.naturalWidth) / i.naturalHeight;
   x.save();
   x.translate(cx, by);
   if (rot) x.rotate(rot);
   x.scale(sx, sy);
   x.drawImage(i, -w / 2, -h, w, h);
   x.restore();
}

export function rr(x: Ctx, a: number, b: number, w: number, h: number, r: number) {
   x.beginPath();
   x.moveTo(a + r, b);
   x.arcTo(a + w, b, a + w, b + h, r);
   x.arcTo(a + w, b + h, a, b + h, r);
   x.arcTo(a, b + h, a, b, r);
   x.arcTo(a, b, a + w, b, r);
   x.closePath();
}

export function label(x: Ctx, s: string, cx: number, cy: number, size: number, fill: string, stroke?: string) {
   x.font = `900 ${size}px ${FONT}`;
   x.textAlign = 'center';
   x.textBaseline = 'middle';
   if (stroke) {
      x.lineJoin = 'round';
      x.lineWidth = Math.max(3, size / 6);
      x.strokeStyle = stroke;
      x.strokeText(s, cx, cy);
   }
   x.fillStyle = fill;
   x.fillText(s, cx, cy);
}

export function pill(x: Ctx, s: string, cx: number, cy: number, size: number, bg: string, fg: string) {
   x.font = `900 ${size}px ${FONT}`;
   const w = x.measureText(s).width + size * 0.9;
   x.fillStyle = bg;
   rr(x, cx - w / 2, cy - size * 0.75, w, size * 1.5, size * 0.75);
   x.fill();
   x.fillStyle = fg;
   x.textAlign = 'center';
   x.textBaseline = 'middle';
   x.fillText(s, cx, cy + 0.5);
}

export function stalk(x: Ctx, cx: number, y0: number, y1: number, th: number) {
   if (y1 - y0 < 2) return;
   const g = x.createLinearGradient(cx - th / 2, 0, cx + th / 2, 0);
   g.addColorStop(0, '#8fcf5e');
   g.addColorStop(0.4, '#b9e37a');
   g.addColorStop(1, '#5fa53c');
   x.fillStyle = g;
   rr(x, cx - th / 2, y0, th, y1 - y0, Math.min(th / 2, 5));
   x.fill();
   x.strokeStyle = 'rgba(50,110,40,.6)';
   x.lineWidth = 2;
   for (let y = y1 - 30; y > y0 + 6; y -= 34) {
      x.beginPath();
      x.moveTo(cx - th / 2, y);
      x.lineTo(cx + th / 2, y);
      x.stroke();
   }
}

/** Fill W × H with an image like CSS cover; ay = vertical anchor (1 = bottom). */
export function cover(x: Ctx, i: HTMLImageElement | null, W: number, H: number, ay = 1): boolean {
   if (!ready(i)) return false;
   const k = Math.max(W / i.naturalWidth, H / i.naturalHeight);
   const w = i.naturalWidth * k;
   const h = i.naturalHeight * k;
   x.drawImage(i, (W - w) / 2, (H - h) * ay, w, h);
   return true;
}

export type Banner = 'n3' | 'n2' | 'n1' | 'go' | 'time' | 'oops' | null;
export function banner(x: Ctx, b: Banner, words: { go: string; time: string; oops: string }, W: number, H: number) {
   if (!b) return;
   const s = b === 'n3' ? '3' : b === 'n2' ? '2' : b === 'n1' ? '1' : words[b];
   pill(x, s, W / 2, H * 0.3, 30, 'rgba(255,255,255,.94)', '#4a35c9');
}
