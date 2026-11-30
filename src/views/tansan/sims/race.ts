// The part every fiesta race shares (prototype Race()): a 3-2-1 countdown, a fixed time window, a rate cap,
// the rivals' pacing and the input trace. Pure: no DOM, no clock. The caller steps it at DT and passes
// event times in. Nothing here decides a place or a payout: that is the server's answer to game_finish.

import { COUNTDOWN, DT, END_HOLD, type GameId, RACES, type RivalId } from '@/views/tansan/config';

export type Rng = () => number;

/** How long the "photo finish" eases rival counters to the server's totals. */
export const FINAL_EASE_MS = 600;

/** The prototype's seeded generator (mulberry32 variant), so a seed from game_start replays the same race. */
export function seededRng(seed: number): Rng {
   let s = seed | 0;
   return () => {
      s = (s + 0x6d2b79f5) | 0;
      let x = Math.imul(s ^ (s >>> 15), 1 | s);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
   };
}

/** A rival during the race: where it ends (target, game_start's score) and how unevenly it gets there. */
export type RivalPace = { id: RivalId; target: number; a: number; f: number; ph: number };

/**
 * Contract #33: game_start gives each rival a pace (counted actions per second) and an animation-only seed;
 * the real totals arrive only in game_finish. The animation runs to pace × duration with seed-drawn jitter
 * that averages out; the result then eases each counter to the server's number (setFinals).
 */
export function paceFromSeed(seed: number, rivals: { id: RivalId; pace: number }[], durationS: number): RivalPace[] {
   const rnd = seededRng((seed ^ 0x2545f491) | 0);
   return rivals.map((r) => ({ id: r.id, target: Math.max(0, Math.round(r.pace * durationS)), a: 0.12 + rnd() * 0.14, f: 1 + rnd() * 1.5, ph: rnd() }));
}

/** A rival's count at part u (0..1) of the race: slightly uneven, always ends exactly on target. */
export function rivalAt(r: RivalPace, u: number): number {
   const v = Math.max(0, Math.min(1, u));
   const w = 2 * Math.PI * r.f;
   const p = 2 * Math.PI * r.ph;
   const F = (q: number) => q + (r.a / w) * (Math.cos(p) - Math.cos(w * q + p));
   const end = F(1);
   if (!(end > 0) || r.target <= 0) return 0;
   return Math.max(0, Math.min(r.target, Math.floor((r.target * F(v)) / end + 1e-6)));
}

/** One input as it happened: the fixed step it landed on, what it was, and whether it counted. */
export type TraceEntry = { tick: number; k: string; v?: number; ok: boolean };

export type RaceCore = ReturnType<typeof createRace>;

export function createRace(game: GameId, rivals: RivalPace[]) {
   const c = RACES[game];
   const R = {
      game,
      secs: c.secs,
      t: -COUNTDOWN,
      tick: 0,
      score: 0,
      raw: 0,
      dropped: 0,
      running: false,
      over: false,
      done: false,
      endAt: 0,
      tok: c.burst,
      tokT: 0,
      hits: [] as number[],
      lastHit: -9,
      rivals,
      trace: [] as TraceEntry[],
      /** Score gained in each second of the race (index = whole seconds since Go): game_finish's p_trace. */
      perSec: [] as number[],
      /** Set once by the game when the end is not the timer (Big Bite: three landed). */
      out: false,
      /** One-shot cues for the renderer/sound ('go', 'end'), drained each frame. */
      cues: [] as string[]
   };

   /** Every change of score goes through here so perSec always sums to the score. */
   const addScore = (delta: number) => {
      const next = Math.max(0, R.score + delta);
      const d = next - R.score;
      R.score = next;
      const i = Math.max(0, Math.floor(R.t));
      while (R.perSec.length <= i) R.perSec.push(0);
      R.perSec[i] += d;
   };

   const log = (k: string, ok: boolean, v?: number) => {
      R.trace.push(v == null ? { tick: R.tick, k, ok } : { tick: R.tick, k, v, ok });
   };

   /** One counted action. Nothing counts before Go or after time; above capRate a second is dropped. */
   const count = (k: string): boolean => {
      if (!R.running) {
         log(k, false);
         return false;
      }
      R.raw++;
      R.tok = Math.min(c.burst, R.tok + (R.t - R.tokT) * c.capRate);
      R.tokT = R.t;
      // contract v1 #20: no whole second may count more than capRate (the burst never spills over a second)
      const sec = Math.max(0, Math.floor(R.t));
      if (R.tok < 1 || R.score >= c.capRate * c.secs || (R.perSec[sec] ?? 0) >= c.capRate) {
         R.dropped++;
         log(k, false);
         return false;
      }
      R.tok -= 1;
      addScore(1);
      R.lastHit = R.t;
      R.hits.push(R.t);
      log(k, true);
      return true;
   };

   const finish = () => {
      if (R.over) return;
      R.running = false;
      R.over = true;
      R.endAt = R.t + END_HOLD;
      R.cues.push('end');
   };

   /** One fixed step of the clock. */
   const base = (dt: number = DT) => {
      R.t += dt;
      R.tick++;
      if (!R.running && !R.over && R.t >= 0) {
         R.running = true;
         R.tokT = R.t;
         R.cues.push('go');
      }
      if (R.running && R.t >= R.secs) finish();
      if (R.over && R.t >= R.endAt) R.done = true;
   };

   /** Taps in the last second (the munch combo meter). */
   const rate = () => {
      let n = 0;
      for (let i = R.hits.length - 1; i >= 0 && R.hits[i] > R.t - 1; i--) n++;
      return n;
   };
   /** The server's totals (game_finish), eased in over FINAL_EASE_MS of wall time from where the animation ended. */
   const finals = { map: null as Map<string, number> | null, t0: 0, now: 0 };
   const setFinals = (rows: { id: string; score: number }[], nowMs: number, instant = false) => {
      finals.map = new Map(rows.map((r) => [r.id, r.score]));
      finals.t0 = instant ? nowMs - FINAL_EASE_MS : nowMs;
      finals.now = nowMs;
   };
   const tickWall = (nowMs: number) => {
      finals.now = nowMs;
   };
   const rivalNow = (r: RivalPace) => {
      const shown = R.over ? r.target : rivalAt(r, R.t / R.secs);
      const fin = finals.map?.get(r.id);
      if (fin == null) return shown;
      const u = Math.max(0, Math.min(1, (finals.now - finals.t0) / FINAL_EASE_MS));
      return Math.round(shown + (fin - shown) * (1 - (1 - u) * (1 - u)));
   };
   const drainCues = () => R.cues.splice(0, R.cues.length);
   /** The countdown / Go / end banner key, or null. */
   const banner = (): 'n3' | 'n2' | 'n1' | 'go' | 'time' | 'oops' | null => {
      if (R.t < 0) {
         const n = Math.min(3, Math.ceil(-R.t / 0.8));
         return n >= 3 ? 'n3' : n === 2 ? 'n2' : 'n1';
      }
      if (R.t < 0.6 && R.running) return 'go';
      if (R.over) return R.out ? 'oops' : 'time';
      return null;
   };

   return { R, c, log, count, addScore, finish, base, rate, rivalNow, setFinals, tickWall, drainCues, banner };
}

/** What every game exposes to the screen. */
export type RaceSim = {
   game: GameId;
   core: RaceCore;
   step: (dt?: number) => void;
};
