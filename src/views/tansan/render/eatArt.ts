// What Bangka Race's pixel scene is laid out and dressed with: how it sits over the canvas so the play field lands on
// whole art pixels, and the fiesta flags. Picture only: nothing here reads input or changes a sim. (The three races in
// the picker are felt characters now, see felt.ts.)
import { type Frame, type Grid, mix } from '@/games/pixel/grid';
import { C } from '@/games/pixel/palette';
import type { Ctx } from '@/games/pixel/stage';

/** A set of pictures asked for by number: each is made once and kept, and looking one up makes nothing new. */
export function kept(make: (i: number) => Frame): (i: number) => Frame {
   const have: (Frame | undefined)[] = [];
   return (i) => (have[i] ??= make(i));
}

/** Screen (logical) units per art pixel: the 320-wide field is 160 art pixels. */
export const U = 2;

/**
 * Where a scene sits on the canvas. The play field starts at logical (ox, oy), which is rarely a whole art
 * pixel, so the scene is drawn shifted by (sx, sy) (less than one art pixel, up and left) and is that much
 * bigger; the field's corner is then art pixel (fx, fy) exactly, and art x = fx + logical x / U.
 */
export type Fit = { sx: number; sy: number; fx: number; fy: number };
export const newFit = (): Fit => ({ sx: -U, sy: -U, fx: 1, fy: 1 });
export function fitScene(f: Fit, ox: number, oy: number): void {
   f.fx = Math.floor(ox / U) + 1;
   f.fy = Math.floor(oy / U) + 1;
   f.sx = ox - f.fx * U;
   f.sy = oy - f.fy * U;
}
/** The field's art column for a scene `w` art pixels wide (the same number fitScene gives; used by painters). */
export const fieldX = (w: number) => Math.floor((w - 161) / 2) + 1;


export const FLAGS = [C.chili, C.gold, '#4a9cc7', '#f2a7b5', '#9bd35a', '#f6efdc'] as const;
const FLAG_SHADE = FLAGS.map((f) => mix(f, C.ink, 0.25));
/** How low a string hung from height y0 to height y1 is at u (0..1) of its length. */
export const sagAt = (u: number, y0: number, y1: number, sag: number) => y0 + (y1 - y0) * u + sag * 4 * u * (1 - u);
/** The fiesta flags along a hung string (the string itself is part of the painted background). */
export function drawFlags(c: Ctx, x0: number, x1: number, y0: number, y1: number, sag: number, t: number, rm: boolean, gap = 9): void {
   const n = Math.max(1, Math.floor((x1 - x0) / gap));
   for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const x = Math.round(x0 + (x1 - x0) * u);
      const y = Math.round(sagAt(u, y0, y1, sag)) + 1;
      const k = i % FLAGS.length;
      // the tip swings a pixel either way in the breeze
      const wave = rm ? 0 : Math.round(Math.sin(t * 3.2 + i * 1.3));
      c.fillStyle = FLAGS[k];
      c.fillRect(x - 3, y, 7, 1);
      c.fillRect(x - 2, y + 1, 5, 2);
      c.fillRect(x - 1 + (wave > 0 ? 1 : 0), y + 3, 3, 2);
      c.fillRect(x + wave, y + 5, 1, 2);
      c.fillStyle = FLAG_SHADE[k];
      c.fillRect(x + 2, y + 1, 1, 2);
      c.fillRect(x + 1 + (wave > 0 ? 1 : 0), y + 3, 1, 2);
   }
}
/** The string for drawFlags, painted once into a background. */
export function paintString(g: Grid, x0: number, x1: number, y0: number, y1: number, sag: number, color: string): void {
   for (let x = x0; x <= x1; x++) g.set(x, Math.round(sagAt((x - x0) / Math.max(1, x1 - x0), y0, y1, sag)), color);
}
