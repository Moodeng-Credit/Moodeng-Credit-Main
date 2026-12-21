// A scripted Big Bite player shared by the trace-golden test and the renderer smoke test. It aims under the
// lowest piece it wants (bonus loaves first), eats one chili on purpose when `chili` is set, and stops
// playing at `quitAt` so three pieces land and the round is lost.

import { DT } from '@/views/tansan/config';
import { type BiteSim, createBite, MOUTH_Y } from '@/views/tansan/sims/bite';
import type { RivalPace } from '@/views/tansan/sims/race';

export const GOLDEN_RIVALS: RivalPace[] = [
   { id: 'pio', target: 11, a: 0.18, f: 1.6, ph: 0.3 },
   { id: 'kiko', target: 19, a: 0.2, f: 2.1, ph: 0.7 },
   { id: 'tala', target: 28, a: 0.14, f: 1.2, ph: 0.1 }
];

export type BotOpts = { seed: number; chili?: boolean; quitAt?: number };

/** One bot decision (call once per step before `step`). */
export function botTick(b: BiteSim, o: BotOpts, state: { ateChili: boolean; n: number }) {
   const R = b.core.R;
   state.n++;
   if (R.t < 0 || state.n % 6 !== 0) return;
   if (o.quitAt != null && R.t >= o.quitAt) return;
   let best: { x: number; y: number; chili: boolean } | null = null;
   for (const p of b.S.pieces) {
      if (p.missed || p.y > MOUTH_Y) continue;
      const wantChili = o.chili && !state.ateChili && R.t > 8;
      if (p.chili && !wantChili) continue;
      if (!best || p.y > best.y || (wantChili && p.chili)) best = { x: p.x, y: p.y, chili: p.chili };
   }
   if (!best) return;
   if (best.chili && best.y > MOUTH_Y - 20) state.ateChili = true;
   b.down(1, best.x);
   b.up(1);
}

/** Plays a whole seeded round; `each` runs after every step (the renderer test draws there). */
export function playRound(o: BotOpts, each?: (b: BiteSim) => void) {
   const b = createBite(GOLDEN_RIVALS, { seed: o.seed });
   const st = { ateChili: false, n: 0 };
   let n = 0;
   while (!b.core.R.done && n < 60 / DT) {
      botTick(b, o, st);
      b.step(DT);
      each?.(b);
      n++;
   }
   return b;
}

/** Everything the server and the input log see from a round, as one string. */
export function roundFingerprint(b: BiteSim) {
   const R = b.core.R;
   return JSON.stringify({
      score: R.score,
      out: R.out,
      chili: b.S.chili,
      perSec: R.perSec,
      swallowed: b.S.swallowed,
      landed: b.S.landedPerSec,
      trace: R.trace
   });
}
