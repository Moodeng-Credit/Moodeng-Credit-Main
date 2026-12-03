import { describe, expect, it } from 'vitest';

import { fetchMyBaseLessons } from '@/views/baseLessons/api';
import { typedIsBase } from '@/views/baseLessons/networks';
import {
   type BaseLessonsServerState,
   cashoutVariant,
   decideBaseLessons,
   readServerState,
   repayVariant
} from '@/views/baseLessons/placement';

const fresh: BaseLessonsServerState = {
   enabled: true,
   lesson_passed_at: null,
   pinball_done_at: null,
   basket_done_at: null,
   history_cashout: false,
   history_repay: false
};
const at = '2026-11-30T03:00:00Z';
const ok = (state: Partial<BaseLessonsServerState> | null, where: 'cashout' | 'repay') =>
   decideBaseLessons({ where, status: 'success', state: state ? { ...fresh, ...state } : null });

describe('decideBaseLessons: first-timers', () => {
   it('first cash-out: lesson + check, then the pinball', () => {
      expect(ok({}, 'cashout')).toEqual(['lesson', 'pinball']);
   });
   it('first repayment when they never passed the lesson: lesson, then two games in a row (pinball, basket)', () => {
      expect(ok({}, 'repay')).toEqual(['lesson', 'pinball', 'basket']);
   });
   it('passed the quiz and played the pinball at cash-out: the repayment still has the quiz, then the basket', () => {
      expect(ok({ lesson_passed_at: at, pinball_done_at: at }, 'repay')).toEqual(['lesson', 'basket']);
   });
   it('games done but the quiz never passed: quiz, pinball (never played), basket', () => {
      expect(ok({ basket_done_at: at }, 'repay')).toEqual(['lesson', 'pinball', 'basket']);
   });
   it('lesson passed at repay first: the first cash-out is the pinball only', () => {
      expect(ok({ lesson_passed_at: at, basket_done_at: at }, 'cashout')).toEqual(['pinball']);
   });
   it('nothing in the loan application: only cash-out and repay have places', () => {
      expect(decideBaseLessons({ where: 'loan' as never, status: 'success', state: fresh })).toEqual([]);
   });
});

describe('decideBaseLessons: returning borrowers', () => {
   it('after the pinball: the tick box at cash-out, nothing else', () => {
      expect(ok({ lesson_passed_at: at, pinball_done_at: at }, 'cashout')).toEqual(['tick']);
   });
   it('every repayment (2026-12-03): quiz + basket again, even after doing all three', () => {
      expect(ok({ lesson_passed_at: at, pinball_done_at: at, basket_done_at: at }, 'repay')).toEqual(['lesson', 'basket']);
   });
   it('repaid before launch (the PDAX → Ethereum case): quiz and games at repay, tick only at cash-out', () => {
      const pre = { history_cashout: true, history_repay: true };
      expect(ok(pre, 'cashout')).toEqual(['tick']);
      expect(ok(pre, 'repay')).toEqual(['lesson', 'pinball', 'basket']);
   });
   it('repay never shows the one-tap reminder any more: the basket ends on the address', () => {
      for (const st of [{}, { history_repay: true }, { lesson_passed_at: at, pinball_done_at: at, basket_done_at: at }])
         expect(ok(st, 'repay')).not.toContain('reminder');
   });
   it('cashed out before launch but never repaid: the quiz AND both games at the first repayment', () => {
      // 2026-12-02: a borrower who cashed out before launch got only the basket, never the quiz, and repaid on Ethereum.
      expect(ok({ history_cashout: true }, 'repay')).toEqual(['lesson', 'pinball', 'basket']);
      expect(ok({ history_cashout: true }, 'cashout')).toEqual(['tick']);
   });
});

describe('decideBaseLessons: the cash-out check is one tick box, the pinball never comes back', () => {
   // An older server answer may still carry pinball_again: it is ignored.
   const old = (state: Record<string, unknown>, where: 'cashout' | 'repay') =>
      decideBaseLessons({ where, status: 'success', state: readServerState({ ...fresh, ...state, pinball_again: true }) });
   it('a returning borrower gets the tick box, whatever the server says about pinball_again', () => {
      expect(old({ lesson_passed_at: at, pinball_done_at: at }, 'cashout')).toEqual(['tick']);
      expect(old({ history_cashout: true }, 'cashout')).toEqual(['tick']);
   });
   it('repay is quiz + basket every time', () => {
      expect(old({ lesson_passed_at: at, pinball_done_at: at, basket_done_at: at }, 'repay')).toEqual(['lesson', 'basket']);
   });
});

describe('decideBaseLessons: switch and failures', () => {
   it('switch off (enabled false) = nothing anywhere', () => {
      expect(ok({ enabled: false }, 'cashout')).toEqual([]);
      expect(ok({ enabled: false }, 'repay')).toEqual([]);
   });
   it('test mode: the server says enabled only for listed accounts; enabled = same as on', () => {
      expect(ok({ enabled: true }, 'cashout')).toEqual(['lesson', 'pinball']);
   });
   it('loading, error, no data, missing fields = nothing (money never waits on a lesson)', () => {
      expect(decideBaseLessons({ where: 'cashout', status: 'pending', state: fresh })).toEqual([]);
      expect(decideBaseLessons({ where: 'cashout', status: 'error', state: fresh })).toEqual([]);
      expect(decideBaseLessons({ where: 'repay', status: 'success', state: null })).toEqual([]);
      expect(decideBaseLessons({ where: 'repay', status: 'success', state: readServerState({}) })).toEqual([]);
      expect(decideBaseLessons({ where: 'repay', status: 'success', state: readServerState('nope') })).toEqual([]);
   });
   it('readServerState keeps only known fields with the right types', () => {
      expect(readServerState({ enabled: 'true', pinball_again: 1, lesson_passed_at: 7 })).toEqual({
         enabled: false,
         lesson_passed_at: null,
         pinball_done_at: null,
         basket_done_at: null,
         history_cashout: false,
         history_repay: false
      });
      expect(readServerState({ enabled: true, lesson_passed_at: at })?.lesson_passed_at).toBe(at);
   });
   it('RPC failure: fetchMyBaseLessons throws (query = error -> nothing shown)', async () => {
      await expect(fetchMyBaseLessons(async () => ({ data: null, error: { message: 'boom' } }))).rejects.toBeTruthy();
   });
   it('RPC missing (PostgREST 404 error) also throws', async () => {
      await expect(
         fetchMyBaseLessons(async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.my_base_lessons' } }))
      ).rejects.toBeTruthy();
   });
   it('RPC that never answers times out (4 s)', async () => {
      const never = () => new Promise<{ data: unknown; error: unknown }>(() => {});
      const start = Date.now();
      await expect(fetchMyBaseLessons(never)).rejects.toBeTruthy();
      expect(Date.now() - start).toBeGreaterThanOrEqual(3900);
   }, 10_000);
   it('RPC ok: the payload is read', async () => {
      const s = await fetchMyBaseLessons(async () => ({ data: { ...fresh, pinball_done_at: at, pinball_again: true }, error: null }));
      expect(s?.pinball_done_at).toBe(at);
      expect(s).not.toHaveProperty('pinball_again');
   });
});

describe('per-app variant follows the method the flow already knows', () => {
   it('cash-out providers', () => {
      expect(cashoutVariant('gcash')).toBe('GCrypto');
      expect(cashoutVariant('pdax')).toBe('PDAX');
      for (const p of ['bank', 'qr', 'maya', 'walt', 'binance', 'coinsph', 'kraken', 'coinbase']) expect(cashoutVariant(p)).toBeNull();
   });
   it('repay sources', () => {
      expect(repayVariant('gcrypto')).toBe('GCrypto');
      expect(repayVariant('pdax')).toBe('PDAX');
      for (const p of ['coinsph', 'binance', 'tokocrypto', 'reku', 'pintu', 'indodax', 'moneybees']) expect(repayVariant(p)).toBeNull();
   });
});

describe('typed answer at the end of the quiz', () => {
   it('accepts Base however it is typed', () => {
      for (const t of ['Base', 'base', ' BASE ', 'Base network', 'USDC (Base)', 'USDCBASE']) expect(typedIsBase(t), t).toBe(true);
   });
   it('refuses anything else', () => {
      for (const t of ['', 'Ethereum', 'USDC', 'Polygon', 'bas', 'basee', 'Base or Ethereum']) expect(typedIsBase(t), t).toBe(false);
   });
});
