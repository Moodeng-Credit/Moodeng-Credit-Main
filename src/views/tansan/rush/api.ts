// Morning Rush's four server calls (supabase/migrations/20270102100000_morning_rush.sql). As in tansan/api.ts: a timeout
// on each, never an error to a screen, and everything that is earned is the server's answer. A call that got no answer
// reads as 'error', which is not the same as the server saying no.
import { createContext, useContext, useEffect, useState } from 'react';

import { withTimeout } from '@/lib/withTimeout';
import { deviceHint, type Rpc, supabaseRpc, TANSAN_TIMEOUT_MS } from '@/views/tansan/api';
import type { RushLevel } from '@/views/tansan/rush/sim';

export type RushRefusal = 'off' | 'not_now' | 'locked' | 'too_fast' | 'replayed' | 'other' | 'error';
type No = { ok: false; reason: RushRefusal };
export type RushState = {
   ok: true;
   levels: RushLevel[];
   /** Best stars by level (1-based); nothing for a level never cleared. */
   stars: Record<number, number>;
   openLevel: number;
   daily: { open: boolean; pay: number; stars: number | null; done: boolean };
   leftToday: number;
   owed: number;
   toSpend: number;
};
export type RushRun = { ok: true; run: string; seed: number; daily: boolean; level: RushLevel };
export type RushResult = {
   ok: true;
   stars: number;
   served: number;
   n: number;
   newStars: number;
   paid: number;
   owed: number;
   leftToday: number;
   toSpend: number;
};
export type RushPaid = { ok: true; paid: number; owed: number; leftToday: number; toSpend: number };
export type RushTrace = { v: 1; ms: number; taps: number; oops: number; bakes: number; hidden: boolean; still: boolean };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const whole = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : d);
const REASONS: readonly RushRefusal[] = ['off', 'not_now', 'locked', 'too_fast', 'replayed'];
const no = (o: Obj | null): No => ({ ok: false, reason: !o ? 'error' : (REASONS.find((r) => r === o.reason) ?? 'other') });

/** One row of the level table; null when it could not be played. */
export function parseLevel(raw: unknown): RushLevel | null {
   const o = obj(raw);
   if (!o) return null;
   const sizes = typeof o.sizes === 'string' && /^[123]{1,12}$/.test(o.sizes) ? o.sizes : '';
   const l: RushLevel = {
      level: whole(o.level),
      breads: whole(o.breads),
      counter: whole(o.counter),
      n: whole(o.n),
      gap: whole(o.gap_ms),
      sizes,
      patience: whole(o.patience_ms),
      twos: whole(o.twos),
      oven: o.oven === true,
      family: o.family === true,
      shark: o.shark === true
   };
   const good =
      l.level >= 1 &&
      l.breads >= 1 &&
      l.breads <= 6 &&
      l.counter >= 1 &&
      l.counter <= 3 &&
      l.n >= 1 &&
      l.n <= 200 &&
      l.gap > 0 &&
      l.patience > 0 &&
      sizes;
   return good ? l : null;
}

export function parseState(raw: unknown): RushState | No {
   const o = obj(raw);
   if (!o || o.ok !== true) return no(o);
   const levels = (Array.isArray(o.levels) ? o.levels : []).map(parseLevel).filter((l): l is RushLevel => l !== null);
   if (!levels.length) return { ok: false, reason: 'error' };
   const stars: Record<number, number> = {};
   for (const [k, v] of Object.entries(obj(o.stars) ?? {})) if (/^\d+$/.test(k)) stars[Number(k)] = Math.min(3, whole(v));
   const d = obj(o.daily) ?? {};
   return {
      ok: true,
      levels,
      stars,
      openLevel: Math.max(1, whole(o.open_level, 1)),
      daily: {
         open: d.open === true,
         pay: whole(d.pay),
         stars: d.stars == null ? null : Math.min(3, whole(d.stars)),
         done: d.done === true
      },
      leftToday: whole(o.left_today),
      owed: whole(o.owed),
      toSpend: whole(o.to_spend)
   };
}

export function parseRun(raw: unknown): RushRun | No {
   const o = obj(raw);
   if (!o || o.ok !== true) return no(o);
   const level = parseLevel(o.level);
   if (!level || typeof o.run !== 'string' || !o.run || typeof o.seed !== 'number') return { ok: false, reason: 'error' };
   return { ok: true, run: o.run, seed: Math.floor(o.seed), daily: o.daily === true, level };
}

/** "replayed" with its stars = the first finish got through and only its answer was lost: that IS the result. */
export function parseFinish(raw: unknown): RushResult | No {
   const o = obj(raw);
   if (!o || !(o.ok === true || (o.reason === 'replayed' && typeof o.stars === 'number'))) return no(o);
   if (typeof o.stars !== 'number') return { ok: false, reason: 'error' };
   return {
      ok: true,
      stars: Math.min(3, whole(o.stars)),
      served: whole(o.served),
      n: whole(o.n),
      newStars: whole(o.new_stars),
      paid: whole(o.paid),
      owed: whole(o.owed),
      leftToday: whole(o.left_today),
      toSpend: whole(o.to_spend)
   };
}

export function parsePaid(raw: unknown): RushPaid | No {
   const o = obj(raw);
   if (!o || o.ok !== true) return no(o);
   return { ok: true, paid: whole(o.paid), owed: whole(o.owed), leftToday: whole(o.left_today), toSpend: whole(o.to_spend) };
}

/** Waits before each try of a finish: about 20 seconds of a bad line before the screen says it was not saved. */
export const FINISH_WAITS = [0, 1200, 3000, 6000] as const;

export function createRushApi(call: Rpc = supabaseRpc, waits: readonly number[] = FINISH_WAITS) {
   const ask = async <T>(fn: string, args: Record<string, unknown> | undefined, parse: (raw: unknown) => T): Promise<T> => {
      try {
         const { data, error } = await withTimeout(Promise.resolve(call(fn, args)), TANSAN_TIMEOUT_MS, `${fn} timeout`);
         return parse(error ? null : data);
      } catch {
         return parse(null);
      }
   };
   return {
      state: () => ask('rush_state', undefined, parseState),
      start: (level: number | 'daily') => ask('rush_start', { p_level: String(level), p_device: deviceHint() }, parseRun),
      async finish(run: string, served: number, missed: number, trace: RushTrace): Promise<RushResult | No> {
         let r: RushResult | No = { ok: false, reason: 'error' };
         for (const wait of waits) {
            if (wait) await new Promise((res) => setTimeout(res, wait));
            r = await ask('rush_finish', { p_run: run, p_served: served, p_missed: missed, p_trace: trace }, parseFinish);
            if (r.ok || r.reason !== 'error') break;
         }
         return r;
      },
      collect: () => ask('rush_collect', undefined, parsePaid)
   };
}
export type RushApi = ReturnType<typeof createRushApi>;
export const RushApiContext = createContext<RushApi>(createRushApi());
export const useRushApi = () => useContext(RushApiContext);

/** Today's rush: waiting for her, all earned for today, or (null) not open to her yet. */
export type RushToday = 'ready' | 'done' | null;
export const todayOf = (s: RushState): RushToday => (!s.daily?.open ? null : s.daily.done ? 'done' : 'ready');

/**
 * May this person play, and how it stands with today's rush (the ways in on other screens, from the one read they make)?
 * Asked only while `games` is on for them; off until the answer is there, when it fails, and with the switch off: the
 * host screen is then exactly what it was.
 */
export function useRushTile(games: boolean): { on: boolean; today: RushToday } {
   const api = useRushApi();
   const [got, setGot] = useState<{ on: boolean; today: RushToday }>({ on: false, today: null });
   useEffect(() => {
      if (!games) return;
      let live = true;
      void api.state().then((s) => {
         if (live) setGot(s.ok ? { on: true, today: todayOf(s) } : { on: false, today: null });
      });
      return () => {
         live = false;
      };
   }, [api, games]);
   return games ? got : { on: false, today: null };
}
