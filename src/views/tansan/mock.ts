// A stand-in server: answers the contract's RPCs (N/pandesal-contract.md v1) with the prototype's numbers
// (N/tansan/tansan.html CONFIG + rules). It works at the RPC level, so tests and the Playwright harness go
// through the REAL adapters in api.ts. Never used by the app. Every number the real server owns (cap values,
// entry, pay table, rival scores, places, plays) is decided HERE, never in the screens.

import { GAME_IDS, type GameId, RIVAL_IDS, type RivalId } from '@/views/tansan/config';
import { createTansanApi, type Rpc, SERVER_GAME } from '@/views/tansan/api';
import { seededRng } from '@/views/tansan/sims/race';
import type { CapKind, TansanApi } from '@/views/tansan/types';

type Rival = [number, number] | { def: number; spread: number; min: number; max: number };
export const MOCK_RACES: Record<GameId, { entry: number; pay: number[]; capRate: number; secs: number; rivals: Record<RivalId, Rival> }> = {
   munch: { entry: 3, pay: [5, 4, 3, 3], capRate: 15, secs: 10, rivals: { pio: [50, 58], kiko: { def: 70, spread: 6, min: 59, max: 91 }, tala: [92, 104] } },
   bite: { entry: 3, pay: [5, 4, 3, 3], capRate: 4, secs: 30, rivals: { pio: [9, 13], kiko: { def: 19, spread: 3, min: 14, max: 25 }, tala: [26, 30] } },
   tug: { entry: 3, pay: [5, 4, 3, 3], capRate: 8, secs: 8, rivals: { pio: [17, 21], kiko: { def: 27, spread: 3, min: 22, max: 36 }, tala: [38, 44] } },
   bangka: { entry: 3, pay: [5, 4, 3, 3], capRate: 12, secs: 10, rivals: { pio: [48, 56], kiko: { def: 68, spread: 6, min: 57, max: 85 }, tala: [88, 98] } }
};
/** Contract #35: net Pandesal from games per day. */
export const DAILY_NET = 10;
export const MOCK_CAP = { small: [3, 8] as const, big: [15, 25] as const, pBig: 0.18, pGold: 0.04, albumSize: 20 };
const GAME_OF: Record<string, GameId> = { bamboo: 'munch', bite: 'bite', tug: 'tug', bangka: 'bangka' };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export function rivalRange(game: GameId, id: RivalId, best: number): [number, number] {
   const d = MOCK_RACES[game].rivals[id];
   if (Array.isArray(d)) return [d[0], d[1]];
   const b = best || d.def;
   return [clamp(b - d.spread, d.min, d.max), clamp(b + d.spread, d.min, d.max)];
}
/** Contract: a tie goes to the player. 0 = first. */
export const placeOf = (score: number, rivals: { score: number }[]) => rivals.filter((r) => r.score > score).length;
export const payFor = (game: GameId, score: number, place: number) => (score <= 0 ? 0 : MOCK_RACES[game].pay[Math.min(place, MOCK_RACES[game].pay.length - 1)]);

export type MockState = {
   spendOn: boolean;
   capsOn: boolean;
   gamesOn: boolean;
   toSpend: number;
   playsLeft: number;
   designs: number[];
   unpeeled: { id: string; design: number; force?: CapKind }[];
   best: Partial<Record<GameId, number>>;
   /** Finished in 1st place. */
   wins: Partial<Record<GameId, number>>;
   /** A server from before the cups: my_play_prizes without 'races'. */
   noRaces?: boolean;
   /** Room for a +$1 this month (else a golden cap answers as big). */
   room: boolean;
   limit: number;
   fail: Partial<Record<'my_pandesal' | 'my_caps' | 'peel_cap' | 'game_start' | 'game_finish' | 'game_abandon' | 'game_board' | 'claim_limit_increase' | 'my_play_prizes' | 'tansan_event', 'error' | 'refuse' | 'hang'>>;
   /** Make every game_finish refuse with this reason (harness). */
   forceFinish?: 'impossible' | 'late' | 'bad_trace';
   /** Returned plays today (the first 2 use no daily play, #18). */
   returnedToday: number;
   /** Net game Pandesal today; at DAILY_NET the day is full (#35). */
   netToday: number;
   seed: number;
   /** Force every game's seed (harness). */
   gameSeed?: number;
   /** Answer delay in ms (0 = next microtask). */
   delayMs: number;
};

export const mockState = (over: Partial<MockState> = {}): MockState => ({
   spendOn: true,
   capsOn: true,
   gamesOn: true,
   toSpend: 0,
   playsLeft: 3,
   designs: [],
   unpeeled: [],
   best: {},
   wins: {},
   room: true,
   limit: 15,
   fail: {},
   returnedToday: 0,
   netToday: 0,
   seed: 5,
   delayMs: 5,
   ...over
});

export function createMockRpc(state: MockState) {
   const rnd = seededRng(state.seed);
   const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
   const sessions = new Map<string, { game: GameId; rivals: { id: RivalId; score: number }[]; seed: number; entry: number; full: boolean; done: boolean; refunded: boolean }>();
   const lastSeed = new Map<GameId, number>();
   const events: Record<string, unknown>[] = [];
   const logs: unknown[] = [];
   const peeled = new Map<string, Record<string, unknown>>();
   const claims = new Set<string>();
   const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
   let n = 0;
   const later = (data: unknown) => {
      const v = { data, error: null as unknown };
      return state.delayMs > 0 ? new Promise<typeof v>((res) => setTimeout(() => res(v), state.delayMs)) : Promise.resolve(v);
   };
   const on = () => ({ spend: state.spendOn, bakery: state.spendOn, caps: state.capsOn, games: state.gamesOn, hub: state.spendOn });
   const off = { ok: false, reason: 'off' };

   const answer = (fn: string, a: Record<string, unknown>): unknown => {
      if (fn === 'my_pandesal') {
         const gOn = state.spendOn && state.gamesOn;
         const games = gOn ? { entry: 3, plays_per_day: 3, plays_left: state.playsLeft, pay: MOCK_RACES.munch.pay, first_premium: 0, daily_full: state.netToday >= DAILY_NET } : null;
         return { ok: true, earned: 100, to_spend: state.spendOn ? state.toSpend : null, claims: [], claims_total: 0, rewards_mode: 'pandesal', vouchers_left: [], on: on(), games };
      }
      if (fn === 'tansan_event') {
         const p = a.p as Record<string, unknown> | undefined;
         if (!p || typeof p.kind !== 'string' || !/^[a-z0-9_]{1,40}$/.test(p.kind) || JSON.stringify(p).length > 2000) return { ok: false, reason: 'bad_event' };
         events.push(p);
         return { ok: true };
      }
      if (fn === 'game_abandon') {
         const s = sessions.get(String(a.p_session));
         if (!s) return { ok: false, reason: 'not_found' };
         if (s.done && !s.refunded) return { ok: false, reason: 'replayed' };
         if (s.refunded) return { ok: true, already: true, entry_refunded: true, to_spend: state.toSpend, plays_left: state.playsLeft };
         s.done = true;
         s.refunded = true;
         state.toSpend += s.entry;
         state.returnedToday += 1;
         if (state.returnedToday <= 2) state.playsLeft += 1;
         lastSeed.set(s.game, s.seed);
         return { ok: true, already: false, entry_refunded: true, to_spend: state.toSpend, plays_left: state.playsLeft };
      }
      if (fn === 'my_caps') {
         if (!(state.spendOn && state.capsOn)) return off;
         return {
            ok: true,
            to_spend: state.toSpend,
            unpeeled: state.unpeeled.map((c) => ({ id: c.id, design: c.design, created_at: '2026-11-30T01:00:00Z' })),
            collection: state.designs.map((d) => ({ design: d, count: 1 })),
            album_size: MOCK_CAP.albumSize,
            peeled: state.designs.length
         };
      }
      if (fn === 'peel_cap') {
         if (!(state.spendOn && state.capsOn)) return off;
         const id = String(a.p_id);
         const prev = peeled.get(id);
         if (prev) return { ...prev, already: true };
         const i = state.unpeeled.findIndex((c) => c.id === id);
         if (i < 0) return { ok: false, reason: 'not_found' };
         const cap = state.unpeeled.splice(i, 1)[0];
         let kind: CapKind;
         let pts = 0;
         if ((cap.force === 'gold' || rnd() < MOCK_CAP.pGold) && state.room) kind = 'gold';
         else if (cap.force === 'big' || cap.force === 'gold' || rnd() < MOCK_CAP.pBig) {
            kind = 'big';
            pts = ri(MOCK_CAP.big[0], MOCK_CAP.big[1]);
         } else {
            kind = 'small';
            pts = ri(MOCK_CAP.small[0], MOCK_CAP.small[1]);
         }
         if (!state.designs.includes(cap.design)) state.designs.push(cap.design);
         state.toSpend += pts;
         let golden = null;
         if (kind === 'gold') {
            const claimId = `claim-${id}`;
            claims.add(claimId);
            golden = { amount: 1, claim_id: claimId };
         }
         const row = { ok: true, already: false, kind, points: pts, design: cap.design, to_spend: state.toSpend, golden };
         peeled.set(id, row);
         return row;
      }
      if (fn === 'claim_limit_increase') {
         const id = String(a.p_id);
         if (!claims.has(id)) return { ok: true, claimed: 0, new_limit: state.limit };
         claims.delete(id);
         state.limit += 1;
         return { ok: true, claimed: 1, new_limit: state.limit };
      }
      if (fn === 'game_start') {
         if (!(state.spendOn && state.gamesOn)) return off;
         const game = GAME_OF[String(a.p_game)];
         if (!game) return { ok: false, reason: 'unknown_game' };
         const R = MOCK_RACES[game];
         if (state.playsLeft <= 0) return { ok: false, reason: 'daily_cap' };
         // #35: a full day still plays, for nothing
         const full = state.netToday >= DAILY_NET;
         const entry = full ? 0 : R.entry;
         if (state.toSpend < entry) return { ok: false, reason: 'short', need: entry - state.toSpend };
         state.toSpend -= entry;
         state.playsLeft -= 1;
         // after a returned play the next start of that game meets the same rivals (#18)
         const seed = lastSeed.get(game) ?? state.gameSeed ?? Math.floor(rnd() * 2147483646);
         lastSeed.delete(game);
         const pick = seededRng(seed ^ 0x5bd1e995);
         // #33: a pace is sent; the real total (pace × duration, ±8% hidden last stretch) only at the finish
         const paced = RIVAL_IDS.map((id) => {
            const r = rivalRange(game, id, state.best[game] ?? 0);
            const target = r[0] + pick() * (r[1] - r[0]);
            return { id, pace: Math.round((target / R.secs) * 100) / 100, score: Math.max(0, Math.round(target * (1 + (pick() * 2 - 1) * 0.08))) };
         });
         const session = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
         sessions.set(session, { game, rivals: paced.map((x) => ({ id: x.id, score: x.score })), seed, entry, full, done: false, refunded: false });
         return {
            ok: true,
            session,
            game: SERVER_GAME[game],
            seed,
            duration_s: R.secs,
            entry,
            window_s: R.secs + 90,
            rivals: paced.map((x) => ({ id: x.id, pace: x.pace })),
            pay: R.pay,
            plays_left: state.playsLeft,
            to_spend: state.toSpend,
            daily_full: full
         };
      }
      if (fn === 'game_finish') {
         const s = sessions.get(String(a.p_session));
         if (!s) return { ok: false, reason: 'not_found', entry_refunded: false };
         if (s.done) return { ok: false, reason: 'replayed', entry_refunded: s.refunded };
         s.done = true;
         const R = MOCK_RACES[s.game];
         if (state.forceFinish) {
            const back = state.forceFinish !== 'impossible';
            if (back) {
               s.refunded = true;
               state.toSpend += s.entry;
            }
            return { ok: false, reason: state.forceFinish, entry_refunded: back };
         }
         const score = Math.floor(Number(a.p_score));
         if (!(score >= 0) || score > R.capRate * R.secs + R.capRate) return { ok: false, reason: 'impossible', entry_refunded: false };
         const refund = (reason: string) => {
            s.refunded = true;
            state.toSpend += s.entry;
            return { ok: false, reason, entry_refunded: true };
         };
         const tr = a.p_trace;
         const sum = (x: unknown) => (Array.isArray(x) ? x.reduce((p: number, q: number) => p + q, 0) : NaN);
         const intsOk = (x: unknown, cap: number) => Array.isArray(x) && x.length <= R.secs + 2 && x.every((n) => Number.isInteger(n) && n >= 0 && n <= cap);
         if (tr != null) {
            if (s.game === 'bite') {
               const b = tr as { swallowed?: unknown; landed?: unknown };
               if (Array.isArray(tr) || !intsOk(b.swallowed, 99) || !intsOk(b.landed, 3) || score > sum(b.swallowed) || sum(b.landed) > 3) return refund('bad_trace');
            } else if (!intsOk(tr, R.capRate) || sum(tr) !== score) return refund('bad_trace');
         }
         if (a.p_log != null && JSON.stringify(a.p_log).length < 16000) logs.push(a.p_log);
         const place = placeOf(score, s.rivals);
         let payout = s.full ? 0 : payFor(s.game, score, place);
         let dailyFull = s.full;
         if (!s.full && state.netToday + payout - s.entry > DAILY_NET) {
            payout = Math.max(0, DAILY_NET - state.netToday + s.entry);
            dailyFull = true;
         }
         if (!s.full) state.netToday += payout - s.entry;
         const best = state.best[s.game] ?? 0;
         const newBest = score > best && score > 0;
         if (newBest) state.best[s.game] = score;
         state.best[s.game] ??= 0;
         if (place === 0 && score > 0) state.wins[s.game] = (state.wins[s.game] ?? 0) + 1;
         state.toSpend += payout;
         return { ok: true, place: place + 1, score, rivals: s.rivals, payout, premium: 0, to_spend: state.toSpend, best: Math.max(best, score), new_best: newBest, faster_than: null, plays_left: state.playsLeft, entry_refunded: false, daily_full: dailyFull };
      }
      if (fn === 'my_play_prizes') {
         if (!(state.spendOn && state.gamesOn)) return off;
         const ids = GAME_IDS.filter((g) => state.best[g] !== undefined || state.wins[g]);
         const races = Object.fromEntries(ids.map((g) => [SERVER_GAME[g], { wins: state.wins[g] ?? 0, best: state.best[g] ?? 0 }]));
         return { ok: true, stars: null, wins: ids.reduce((n, g) => n + (state.wins[g] ?? 0), 0), ...(state.noRaces ? {} : { races }) };
      }
      if (fn === 'game_board') {
         if (!(state.spendOn && state.gamesOn)) return off;
         const game = GAME_OF[String(a.p_game)];
         return { ok: true, game: a.p_game, rows: [], your_best: game ? (state.best[game] ?? null) : null, plays_left: state.playsLeft, faster_than: null };
      }
      return { ok: false, reason: 'not_found' };
   };

   const rpc: Rpc = (fn, args) => {
      calls.push({ fn, args: args ? JSON.parse(JSON.stringify(args)) : undefined });
      const f = state.fail[fn as keyof MockState['fail']];
      if (f === 'hang') return new Promise(() => {});
      if (f === 'error') return later(null).then(() => ({ data: null, error: new Error(`mock ${fn} failed`) }));
      if (f === 'refuse') return later({ ok: false, reason: 'not_now' });
      return later(answer(fn, args ?? {}));
   };
   return { rpc, calls, events, logs };
}

export function createMockApi(state: MockState = mockState()) {
   const { rpc, calls, events, logs } = createMockRpc(state);
   const api: TansanApi = createTansanApi(rpc);
   return { ...api, state, calls, events, logs };
}
export type MockApi = ReturnType<typeof createMockApi>;
