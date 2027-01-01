// Her photo, which is also the poster: 1080 x 1350, drawn on the phone from the backdrop, her dressed Moodeng (close-up with a
// pose, or standing on the stage) and three short texts. Nothing is uploaded.
import type { Layer } from '@/views/pandesal/dress/layers';
import { DRESS_ART, layersOf, stack } from '@/views/pandesal/dress/model';
import { POSES } from '@/views/pandesal/dress/poses';
import type { DressWorn } from '@/views/pandesal/types';

export const POSTER = { w: 1080, h: 1350 } as const;
export const BACKDROPS = [1, 2, 3] as const;
export type Backdrop = (typeof BACKDROPS)[number];
export type PosterSpec = {
   worn: DressWorn;
   pose: string;
   full: boolean;
   backdrop: Backdrop;
   /** Her name, the line, and the address under it. */
   title: string;
   line: string;
   link: string;
};

const LOGO = '/brand/moodeng-logo.webp';
const FONT = 'ui-rounded, "SF Pro Rounded", Nunito, "Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif';
/** Where the name ends, where the cream band begins, and where her feet stand on the round stage. */
const NAME_Y = 280;
const TOP = 346;
const BAND = 1150;
const FEET = 1086;
const INK: Record<Backdrop, string> = { 1: '#4a2b12', 2: '#1f2450', 3: '#fff1cf' };
/** In the doll's canvas: her middle, where the close-up ends, and her soles. */
const MIDDLE = 310;
const CUT = 500;
const SOLES = 710;

/**
 * The close-up, from back to front: her shoulders, the blouse, pearls and what hangs round her neck, her head with its face, the
 * hat, the pearl earrings, and her paws over everything. What she holds and wears on her arms is not in it: the pose moves them.
 */
export const closeUp = (worn: DressWorn, pose: string): Layer[] =>
   [
      ...(POSES[pose] ?? POSES['pose-smile']),
      ...[worn.top, worn.neck, worn.head, worn.hands === 'hands-pearls' ? worn.hands : undefined].flatMap((id) => (id ? layersOf(id) : []))
   ].sort((a, b) => a[1] - b[1]);

export const layersFor = (s: Pick<PosterSpec, 'worn' | 'pose' | 'full'>): Layer[] =>
   s.full ? stack(s.worn).map((d) => d.layer) : closeUp(s.worn, s.pose);

/** How large, and where the canvas' corner lies, so that a tall crown stays under the name. */
export const placeIn = (layers: readonly Layer[], full: boolean) => {
   const top = Math.min(...layers.map((l) => l[3]));
   const scale = full ? Math.min(1.24, (FEET - TOP) / (SOLES - top)) : Math.min(2.05, (BAND - TOP) / (CUT - top));
   return { scale, x: POSTER.w / 2 - MIDDLE * scale, y: full ? FEET - SOLES * scale : BAND - CUT * scale };
};

const pictures = new Map<string, Promise<HTMLImageElement>>();
const load = (src: string): Promise<HTMLImageElement> => {
   let p = pictures.get(src);
   if (!p) {
      p = new Promise((resolve, reject) => {
         const img = new Image();
         img.onload = () => resolve(img);
         img.onerror = () => reject(new Error(`no picture: ${src}`));
         img.src = src;
      });
      p.catch(() => pictures.delete(src)); // tried again next time
      pictures.set(src, p);
   }
   return p;
};

/** The largest letters, from `size` down, that keep `text` inside `width`. */
const fit = (ctx: CanvasRenderingContext2D, text: string, size: number, weight: number, width: number) => {
   ctx.font = `${weight} ${size}px ${FONT}`;
   const w = ctx.measureText(text).width;
   if (w > width) ctx.font = `${weight} ${Math.floor((size * width) / w)}px ${FONT}`;
};

/** Draws it. `current` is asked once the pictures are there: false = something newer is being drawn, and this one stops. */
export async function drawPoster(canvas: HTMLCanvasElement, s: PosterSpec, current: () => boolean = () => true): Promise<boolean> {
   const layers = layersFor(s);
   const [back, logo, ...pics] = await Promise.all([
      load(DRESS_ART(`bg-${s.backdrop}`)),
      load(LOGO),
      ...layers.map((l) => load(DRESS_ART(l[0])))
   ]);
   if (!current()) return false;
   canvas.width = POSTER.w;
   canvas.height = POSTER.h;
   const ctx = canvas.getContext('2d');
   if (!ctx) throw new Error('no canvas');
   ctx.imageSmoothingQuality = 'high';
   ctx.drawImage(back, 0, 0, POSTER.w, POSTER.h);
   const { scale, x, y } = placeIn(layers, s.full);
   if (s.full) {
      // what her feet throw on the stage
      ctx.save();
      ctx.translate(POSTER.w / 2, FEET - 8);
      ctx.scale(1, 0.16);
      const r = 190 * scale;
      const shade = ctx.createRadialGradient(0, 0, r * 0.55, 0, 0, r);
      shade.addColorStop(0, 'rgba(40,22,48,.42)');
      shade.addColorStop(1, 'rgba(40,22,48,0)');
      ctx.fillStyle = shade;
      ctx.fillRect(-r, -r, 2 * r, 2 * r);
      ctx.restore();
   }
   layers.forEach((l, i) => ctx.drawImage(pics[i], x + l[2] * scale, y + l[3] * scale, l[4] * scale, l[5] * scale));
   // her name
   ctx.textAlign = 'center';
   ctx.textBaseline = 'middle';
   ctx.fillStyle = INK[s.backdrop];
   fit(ctx, s.title, 108, 900, 690);
   ctx.fillText(s.title, POSTER.w / 2, NAME_Y);
   // the cream band, stitched on like the cloth of her stage
   ctx.fillStyle = '#fff6e4';
   ctx.fillRect(0, BAND, POSTER.w, POSTER.h - BAND);
   ctx.strokeStyle = '#c99a55';
   ctx.lineWidth = 5;
   ctx.lineCap = 'round';
   ctx.setLineDash([22, 16]);
   ctx.beginPath();
   ctx.moveTo(18, BAND + 15);
   ctx.lineTo(POSTER.w - 18, BAND + 15);
   ctx.stroke();
   ctx.setLineDash([]);
   const words = POSTER.w - 52 - 52 - 132 - 24;
   ctx.textAlign = 'left';
   ctx.fillStyle = '#3a2416';
   fit(ctx, s.line, 48, 900, words);
   ctx.fillText(s.line, 52, 1229);
   ctx.fillStyle = '#4a35c9';
   fit(ctx, s.link, 38, 800, words);
   ctx.fillText(s.link, 52, 1294);
   const lw = 132;
   const lh = (lw * logo.naturalHeight) / logo.naturalWidth;
   ctx.drawImage(logo, POSTER.w - 52 - lw, (BAND + 20 + POSTER.h - lh) / 2, lw, lh);
   return true;
}

export const toPng = (canvas: HTMLCanvasElement): Promise<Blob> =>
   new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));
