// BAMBOO MUNCH (prototype Munch): 10 s, one tap = one bite. Taps before Go or after time never count;
// more than 15 a second are dropped (auto-tappers).

import { DT, MUNCH } from '@/views/tansan/config';
import { createRace, type RivalPace } from '@/views/tansan/sims/race';

export type MunchSim = ReturnType<typeof createMunch>;

export function createMunch(rivals: RivalPace[]) {
   const core = createRace('munch', rivals);
   /** A tap anywhere on the play area. Returns true when it was a bite. */
   const tap = () => core.count('tap');
   const step = (dt: number = DT) => core.base(dt);
   const hot = () => core.rate() >= MUNCH.comboAt;
   return { game: 'munch' as const, core, step, tap, hot };
}
