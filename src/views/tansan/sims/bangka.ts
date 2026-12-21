// BANGKA RACE (prototype Bangka): 10 s, two half-width pads. A stroke counts only when it changes side
// (left, right, left…); the same side twice wobbles the boat and counts nothing. At most 12 a second.
// Holding both pads does nothing (only a press is a stroke). One thumb alternating works.

import { DT } from '@/views/tansan/config';
import { createRace, type RivalPace } from '@/views/tansan/sims/race';

export type Side = 'L' | 'R';
export type BangkaSim = ReturnType<typeof createBangka>;

export function createBangka(rivals: RivalPace[]) {
   const core = createRace('bangka', rivals);
   const S = { lastSide: null as Side | null, same: 0, wob: 0, padT: -9, picks: Array.from({ length: 14 }, (_, i) => ({ at: 9 + i * 11, got: false })) };
   /** A press on a pad. Returns true when it was a counted stroke. */
   const stroke = (side: Side) => {
      if (!core.R.running) {
         core.log(side, false);
         return false;
      }
      if (side === S.lastSide) {
         S.same++;
         S.wob = 0.35;
         core.log(side, false);
         return false;
      }
      S.lastSide = side;
      if (core.count(side)) {
         S.padT = core.R.t;
         return true;
      }
      return false;
   };
   const step = (dt: number = DT) => {
      core.base(dt);
      S.wob = Math.max(0, S.wob - dt);
      for (const p of S.picks) if (!p.got && core.R.score >= p.at) p.got = true;
   };
   return { game: 'bangka' as const, core, S, step, stroke };
}
