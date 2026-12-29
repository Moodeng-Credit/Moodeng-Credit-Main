/**
 * A "film" is one picture that holds many small frames in a grid (a sprite sheet). Playing it means
 * showing one frame after the other. This file turns the list of frames into plain CSS keyframes, so
 * the browser plays it by itself (no timers, no library) and it keeps moving while the page is busy.
 */

/** One step of a film: a frame number, or [frame number, how long it stays in milliseconds]. */
export type FilmStep = number | readonly [frame: number, holdMs: number];

export type FilmScene = {
   /** Short name, also the name of the CSS animation. Letters, digits and dashes only. */
   name: string;
   /** The sheet with all frames. */
   src: string;
   /** One still frame: shown at once while the sheet loads (the first frame of the film). */
   first: string;
   /** One still frame for people who turned motion off (the frame that tells the story best). */
   still: string;
   /** Size of one frame in the sheet, in sheet pixels. */
   w: number;
   h: number;
   /** What `size` measures, in sheet pixels. Left out: the standing hippo (the same in every hippo scene). */
   unit?: number;
   /** Frames per row, and rows, in the sheet. */
   cols: number;
   rows: number;
   /** The frames to show, in order. Frame numbers start at 0. */
   steps: readonly FilmStep[];
   /** Frames a second for steps without their own time. */
   fps: number;
   /** true: starts again after the last step. false: plays once and stays on the last frame. */
   loop: boolean;
};

export type FilmTimeline = { name: string; css: string; totalMs: number; lastFrame: number };

const frameOf = (step: FilmStep) => (typeof step === 'number' ? step : step[0]);
const round = (value: number) => Math.round(value * 1000) / 1000;

/** Where a frame sits in the sheet, as a CSS move of the sheet (percent of the whole sheet). */
export function frameTransform(scene: Pick<FilmScene, 'cols' | 'rows'>, frame: number): string {
   const col = frame % scene.cols;
   const row = Math.floor(frame / scene.cols);
   return `translate3d(${round((-col * 100) / scene.cols)}%, ${round((-row * 100) / scene.rows)}%, 0)`;
}

/** The CSS keyframes that play a scene. Each frame stays until the next one starts (no sliding). */
export function filmTimeline(scene: FilmScene): FilmTimeline {
   const frameMs = 1000 / scene.fps;
   const times = scene.steps.map((step) => (typeof step === 'number' ? frameMs : step[1]));
   const totalMs = times.reduce((sum, ms) => sum + ms, 0);
   const lastFrame = frameOf(scene.steps[scene.steps.length - 1]);
   const lines: string[] = [];
   let at = 0;
   scene.steps.forEach((step, index) => {
      lines.push(`${round((at / totalMs) * 100)}% { transform: ${frameTransform(scene, frameOf(step))}; }`);
      at += times[index];
   });
   // The end: a film that plays once rests on its last frame.
   lines.push(`100% { transform: ${frameTransform(scene, lastFrame)}; }`);
   const name = `moodeng-film-${scene.name}`;
   return { name, css: `@keyframes ${name} { ${lines.join(' ')} }`, totalMs: Math.round(totalMs), lastFrame };
}
