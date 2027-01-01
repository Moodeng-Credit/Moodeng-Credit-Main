// The four game pictures, each in its own file: the three races are felt characters on painted places (felt.ts), Bangka
// Race is still a pixel scene. Logical width is always 320; H is
// the play area's height in those units. Reduced motion (rm) keeps everything readable and still playable,
// without bobbing, squash, particles or glow. Particles are picture-only (Math.random is fine here).
import type { DebugBox } from '@/views/tansan/debug';
import { createBangkaScene } from '@/views/tansan/render/bangkaScene';
import { type BiteRenderer, createBiteScene } from '@/views/tansan/render/biteScene';
import { type Ctx, preload } from '@/views/tansan/render/draw';
import { HEADS_URL, keepPictures, picture, type SheetId, sheetUrl, stillUrl } from '@/views/tansan/render/felt';
import { createMunchScene } from '@/views/tansan/render/munchScene';
import { createTugScene } from '@/views/tansan/render/tugScene';
import type { BangkaSim } from '@/views/tansan/sims/bangka';
import { type BiteSim, SIM_H } from '@/views/tansan/sims/bite';
import type { MunchSim } from '@/views/tansan/sims/munch';
import type { TugSim } from '@/views/tansan/sims/tug';

export type Words = { go: string; time: string; oops: string; you: string };
/**
 * W × H = the whole canvas in logical units; the 320-wide play field sits at x = ox (W ≥ 320, H ≥ the game's
 * FIELD_H, see fitField). Backgrounds fill all of W; everything that plays happens inside the field.
 * `boxes` = what was drawn this frame (field units), read by the test harness only.
 */
export type Renderer = { draw: (x: Ctx, W: number, H: number, ox: number) => void; onCount?: () => void; boxes: DebugBox[] };

/** The play field is always 320 logical units wide; the shortest height each game is drawn for. */
export const FIELD_W = 320;
export const FIELD_H: Record<'munch' | 'bite' | 'tug' | 'bangka', number> = { munch: 360, bite: SIM_H, tug: 340, bangka: 380 };

/** Scale so the whole field (FIELD_W × FIELD_H) fits the play area; the field is centred left to right. */
export function fitField(cssW: number, cssH: number, minH: number) {
   const w = Math.max(1, cssW);
   const h = Math.max(1, cssH);
   const k = Math.min(w / FIELD_W, h / minH);
   const W = w / k;
   return { k, W, H: h / k, ox: (W - FIELD_W) / 2 };
}

/** Bamboo Munch: the picture is munchScene.ts. */
export function munchRenderer(sim: MunchSim, rm: boolean, w: Words): Renderer {
   return createMunchScene(sim, rm, w);
}

/** How long a chili knocks her over (sim seconds). GameLayer holds her aims for the same time. */
export { BITE_TUMBLE } from '@/views/tansan/render/biteScene';

/** Moodeng's Big Bite: the picture is biteScene.ts. */
export function biteRenderer(sim: BiteSim, rm: boolean): BiteRenderer {
   return createBiteScene(sim, rm);
}

/** Tug of War: the river bank scene (tugScene.ts). */
export function tugRenderer(sim: TugSim, rm: boolean): Renderer {
   return createTugScene(sim, rm);
}

/** Bangka Race: the river scene (bangkaScene.ts). */
export function bangkaRenderer(sim: BangkaSim, rm: boolean, w: Words): Renderer {
   return createBangkaScene(sim, rm, w);
}

/** What a race draws with. Nothing of it is asked for before the race opens. */
const PICTURES: Partial<Record<keyof typeof FIELD_H, { bg: string; cast: readonly SheetId[]; more: readonly string[] }>> = {
   munch: { bg: 'felt/bg-grove.webp', cast: ['munch', 'pio', 'kiko', 'tala'], more: [] },
   bite: { bg: 'felt/bg-market.webp', cast: ['bite'], more: ['f-loaf.webp', 'f-bamboo.webp', 'f-mango.webp', 'f-kangkong.webp', HEADS_URL, 'h-think.webp'] },
   tug: { bg: 'felt/bg-river.webp', cast: ['tug', 'shark'], more: [HEADS_URL, 'h-star.webp', 'h-think.webp'] }
};
/** Start loading a race's pictures: the place and the stills first, then the frames (never with motion off). */
export function openRace(game: keyof typeof FIELD_H, rm: boolean): void {
   const p = PICTURES[game];
   if (!p) return;
   const names = [p.bg, ...p.cast.map(stillUrl), ...p.more, ...(rm ? [] : p.cast.map(sheetUrl))];
   keepPictures(names);
   names.forEach(picture);
}

/** On the podium the winner plays their own frames. Moodeng eats what the race was about. */
export const WINS: Record<keyof typeof FIELD_H, SheetId> = { munch: 'munch', bite: 'bite', tug: 'munch', bangka: 'munch' };
/** What the finish card and the board show: asked for while the race runs, so that they are there when it ends. */
export const finishPictures = (game: keyof typeof FIELD_H, rm: boolean): string[] => [
   ...new Set(['h-star.webp', 'hop-1.webp', 'h-think.webp', 'roll.webp', ...(['bite', 'pio', 'kiko', 'tala', WINS[game]] as const).map(stillUrl), ...(rm ? [] : [sheetUrl(WINS[game])])])
];
export const loadFinish = (game: keyof typeof FIELD_H, rm: boolean): void => preload(finishPictures(game, rm));
