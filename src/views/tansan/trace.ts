// The compact input trace sent with game_finish (spec 6m: measure everything). One adapter so the
// contract's wire format touches only this file. Every input the player made is in it, counted or not,
// stamped with the fixed step (DT = 1/120 s) it landed on.
//   codes: t = tap (munch), s = swipe (tug), p = Pull button (tug tap version), L / R = bangka pads,
//          a<x> = Big Bite aim at sim x. A trailing '!' = the input did not count.
//   e: [step delta, code] pairs, deltas from the previous input (first from step 0), capped at MAX entries.

import { DT } from '@/views/tansan/config';
import type { TraceEntry } from '@/views/tansan/sims/race';
import type { FinishInput } from '@/views/tansan/types';

export const TRACE_MAX = 2000;
const CODE: Record<string, string> = { tap: 't', swipe: 's', pull: 'p', L: 'L', R: 'R', aim: 'a' };

export function encodeEntries(trace: TraceEntry[]): Array<[number, string]> {
   const out: Array<[number, string]> = [];
   let prev = 0;
   for (const e of trace.slice(0, TRACE_MAX)) {
      const code = (CODE[e.k] ?? e.k) + (e.v != null ? String(e.v) : '') + (e.ok ? '' : '!');
      out.push([e.tick - prev, code]);
      prev = e.tick;
   }
   return out;
}

export function encodeTrace(input: FinishInput) {
   return {
      v: 1,
      dt: DT,
      game: input.game,
      n: input.trace.length,
      counted: input.trace.filter((e) => e.ok).length,
      raw: input.raw,
      dropped: input.dropped,
      secs: Math.round(input.secs * 100) / 100,
      tap_mode: input.tapMode,
      cut: input.trace.length > TRACE_MAX,
      e: encodeEntries(input.trace),
      ...(input.extra ? { extra: input.extra } : {})
   };
}

/** Back from the wire format to (tick, code) for tests and admin replays. */
export function decodeEntries(e: Array<[number, string]>): Array<{ tick: number; code: string }> {
   let tick = 0;
   return e.map(([d, code]) => {
      tick += d;
      return { tick, code };
   });
}
