// TUG OF WAR vs the shark (prototype Tug): 8 s. One swipe to the right of at least 40 px within 400 ms = one
// pull; one pull per touch however long the swipe; backwards never counts (measuring starts again from there);
// too slow starts measuring again from where the finger is. At most 8 pulls a second. Tap version: each tap
// on Pull is one pull, same cap. Event times are passed in (ms), so the sim never reads a clock.

import { DT, RACES, TUG } from '@/views/tansan/config';
import { createRace, type RivalPace } from '@/views/tansan/sims/race';

type Stroke = { x0: number; t0: number; counted: boolean };

export type TugSim = ReturnType<typeof createTug>;

export function createTug(rivals: RivalPace[], opts: { tapMode?: boolean } = {}) {
   const core = createRace('tug', rivals);
   const strokes = new Map<number, Stroke>();
   const S = { tapMode: Boolean(opts.tapMode), lurch: 0, shark: null as boolean | null };

   const pull = (k: string) => {
      if (core.count(k)) {
         S.lurch = 1;
         return true;
      }
      return false;
   };
   /** Finger down at client x (px) at time ms. */
   const down = (id: number, x: number, ms: number) => {
      if (S.tapMode) return;
      strokes.set(id, { x0: x, t0: ms, counted: false });
   };
   /** Finger moved. Returns true when this move made a pull. */
   const move = (id: number, x: number, ms: number) => {
      const s = strokes.get(id);
      if (!s || s.counted || S.tapMode) return false;
      if (x < s.x0) {
         s.x0 = x;
         s.t0 = ms;
         return false;
      }
      if (ms - s.t0 > TUG.swipeMs) {
         s.x0 = x;
         s.t0 = ms;
         return false;
      }
      if (x - s.x0 >= TUG.swipePx) {
         s.counted = true;
         return pull('swipe');
      }
      return false;
   };
   const up = (id: number) => {
      strokes.delete(id);
   };
   /** The tap version's Pull button. */
   const act = () => (S.tapMode ? pull('pull') : false);
   /** Where the flag is: -1 shark winning .. +1 Moodeng winning. */
   const flag = () => Math.max(-1, Math.min(1, (core.R.score - TUG.shark * Math.max(0, Math.min(core.R.secs, core.R.t))) / 9));
   const step = (dt: number = DT) => {
      const was = core.R.over;
      core.base(dt);
      S.lurch = Math.max(0, S.lurch - dt * 7);
      if (core.R.over && !was) S.shark = core.R.score > TUG.shark * core.R.secs;
   };
   return { game: 'tug' as const, core, S, step, down, move, up, act, flag };
}

/** Out of the race the shark comes out when the pulls beat its pace (display line only, from the final score). */
export const sharkPulledOut = (score: number) => score > TUG.shark * RACES.tug.secs;
