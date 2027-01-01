// "Try it first": the same race, on the phone only. Made here instead of by game_start, so it costs nothing, uses no play and leaves
// nothing behind; the page never sends its end anywhere.
import { type GameId, RACES, type RivalId } from '@/views/tansan/config';
import { paceFromSeed } from '@/views/tansan/sims/race';
import type { GameStart } from '@/views/tansan/types';

/** The friends take it easy: where each of them ends. Someone who finds the gesture passes all three. */
const EASY: Record<GameId, Record<RivalId, number>> = {
   munch: { pio: 20, kiko: 28, tala: 36 },
   bite: { pio: 4, kiko: 7, tala: 10 },
   tug: { pio: 6, kiko: 9, tala: 13 },
   bangka: { pio: 20, kiko: 28, tala: 36 }
};

export function practiceStart(game: GameId, seed: number): Extract<GameStart, { ok: true }> {
   const secs = RACES[game].secs;
   const rivals = (Object.entries(EASY[game]) as [RivalId, number][]).map(([id, score]) => ({ id, pace: score / secs }));
   return {
      ok: true,
      playId: `practice-${game}-${seed}`,
      game,
      seed,
      rivals: paceFromSeed(seed, rivals, secs),
      entry: 0,
      pay: [],
      durationS: secs,
      windowS: 0,
      toSpend: 0,
      playsLeft: 0,
      dailyFull: false
   };
}
