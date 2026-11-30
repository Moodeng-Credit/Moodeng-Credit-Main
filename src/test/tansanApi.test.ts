import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => {
      throw new Error('the real client must not be built in these tests');
   },
   isSupabaseBrowserConfigured: () => false
}));

import { createTansanApi, parseFinish, parseMyCaps, parsePandesal, parsePeel, parseStart, type Rpc } from '@/views/tansan/api';
import { createMockApi, mockState, payFor, placeOf } from '@/views/tansan/mock';
import { resultView } from '@/views/tansan/result';
import { decodeEntries, encodeEntries, encodeTrace } from '@/views/tansan/trace';
import { tansanT } from '@/views/tansan/strings';
import type { GameResult } from '@/views/tansan/types';

const t = tansanT('en');

describe('API adapters', () => {
   it('my_caps: off, junk or missing = switch off with nothing to peel', () => {
      for (const raw of [null, undefined, 'x', 42, [], { enabled: false, caps: [{ id: 'a' }] }, { caps: [{ id: 'a' }] }]) {
         const c = parseMyCaps(raw);
         expect(c.enabled).toBe(false);
         expect(c.unpeeled).toEqual([]);
      }
   });
   it('my_caps: unpeeled caps never carry a value, even if the row has one', () => {
      const c = parseMyCaps({ enabled: true, collected: 6, album_size: 20, caps: [{ id: 'c1', design: 3, kind: 'gold', pts: 9 }, { id: 'c2', peeled: true, kind: 'small', pts: 4 }, { nope: 1 }] });
      expect(c.enabled).toBe(true);
      expect(c.collected).toBe(6);
      expect(c.unpeeled).toEqual([{ id: 'c1', design: 3, peeled: false, kind: null, pts: null }]);
   });
   it('peel_cap: gold, small and big read; an empty or unknown cap is unreadable (null), never 0', () => {
      expect(parsePeel({ kind: 'gold', design: 2, collected: 7 }, 'c')).toMatchObject({ kind: 'gold', pts: 0, collected: 7 });
      expect(parsePeel({ kind: 'small', pts: 4 }, 'c')).toMatchObject({ kind: 'small', pts: 4, capId: 'c' });
      expect(parsePeel({ kind: 'small', pts: 0 }, 'c')).toBeNull();
      expect(parsePeel({ kind: 'diamond', pts: 4 }, 'c')).toBeNull();
      expect(parsePeel(null, 'c')).toBeNull();
   });
   it('my_pandesal: numbers are read, never negative; a game with no entry is not open', () => {
      const p = parsePandesal({ games_enabled: true, balance: '12', plays_left: -2, plays_per_day: 3, entry: { munch: 3, bite: 3 }, best: { munch: 70 }, claim_waiting: true });
      expect(p).toMatchObject({ gamesEnabled: true, balance: 12, playsLeft: 0, claimWaiting: true, games: ['munch', 'bite'], best: { munch: 70 } });
      expect(parsePandesal('nope')).toBeNull();
   });
   it('game_start: refusals keep their reason; a start without play id or rivals is an error', () => {
      expect(parseStart({ ok: false, reason: 'no_plays', plays_left: 0 }, 'munch')).toEqual({ ok: false, reason: 'no_plays', balance: undefined, playsLeft: 0 });
      expect(parseStart({ ok: false, reason: 'weird' }, 'munch')).toMatchObject({ ok: false, reason: 'error' });
      expect(parseStart({ play_id: 'p1', rivals: [] }, 'munch')).toMatchObject({ ok: false, reason: 'error' });
      expect(parseStart({ play_id: 'p1', rivals: [{ id: 'shark', target: 3 }] }, 'munch')).toMatchObject({ ok: false });
      const s = parseStart({ play_id: 'p1', seed: 77, entry: 3, balance: 9, plays_left: 2, rivals: [{ id: 'pio', target: 52, a: 0.2, f: 1.4, ph: 0.5 }] }, 'munch');
      expect(s).toMatchObject({ ok: true, playId: 'p1', seed: 77, balance: 9, playsLeft: 2 });
   });
   it('game_finish: no place or pay = not saved; faster-than only 1..9', () => {
      expect(parseFinish({ score: 9 }, 'munch')).toEqual({ ok: false });
      expect(parseFinish({ ok: false }, 'munch')).toEqual({ ok: false });
      const f = parseFinish({ score: 80, place: 1, pay: 6, rivals: [{ id: 'pio', score: 50 }, { id: 'tala', score: 99 }], best: 70, new_best: true, balance: 20, plays_left: 2, faster_than: 12 }, 'munch');
      expect(f).toMatchObject({ ok: true, place: 1, pay: 6, newBest: true, fasterThan: null, nextPlaceMore: null });
   });
   it('the real module never throws: a failing or slow RPC reads as off / not saved', async () => {
      const failing: Rpc = () => Promise.resolve({ data: null, error: new Error('down') });
      const api = createTansanApi(failing);
      await expect(api.myCaps()).resolves.toMatchObject({ enabled: false });
      await expect(api.myPandesal()).resolves.toBeNull();
      await expect(api.peelCap('c', 'tap')).resolves.toBeNull();
      await expect(api.gameStart('munch')).resolves.toEqual({ ok: false, reason: 'error' });
      await expect(api.gameFinish({ playId: 'p', game: 'munch', score: 1, trace: [], raw: 1, dropped: 0, secs: 10, tapMode: false })).resolves.toEqual({ ok: false });
      const throwing: Rpc = () => {
         throw new Error('boom');
      };
      await expect(createTansanApi(throwing).myCaps()).resolves.toMatchObject({ enabled: false });
   });
   it('the real module sends the score and the compact trace to game_finish', async () => {
      const seen: { fn: string; args?: Record<string, unknown> }[] = [];
      const rpc: Rpc = (fn, args) => {
         seen.push({ fn, args });
         return Promise.resolve({ data: { score: 2, place: 3, pay: 1, rivals: [], best: 0, balance: 1, plays_left: 0 }, error: null });
      };
      const r = await createTansanApi(rpc).gameFinish({
         playId: 'p9',
         game: 'munch',
         score: 2,
         raw: 3,
         dropped: 1,
         secs: 11.3,
         tapMode: false,
         trace: [
            { tick: 300, k: 'tap', ok: true },
            { tick: 301, k: 'tap', ok: false },
            { tick: 320, k: 'tap', ok: true }
         ]
      });
      expect(r.ok).toBe(true);
      expect(seen[0].fn).toBe('game_finish');
      const tr = seen[0].args?.p_trace as ReturnType<typeof encodeTrace>;
      expect(tr).toMatchObject({ v: 1, n: 3, counted: 2, raw: 3, dropped: 1 });
      expect(tr.e).toEqual([
         [300, 't'],
         [1, 't!'],
         [19, 't']
      ]);
   });
   it('trace encoding round-trips ticks', () => {
      const e = encodeEntries([
         { tick: 5, k: 'aim', v: 76, ok: true },
         { tick: 9, k: 'L', ok: true },
         { tick: 9, k: 'L', ok: false }
      ]);
      expect(decodeEntries(e)).toEqual([
         { tick: 5, code: 'a76' },
         { tick: 9, code: 'L' },
         { tick: 9, code: 'L!' }
      ]);
   });
});

describe('mock server mirrors the prototype rules', () => {
   it('entry is taken by the server, plays run out, never more than the basket', async () => {
      const api = createMockApi(mockState({ balance: 30, playsLeft: 3 }));
      for (let i = 0; i < 3; i++) expect((await api.gameStart('munch')).ok).toBe(true);
      expect(await api.gameStart('munch')).toMatchObject({ ok: false, reason: 'no_plays' });
      expect(api.state.balance).toBe(21);
      const poor = createMockApi(mockState({ balance: 2 }));
      expect(await poor.gameStart('munch')).toMatchObject({ ok: false, reason: 'short' });
      expect(poor.state.balance).toBe(2);
   });
   it('600 caps: never empty, golden caps rare, and a golden cap moves nothing but the claim', async () => {
      const api = createMockApi(mockState({ seed: 11, delayMs: 0, unpeeled: Array.from({ length: 600 }, (_, i) => ({ id: `c${i}`, design: i % 20 })) }));
      let gold = 0;
      let min = 99;
      for (let i = 0; i < 600; i++) {
         const r = await api.peelCap(`c${i}`, 'tap');
         expect(r).not.toBeNull();
         if (r!.kind === 'gold') gold++;
         else min = Math.min(min, r!.pts);
      }
      expect(min).toBeGreaterThanOrEqual(1);
      expect(gold).toBeGreaterThan(0);
      expect(gold).toBeLessThan(80);
   });
   it('a score of 0 pays 0; a tie goes to the rival; a play can be finished once', async () => {
      expect(payFor('munch', 0, 0)).toBe(0);
      expect(placeOf(70, [{ score: 70 }, { score: 50 }, { score: 90 }])).toBe(2);
      const api = createMockApi(mockState({ balance: 9 }));
      const s = await api.gameStart('tug');
      if (!s.ok) throw new Error('start');
      const f = await api.gameFinish({ playId: s.playId, game: 'tug', score: 0, trace: [], raw: 0, dropped: 0, secs: 8, tapMode: false });
      expect(f).toMatchObject({ ok: true, pay: 0, place: 3 });
      expect(await api.gameFinish({ playId: s.playId, game: 'tug', score: 40, trace: [], raw: 0, dropped: 0, secs: 8, tapMode: false })).toEqual({ ok: false });
      expect(api.state.balance).toBe(6);
   });
});

describe('result view-model uses only the server answer', () => {
   const base: GameResult = {
      ok: true,
      game: 'munch',
      score: 78,
      place: 1,
      pay: 6,
      rivals: [
         { id: 'pio', score: 54 },
         { id: 'kiko', score: 72 },
         { id: 'tala', score: 97 }
      ],
      best: 74,
      newBest: true,
      balance: 33,
      playsLeft: 2,
      nextPlaceMore: 4,
      fasterThan: null
   };
   it('podium is 2nd-1st-3rd, board ranks you with the characters', () => {
      const v = resultView(base, t);
      expect(v.headline).toBe('You: 78 bites · #2 today');
      expect(v.podium.map((p) => [p.place, p.id])).toEqual([
         [2, 'you'],
         [1, 'tala'],
         [3, 'kiko']
      ]);
      expect(v.board.map((b) => [b.rank, b.id])).toEqual([
         [1, 'tala'],
         [2, 'you'],
         [3, 'kiko'],
         [4, 'pio']
      ]);
      expect(v.board.find((b) => b.id === 'you')?.tag).toBe('New best!');
      expect(v.payLine).toBe('You won 6 Pandesal');
      expect(v.beatLine).toBe('Beat #1 to win 4 more Pandesal');
      expect(v.fasterLine).toBeNull();
      expect(v.canRaceAgain).toBe(true);
   });
   it('no "beat" line when the server did not say how much; your best shows as a ghost row', () => {
      const v = resultView({ ...base, newBest: false, best: 80, nextPlaceMore: null }, t);
      expect(v.beatLine).toBe('');
      const ghost = v.board.find((b) => b.ghost);
      expect(ghost).toMatchObject({ id: 'best', rank: null, score: 80 });
      expect(v.board.filter((b) => !b.ghost).map((b) => b.rank)).toEqual([1, 2, 3, 4]);
   });
   it('the server place wins over the order of the scores', () => {
      const v = resultView({ ...base, score: 72, place: 2 }, t);
      expect(v.board.find((b) => b.id === 'you')?.rank).toBe(3);
   });
   it('last place keeps the consolation; 0 pays nothing and says Good try with the server balance', () => {
      expect(resultView({ ...base, score: 10, place: 3, pay: 1 }, t).payLine).toBe('You keep 1 Pandesal for trying.');
      const z = resultView({ ...base, score: 0, place: 3, pay: 0, balance: 18, playsLeft: 0 }, t);
      expect(z.payLine).toBe('Good try. You still have 18 Pandesal.');
      expect(z.big).toBeNull();
      expect(z.canRaceAgain).toBe(false);
      expect(z.playsLine).toBe('No more plays today. Come back tomorrow.');
   });
   it('first place: #1 line; bangka fresh tray only from the server place; tug shark line from the score', () => {
      expect(resultView({ ...base, place: 0, score: 120 }, t).beatLine).toBe('You are #1 today!');
      expect(resultView({ ...base, game: 'bangka', place: 0, score: 110 }, t).extraLine).toBe('First to the bakery boat. Fresh tray!');
      expect(resultView({ ...base, game: 'bangka', place: 1, score: 110 }, t).extraLine).toBeNull();
      expect(resultView({ ...base, game: 'tug', place: 0, score: 45 }, t).extraLine).toBe('You pulled the shark out!');
      expect(resultView({ ...base, game: 'tug', place: 3, score: 12 }, t).extraLine).toBe('Splash! The shark got away.');
   });
   it('faster-than shows only when the server sends it', () => {
      expect(resultView({ ...base, fasterThan: 7 }, t).fasterLine).toBe('Faster than 7 of 10 players today');
   });
});
