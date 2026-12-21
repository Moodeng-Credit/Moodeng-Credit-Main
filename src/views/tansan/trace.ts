// What game_finish is sent besides the score (contract v1 #20, #21):
//   p_trace  bamboo / tug / bangka: COUNTED inputs per second (whole numbers >= 0, at most duration_s + 2
//            entries, none above the per-second cap, sum = score). bite: { swallowed: [], landed: [] } per
//            second (score <= sum of swallowed; landed adds up to at most 3). The trace is optional: when it
//            could not match, nothing is sent rather than a trace the server would refuse as bad_trace.
//   p_log    the full per-input log (every tap, counted or not, on its fixed step), stored for measurement
//            only; kept under 16 kB (the server silently drops a larger one).

import { RACES, type GameId, DT } from '@/views/tansan/config';
import type { TraceEntry } from '@/views/tansan/sims/race';

export type BiteTrace = { swallowed: number[]; landed: number[] };

export function perSecondTrace(perSec: number[], score: number, game: GameId): number[] | null {
   const max = RACES[game].secs + 2;
   const cap = RACES[game].capRate;
   const out = perSec.slice(0, max).map((n) => Math.floor(n));
   if (perSec.length > max || out.some((n) => n < 0 || n > cap)) return null;
   if (out.reduce((a, b) => a + b, 0) !== score) return null;
   return out;
}

export function biteTrace(b: BiteTrace, score: number): BiteTrace | null {
   const max = RACES.bite.secs + 2;
   const ok = (a: number[]) => a.length <= max && a.every((n) => Number.isInteger(n) && n >= 0);
   if (!ok(b.swallowed) || !ok(b.landed)) return null;
   if (score > b.swallowed.reduce((x, y) => x + y, 0) || b.landed.reduce((x, y) => x + y, 0) > 3) return null;
   return { swallowed: b.swallowed.slice(), landed: b.landed.slice() };
}

export function finishTrace(game: GameId, score: number, perSec: number[], bite?: BiteTrace | null): number[] | BiteTrace | null {
   if (game === 'bite') return bite ? biteTrace(bite, score) : null;
   return perSecondTrace(perSec, score, game);
}

export const LOG_MAX_BYTES = 15000;
/** The full input log for p_log, cut to stay under the server's 16 kB. */
export function inputLog(game: GameId, trace: TraceEntry[], extra: Record<string, unknown> = {}) {
   let n = trace.length;
   for (;;) {
      const log = { v: 1, dt: DT, game, n: trace.length, cut: n < trace.length, ...extra, e: encodeEntries(trace, n) };
      if (JSON.stringify(log).length <= LOG_MAX_BYTES || n === 0) return log;
      n = Math.floor(n * 0.7);
   }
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
