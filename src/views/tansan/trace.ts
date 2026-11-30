// What game_finish is sent besides the score (contract v1 §4): p_trace = counted actions per second, at
// most duration_s + 2 numbers, summing to the score. The trace is optional, so when it could not match
// (Big Bite's chili takes points off, giving a negative second) nothing is sent rather than a trace the
// server would refuse as bad_trace (which closes the race with no payout).
// The full per-input log (sims/race.ts TraceEntry: every tap, counted or not, on its fixed step) stays in
// memory: the contract has no slot for it yet (reported as a gap); encodeEntries is its wire form.

import { RACES, type GameId } from '@/views/tansan/config';
import type { TraceEntry } from '@/views/tansan/sims/race';

export function perSecondTrace(perSec: number[], score: number, game: GameId): number[] | null {
   const max = RACES[game].secs + 2;
   const out = perSec.slice(0, max).map((n) => Math.floor(n));
   if (perSec.length > max || out.some((n) => n < 0)) return null;
   const sum = out.reduce((a, b) => a + b, 0);
   if (sum !== score) return null;
   return out;
}

const CODE: Record<string, string> = { tap: 't', swipe: 's', pull: 'p', L: 'L', R: 'R', aim: 'a' };

/** [step delta, code] pairs; a trailing '!' = the input did not count. */
export function encodeEntries(trace: TraceEntry[], max = 2000): Array<[number, string]> {
   const out: Array<[number, string]> = [];
   let prev = 0;
   for (const e of trace.slice(0, max)) {
      out.push([e.tick - prev, (CODE[e.k] ?? e.k) + (e.v != null ? String(e.v) : '') + (e.ok ? '' : '!')]);
      prev = e.tick;
   }
   return out;
}

export function decodeEntries(e: Array<[number, string]>): Array<{ tick: number; code: string }> {
   let tick = 0;
   return e.map(([d, code]) => {
      tick += d;
      return { tick, code };
   });
}
