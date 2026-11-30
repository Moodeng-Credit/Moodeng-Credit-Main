// Server calls for caps and fiesta games (pandesal contract, N/pandesal-contract.md). Every call has a
// timeout and never throws to a screen: anything missing, failing or unreadable reads as "switch off" /
// "nothing", so the dashboard and repay flows never wait on this. The client never awards anything:
// balances, plays left, cap values, places and payouts are always the server's answer.

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { withTimeout } from '@/lib/withTimeout';
import { GAME_IDS, type GameId, RIVAL_IDS, type RivalId } from '@/views/tansan/config';
import type { RivalPace } from '@/views/tansan/sims/race';
import { encodeTrace } from '@/views/tansan/trace';
import {
   type Board,
   type BoardRow,
   CAPS_OFF,
   type CapKind,
   type CapRow,
   type GameFinish,
   type GameStart,
   type MyCaps,
   type Pandesal,
   type PeelResult,
   type StartRefusal,
   type TansanApi
} from '@/views/tansan/types';

export const TANSAN_TIMEOUT_MS = 6000;

export type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const supabaseRpc: Rpc = (fn, args) => getSupabaseBrowserClient().rpc(fn as never, args as never) as never;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const numOrNull = (v: unknown): number | null => (v == null ? null : Number.isFinite(num(v, NaN)) ? num(v) : null);
const bool = (v: unknown) => v === true || v === 'true';
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const isGame = (v: unknown): v is GameId => typeof v === 'string' && (GAME_IDS as readonly string[]).includes(v);
const isRival = (v: unknown): v is RivalId => typeof v === 'string' && (RIVAL_IDS as readonly string[]).includes(v);
const kindOf = (v: unknown): CapKind | null => (v === 'small' || v === 'big' || v === 'gold' ? v : null);

// ── parsers: the only place that knows the raw row shapes ──

export function parseMyCaps(raw: unknown): MyCaps {
   const o = obj(raw);
   if (!o || !bool(o.enabled)) return CAPS_OFF;
   const list = Array.isArray(o.caps) ? o.caps : Array.isArray(o.unpeeled) ? o.unpeeled : [];
   const caps: CapRow[] = [];
   for (const c of list) {
      const r = obj(c);
      if (!r) continue;
      const id = str(r.id ?? r.cap_id);
      if (!id) continue;
      const peeled = bool(r.peeled) || r.peeled_at != null;
      caps.push({ id, design: Math.max(0, Math.floor(num(r.design))), peeled, kind: peeled ? kindOf(r.kind) : null, pts: peeled ? numOrNull(r.pts ?? r.points) : null });
   }
   return {
      enabled: true,
      unpeeled: caps.filter((c) => !c.peeled),
      collected: Math.max(0, Math.floor(num(o.collected ?? o.designs_collected))),
      albumSize: Math.max(1, Math.floor(num(o.album_size, 20)))
   };
}

export function parsePeel(raw: unknown, capId: string): PeelResult | null {
   const o = obj(raw);
   if (!o) return null;
   const kind = kindOf(o.kind);
   if (!kind) return null;
   const pts = Math.max(0, Math.floor(num(o.pts ?? o.points)));
   // never an empty cap: a small/big with no points is unreadable, not "0"
   if (kind !== 'gold' && pts < 1) return null;
   return {
      capId: str(o.cap_id) || capId,
      kind,
      pts,
      design: Math.max(0, Math.floor(num(o.design))),
      collected: Math.max(0, Math.floor(num(o.collected))),
      albumSize: Math.max(1, Math.floor(num(o.album_size, 20))),
      balance: numOrNull(o.balance)
   };
}

export function parsePandesal(raw: unknown): Pandesal | null {
   const o = obj(raw);
   if (!o) return null;
   const entry: Pandesal['entry'] = {};
   const best: Pandesal['best'] = {};
   const e = obj(o.entry) ?? {};
   const b = obj(o.best) ?? {};
   const games: GameId[] = [];
   const listed = Array.isArray(o.games) ? o.games : GAME_IDS;
   for (const g of listed) if (isGame(g)) games.push(g);
   for (const g of GAME_IDS) {
      if (e[g] != null) entry[g] = Math.max(0, num(e[g]));
      if (b[g] != null) best[g] = Math.max(0, num(b[g]));
   }
   return {
      gamesEnabled: bool(o.games_enabled),
      balance: Math.max(0, Math.floor(num(o.balance))),
      playsLeft: Math.max(0, Math.floor(num(o.plays_left))),
      playsPerDay: Math.max(0, Math.floor(num(o.plays_per_day, 3))),
      entry,
      games: games.filter((g) => entry[g] != null),
      best,
      claimWaiting: bool(o.claim_waiting),
      boardEnabled: bool(o.board_enabled)
   };
}

export function parseRivals(raw: unknown): RivalPace[] | null {
   if (!Array.isArray(raw)) return null;
   const out: RivalPace[] = [];
   for (const r of raw) {
      const o = obj(r);
      if (!o || !isRival(o.id)) return null;
      out.push({ id: o.id, target: Math.max(0, Math.floor(num(o.target))), a: num(o.a, 0.18), f: num(o.f, 1.6), ph: num(o.ph, 0.3) });
   }
   return out.length ? out : null;
}

export function parseStart(raw: unknown, game: GameId): GameStart {
   const o = obj(raw);
   if (!o) return { ok: false, reason: 'error' };
   if (o.ok === false || o.error) {
      const why = str(o.reason ?? o.error);
      const reason: StartRefusal = why === 'no_plays' || why === 'short' || why === 'off' ? why : 'error';
      return { ok: false, reason, balance: numOrNull(o.balance) ?? undefined, playsLeft: numOrNull(o.plays_left) ?? undefined };
   }
   const playId = str(o.play_id);
   const rivals = parseRivals(o.rivals);
   if (!playId || !rivals) return { ok: false, reason: 'error' };
   return {
      ok: true,
      playId,
      game,
      seed: Math.floor(num(o.seed, 1)) || 1,
      rivals,
      entry: num(o.entry),
      balance: Math.max(0, Math.floor(num(o.balance))),
      playsLeft: Math.max(0, Math.floor(num(o.plays_left)))
   };
}

const parseRows = (raw: unknown): BoardRow[] => {
   if (!Array.isArray(raw)) return [];
   const rows: BoardRow[] = [];
   for (const r of raw) {
      const o = obj(r);
      if (!o) continue;
      const id = o.id === 'you' ? 'you' : isRival(o.id) ? o.id : null;
      if (id) rows.push({ id, score: Math.max(0, Math.floor(num(o.score))) });
   }
   return rows;
};

export function parseFinish(raw: unknown, game: GameId): GameFinish {
   const o = obj(raw);
   if (!o || o.ok === false || o.error) return { ok: false };
   const place = numOrNull(o.place);
   const pay = numOrNull(o.pay);
   if (place == null || pay == null) return { ok: false };
   const rivals = parseRows(o.rivals).filter((r) => r.id !== 'you');
   const fast = numOrNull(o.faster_than);
   return {
      ok: true,
      game,
      score: Math.max(0, Math.floor(num(o.score))),
      place: Math.max(0, Math.floor(place)),
      pay: Math.max(0, Math.floor(pay)),
      rivals,
      best: Math.max(0, Math.floor(num(o.best))),
      newBest: bool(o.new_best),
      balance: Math.max(0, Math.floor(num(o.balance))),
      playsLeft: Math.max(0, Math.floor(num(o.plays_left))),
      nextPlaceMore: numOrNull(o.next_place_more),
      fasterThan: fast != null && fast >= 1 && fast <= 9 ? Math.floor(fast) : null
   };
}

export function parseBoard(raw: unknown, game: GameId): Board | null {
   const o = obj(raw);
   if (!o) return null;
   return { game, rows: parseRows(o.rows), best: numOrNull(o.best) };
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
      myCaps: () => safe(async () => parseMyCaps(await ask('my_caps')), CAPS_OFF),
      peelCap: (capId, how) => safe(async () => parsePeel(await ask('peel_cap', { p_cap_id: capId, p_how: how }), capId), null),
      myPandesal: () => safe(async () => parsePandesal(await ask('my_pandesal')), null),
      gameStart: (game) => safe(async () => parseStart(await ask('game_start', { p_game: game }), game), { ok: false, reason: 'error' } as GameStart),
      gameFinish: (input) =>
         safe(
            async () =>
               parseFinish(
                  await ask('game_finish', {
                     p_play_id: input.playId,
                     p_score: input.score,
                     p_trace: encodeTrace(input)
                  }),
                  input.game
               ),
            { ok: false } as GameFinish
         ),
      gameBoard: (game) => safe(async () => parseBoard(await ask('game_board', { p_game: game }), game), null),
      event: () => {
         // no event RPC in the contract yet (see report): measurement goes through game_finish's trace
      }
   };
}

export const tansanApi = createTansanApi();
