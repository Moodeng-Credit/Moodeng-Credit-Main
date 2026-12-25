// Who is in the lagoon and how each one is drawn: Moodeng, the sharks, the four snacks.
// lagoon.ts only ever calls the functions here, so changing where a character's pictures come from is a change
// in this file alone. All of them are the code-drawn characters in src/games/pixel; no picture files are loaded.
import { food, type FoodKind } from '@/games/pixel/art/props';
import { MOO_CLIPS, type MooClip, moodeng, moodengAt, type MooFacing } from '@/games/pixel/chars/moodeng';
import { shark, SHARK_CLIPS, sharkAt, type SharkClip, type SharkFacing } from '@/games/pixel/chars/shark';
import { type Frame, put } from '@/games/pixel/grid';
import { type Ctx, putSoft } from '@/games/pixel/stage';
import type { Dir, Food } from '@/lib/sharkChomp';

export type HippoClip = 'idle' | 'walk' | 'chomp' | 'munch' | 'hurt' | 'cheer' | 'sad';

const viewOf = (d: Dir): 'down' | 'up' | 'side' => (d === 'up' || d === 'down' ? d : 'side');
/** Clips that need her face are never shown from behind. */
const FACE_US: Partial<Record<HippoClip, true>> = { munch: true, cheer: true, sad: true };

// A thin cream line round her, so the eye finds her at once among grey sharks and rocks, by day or by night.
const RIM = '#fff4d6';
const RIMMED = new Map<Frame, Frame>();
function rimmed(f: Frame): Frame {
   let r = RIMMED.get(f);
   if (r) return r;
   r = f;
   if (f.cv && typeof document !== 'undefined') {
      const tint = document.createElement('canvas');
      const out = document.createElement('canvas');
      tint.width = f.w;
      tint.height = f.h;
      out.width = f.w + 2;
      out.height = f.h + 1;
      const tx = tint.getContext('2d');
      const ox = out.getContext('2d');
      if (tx && ox) {
         tx.drawImage(f.cv, 0, 0);
         tx.globalCompositeOperation = 'source-in';
         tx.fillStyle = RIM;
         tx.fillRect(0, 0, f.w, f.h);
         ox.drawImage(tint, 0, 1);
         ox.drawImage(tint, 2, 1);
         ox.drawImage(tint, 1, 0);
         ox.drawImage(f.cv, 1, 1);
         r = { cv: out, w: out.width, h: out.height, ax: f.ax + 1, ay: f.ay + 1 };
      }
   }
   RIMMED.set(f, r);
   return r;
}

/**
 * Moodeng with her feet at (x, feet). `left` = the side she last swam toward (her side pictures face right).
 * sx / sy squash her from the feet, lean tips her head (art pixels).
 */
export function drawHippo(
   c: Ctx,
   x: number,
   feet: number,
   facing: Dir,
   left: boolean,
   clip: HippoClip,
   sec: number,
   sx = 1,
   sy = 1,
   lean = 0
): void {
   const view: MooFacing = FACE_US[clip] ? (facing === 'up' || clip !== 'munch' ? 'down' : viewOf(facing)) : viewOf(facing);
   const flip = view === 'side' && left;
   putSoft(c, rimmed(moodengAt(view, clip, sec, 'S')), x, feet, sx, sy, flip ? -lean : lean, flip);
}

/** A shark with its feet at (x, feet), swimming toward `facing`. */
export function drawShark(c: Ctx, x: number, feet: number, facing: Dir, clip: SharkClip, sec: number): void {
   put(c, sharkAt(viewOf(facing), clip, sec), x, feet, facing === 'left');
}

const SNACK: Record<Food, FoodKind> = { pandesal: 'pandesal', mango: 'mango', halohalo: 'haloHalo', turon: 'turon' };
/** A snack with its middle at (x, y), with a white edge so it is found at a glance. */
export function drawFood(c: Ctx, kind: Food, x: number, y: number): void {
   put(c, food(SNACK[kind], true), x, y);
}

// ── made ahead of time ────────────────────────────────────────────────────────────────────────────
// Every picture is drawn once, on first use. Asking for them a few at a time while the start card is up means the
// first bite of the game does not have to wait for its frames.
const VIEWS = ['down', 'side', 'up'] as const satisfies readonly (MooFacing & SharkFacing)[];
const MOO: readonly MooClip[] = ['walk', 'chomp', 'idle', 'munch', 'hurt', 'cheer', 'sad'];
const SHARK: readonly SharkClip[] = ['walk', 'snap', 'poof', 'idle'];
const TODO: Array<() => Frame> = [];
for (const v of VIEWS) {
   for (const clip of SHARK) for (let i = 0; i < SHARK_CLIPS[clip].frames; i++) TODO.push(() => shark(v, clip, i));
   for (const clip of MOO)
      for (let i = 0; i < MOO_CLIPS[clip].frames; i++)
         if (v === 'down' || (clip !== 'cheer' && clip !== 'sad')) TODO.push(() => rimmed(moodeng(v, clip, i, 'S')));
}
let made = 0;
/** Draw the next few pictures; false once they are all there. */
export function warmCast(ms = 4): boolean {
   const until = performance.now() + ms;
   while (made < TODO.length) {
      TODO[made++]();
      if (performance.now() > until) break;
   }
   return made < TODO.length;
}
