// Light over a pixel scene: the scene itself is flat pixel art; the mood comes from a smooth layer on top.
// A time of day gives a tint and some darkness, lights cut warm holes into it, and a soft vignette frames
// the play field. All of it is drawn on the screen canvas AFTER the stage is copied, in screen units.
// Kept cheap for phones that draw without a graphics chip: every layer is mixed at a quarter size on two small
// hidden canvases (one that shades, one that glows) and each is laid over the picture once a frame.
import type { Ctx } from '@/games/pixel/stage';

export type Light = { x: number; y: number; r: number; color?: string; power?: number };
export type Mood = {
   /** Colour of the shade laid over everything. */
   tint: string;
   /** 0 = bright day (no shade), 1 = the darkest we ever go (still easy to see everything that matters). */
   dark: number;
   /** Warm wash on top (sunset), 0..1. */
   warm?: number;
};

/** Moods by time of day. Play must stay readable in every one: `dark` never goes past 0.5. */
export const MOODS = {
   morning: { tint: '#2a3a6a', dark: 0.06, warm: 0.1 },
   noon: { tint: '#2a3a6a', dark: 0, warm: 0 },
   gold: { tint: '#5a2a4a', dark: 0.14, warm: 0.32 },
   dusk: { tint: '#2b2158', dark: 0.3, warm: 0.16 },
   night: { tint: '#141838', dark: 0.44, warm: 0 }
} as const satisfies Record<string, Mood>;
export type MoodName = keyof typeof MOODS;

const rgba = (hex: string, a: number) => {
   const n = parseInt(hex.slice(1), 16);
   return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** What frames the field besides the lamps. */
export type Sky = {
   /** Darker corners, so the eye stays on the middle: 0..1. */
   edge?: number;
   edgeColor?: string;
   /** Slow slanted shafts of sunlight from the upper left: how bright, 0 = none. */
   shafts?: number;
   /** Seconds, for the drift of the shafts; they stand still (but stay) when `rm`. */
   t?: number;
   rm?: boolean;
};

export type Lighting = { draw: (x: Ctx, W: number, H: number, mood: Mood, lights: readonly Light[], sky?: Sky) => void };

type Sheet = { cv: HTMLCanvasElement; x: Ctx };

function sheet(): Sheet | null {
   if (typeof document === 'undefined') return null;
   try {
      const cv = document.createElement('canvas');
      const x = cv.getContext('2d');
      return x ? { cv, x } : null;
   } catch {
      return null;
   }
}

function fresh(s: Sheet, w: number, h: number): Ctx {
   if (s.cv.width !== w || s.cv.height !== h) {
      s.cv.width = w;
      s.cv.height = h;
   }
   s.x.globalCompositeOperation = 'source-over';
   s.x.clearRect(0, 0, w, h);
   return s.x;
}

/** How many screen units one pixel of the hidden canvases covers. */
const Q = 4;

function shaftsOn(c: Ctx, w: number, h: number, alpha: number, t: number, rm: boolean): void {
   for (let i = 0; i < 3; i++) {
      const drift = rm ? 0 : Math.sin(t * 0.25 + i * 2.1) * w * 0.04;
      const x0 = w * (0.05 + i * 0.3) + drift;
      const wide = w * (0.1 + (i % 2) * 0.05);
      const a = alpha * (rm ? 0.8 : 0.7 + 0.3 * Math.sin(t * 0.6 + i * 1.7));
      const g = c.createLinearGradient(x0, 0, x0 + h * 0.45, h);
      g.addColorStop(0, `rgba(255,236,180,${a})`);
      g.addColorStop(1, 'rgba(255,236,180,0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(x0, 0);
      c.lineTo(x0 + wide, 0);
      c.lineTo(x0 + wide + h * 0.45, h);
      c.lineTo(x0 + h * 0.45, h);
      c.closePath();
      c.fill();
   }
}

/** One per game view (it owns two small hidden canvases). Draws nothing where no hidden canvas can be made. */
export function createLighting(): Lighting {
   let made = false;
   let shade: Sheet | null = null;
   let shine: Sheet | null = null;
   return {
      draw(x, W, H, mood, lights, sky) {
         if (!made) {
            made = true;
            shade = sheet();
            shine = sheet();
         }
         if (!shade || !shine) return;
         const w = Math.max(1, Math.ceil(W / Q));
         const h = Math.max(1, Math.ceil(H / Q));
         const smooth = x.imageSmoothingEnabled;
         x.imageSmoothingEnabled = true;

         // what shades: the dark with a hole for each lamp, the warm wash, the darker corners
         const s = fresh(shade, w, h);
         if (mood.dark > 0.01) {
            s.fillStyle = rgba(mood.tint, Math.min(0.5, mood.dark));
            s.fillRect(0, 0, w, h);
            s.globalCompositeOperation = 'destination-out';
            for (const l of lights) {
               const g = s.createRadialGradient(l.x / Q, l.y / Q, 0, l.x / Q, l.y / Q, Math.max(1, l.r / Q));
               g.addColorStop(0, `rgba(0,0,0,${Math.min(1, l.power ?? 0.9)})`);
               g.addColorStop(1, 'rgba(0,0,0,0)');
               s.fillStyle = g;
               s.fillRect((l.x - l.r) / Q, (l.y - l.r) / Q, (l.r * 2) / Q, (l.r * 2) / Q);
            }
            s.globalCompositeOperation = 'source-over';
         }
         if (mood.warm && mood.warm > 0.01) {
            const g = s.createLinearGradient(0, 0, 0, h);
            g.addColorStop(0, rgba('#ff9a4a', mood.warm * 0.32));
            g.addColorStop(1, rgba('#ff5a7a', mood.warm * 0.1));
            s.fillStyle = g;
            s.fillRect(0, 0, w, h);
         }
         if (sky?.edge) {
            const color = sky.edgeColor ?? '#1d1438';
            const r = Math.hypot(w, h) / 2;
            const g = s.createRadialGradient(w / 2, h / 2, r * 0.55, w / 2, h / 2, r);
            g.addColorStop(0, rgba(color, 0));
            g.addColorStop(1, rgba(color, sky.edge));
            s.fillStyle = g;
            s.fillRect(0, 0, w, h);
         }
         x.drawImage(shade.cv, 0, 0, w, h, 0, 0, w * Q, h * Q);

         // what glows: each lamp's colour, strongest when it is dark, and the shafts of sun; only that part is copied
         const glow = 0.1 + mood.dark * 0.5;
         let x0 = w;
         let y0 = h;
         let x1 = 0;
         let y1 = 0;
         for (const l of lights) {
            if (!l.color || (l.power ?? 0.9) <= 0) continue;
            x0 = Math.min(x0, (l.x - l.r) / Q);
            y0 = Math.min(y0, (l.y - l.r) / Q);
            x1 = Math.max(x1, (l.x + l.r) / Q);
            y1 = Math.max(y1, (l.y + l.r) / Q);
         }
         if (sky?.shafts) {
            x0 = y0 = 0;
            x1 = w;
            y1 = h;
         }
         x0 = Math.max(0, Math.floor(x0));
         y0 = Math.max(0, Math.floor(y0));
         x1 = Math.min(w, Math.ceil(x1));
         y1 = Math.min(h, Math.ceil(y1));
         if (x1 > x0 && y1 > y0) {
            const c = fresh(shine, w, h);
            c.globalCompositeOperation = 'lighter';
            for (const l of lights) {
               if (!l.color || (l.power ?? 0.9) <= 0) continue;
               const g = c.createRadialGradient(l.x / Q, l.y / Q, 0, l.x / Q, l.y / Q, Math.max(1, l.r / Q));
               g.addColorStop(0, rgba(l.color, glow * (l.power ?? 0.9)));
               g.addColorStop(1, rgba(l.color, 0));
               c.fillStyle = g;
               c.fillRect((l.x - l.r) / Q, (l.y - l.r) / Q, (l.r * 2) / Q, (l.r * 2) / Q);
            }
            if (sky?.shafts) shaftsOn(c, w, h, sky.shafts, sky.t ?? 0, sky.rm ?? false);
            const prev = x.globalCompositeOperation;
            x.globalCompositeOperation = 'lighter';
            x.drawImage(shine.cv, x0, y0, x1 - x0, y1 - y0, x0 * Q, y0 * Q, (x1 - x0) * Q, (y1 - y0) * Q);
            x.globalCompositeOperation = prev;
         }
         x.imageSmoothingEnabled = smooth;
      }
   };
}
