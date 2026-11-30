import { describe, expect, it } from 'vitest';

import { createPandesalApi, type Rpc } from '@/views/pandesal/api';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';

// The real adapter against the contract's own example answers (scratchpad pandesal-contract.md v1), plus the
// mock (which answers in the same JSON and goes through the same readers). Made-up numbers only.

const fake = (answers: Record<string, unknown>, calls: { fn: string; args?: Record<string, unknown> }[] = []): Rpc => {
   return async (fn, args) => {
      calls.push({ fn, args });
      const a = answers[fn];
      if (a instanceof Error) return { data: null, error: a };
      return { data: a, error: null };
   };
};

const SHELF = {
   ok: true,
   earned: 142,
   to_spend: 42,
   items: [
      { id: 'limit', price: 30, can_afford: true, need: 0, available: true, reason: null },
      { id: 'spin', price: 15, can_afford: true, need: 0, available: true, reason: null },
      { id: 'lucky', price: 10, can_afford: true, need: 0, available: false, reason: 'tried_today' },
      { id: 'fee', price: 25, can_afford: true, need: 0, available: false, reason: 'not_now' }
   ],
   month: { used: 2, cap: 3 },
   limit: { now: 15, top: 25 },
   hint: { on_time_payments: 1 }
};
const HUB = {
   ok: true,
   feed: {
      streak: 4,
      best: 6,
      fed_today: false,
      week: Array.from({ length: 7 }, (_, i) => ({ day: `2026-11-${24 + i}`, fed: i >= 2 && i < 6 })),
      milestone_every: 7,
      to_milestone: 3
   },
   sure: { notches: 3, notches_for: 5, needs_repay: false, month: { used: 1, cap: 3 } },
   limit_claims: { count: 1, total: 1 },
   pandesal: { earned: 142, to_spend: 42, claims: 1, claims_total: 20 },
   caps: { unpeeled: 1 },
   jar: { loan_id: 'l-1', due_day: '2026-12-30', first_day: '2026-12-15', total: 11, planned_day: '2026-12-23', weeks: 3, ticks: 1, ticked_this_week: false, full: false },
   lesson: { done_this_week: false, passed_this_week: false, tries_left: 3 },
   play: { days_this_week: 2, plays_left_today: 3 },
   luck: 2,
   board: { rank: 12, of: 57 },
   on: { spend: true, bakery: true, caps: true, games: true, hub: true }
};

describe('real adapter: state reads', () => {
   it('my_pandesal: the two numbers, rewards and switches', async () => {
      const api = createPandesalApi(
         fake({
            my_pandesal: {
               ok: true,
               earned: 142,
               to_spend: 42,
               claims: [{ id: 'c1', kind: 'streak_3', amount: 15, created_at: '2026-11-30T00:00:00Z' }, { id: 'c2', kind: 'something_new', amount: 5 }, { id: 'bad' }],
               claims_total: 20,
               rewards_mode: 'pandesal',
               on: { spend: true, bakery: true, caps: false, games: true, hub: true }
            }
         })
      );
      const s = await api.summary();
      expect(s).toEqual({
         earned: 142,
         spend: 42,
         claims: [
            { id: 'c1', kind: 'streak_3', amount: 15 },
            { id: 'c2', kind: 'other', amount: 5 }
         ],
         claimsTotal: 20,
         on: { spend: true, bakery: true, caps: false, games: true, hub: true }
      });
   });
   it('my_pandesal with spending off: to_spend null stays null', async () => {
      const s = await createPandesalApi(fake({ my_pandesal: { ok: true, earned: 3, to_spend: null, claims: [], claims_total: 0, on: {} } })).summary();
      expect(s?.spend).toBeNull();
      expect(s?.on).toEqual({ spend: false, bakery: false, caps: false, games: false, hub: false });
   });
   it('bakery_shelf: items in order with reasons, month, limit, hint', async () => {
      const b = await createPandesalApi(fake({ bakery_shelf: SHELF })).bakery();
      expect(b).toMatchObject({ earned: 142, spend: 42, month: { used: 2, cap: 3 }, limit: 15, top: 25, hint: 1 });
      expect(b?.items.map((i) => [i.id, i.price, i.available, i.reason])).toEqual([
         ['limit', 30, true, null],
         ['spin', 15, true, null],
         ['lucky', 10, false, 'tried_today'],
         ['fee', 25, false, 'not_now']
      ]);
   });
   it('bakery_shelf: no month rule and unknown top are null; junk items are dropped', async () => {
      const b = await createPandesalApi(
         fake({ bakery_shelf: { ...SHELF, month: null, limit: { now: 15, top: null }, hint: { on_time_payments: null }, items: [...SHELF.items, { id: 'voucher', price: 5 }, { id: 'spin', price: 99 }] } })
      ).bakery();
      expect(b?.month).toBeNull();
      expect(b?.top).toBeNull();
      expect(b?.hint).toBeNull();
      expect(b?.items.map((i) => i.id)).toEqual(['limit', 'spin', 'lucky', 'fee']);
   });
   it('hub_state: every part read; missing parts are null', async () => {
      const h = await createPandesalApi(fake({ hub_state: HUB })).hub();
      expect(h?.feed).toMatchObject({ streak: 4, best: 6, fedToday: false, every: 7, toMilestone: 3 });
      expect(h?.feed?.week).toHaveLength(7);
      expect(h?.sure).toEqual({ notches: 3, need: 5, needsRepay: false, month: { used: 1, cap: 3 } });
      expect(h?.jar).toMatchObject({ total: 11, plannedDay: '2026-12-23', weeks: 3, ticks: 1 });
      expect(h?.luck).toBe(2);
      expect(h?.board).toEqual({ rank: 12, of: 57 });
      const bare = await createPandesalApi(fake({ hub_state: { ...HUB, sure: null, jar: null, board: null, luck: 9 } })).hub();
      expect(bare?.sure).toBeNull();
      expect(bare?.jar).toBeNull();
      expect(bare?.board).toBeNull();
      expect(bare?.luck).toBeNull();
   });
   it('a refusal, an error, garbage or a timeout = null (hidden), never a throw', async () => {
      expect(await createPandesalApi(fake({ hub_state: { ok: false, reason: 'off' } })).hub()).toBeNull();
      expect(await createPandesalApi(fake({ bakery_shelf: new Error('42883 function does not exist') })).bakery()).toBeNull();
      expect(await createPandesalApi(fake({ my_pandesal: 'nonsense' })).summary()).toBeNull();
      expect(await createPandesalApi(fake({ my_pandesal: { ok: true, earned: true } })).summary()).toBeNull();
      const throwing: Rpc = () => {
         throw new Error('network');
      };
      expect(await createPandesalApi(throwing).summary()).toBeNull();
   });
});

describe('real adapter: actions', () => {
   it('bakery_trade limit: one call, the new limit in the answer (no second claim)', async () => {
      const calls: { fn: string; args?: Record<string, unknown> }[] = [];
      const r = await createPandesalApi(
         fake({ bakery_trade: { ok: true, item: 'limit', price: 30, earned: 142, to_spend: 12, result: { amount: 1, new_limit: 16, month: { used: 3, cap: 3 } } } }, calls)
      ).trade('limit');
      expect(calls).toEqual([{ fn: 'bakery_trade', args: { p_item: 'limit' } }]);
      expect(r).toEqual({ ok: true, item: 'limit', price: 30, earned: 142, spend: 12, result: { item: 'limit', amount: 1, newLimit: 16, month: { used: 3, cap: 3 } } });
   });
   it('bakery_trade lucky: a miss with the bar, a win to claim, a banked win', async () => {
      const t = (result: unknown) => createPandesalApi(fake({ bakery_trade: { ok: true, item: 'lucky', price: 10, earned: 1, to_spend: 2, result } })).trade('lucky');
      expect((await t({ won: false, luck: 2, notches: 3, notches_for: 5, sure: false })).ok && (await t({ won: false, luck: 2, notches: 3, notches_for: 5 }))).toMatchObject({
         result: { item: 'lucky', lucky: { won: false, notches: 3, notchesFor: 5 } }
      });
      expect(await t({ won: true, luck: 2, claim: true, amount: 1 })).toMatchObject({ result: { lucky: { won: true, outcome: 'claim', amount: 1 } } });
      expect(await t({ won: true, luck: 2, limit: 16 })).toMatchObject({ result: { lucky: { won: true, outcome: 'limit', limit: 16 } } });
      expect(await t({ won: true, luck: 2, banked: true, sure_needs_repay: true })).toMatchObject({ result: { lucky: { outcome: 'banked', sureNeedsRepay: true } } });
   });
   it('bakery_trade spin / fee shapes', async () => {
      expect(await createPandesalApi(fake({ bakery_trade: { ok: true, item: 'spin', price: 15, earned: 1, to_spend: 2, result: { spins_ready: 1 } } })).trade('spin')).toMatchObject({
         result: { item: 'spin', spinsReady: 1 }
      });
      expect(await createPandesalApi(fake({ bakery_trade: { ok: true, item: 'fee', price: 25, earned: 1, to_spend: 2, result: { amount: 1, expires_at: 'x' } } })).trade('fee')).toMatchObject({
         result: { item: 'fee', amount: 1 }
      });
   });
   it('every contract refusal passes through; unknown ones and failures read as "error"', async () => {
      for (const reason of ['off', 'unknown_item', 'month_full', 'at_top', 'needs_repay', 'tried_today', 'not_now', 'overdue', 'too_fast']) {
         expect(await createPandesalApi(fake({ bakery_trade: { ok: false, reason } })).trade('limit')).toEqual({ ok: false, reason, need: null });
      }
      expect(await createPandesalApi(fake({ bakery_trade: { ok: false, reason: 'short', need: 18 } })).trade('limit')).toEqual({ ok: false, reason: 'short', need: 18 });
      expect(await createPandesalApi(fake({ bakery_trade: { ok: false, reason: 'save_for_next_month' } })).trade('limit')).toMatchObject({ ok: false, reason: 'error' });
      expect(await createPandesalApi(fake({ bakery_trade: new Error('boom') })).trade('limit')).toMatchObject({ ok: false, reason: 'error' });
   });
   it('claim_pandesal: lands in "to spend" only; already = nothing added', async () => {
      const calls: { fn: string; args?: Record<string, unknown> }[] = [];
      expect(await createPandesalApi(fake({ claim_pandesal: { ok: true, claimed: 15, already: false, earned: 142, to_spend: 57 } }, calls)).claimPandesal('c1')).toEqual({
         ok: true,
         claimed: 15,
         already: false,
         earned: 142,
         spend: 57
      });
      expect(calls[0]).toEqual({ fn: 'claim_pandesal', args: { p_id: 'c1' } });
      expect(await createPandesalApi(fake({ claim_pandesal: { ok: false, reason: 'overdue' } })).claimPandesal('c1')).toEqual({ ok: false, reason: 'overdue' });
   });
   it('feed_moodeng, jar, lesson answers', async () => {
      const api = createPandesalApi(
         fake({
            feed_moodeng: { ok: true, already: false, streak: 7, best: 7, milestone: { claim_id: 'f7', amount: 20 } },
            repay_jar_set: { ok: true, jar: HUB.jar },
            repay_jar_tick: { ok: true, already: false, ticks: 2, weeks: 3, full: false },
            lesson_week: { ok: true, done: false, attempt: 'a1', questions: [{ id: 12, question: 'Q?', options: ['A', 'B', 'C'] }] },
            lesson_answer: { ok: true, passed: true, luck: 3, tries_left: 2 },
            claim_limit_increase: { claimed: 1, new_limit: 16 },
            my_limit_claims: { total: 1, items: [{ what: 'bonus', amount: 1 }] }
         })
      );
      expect(await api.feed()).toEqual({ ok: true, already: false, streak: 7, best: 7, milestone: { claimId: 'f7', amount: 20 } });
      expect(await api.jarSet('2026-12-23')).toMatchObject({ ok: true, jar: { plannedDay: '2026-12-23' } });
      expect(await api.jarTick()).toEqual({ ok: true, already: false, ticks: 2, weeks: 3, full: false });
      expect(await api.lessonWeek()).toEqual({ ok: true, done: false, attempt: 'a1', questions: [{ id: 12, question: 'Q?', options: ['A', 'B', 'C'] }] });
      expect(await api.lessonAnswer('a1', [0, 1, 2])).toEqual({ ok: true, passed: true, luck: 3, triesLeft: 2 });
      expect(await api.claimLimit()).toEqual({ ok: true, claimed: 1, newLimit: 16 });
      expect(await api.limitClaims()).toEqual({ total: 1, sureWaiting: true });
      expect(await createPandesalApi(fake({ lesson_week: { ok: true, done: true, passed: true } })).lessonWeek()).toEqual({ ok: true, done: true, passed: true });
      expect(await createPandesalApi(fake({ lesson_week: { ok: false, reason: 'tries_used' } })).lessonWeek()).toEqual({ ok: false, reason: 'tries_used' });
      // CHANGES 5: lesson_week may answer too_fast.
      expect(await createPandesalApi(fake({ lesson_week: { ok: false, reason: 'too_fast' } })).lessonWeek()).toEqual({ ok: false, reason: 'too_fast' });
      expect(await createPandesalApi(fake({ claim_limit_increase: { claimed: 0, new_limit: 15 } })).claimLimit()).toEqual({ ok: false });
   });
});

describe('mock: the prototypes behaviour in contract shapes', () => {
   it('a +$1 trade moves spend, the limit and the month; a full month refuses and takes nothing', async () => {
      const w = makeWorld('base');
      const api = createMockPandesalApi(w);
      const r = await api.trade('limit');
      expect(r).toMatchObject({ ok: true, spend: 12, result: { item: 'limit', newLimit: 16, month: { used: 3, cap: 3 } } });
      const shelf = await api.bakery();
      expect(shelf?.items[0]).toMatchObject({ id: 'limit', available: false, reason: 'month_full' });
      const before = w.spend;
      expect(await api.trade('limit')).toMatchObject({ ok: false, reason: 'month_full' });
      expect(w.spend).toBe(before);
   });
   it('short: refused with need; at the top: refused', async () => {
      expect(await createMockPandesalApi(makeWorld('poor')).trade('limit')).toEqual({ ok: false, reason: 'short', need: 24 });
      expect(await createMockPandesalApi(makeWorld('cap')).trade('limit')).toMatchObject({ ok: false, reason: 'at_top' });
      expect(await createMockPandesalApi(makeWorld('locked')).trade('limit')).toMatchObject({ ok: false, reason: 'needs_repay' });
   });
   it('a lucky try is played once a day; a miss fills a notch', async () => {
      const w = makeWorld('base');
      const api = createMockPandesalApi(w);
      expect(await api.trade('lucky')).toMatchObject({ ok: true, result: { lucky: { won: false, notches: 4, notchesFor: 5 } } });
      expect(await api.trade('lucky')).toMatchObject({ ok: false, reason: 'tried_today' });
   });
   it('feeding: once a day, the 7th day gives a Pandesal claim', async () => {
      const w = makeWorld('seven');
      const api = createMockPandesalApi(w);
      expect(await api.feed()).toMatchObject({ ok: true, already: false, streak: 7, milestone: { amount: 20 } });
      expect(await api.feed()).toMatchObject({ ok: true, already: true });
      const s = await api.summary();
      expect(s?.claims[0]).toMatchObject({ kind: 'feed_7', amount: 20 });
      expect(await api.claimPandesal(s!.claims[0].id)).toMatchObject({ ok: true, claimed: 20 });
   });
   it('switched off: summary says so, the shelf and hub are null; broken: every read is null', async () => {
      const off = createMockPandesalApi(makeWorld('off'));
      expect((await off.summary())?.on.bakery).toBe(false);
      expect(await off.bakery()).toBeNull();
      expect(await off.hub()).toBeNull();
      const broken = createMockPandesalApi(makeWorld('broken'));
      expect(await broken.summary()).toBeNull();
      expect(await broken.trade('limit')).toMatchObject({ ok: false, reason: 'error' });
   });
});
