// Pictures for the start card, the "sharks got you" card and the snack icons: the same code-drawn characters and
// food as in the lagoon, put together once and kept.
import { hash } from '@/app/chomp/lagoonArt';
import { emote, EMOTE_CLIP } from '@/games/pixel/art/emotes';
import { food, type FoodKind } from '@/games/pixel/art/props';
import { moodeng } from '@/games/pixel/chars/moodeng';
import { sharkTug, type TugPose } from '@/games/pixel/chars/shark';
import { type Frame, frame, Grid, put } from '@/games/pixel/grid';
import type { Food } from '@/lib/sharkChomp';

const W = 150;
const H = 80;
const WATER_Y = 66;

/** A little piece of the lagoon to stand in: sand to the left, water to the right. `n` moves the sparkle. */
const pool = (n: number): Frame =>
   frame(`chomp/card/pool/${n & 1}`, () => {
      const g = new Grid(W, H);
      const cy = WATER_Y + 4;
      g.ellipse(W / 2, cy, 72, 9.5, '#d3bf83');
      g.ellipse(W / 2, cy - 1, 72, 9, '#f0e0ad');
      g.ellipse(W / 2 + 27, cy - 0.5, 43, 7.6, '#f4feff');
      g.ellipse(W / 2 + 28, cy, 41.5, 6.8, '#7dd3e2');
      g.ellipse(W / 2 + 30, cy + 0.5, 34, 5, '#51aed6');
      for (let k = 0; k < 15; k++) {
         const x = Math.floor(W / 2 - 4 + hash(k, n & 1, 4) * 62);
         const y = Math.floor(cy - 4 + hash(k, n & 1, 5) * 9);
         if (g.has(x, y) && g.has(x + 3, y)) g.rect(x, y, 2 + (k & 1), 1, '#d2f3e4');
      }
      for (let k = 0; k < 16; k++) {
         const x = Math.floor(6 + hash(k, 2, 6) * 38);
         const y = Math.floor(cy - 5 + hash(k, 2, 7) * 12);
         if (g.has(x, y)) g.set(x, y, k % 5 ? '#d3bf83' : '#f2a7b5');
      }
      return g;
   });

const KEPT = new Map<string, Frame>();
type Scene = {
   key: string;
   moo: Frame;
   mooX: number;
   pose: TugPose;
   tug: number;
   flip: boolean;
   sharkX: number;
   sink: number;
   ripple: number;
   say?: Frame;
};
function scene(s: Scene): Frame {
   const have = KEPT.get(s.key);
   if (have) return have;
   const made: Frame = { cv: null, w: W, h: H, ax: Math.floor(W / 2), ay: H };
   if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const c = cv.getContext('2d');
      if (c) {
         c.imageSmoothingEnabled = false;
         put(c, pool(s.ripple), Math.floor(W / 2), H);
         const y = WATER_Y + 2 + s.sink;
         // he stands in the water up to his waist, a ring of foam where it meets his suit
         c.save();
         c.beginPath();
         c.rect(0, 0, W, WATER_Y + 3);
         c.clip();
         put(c, sharkTug(s.pose, s.tug), s.sharkX, y, s.flip);
         c.restore();
         const dir = s.flip ? 1 : -1;
         c.fillStyle = '#f4feff';
         c.fillRect(s.sharkX - 17 + (s.ripple & 1), WATER_Y + 3, 31, 1);
         c.fillRect(s.sharkX + dir * 27 - 6, WATER_Y + 3, 11 + (s.ripple & 1), 1);
         c.fillStyle = 'rgba(30,22,52,0.2)';
         c.fillRect(s.mooX - 17, WATER_Y + 4, 34, 2);
         c.fillRect(s.mooX - 13, WATER_Y + 6, 26, 1);
         put(c, s.moo, s.mooX, WATER_Y + 6);
         if (s.say) put(c, s.say, s.sharkX + (s.flip ? 22 : -24), 21);
         made.cv = cv;
      }
   }
   KEPT.set(s.key, made);
   return made;
}

/** Moodeng cheering, the shark next to her not at all sure about this. */
export function heroAt(seconds: number): Frame {
   // a cheer, a big bite his way, a breath
   const t = Math.floor(seconds * 10) % 48;
   const cheer = t < 24;
   const f = cheer ? t % 6 : t < 34 ? Math.min(5, Math.floor((t - 24) / 1.7)) : Math.floor((t - 34) / 2);
   const moo = cheer ? moodeng('down', 'cheer', f, 'L') : t < 34 ? moodeng('side', 'chomp', f, 'L') : moodeng('down', 'idle', f, 'L');
   const scared = !cheer && t < 36;
   const tug = scared ? (t < 27 ? 0 : 1) : 2;
   const ripple = Math.floor(t / 6) & 1;
   const pop = scared ? Math.min(3, t - 24) : -1;
   return scene({
      key: `hero/${cheer ? 'c' : t < 34 ? 'b' : 'i'}${f}/${tug}/${ripple}/${pop}`,
      moo,
      mooX: 44,
      pose: 'yanked',
      tug,
      flip: true,
      sharkX: scared ? 112 : 111,
      sink: scared ? 5 : 7,
      ripple,
      say: pop >= 0 ? emote('sweat', Math.min(EMOTE_CLIP.frames - 1, pop)) : undefined
   });
}

/** The sharks got her: he waves his paper, she is sad. */
export function overAt(seconds: number): Frame {
   const t = Math.floor(seconds * 4) % 8;
   const ripple = (t >> 1) & 1;
   return scene({
      key: `over/${t}`,
      moo: moodeng('down', 'sad', t % 4, 'L'),
      mooX: 44,
      pose: 'smug',
      tug: t % 4,
      flip: true,
      sharkX: 111,
      sink: 0,
      ripple
   });
}

// ── snack icons ────────────────────────────────────────────────────────────────────────────────────
const KIND: Record<Food, FoodKind> = { pandesal: 'pandesal', mango: 'mango', halohalo: 'haloHalo', turon: 'turon' };
const ICON = new Map<Food, string | null>();
/** The lagoon's own drawing of a snack as an <img> source, or null where pictures cannot be drawn. */
export function snackIcon(f: Food): string | null {
   let url = ICON.get(f);
   if (url === undefined) {
      try {
         url = food(KIND[f]).cv?.toDataURL() ?? null;
      } catch {
         url = null;
      }
      ICON.set(f, url);
   }
   return url;
}
