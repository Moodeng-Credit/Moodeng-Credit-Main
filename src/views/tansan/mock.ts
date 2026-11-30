// A stand-in server that answers exactly like the prototype's rules (N/tansan/tansan.html CONFIG + rules).
// Used by the tests and the Playwright harness only; the app always uses api.ts. Every number that the real
// server owns (cap values, entry, pay table, rival targets, places) is decided HERE, never in the screens.

import { type GameId, RIVAL_IDS, type RivalId } from '@/views/tansan/config';
import { type RivalPace, seededRng } from '@/views/tansan/sims/race';
import type { Board, CapKind, CapRow, FinishInput, GameFinish, GameStart, MyCaps, Pandesal, PeelResult, TansanApi } from '@/views/tansan/types';

type Rival = [number, number] | { def: number; spread: number; min: number; max: number };
export const MOCK_RACES: Record<GameId, { entry: number; pay: number[]; capRate: number; secs: number; bands: Record<'casual' | 'quick' | 'fast', [number, number]>; rivals: Record<RivalId, Rival> }> = {
   munch: { entry: 3, pay: [10, 6, 4, 1], capRate: 15, secs: 10, bands: { casual: [55, 65], quick: [75, 90], fast: [95, 110] }, rivals: { pio: [50, 58], kiko: { def: 70, spread: 6, min: 59, max: 91 }, tala: [92, 104] } },
   bite: { entry: 3, pay: [10, 6, 4, 1], capRate: 4, secs: 30, bands: { casual: [10, 16], quick: [18, 24], fast: [26, 31] }, rivals: { pio: [9, 13], kiko: { def: 19, spread: 3, min: 14, max: 25 }, tala: [26, 30] } },
   tug: { entry: 3, pay: [10, 6, 4, 1], capRate: 8, secs: 8, bands: { casual: [20, 26], quick: [30, 38], fast: [42, 50] }, rivals: { pio: [17, 21], kiko: { def: 27, spread: 3, min: 22, max: 36 }, tala: [38, 44] } },
   bangka: { entry: 3, pay: [10, 6, 4, 1], capRate: 12, secs: 10, bands: { casual: [55, 65], quick: [75, 90], fast: [95, 110] }, rivals: { pio: [48, 56], kiko: { def: 68, spread: 6, min: 57, max: 85 }, tala: [88, 98] } }
};
export const MOCK_CAP = { small: [3, 8] as const, big: [15, 25] as const, pBig: 0.18, pGold: 0.04, albumSize: 20 };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export function rivalRange(game: GameId, id: RivalId, best: number): [number, number] {
   const d = MOCK_RACES[game].rivals[id];
   if (Array.isArray(d)) return [d[0], d[1]];
   const b = best || d.def;
   return [clamp(b - d.spread, d.min, d.max), clamp(b + d.spread, d.min, d.max)];
}
export function makeRivals(game: GameId, best: number, rnd: () => number): RivalPace[] {
   return RIVAL_IDS.map((id) => {
      const r = rivalRange(game, id, best);
      return { id, target: Math.round(r[0] + rnd() * (r[1] - r[0])), a: 0.12 + rnd() * 0.14, f: 1 + rnd() * 1.5, ph: rnd() };
   });
}
/** A tie goes to the rival: you have to beat the number. 0 = first. */
export const placeOf = (score: number, rivals: { score: number }[]) => rivals.filter((r) => r.score >= score).length;
export const payFor = (game: GameId, score: number, place: number) => (score <= 0 ? 0 : MOCK_RACES[game].pay[Math.min(place, MOCK_RACES[game].pay.length - 1)]);

export type MockState = {
   capsOn: boolean;
   gamesOn: boolean;
   boardOn: boolean;
   balance: number;
   playsLeft: number;
   playsPerDay: number;
   collected: number;
   unpeeled: { id: string; design: number; force?: CapKind }[];
   best: Partial<Record<GameId, number>>;
   claimWaiting: boolean;
   room: boolean;
   /** Failure injection for tests. */
   fail: Partial<Record<'myCaps' | 'peel' | 'pandesal' | 'start' | 'finish' | 'board', boolean>>;
   seed: number;
   /** Force the seed of every game (harness). */
   gameSeed?: number;
   /** Answer delay in ms (0 = next microtask). */
   delayMs: number;
};

export const mockState = (over: Partial<MockState> = {}): MockState => ({
   capsOn: true,
   gamesOn: true,
   boardOn: true,
   balance: 0,
   playsLeft: 3,
   playsPerDay: 3,
   collected: 0,
   unpeeled: [],
   best: {},
   claimWaiting: false,
   room: true,
   fail: {},
   seed: 5,
   delayMs: 5,
   ...over
});

export function createMockApi(state: MockState = mockState()) {
   const rnd = seededRng(state.seed);
   const plays = new Map<string, { game: GameId; rivals: RivalPace[]; entry: number; done: boolean }>();
   const calls: { fn: string; args: unknown }[] = [];
   const events: { name: string; props: Record<string, unknown> }[] = [];
   let n = 0;
   const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
   const later = <T>(v: T) => (state.delayMs > 0 ? new Promise<T>((res) => setTimeout(() => res(v), state.delayMs)) : Promise.resolve(v));
   const boom = (what: keyof MockState['fail']) => {
      if (state.fail[what]) return Promise.reject(new Error(`mock ${what} failed`));
      return null;
   };
   const pandesal = (): Pandesal => ({
      gamesEnabled: state.gamesOn,
      balance: state.balance,
      playsLeft: state.playsLeft,
      playsPerDay: state.playsPerDay,
      entry: { munch: 3, bite: 3, tug: 3, bangka: 3 },
      games: ['munch', 'bite', 'tug', 'bangka'],
      best: { ...state.best },
      claimWaiting: state.claimWaiting,
      boardEnabled: state.boardOn
   });

   const api: TansanApi & { state: MockState; calls: typeof calls; events: typeof events } = {
      state,
      calls,
      events,
      myCaps() {
         calls.push({ fn: 'my_caps', args: null });
         const f = boom('myCaps');
         if (f) return f as Promise<MyCaps>;
         const unpeeled: CapRow[] = state.unpeeled.map((c) => ({ id: c.id, design: c.design, peeled: false, kind: null, pts: null }));
         return later({ enabled: state.capsOn, unpeeled: state.capsOn ? unpeeled : [], collected: state.collected, albumSize: MOCK_CAP.albumSize });
      },
      peelCap(capId, how) {
         calls.push({ fn: 'peel_cap', args: { capId, how } });
         const f = boom('peel');
         if (f) return f as Promise<PeelResult | null>;
         const i = state.unpeeled.findIndex((c) => c.id === capId);
         if (i < 0 || !state.capsOn) return later(null);
         const cap = state.unpeeled.splice(i, 1)[0];
         let kind: CapKind;
         let pts = 0;
         if (cap.force === 'gold' && state.room) kind = 'gold';
         else if (state.room && rnd() < MOCK_CAP.pGold) kind = 'gold';
         else if (cap.force === 'big' || rnd() < MOCK_CAP.pBig) {
            kind = 'big';
            pts = ri(MOCK_CAP.big[0], MOCK_CAP.big[1]);
         } else {
            kind = 'small';
            pts = ri(MOCK_CAP.small[0], MOCK_CAP.small[1]);
         }
         state.collected = Math.min(MOCK_CAP.albumSize, state.collected + 1);
         if (kind === 'gold') state.claimWaiting = true;
         else state.balance += pts;
         return later({ capId, kind, pts, design: cap.design, collected: state.collected, albumSize: MOCK_CAP.albumSize, balance: state.balance });
      },
      myPandesal() {
         calls.push({ fn: 'my_pandesal', args: null });
         const f = boom('pandesal');
         if (f) return f as Promise<Pandesal | null>;
         return later(pandesal());
      },
      gameStart(game) {
         calls.push({ fn: 'game_start', args: { game } });
         const f = boom('start');
         if (f) return f as Promise<GameStart>;
         if (!state.gamesOn) return later({ ok: false, reason: 'off' } as const);
         const entry = MOCK_RACES[game].entry;
         if (state.playsLeft <= 0) return later({ ok: false, reason: 'no_plays', balance: state.balance, playsLeft: 0 } as const);
         if (state.balance < entry) return later({ ok: false, reason: 'short', balance: state.balance, playsLeft: state.playsLeft } as const);
         state.balance -= entry;
         state.playsLeft -= 1;
         const seed = state.gameSeed ?? Math.floor(rnd() * 2147483646) + 1;
         const rivals = makeRivals(game, state.best[game] ?? 0, seededRng(seed ^ 0x5bd1e995));
         const playId = `play-${++n}`;
         plays.set(playId, { game, rivals, entry, done: false });
         return later({ ok: true, playId, game, seed, rivals, entry, balance: state.balance, playsLeft: state.playsLeft } as const);
      },
      gameFinish(input) {
         calls.push({ fn: 'game_finish', args: { playId: input.playId, score: input.score, traceLen: input.trace.length } });
         const f = boom('finish');
         if (f) return f as Promise<GameFinish>;
         const p = plays.get(input.playId);
         if (!p || p.done) return later({ ok: false } as const);
         p.done = true;
         const max = MOCK_RACES[p.game].capRate * MOCK_RACES[p.game].secs;
         const score = Math.max(0, Math.min(max, Math.floor(input.score)));
         const rivals = p.rivals.map((r) => ({ id: r.id, score: r.target }));
         const place = placeOf(score, rivals);
         const pay = payFor(p.game, score, place);
         const best = state.best[p.game] ?? 0;
         const newBest = score > best && score > 0;
         if (newBest) state.best[p.game] = score;
         state.balance += pay;
         const next = place > 0 && score > 0 ? MOCK_RACES[p.game].pay[place - 1] - pay : null;
         return later({ ok: true, game: p.game, score, place, pay, rivals, best, newBest, balance: state.balance, playsLeft: state.playsLeft, nextPlaceMore: next, fasterThan: null } as const);
      },
      gameBoard(game) {
         calls.push({ fn: 'game_board', args: { game } });
         const f = boom('board');
         if (f) return f as Promise<Board | null>;
         return later(state.boardOn ? { game, rows: [], best: state.best[game] ?? null } : null);
      },
      event(name, props) {
         events.push({ name, props });
      }
   };
   return api;
}
export type MockApi = ReturnType<typeof createMockApi>;
