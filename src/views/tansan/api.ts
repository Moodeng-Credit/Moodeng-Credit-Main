// Server calls for caps and fiesta games: N/pandesal-contract.md v1 (my_pandesal, my_caps, peel_cap,
// game_start, game_finish, game_board; claim_limit_increase for a golden cap). Every call has a timeout and
// never throws to a screen: anything missing, refused, failing or unreadable reads as "switch off" /
// "nothing" / "not saved", so the dashboard and repay flows never wait on this. The client never awards
// anything: balances, plays left, cap values, places and payouts are always the server's answer.
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { withTimeout } from '@/lib/withTimeout';
import { parseClaimResult } from '@/views/dashboard-v2/limitSpinDisplay';
import { type GameId, RIVAL_IDS, type RivalId } from '@/views/tansan/config';
import { paceFromSeed } from '@/views/tansan/sims/race';
import { finishTrace, inputLog } from '@/views/tansan/trace';
import {
   type Abandon,
   type Board,
   type BoardRow,
   type CapKind,
   type CapRow,
   CAPS_OFF,
   type FinishRefusal,
   type GameFinish,
   type GamesInfo,
   type GameStart,
   type Golden,
   type MyCaps,
   type Pandesal,
   type PeelResult,
   type RaceRecords,
   type StartRefusal,
   type TansanApi
} from '@/views/tansan/types';

export const TANSAN_TIMEOUT_MS = 6000;

/** The contract's game ids (Bamboo Munch is 'bamboo' on the server, 'munch' in the prototype and here). */
export const SERVER_GAME: Record<GameId, string> = { munch: 'bamboo', bite: 'bite', tug: 'tug', bangka: 'bangka' };

export type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
/** tansan_event / screen_event: the most the server keeps (pandesal-fixes, contract delta 7). */
export const EVENT_MAX_BYTES = 500;
export const supabaseRpc: Rpc = (fn, args) => getSupabaseBrowserClient().rpc(fn as never, args as never) as never;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown, d = 0): number =>
   typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d;
const numOrNull = (v: unknown): number | null => (v == null ? null : Number.isFinite(num(v, NaN)) ? num(v) : null);
const whole = (v: unknown, d = 0) => Math.max(0, Math.floor(num(v, d)));
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const okRow = (v: unknown): Obj | null => {
   const o = obj(v);
   return o && o.ok === true ? o : null;
};
const isRival = (v: unknown): v is RivalId => typeof v === 'string' && (RIVAL_IDS as readonly string[]).includes(v);
const kindOf = (v: unknown): CapKind | null => (v === 'small' || v === 'big' || v === 'gold' ? v : null);

// ── parsers: the only place that knows the raw row shapes ──

/** my_pandesal → which surfaces are on. Anything else (refusal, junk) = everything off. */
export function parsePandesal(raw: unknown): Pandesal | null {
   const o = okRow(raw);
   if (!o) return null;
   const on = obj(o.on) ?? {};
   const spend = on.spend === true;
   const g = obj(o.games);
   const games: GamesInfo | null = g
      ? {
           entry: whole(g.entry),
           playsPerDay: whole(g.plays_per_day),
           playsLeft: whole(g.plays_left),
           pay: Array.isArray(g.pay) ? g.pay.map((x) => whole(x)) : [],
           firstPremium: whole(g.first_premium),
           dailyFull: g.daily_full === true
        }
      : null;
   const gamesOn = spend && on.games === true;
   return {
      capsOn: spend && on.caps === true,
      gamesOn,
      hubOn: on.hub === true,
      toSpend: numOrNull(o.to_spend) == null ? null : whole(o.to_spend),
      games: gamesOn ? games : null
   };
}

export function parseMyCaps(raw: unknown): MyCaps {
   const o = okRow(raw);
   if (!o) return CAPS_OFF;
   const albumSize = Math.max(1, Math.floor(num(o.album_size, 20)));
   const unpeeled: CapRow[] = [];
   for (const c of Array.isArray(o.unpeeled) ? o.unpeeled : []) {
      const r = obj(c);
      const id = r ? str(r.id) : '';
      if (r && id) unpeeled.push({ id, design: Math.min(albumSize, Math.max(1, Math.floor(num(r.design, 1)))) });
   }
   const designs = new Set<number>();
   for (const c of Array.isArray(o.collection) ? o.collection : []) {
      const r = obj(c);
      const d = r ? Math.floor(num(r.design, 0)) : 0;
      if (r && d >= 1 && d <= albumSize && num(r.count, 1) > 0) designs.add(d);
   }
   return {
      enabled: true,
      unpeeled,
      designs: [...designs].sort((a, b) => a - b),
      albumSize,
      toSpend: numOrNull(o.to_spend) == null ? null : whole(o.to_spend)
   };
}

export function parsePeel(raw: unknown, capId: string): PeelResult | null {
   const o = okRow(raw);
   if (!o) return null;
   const kind = kindOf(o.kind);
   if (!kind) return null;
   const pts = whole(o.points);
   // a cap is never empty: a small/big with no points is unreadable, never shown as 0
   if (kind !== 'gold' && pts < 1) return null;
   let golden: Golden | null = null;
   if (kind === 'gold') {
      const g = obj(o.golden);
      if (!g) return null;
      golden = { amount: Math.max(1, whole(g.amount, 1)), claimId: str(g.claim_id) || null, newLimit: numOrNull(g.new_limit) };
   }
   return {
      capId,
      kind,
      pts: kind === 'gold' ? 0 : pts,
      design: Math.max(1, Math.floor(num(o.design, 1))),
      toSpend: numOrNull(o.to_spend),
      golden,
      already: o.already === true
   };
}

const START_REASON: Record<string, StartRefusal> = {
   daily_cap: 'no_plays',
   short: 'short',
   off: 'off',
   not_now: 'not_now',
   too_fast: 'too_fast'
};

export function parseStart(raw: unknown, game: GameId): GameStart {
   const o = obj(raw);
   if (!o) return { ok: false, reason: 'error' };
   if (o.ok !== true) {
      const reason = START_REASON[str(o.reason)] ?? 'error';
      return reason === 'short' && numOrNull(o.need) != null ? { ok: false, reason, need: whole(o.need) } : { ok: false, reason };
   }
   const playId = str(o.session);
   const seed = Math.floor(num(o.seed, NaN));
   // #33: rivals come as a pace (counted actions per second); their totals arrive only with game_finish
   const paces: { id: RivalId; pace: number }[] = [];
   for (const r of Array.isArray(o.rivals) ? o.rivals : []) {
      const x = obj(r);
      const pace = x ? num(x.pace, NaN) : NaN;
      if (!x || !isRival(x.id) || !Number.isFinite(pace) || pace < 0) return { ok: false, reason: 'error' };
      paces.push({ id: x.id, pace });
   }
   const durationS = whole(o.duration_s) || 0;
   if (!playId || !Number.isFinite(seed) || paces.length === 0 || durationS <= 0) return { ok: false, reason: 'error' };
   const pay = Array.isArray(o.pay) ? o.pay.map((p) => whole(p)) : [];
   return {
      ok: true,
      playId,
      game,
      seed,
      rivals: paceFromSeed(seed, paces, durationS),
      entry: whole(o.entry),
      pay,
      durationS,
      windowS: whole(o.window_s),
      toSpend: whole(o.to_spend),
      playsLeft: whole(o.plays_left),
      dailyFull: o.daily_full === true
   };
}

function parseRows(raw: unknown): BoardRow[] {
   if (!Array.isArray(raw)) return [];
   const rows: BoardRow[] = [];
   for (const r of raw) {
      const o = obj(r);
      if (!o) continue;
      const id = o.id === 'you' ? 'you' : isRival(o.id) ? o.id : null;
      if (id) rows.push({ id, score: whole(o.score) });
   }
   return rows;
}

const FINISH_REASON: FinishRefusal[] = ['off', 'not_found', 'replayed', 'early', 'late', 'impossible', 'bad_trace'];

export function parseFinish(raw: unknown, game: GameId, payTable: number[] = []): GameFinish {
   const o = obj(raw);
   if (!o) return { ok: false, reason: 'error', entryRefunded: null };
   const refunded = o.entry_refunded === true ? true : o.entry_refunded === false ? false : null;
   if (o.ok !== true) {
      const r = str(o.reason) as FinishRefusal;
      return { ok: false, reason: FINISH_REASON.includes(r) ? r : 'error', entryRefunded: refunded };
   }
   const place1 = numOrNull(o.place);
   const payout = numOrNull(o.payout);
   if (place1 == null || place1 < 1 || payout == null) return { ok: false, reason: 'error', entryRefunded: refunded };
   const place = Math.floor(place1) - 1;
   const premium = whole(o.premium);
   const pay = whole(payout);
   const fast = numOrNull(o.faster_than);
   const above = place > 0 ? payTable[place - 1] : undefined;
   return {
      ok: true,
      game,
      score: whole(o.score),
      place,
      pay: pay + premium,
      premium,
      rivals: parseRows(o.rivals).filter((r) => r.id !== 'you'),
      best: whole(o.best),
      newBest: o.new_best === true,
      balance: whole(o.to_spend),
      playsLeft: whole(o.plays_left),
      nextPlaceMore: above != null && above > pay ? above - pay : null,
      fasterThan: fast != null && fast >= 1 && fast <= 9 ? Math.floor(fast) : null,
      entryRefunded: refunded === true,
      dailyFull: o.daily_full === true
   };
}

export function parseAbandon(raw: unknown): Abandon {
   const o = obj(raw);
   if (!o) return { ok: false, reason: 'error' };
   if (o.ok !== true) return { ok: false, reason: str(o.reason) || 'error' };
   return {
      ok: true,
      already: o.already === true,
      entryRefunded: o.entry_refunded === true,
      toSpend: numOrNull(o.to_spend) == null ? null : whole(o.to_spend),
      playsLeft: numOrNull(o.plays_left) == null ? null : whole(o.plays_left)
   };
}

export function parseBoard(raw: unknown, game: GameId): Board | null {
   const o = okRow(raw);
   if (!o) return null;
   const fast = numOrNull(o.faster_than);
   return {
      game,
      rows: parseRows(o.rows),
      best: numOrNull(o.your_best),
      playsLeft: numOrNull(o.plays_left) == null ? null : whole(o.plays_left),
      fasterThan: fast != null && fast >= 1 && fast <= 9 ? Math.floor(fast) : null
   };
}

/** my_play_prizes → her record in each race. An older server sends no 'races'. */
export function parseRaceRecords(raw: unknown): RaceRecords | null {
   const races = obj(okRow(raw)?.races);
   if (!races) return null;
   const out: RaceRecords = {};
   for (const id of Object.keys(SERVER_GAME) as GameId[]) {
      const r = obj(races[SERVER_GAME[id]]);
      if (r) out[id] = { wins: whole(r.wins), best: whole(r.best) };
   }
   return out;
}

/** claim_limit_increase answer → the new limit, read exactly as the dashboard's claim card reads it. */
export const parseClaim = (raw: unknown): number | null => parseClaimResult(raw)?.newLimit ?? null;

/** A short device hint for game_start (measurement): os-browser, e.g. "android-messenger". */
export function deviceHint(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
   const os = /android/i.test(ua)
      ? 'android'
      : /iphone|ipad|ipod/i.test(ua)
        ? 'ios'
        : /mac os/i.test(ua)
          ? 'mac'
          : /windows/i.test(ua)
            ? 'windows'
            : 'other';
   const br = /FBAN\/MessengerForiOS|FB_IAB\/MESSENGER|FBOP\/80|Messenger/i.test(ua)
      ? 'messenger'
      : /FBAN|FBAV|FB_IAB/i.test(ua)
        ? 'facebook'
        : /CriOS|Chrome/i.test(ua)
          ? 'chrome'
          : /Safari/i.test(ua)
            ? 'safari'
            : 'browser';
   return `${os}-${br}`.slice(0, 40);
}

// ── the real module ──

export function createTansanApi(call: Rpc = supabaseRpc): TansanApi {
   const ask = async (fn: string, args?: Record<string, unknown>): Promise<unknown> => {
      const { data, error } = await withTimeout(Promise.resolve(call(fn, args)), TANSAN_TIMEOUT_MS, `${fn} timeout`);
      if (error) throw error instanceof Error ? error : new Error(`${fn} failed`);
      return data;
   };
   const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
         return await fn();
      } catch {
         return fallback;
      }
   };
   return {
      myPandesal: () => safe(async () => parsePandesal(await ask('my_pandesal')), null),
      myCaps: () => safe(async () => parseMyCaps(await ask('my_caps')), CAPS_OFF),
      peelCap: (capId) => safe(async () => parsePeel(await ask('peel_cap', { p_id: capId }), capId), null),
      gameStart: (game, device) =>
         safe(async () => parseStart(await ask('game_start', { p_game: SERVER_GAME[game], p_device: device ?? deviceHint() }), game), {
            ok: false,
            reason: 'error'
         } as GameStart),
      gameFinish: (input) =>
         safe(
            async () =>
               parseFinish(
                  await ask('game_finish', {
                     p_session: input.playId,
                     p_score: input.score,
                     p_trace: finishTrace(input.game, input.score, input.perSecond, input.bite),
                     p_log: inputLog(input.game, input.trace, { tap_mode: input.tapMode })
                  }),
                  input.game,
                  input.pay
               ),
            { ok: false, reason: 'error', entryRefunded: null } as GameFinish
         ),
      gameBoard: (game) => safe(async () => parseBoard(await ask('game_board', { p_game: SERVER_GAME[game] }), game), null),
      raceRecords: () => safe(async () => parseRaceRecords(await ask('my_play_prizes')), null),
      claimLimit: (claimId) => safe(async () => parseClaim(await ask('claim_limit_increase', { p_id: claimId })), null),
      gameAbandon: (playId) =>
         safe(async () => parseAbandon(await ask('game_abandon', { p_session: playId })), { ok: false, reason: 'error' } as Abandon),
      event: (name, props) => {
         // tansan_event (#22): fire and forget, never awaited by a screen; a bad kind is simply not sent
         if (!/^[a-z0-9_]{1,40}$/.test(name)) return;
         const p = { ...props, kind: name };
         // The server keeps at most 500 bytes as sent, a fixed list of keys, 20 a minute / 300 a day (past that it
         // answers ok and drops it): a bigger one is not even sent.
         if (JSON.stringify(p).length > EVENT_MAX_BYTES) return;
         void safe(async () => ask('tansan_event', { p }), null);
      }
   };
}

export const tansanApi = createTansanApi();
