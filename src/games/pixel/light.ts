// Light over a pixel scene: the scene itself is flat pixel art; the mood comes from a smooth layer on top.
// A time of day gives a tint and some darkness, lights cut warm holes into it, and a soft vignette frames
// the play field. All of it is drawn on the screen canvas AFTER the stage is copied, in screen units.
// Kept cheap for small phones: the dark layer is painted at a quarter size and stretched, a few gradients a frame.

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

export type Lighting = { draw: (x: Ctx, W: number, H: number, mood: Mood, lights: readonly Light[]) => void };

/** One per game view (it owns a small hidden canvas). Draws nothing where no hidden canvas can be made. */
export function createLighting(): Lighting {
   let cv: HTMLCanvasElement | null | undefined;
   let lx: Ctx | null = null;
   const Q = 4;
   return {
      draw(x, W, H, mood, lights) {
         if (cv === undefined) {
            cv = null;
            if (typeof document !== 'undefined') {
               try {
                  const c = document.createElement('canvas');
                  lx = c.getContext('2d');
                  if (lx) cv = c;
               } catch {
                  cv = null;
               }
            }
         }
         if (!cv || !lx) return;
         if (mood.dark > 0.01) {
            const w = Math.max(1, Math.ceil(W / Q));
            const h = Math.max(1, Math.ceil(H / Q));
            if (cv.width !== w || cv.height !== h) {
               cv.width = w;
               cv.height = h;
            }
            lx.globalCompositeOperation = 'source-over';
            lx.clearRect(0, 0, w, h);
            lx.fillStyle = rgba(mood.tint, Math.min(0.5, mood.dark));
            lx.fillRect(0, 0, w, h);
            lx.globalCompositeOperation = 'destination-out';
            for (const l of lights) {
               const g = lx.createRadialGradient(l.x / Q, l.y / Q, 0, l.x / Q, l.y / Q, Math.max(1, l.r / Q));
               g.addColorStop(0, `rgba(0,0,0,${Math.min(1, l.power ?? 0.9)})`);
               g.addColorStop(1, 'rgba(0,0,0,0)');
               lx.fillStyle = g;
               lx.fillRect((l.x - l.r) / Q, (l.y - l.r) / Q, (l.r * 2) / Q, (l.r * 2) / Q);
            }
            x.drawImage(cv, 0, 0, w, h, 0, 0, w * Q, h * Q);
         }
         // coloured glow of each light, strongest when it is dark
         const glow = 0.1 + mood.dark * 0.5;
         if (lights.length) {
            const prev = x.globalCompositeOperation;
            x.globalCompositeOperation = 'lighter';
            for (const l of lights) {
               if (!l.color) continue;
               const g = x.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
               g.addColorStop(0, rgba(l.color, glow * (l.power ?? 0.9)));
               g.addColorStop(1, rgba(l.color, 0));
               x.fillStyle = g;
               x.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
            }
            x.globalCompositeOperation = prev;
         }
         if (mood.warm && mood.warm > 0.01) {
            const g = x.createLinearGradient(0, 0, 0, H);
            g.addColorStop(0, rgba('#ff9a4a', mood.warm * 0.32));
            g.addColorStop(1, rgba('#ff5a7a', mood.warm * 0.1));
            x.fillStyle = g;
            x.fillRect(0, 0, W, H);
         }
      }
   };
}

/** Darker corners, so the eye stays on the middle. strength 0..1. */
export function vignette(x: Ctx, W: number, H: number, strength = 0.35, color = '#1d1438'): void {
   const r = Math.hypot(W, H) / 2;
   const g = x.createRadialGradient(W / 2, H / 2, r * 0.55, W / 2, H / 2, r);
   g.addColorStop(0, rgba(color, 0));
   g.addColorStop(1, rgba(color, strength));
   x.fillStyle = g;
   x.fillRect(0, 0, W, H);
}

/** Slow slanted shafts of sunlight from the upper left. t = seconds; still (but present) when rm. */
export function sunShafts(x: Ctx, W: number, H: number, t: number, rm: boolean, alpha = 0.1): void {
   const prev = x.globalCompositeOperation;
   x.globalCompositeOperation = 'lighter';
   for (let i = 0; i < 3; i++) {
      const drift = rm ? 0 : Math.sin(t * 0.25 + i * 2.1) * W * 0.04;
      const x0 = W * (0.05 + i * 0.3) + drift;
      const wide = W * (0.1 + (i % 2) * 0.05);
      const a = alpha * (rm ? 0.8 : 0.7 + 0.3 * Math.sin(t * 0.6 + i * 1.7));
      const g = x.createLinearGradient(x0, 0, x0 + H * 0.45, H);
      g.addColorStop(0, `rgba(255,236,180,${a})`);
      g.addColorStop(1, 'rgba(255,236,180,0)');
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(x0, 0);
      x.lineTo(x0 + wide, 0);
      x.lineTo(x0 + wide + H * 0.45, H);
      x.lineTo(x0 + H * 0.45, H);
      x.closePath();
      x.fill();
   }
   x.globalCompositeOperation = prev;
}
