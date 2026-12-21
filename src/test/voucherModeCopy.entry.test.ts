import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readRewardAmounts, readSummary } from '@/views/pandesal/api';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import { useFirstOnTimeClaim, useRewardsArePandesal, useStreakRewardUnit } from '@/views/pandesal/entry';
import type { EntryState } from '@/views/pandesal/types';

// my_pandesal().reward_amounts (migration 20261201090000) → the screens' units. Older servers send no key: the
// screens then behave exactly as before. Made-up data.
const state = vi.hoisted(() => ({ entry: null as unknown }));
vi.mock('@/views/pandesal/apiContext', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@/views/pandesal/apiContext')>()),
   useEntryState: () => state.entry
}));

const RAW = {
   ok: true,
   earned: 30,
   to_spend: null,
   claims: [{ id: 'c1', kind: 'first_on_time', amount: 10, created_at: '2026-12-01T01:00:00Z' }],
   claims_total: 10,
   rewards_mode: 'pandesal',
   vouchers_left: [],
   on: { spend: false, bakery: false, caps: false, games: false, hub: false },
   reward_amounts: {
      first_on_time: 10,
      streak_3: 15,
      streak_5: 25,
      grow: [
         { at: 200, amount: 50 },
         { at: 400, amount: 75 }
      ],
      spin: { grab100: 51, food50: 26, locked50: 27 }
   },
   voucher_cutover_at: '2026-12-02T00:00:00Z'
};
const probe = () => {
   let out: unknown;
   const P = () => {
      out = { unit: useStreakRewardUnit(), pdl: useRewardsArePandesal(), claim: useFirstOnTimeClaim() };
      return null;
   };
   renderToStaticMarkup(createElement(P));
   return out as { unit: unknown; pdl: boolean; claim: unknown };
};

afterEach(() => {
   state.entry = null;
});

describe('reward amounts from my_pandesal', () => {
   it('parses the amounts; leaves out anything odd', () => {
      expect(readRewardAmounts(RAW.reward_amounts)).toEqual({
         byStep: { 1: 10, 3: 15, 5: 25 },
         grow: { 200: 50, 400: 75 },
         spin: { grab100: 51, food50: 26, locked50: 27 }
      });
      expect(readSummary(RAW)!.cutoverAt).toBe('2026-12-02T00:00:00Z');
      expect(readRewardAmounts({ first_on_time: -1, streak_3: 'x', grow: [{ at: 200 }, 'bad', { at: 400, amount: 75 }] })).toEqual({
         byStep: {},
         grow: { 400: 75 }
      });
      expect(readRewardAmounts(null)).toBeNull();
   });
   it('not answered yet, or the read failed: Pandesal with no number, never food', () => {
      state.entry = null;
      expect(probe().unit).toEqual({ kind: 'pandesal', byStep: {} });
   });
   it('an older server (no key): the summary and the entry state are exactly as before', () => {
      const { reward_amounts: _drop, voucher_cutover_at: _c, ...old } = RAW;
      const summary = readSummary(old)!;
      expect('rewardAmounts' in summary).toBe(false);
      expect('rewardAmounts' in entryFrom(summary, null)!).toBe(false);
      expect(readSummary(RAW)!.rewardAmounts?.grow).toEqual({ 200: 50, 400: 75 });
   });
   it('the unit: vouchers mode = food; pandesal + bakery off = the server amounts; bakery on = the shelf (as before)', () => {
      state.entry = entryFrom(readSummary({ ...RAW, rewards_mode: 'vouchers' }), null);
      expect(probe()).toEqual({ unit: { kind: 'php' }, pdl: false, claim: null });
      state.entry = entryFrom(readSummary(RAW), null);
      expect(probe()).toEqual({
         unit: { kind: 'pandesal', byStep: { 1: 10, 3: 15, 5: 25 }, byPandesal: { 200: 50, 400: 75 } },
         pdl: true,
         claim: { id: 'c1', kind: 'first_on_time', amount: 10, createdAt: '2026-12-01T01:00:00Z' }
      });
      state.entry = {
         ...(entryFrom(readSummary(RAW), null) as EntryState),
         awards: { onTime: 11, streak3: 16, streak5: 26, streak10: 50 }
      };
      expect((probe().unit as { byStep: unknown }).byStep).toEqual({ 1: 11, 3: 16, 5: 26 });
      const { reward_amounts: _drop, voucher_cutover_at: _c, ...old } = RAW;
      state.entry = entryFrom(readSummary(old), null);
      expect(probe().unit).toEqual({ kind: 'pandesal', byStep: {} });
   });
});
