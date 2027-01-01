import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => {
      throw new Error('the real client must not be built in these tests');
   },
   isSupabaseBrowserConfigured: () => false
}));

import {
   createTansanApi,
   deviceHint,
   parseBoard,
   parseClaim,
   parseFinish,
   parseMyCaps,
   parsePandesal,
   parsePeel,
   parseStart,
   type Rpc,
   SERVER_GAME
} from '@/views/tansan/api';
import { createMockApi, DAILY_NET, mockState, payFor, placeOf } from '@/views/tansan/mock';
import { resultView } from '@/views/tansan/result';
import { createMunch } from '@/views/tansan/sims/munch';
import { FINAL_EASE_MS, rivalAt } from '@/views/tansan/sims/race';
import { tansanT } from '@/views/tansan/strings';
import { biteTrace, decodeEntries, encodeEntries, finishTrace, inputLog, perSecondTrace } from '@/views/tansan/trace';
import type { GameResult } from '@/views/tansan/types';

const t = tansanT('en');

describe('API adapters (contract v1)', () => {
   it('my_pandesal: caps/games need spend on too; a refusal or junk = everything off', () => {
      expect(parsePandesal({ ok: true, to_spend: 42, on: { spend: true, caps: true, games: false }, games: { entry: 3 } })).toEqual({ capsOn: true, gamesOn: false, hubOn: false, toSpend: 42, games: null });
      expect(parsePandesal({ ok: true, to_spend: null, on: { spend: false, caps: true, games: true } })).toEqual({ capsOn: false, gamesOn: false, hubOn: false, toSpend: null, games: null });
      expect(parsePandesal({ ok: true, to_spend: 9, on: { spend: true, games: true }, games: { entry: 3, plays_per_day: 3, plays_left: 2, pay: [8, 5, 3, 1], first_premium: 2 } })?.games).toEqual({
         entry: 3,
         playsPerDay: 3,
         playsLeft: 2,
         pay: [8, 5, 3, 1],
         firstPremium: 2,
         dailyFull: false
      });
      expect(parsePandesal({ ok: true, to_spend: 9, on: { spend: true, games: true }, games: { entry: 3, daily_full: true } })?.games?.dailyFull).toBe(true);
      for (const raw of [null, 'x', { ok: false, reason: 'off' }, { on: { spend: true, caps: true } }]) expect(parsePandesal(raw)).toBeNull();
   });
   it('my_caps: off / refused / junk = no cap surface', () => {
      for (const raw of [null, undefined, 42, [], { ok: false, reason: 'off' }, { unpeeled: [{ id: 'a', design: 1 }] }]) {
         const c = parseMyCaps(raw);
         expect(c.enabled).toBe(false);
         expect(c.unpeeled).toEqual([]);
      }
   });
   it('my_caps: unpeeled caps carry only id + design; the album counts designs', () => {
      const c = parseMyCaps({
         ok: true,
         to_spend: 9,
         unpeeled: [{ id: 'c1', design: 7, created_at: 'x', kind: 'gold', points: 9 }, { design: 2 }],
         collection: [
            { design: 7, count: 2 },
            { design: 3, count: 1 },
            { design: 99, count: 1 }
         ],
         album_size: 20,
         peeled: 3
      });
      expect(c).toEqual({ enabled: true, unpeeled: [{ id: 'c1', design: 7 }], designs: [3, 7], albumSize: 20, toSpend: 9 });
   });
   it('peel_cap: small/big read; gold needs its golden block; an empty cap is unreadable, never 0', () => {
      expect(parsePeel({ ok: true, already: false, kind: 'small', points: 5, design: 7, to_spend: 47, golden: null }, 'c')).toEqual({
         capId: 'c',
         kind: 'small',
         pts: 5,
         design: 7,
         toSpend: 47,
         golden: null,
         already: false
      });
      expect(parsePeel({ ok: true, kind: 'gold', points: 0, design: 2, golden: { amount: 1, claim_id: 'k1' } }, 'c')?.golden).toEqual({ amount: 1, claimId: 'k1', newLimit: null });
      expect(parsePeel({ ok: true, kind: 'gold', points: 0, design: 2, golden: { amount: 1, new_limit: 16 } }, 'c')?.golden).toEqual({ amount: 1, claimId: null, newLimit: 16 });
      expect(parsePeel({ ok: true, kind: 'gold', points: 0, design: 2 }, 'c')).toBeNull();
      expect(parsePeel({ ok: true, kind: 'small', points: 0 }, 'c')).toBeNull();
      expect(parsePeel({ ok: false, reason: 'too_fast' }, 'c')).toBeNull();
      expect(parsePeel({ ok: true, kind: 'diamond', points: 4 }, 'c')).toBeNull();
   });
   it('game_start: refusals map to the screen reasons; a start without session, seed or rivals is an error', () => {
      expect(parseStart({ ok: false, reason: 'daily_cap' }, 'munch')).toEqual({ ok: false, reason: 'no_plays' });
      expect(parseStart({ ok: false, reason: 'short', need: 2 }, 'munch')).toEqual({ ok: false, reason: 'short', need: 2 });
      expect(parseStart({ ok: false, reason: 'unknown_game' }, 'munch')).toEqual({ ok: false, reason: 'error' });
      expect(parseStart({ ok: true, seed: 1, rivals: [{ id: 'pio', score: 3 }] }, 'munch')).toEqual({ ok: false, reason: 'error' });
      expect(parseStart({ ok: true, session: 's', rivals: [{ id: 'pio', score: 3 }] }, 'munch')).toEqual({ ok: false, reason: 'error' });
      expect(parseStart({ ok: true, session: 's', seed: 4, rivals: [{ id: 'shark', score: 3 }] }, 'munch')).toEqual({ ok: false, reason: 'error' });
   });
   it('game_start (#33): rivals come as a pace; the animation runs to pace × duration, same seed same race', () => {
      const raw = {
         ok: true,
         session: 's1',
         game: 'bamboo',
         seed: 123456789,
         duration_s: 10,
         entry: 3,
         window_s: 100,
         rivals: [
            { id: 'pio', pace: 5.41 },
            { id: 'kiko', pace: 7.2 },
            { id: 'tala', pace: 9.6 }
         ],
         pay: [5, 4, 3, 3],
         plays_left: 2,
         to_spend: 39,
         daily_full: false
      };
      const a = parseStart(raw, 'munch');
      const b = parseStart(raw, 'munch');
      if (!a.ok || !b.ok) throw new Error('start');
      expect(a).toMatchObject({ playId: 's1', entry: 3, pay: [5, 4, 3, 3], playsLeft: 2, toSpend: 39, durationS: 10, windowS: 100, dailyFull: false });
      expect(a.rivals.map((r) => [r.id, rivalAt(r, 1)])).toEqual([
         ['pio', 54],
         ['kiko', 72],
         ['tala', 96]
      ]);
      expect(a.rivals).toEqual(b.rivals);
      expect(parseStart({ ...raw, rivals: [{ id: 'pio', score: 54 }] }, 'munch')).toEqual({ ok: false, reason: 'error' });
      expect(parseStart({ ...raw, entry: 0, daily_full: true }, 'munch')).toMatchObject({ ok: true, entry: 0, dailyFull: true });
   });
   it('photo finish: the counters ease from the animation to the server totals', () => {
      const s = parseStart({ ok: true, session: 's', seed: 7, duration_s: 10, rivals: [{ id: 'tala', pace: 9.6 }] }, 'munch');
      if (!s.ok) throw new Error('start');
      const m = createMunch(s.rivals);
      while (!m.core.R.done) m.step();
      expect(m.core.rivalNow(s.rivals[0])).toBe(96);
      m.core.setFinals([{ id: 'tala', score: 103 }], 1000);
      m.core.tickWall(1000);
      expect(m.core.rivalNow(s.rivals[0])).toBe(96);
      m.core.tickWall(1000 + FINAL_EASE_MS);
      expect(m.core.rivalNow(s.rivals[0])).toBe(103);
      m.core.setFinals([{ id: 'tala', score: 90 }], 5000, true);
      expect(m.core.rivalNow(s.rivals[0])).toBe(90);
   });
   it('game_finish: 1-based place becomes 0-based; payout + premium; next place from the play pay table', () => {
      const f = parseFinish(
         {
            ok: true,
            place: 2,
            score: 74,
            rivals: [
               { id: 'pio', score: 54 },
               { id: 'kiko', score: 71 },
               { id: 'tala', score: 97 }
            ],
            payout: 5,
            premium: 0,
            to_spend: 44,
            best: 81,
            new_best: false,
            faster_than: 12,
            plays_left: 2
         },
         'munch',
         [8, 5, 3, 1]
      );
      expect(f).toMatchObject({ ok: true, place: 1, pay: 5, premium: 0, balance: 44, best: 81, nextPlaceMore: 3, fasterThan: null, playsLeft: 2 });
      expect(parseFinish({ ok: true, place: 1, payout: 8, premium: 4, score: 120, to_spend: 1 }, 'munch', [8, 5, 3, 1])).toMatchObject({ place: 0, pay: 12, nextPlaceMore: null });
   });
   it('game_finish: every refusal is "not saved" with its reason', () => {
      for (const r of ['off', 'not_found', 'replayed', 'early', 'late', 'impossible', 'bad_trace'])
         expect(parseFinish({ ok: false, reason: r, entry_refunded: r !== 'impossible' }, 'munch')).toEqual({ ok: false, reason: r, entryRefunded: r !== 'impossible' });
      expect(parseFinish({ ok: false, reason: 'late' }, 'munch')).toEqual({ ok: false, reason: 'late', entryRefunded: null });
      expect(parseFinish({ ok: true, score: 3 }, 'munch')).toEqual({ ok: false, reason: 'error', entryRefunded: null });
      expect(parseFinish(null, 'munch')).toEqual({ ok: false, reason: 'error', entryRefunded: null });
      expect(parseFinish({ ok: true, place: 1, payout: 8, score: 1, entry_refunded: false }, 'munch')).toMatchObject({ ok: true, entryRefunded: false });
   });
   it('game_board and claim_limit_increase read', () => {
      expect(parseBoard({ ok: true, rows: [{ id: 'tala', score: 98 }, { id: 'you', score: 74 }, { id: 'bob', score: 3 }], your_best: 81, plays_left: 2, faster_than: 4 }, 'munch')).toEqual({
         game: 'munch',
         rows: [
            { id: 'tala', score: 98 },
            { id: 'you', score: 74 }
         ],
         best: 81,
         playsLeft: 2,
         fasterThan: 4
      });
      expect(parseBoard({ ok: false, reason: 'off' }, 'munch')).toBeNull();
      expect(parseClaim({ claimed: 1, new_limit: 16 })).toBe(16);
      expect(parseClaim({ claimed: 0, new_limit: 15 })).toBeNull();
   });
   it('the real module sends the contract argument names and the server game id', async () => {
      const seen: { fn: string; args?: Record<string, unknown> }[] = [];
      const rpc: Rpc = (fn, args) => {
         seen.push({ fn, args });
         return Promise.resolve({ data: { ok: false, reason: 'off' }, error: null });
      };
      const api = createTansanApi(rpc);
      await api.peelCap('cap-1');
      await api.gameStart('munch', 'ios-safari');
      await api.gameFinish({ playId: 'ses', game: 'munch', score: 3, perSecond: [1, 2], pay: [], trace: [], tapMode: false });
      await api.gameBoard('munch');
      await api.claimLimit('k');
      await api.gameAbandon('ses');
      api.event('sound', { on: false });
      api.event('Bad Kind', {});
      await new Promise((r) => setTimeout(r, 0));
      expect(seen).toEqual([
         { fn: 'peel_cap', args: { p_id: 'cap-1' } },
         { fn: 'game_start', args: { p_game: 'bamboo', p_device: 'ios-safari' } },
         { fn: 'game_finish', args: { p_session: 'ses', p_score: 3, p_trace: [1, 2], p_log: { v: 1, dt: 1 / 120, game: 'munch', n: 0, cut: false, tap_mode: false, e: [] } } },
         { fn: 'game_board', args: { p_game: 'bamboo' } },
         { fn: 'claim_limit_increase', args: { p_id: 'k' } },
         { fn: 'game_abandon', args: { p_session: 'ses' } },
         { fn: 'tansan_event', args: { p: { on: false, kind: 'sound' } } }
      ]);
      expect(SERVER_GAME).toEqual({ munch: 'bamboo', bite: 'bite', tug: 'tug', bangka: 'bangka' });
   });
   it('the real module never throws: a failing or throwing RPC reads as off / not saved', async () => {
      const failing: Rpc = () => Promise.resolve({ data: null, error: new Error('down') });
      const api = createTansanApi(failing);
      await expect(api.myCaps()).resolves.toMatchObject({ enabled: false });
      await expect(api.myPandesal()).resolves.toBeNull();
      await expect(api.peelCap('c')).resolves.toBeNull();
      await expect(api.gameStart('munch')).resolves.toEqual({ ok: false, reason: 'error' });
      await expect(api.gameFinish({ playId: 'p', game: 'munch', score: 1, perSecond: [1], pay: [], trace: [], tapMode: false })).resolves.toEqual({ ok: false, reason: 'error', entryRefunded: null });
      await expect(api.gameAbandon('p')).resolves.toEqual({ ok: false, reason: 'error' });
      expect(() => api.event('peel', { how: 'tap' })).not.toThrow();
      const throwing: Rpc = () => {
         throw new Error('boom');
      };
      await expect(createTansanApi(throwing).myCaps()).resolves.toMatchObject({ enabled: false });
   });
   it('Big Bite trace: swallowed / landed per second; score never above swallowed, landed at most 3', () => {
      expect(biteTrace({ swallowed: [0, 2, 1], landed: [0, 1, 0] }, 1)).toEqual({ swallowed: [0, 2, 1], landed: [0, 1, 0] });
      expect(biteTrace({ swallowed: [1], landed: [] }, 2)).toBeNull();
      expect(biteTrace({ swallowed: [5], landed: [2, 2] }, 3)).toBeNull();
      expect(finishTrace('bite', 3, [3], null)).toBeNull();
      expect(finishTrace('tug', 3, [3], null)).toEqual([3]);
   });
   it('the input log stays under 16 kB', () => {
      const big = Array.from({ length: 5000 }, (_, i) => ({ tick: i * 3, k: 'tap', ok: i % 2 === 0 }));
      const log = inputLog('munch', big);
      expect(JSON.stringify(log).length).toBeLessThanOrEqual(15000);
      expect(log.cut).toBe(true);
   });
   it('per-second trace: sums to the score, at most duration + 2, none above the per-second cap', () => {
      expect(perSecondTrace([7, 8, 16], 31, 'munch')).toBeNull();
      expect(perSecondTrace([7, 8, 9], 24, 'munch')).toEqual([7, 8, 9]);
      expect(perSecondTrace([7, 8, 9], 25, 'munch')).toBeNull();
      expect(perSecondTrace([3, -2, 4], 5, 'tug')).toBeNull();
      expect(perSecondTrace(Array.from({ length: 13 }, () => 1), 13, 'munch')).toBeNull();
      expect(perSecondTrace([], 0, 'tug')).toEqual([]);
   });
   it('the full input log encodes and decodes (kept for a future measurement slot)', () => {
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
   it('device hint is short and says os + browser', () => {
      expect(deviceHint('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) FBAN/MessengerForiOS')).toBe('ios-messenger');
      expect(deviceHint('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile')).toBe('android-chrome');
      expect(deviceHint('x'.repeat(100)).length).toBeLessThanOrEqual(40);
   });
});

describe('mock server (prototype numbers, contract shapes) through the real adapters', () => {
   it('entry is taken by the server, plays run out, never more than the basket', async () => {
      const api = createMockApi(mockState({ toSpend: 30, playsLeft: 3, delayMs: 0 }));
      for (let i = 0; i < 3; i++) expect((await api.gameStart('munch')).ok).toBe(true);
      expect(await api.gameStart('munch')).toEqual({ ok: false, reason: 'no_plays' });
      expect(api.state.toSpend).toBe(21);
      const poor = createMockApi(mockState({ toSpend: 2, delayMs: 0 }));
      expect(await poor.gameStart('munch')).toEqual({ ok: false, reason: 'short', need: 1 });
      expect(poor.state.toSpend).toBe(2);
   });
   it('600 caps: never empty, golden caps rare; a golden cap waits for its claim; a second peel adds nothing', async () => {
      const api = createMockApi(mockState({ seed: 11, delayMs: 0, unpeeled: Array.from({ length: 600 }, (_, i) => ({ id: `c${i}`, design: 1 + (i % 20) })) }));
      let gold = 0;
      let min = 99;
      for (let i = 0; i < 600; i++) {
         const r = await api.peelCap(`c${i}`);
         expect(r).not.toBeNull();
         if (r!.kind === 'gold') {
            gold++;
            expect(r!.golden?.claimId).toBeTruthy();
         } else min = Math.min(min, r!.pts);
      }
      expect(min).toBeGreaterThanOrEqual(1);
      expect(gold).toBeGreaterThan(0);
      expect(gold).toBeLessThan(80);
      const before = api.state.toSpend;
      const again = await api.peelCap('c0');
      expect(again?.already).toBe(true);
      expect(api.state.toSpend).toBe(before);
   });
   it('no room: a forced golden cap answers as big with points', async () => {
      const api = createMockApi(mockState({ delayMs: 0, room: false, unpeeled: [{ id: 'g', design: 1, force: 'gold' }] }));
      const r = await api.peelCap('g');
      expect(r?.kind).toBe('big');
      expect(r?.pts).toBeGreaterThanOrEqual(15);
   });
   it('a score of 0 pays 0; ties go to the player; a session finishes once', async () => {
      expect(payFor('munch', 0, 0)).toBe(0);
      expect(placeOf(70, [{ score: 70 }, { score: 50 }, { score: 90 }])).toBe(1);
      const api = createMockApi(mockState({ toSpend: 9, delayMs: 0 }));
      const s = await api.gameStart('tug');
      if (!s.ok) throw new Error('start');
      const f = await api.gameFinish({ playId: s.playId, game: 'tug', score: 0, perSecond: [], pay: s.pay, trace: [], tapMode: false });
      expect(f).toMatchObject({ ok: true, pay: 0, place: 3, entryRefunded: false });
      expect(await api.gameFinish({ playId: s.playId, game: 'tug', score: 40, perSecond: [8, 8, 8, 8, 8], pay: s.pay, trace: [], tapMode: false })).toEqual({ ok: false, reason: 'replayed', entryRefunded: false });
      expect(api.state.toSpend).toBe(6);
      expect((await api.gameAbandon(s.playId)).ok).toBe(false);
   });
   it('abandon: entry back once; the first 2 returned plays a day use no play; the same rivals next time', async () => {
      const api = createMockApi(mockState({ toSpend: 30, playsLeft: 3, delayMs: 0, gameSeed: undefined }));
      const plays: number[] = [];
      let firstSeed = 0;
      for (let i = 0; i < 3; i++) {
         const s = await api.gameStart('bangka');
         if (!s.ok) throw new Error('start');
         if (i === 0) firstSeed = s.seed;
         else expect(s.seed).toBe(firstSeed);
         const a = await api.gameAbandon(s.playId);
         expect(a).toMatchObject({ ok: true, already: false, entryRefunded: true, toSpend: 30 });
         expect(await api.gameAbandon(s.playId)).toMatchObject({ ok: true, already: true });
         plays.push(a.ok ? (a.playsLeft ?? -1) : -1);
      }
      expect(plays).toEqual([3, 3, 2]);
   });
   it('impossible keeps the entry; a bad trace gives it back; Big Bite takes its own trace shape', async () => {
      const api = createMockApi(mockState({ toSpend: 30, delayMs: 0 }));
      let s = await api.gameStart('munch');
      if (!s.ok) throw new Error('start');
      expect(await api.gameFinish({ playId: s.playId, game: 'munch', score: 999, perSecond: [], pay: s.pay, trace: [], tapMode: false })).toEqual({ ok: false, reason: 'impossible', entryRefunded: false });
      s = await api.gameStart('munch');
      if (!s.ok) throw new Error('start');
      expect(await api.gameFinish({ playId: s.playId, game: 'munch', score: 5, perSecond: [5, 1], pay: s.pay, trace: [], tapMode: false })).toMatchObject({ ok: true });
      expect(api.state.toSpend).toBe(24 + 3);
      const b = await api.gameStart('bite');
      if (!b.ok) throw new Error('start');
      const r = await api.gameFinish({ playId: b.playId, game: 'bite', score: 3, perSecond: [3], bite: { swallowed: [0, 3], landed: [0, 3] }, pay: b.pay, trace: [], tapMode: false });
      expect(r).toMatchObject({ ok: true, score: 3 });
      expect(api.calls.find((c) => c.fn === 'game_finish' && (c.args?.p_trace as { swallowed?: unknown })?.swallowed)).toBeTruthy();
   });
   it('the rivals totals arrive only at the finish and differ from pace × duration by at most 8%', async () => {
      const api = createMockApi(mockState({ toSpend: 30, delayMs: 0 }));
      const s = await api.gameStart('munch');
      if (!s.ok) throw new Error('start');
      const startRaw = api.calls.find((c) => c.fn === 'game_start');
      expect(startRaw).toBeTruthy();
      const f = await api.gameFinish({ playId: s.playId, game: 'munch', score: 0, perSecond: [], pay: s.pay, trace: [], tapMode: false });
      if (!f.ok) throw new Error('finish');
      for (const r of f.rivals) {
         const anim = rivalAt(s.rivals.find((x) => x.id === r.id)!, 1);
         expect(Math.abs(r.score - anim)).toBeLessThanOrEqual(Math.ceil(anim * 0.08) + 1);
      }
   });
   it('daily_full (#35): a full day still plays, costs 0 and pays 0; a payout past the cap is cut', async () => {
      const api = createMockApi(mockState({ toSpend: 30, delayMs: 0, netToday: DAILY_NET - 1 }));
      let s = await api.gameStart('munch');
      if (!s.ok) throw new Error('start');
      expect(s).toMatchObject({ entry: 3, dailyFull: false });
      let f = await api.gameFinish({ playId: s.playId, game: 'munch', score: 140, perSecond: [14, 14, 14, 14, 14, 14, 14, 14, 14, 14], pay: s.pay, trace: [], tapMode: false });
      expect(f).toMatchObject({ ok: true, place: 0, pay: 4, dailyFull: true });
      expect(await api.myPandesal()).toMatchObject({ games: { dailyFull: true } });
      s = await api.gameStart('munch');
      if (!s.ok) throw new Error('start');
      expect(s).toMatchObject({ entry: 0, dailyFull: true });
      const before = api.state.toSpend;
      f = await api.gameFinish({ playId: s.playId, game: 'munch', score: 140, perSecond: [14, 14, 14, 14, 14, 14, 14, 14, 14, 14], pay: s.pay, trace: [], tapMode: false });
      expect(f).toMatchObject({ ok: true, pay: 0, dailyFull: true });
      expect(api.state.toSpend).toBe(before);
   });
   it('switch off: everything reads as off', async () => {
      const api = createMockApi(mockState({ spendOn: false, delayMs: 0, unpeeled: [{ id: 'a', design: 1 }] }));
      expect(await api.myPandesal()).toEqual({ capsOn: false, gamesOn: false, hubOn: false, toSpend: null, games: null });
      expect((await api.myCaps()).enabled).toBe(false);
      expect(await api.gameStart('munch')).toEqual({ ok: false, reason: 'off' });
   });
});

describe('result view-model uses only the server answer', () => {
   const base: GameResult = {
      ok: true,
      game: 'munch',
      score: 78,
      place: 1,
      pay: 6,
      premium: 0,
      rivals: [
         { id: 'pio', score: 54 },
         { id: 'kiko', score: 72 },
         { id: 'tala', score: 97 }
      ],
      best: 78,
      newBest: true,
      balance: 33,
      playsLeft: 2,
      nextPlaceMore: 4,
      fasterThan: null,
      entryRefunded: false,
      dailyFull: false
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
   it('one bite / pull / stroke is singular; 0 and 2+ are plural; the board header stays plural', () => {
      expect(resultView({ ...base, score: 1, place: 3 }, t).headline).toBe('You: 1 bite · #4 today');
      expect(resultView({ ...base, score: 1, place: 3 }, t).unit).toBe('bites');
      expect(resultView({ ...base, score: 2, place: 3 }, t).headline).toBe('You: 2 bites · #4 today');
      expect(resultView({ ...base, score: 0, place: 3 }, t).headline).toBe('You: 0 bites · #4 today');
      expect(resultView({ ...base, game: 'tug', score: 1, place: 3 }, t).headline).toBe('You: 1 pull · #4 today');
      expect(resultView({ ...base, game: 'bangka', score: 1, place: 3 }, t).headline).toBe('You: 1 stroke · #4 today');
      expect(resultView({ ...base, game: 'bangka', score: 3, place: 3 }, t).headline).toBe('You: 3 strokes · #4 today');
   });
   it('no "beat" line when the server numbers do not give one; your best shows as a ghost row', () => {
      const v = resultView({ ...base, newBest: false, best: 80, nextPlaceMore: null }, t);
      expect(v.beatLine).toBe('');
      expect(v.board.find((b) => b.ghost)).toMatchObject({ id: 'best', rank: null, score: 80 });
      expect(v.board.filter((b) => !b.ghost).map((b) => b.rank)).toEqual([1, 2, 3, 4]);
   });
   it('a tie puts you above the rival, and the server place wins over the order of the scores', () => {
      expect(resultView({ ...base, score: 72, place: 1 }, t).board.find((b) => b.id === 'you')?.rank).toBe(2);
      expect(resultView({ ...base, score: 72, place: 2 }, t).board.find((b) => b.id === 'you')?.rank).toBe(3);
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
   it('daily_full: the kind line, never an error; no "beat" line', () => {
      const z = resultView({ ...base, pay: 0, dailyFull: true }, t);
      expect(z.payLine).toBe("That's all the Pandesal for today. Play for fun, come back tomorrow.");
      expect(z.beatLine).toBe('');
      const cut = resultView({ ...base, pay: 2, dailyFull: true }, t);
      expect(cut.payLine).toBe('You won 2 Pandesal');
      expect(cut.dailyLine).toBe("That's all the Pandesal for today. Play for fun, come back tomorrow.");
   });
   it('faster-than shows only when the server sends it', () => {
      expect(resultView({ ...base, fasterThan: 7 }, t).fasterLine).toBe('Faster than 7 of 10 players today');
   });
});
