import { act, createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/test/showRaiseAmounts';

import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import { readDailySpin, readMissionUse, readToday } from '@/views/pandesal/api';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import TodayCard, { goalLine, pandesalWheelSlices, TodayGoalLine, todayView } from '@/views/pandesal/TodayCard';
import { TODAY_STRINGS } from '@/views/pandesal/todayStrings';
import type { TodayState } from '@/views/pandesal/types';

// The daily Pandesal loop (20261201190000): the Today card, the wheel's Pandesal mode, the adapter's readers and the
// copy. Mock server only; sample numbers.

const box = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: box.locale }) }));

const flush = async () => {
   for (let i = 0; i < 8; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let log: string[];
const mount = async (el: ReactElement, ...presets: string[]) => {
   log = [];
   const world = makeWorld(...presets);
   const api = createMockPandesalApi(world, { log });
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => {
      root.render(
         createElement(QueryClientProvider, { client }, createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, el)))
      );
   });
   await flush();
   return world;
};
const click = async (el: Element | null) => {
   await act(async () => {
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
   });
};
// (the spin sheet is portalled to <body>)
const $ = (id: string) => host.querySelector(`[data-testid="${id}"]`) ?? document.body.querySelector(`[data-testid="${id}"]`);

beforeEach(() => {
   box.locale = 'en';
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

const RAW = {
   ok: true,
   on: true,
   day: '2026-12-13',
   overdue: false,
   not_now: false,
   spin: { daily: true, extra: true, left: 2, full: false, done_today: false, slices: [2, 3, 5, 8, 10], last: null },
   feed: { on: true, done: false },
   play: { on: true, done: false, left: 3 },
   streak: { days: 2, today: false, next: { at: 3, amount: 3 } },
   mission: { days: 2, need: 5, done: false, ready: false, used: false },
   goal: { kind: 'loan', amount: 1, from: '2026-12-18', due: '2026-12-31', now: false, days_left: 5 },
   waited_out: null,
   earned_today: 0,
   ceiling: 25,
   to_spend: 42
};

describe('readers', () => {
   it('today_state: off, garbage and a full answer', () => {
      expect(readToday({ ok: true, on: false })).toBeNull();
      expect(readToday(null)).toBeNull();
      expect(readToday('x')).toBeNull();
      const s = readToday(RAW) as TodayState;
      expect(s.spin).toMatchObject({ left: 2, extra: true, slices: [2, 3, 5, 8, 10] });
      expect(s.goal).toEqual({ kind: 'loan', amount: 1, from: '2026-12-18', due: '2026-12-31', now: false, daysLeft: 5 });
      expect(s.mission).toEqual({ days: 2, need: 5, done: false, ready: false, used: false });
      expect(readToday({ ...RAW, goal: { kind: 'loan' }, mission: { days: 9 } })).toMatchObject({ goal: null, mission: null });
   });
   it('daily_spin: a prize, the refusals, and nothing unknown', () => {
      expect(readDailySpin({ ok: true, prize: 5, kind: 'early', slices: [2, 5], left: 0, streak: 3, to_spend: 47 })).toEqual({
         ok: true,
         prize: 5,
         kind: 'early',
         slices: [2, 5],
         left: 0,
         streak: 3,
         toSpend: 47,
         limit: 0,
         claim: false,
         limitSlice: null
      });
      // The limit slice (20261202110000_daily_spin_limit): a +$1 with no Pandesal is a real answer.
      expect(
         readDailySpin({
            ok: true,
            prize: 0,
            limit: 1,
            claim: true,
            kind: 'daily',
            slices: [2, 5],
            left: 0,
            streak: 1,
            to_spend: 0,
            limit_slice: { open: false, reason: 'week', opens_at: '2026-12-08T08:43:13Z' }
         })
      ).toMatchObject({
         ok: true,
         prize: 0,
         limit: 1,
         claim: true,
         limitSlice: { open: false, reason: 'week', opensAt: '2026-12-08T08:43:13Z' }
      });
      for (const reason of ['off', 'not_now', 'overdue', 'done', 'full'])
         expect(readDailySpin({ ok: false, reason })).toEqual({ ok: false, reason });
      expect(readDailySpin({ ok: false, reason: 'weird' })).toEqual({ ok: false, reason: 'error' });
      expect(readDailySpin({ ok: true, prize: 0 })).toEqual({ ok: false, reason: 'error' });
   });
   it("daily_mission_use: every shape of the lucky try's own view", () => {
      // the shape the SQL test H8 really returned (limit claims off: the +$1 lands now)
      expect(readMissionUse({ ok: true, try: { won: true, luck: 1, limit: 17 } })).toEqual({
         ok: true,
         won: true,
         how: 'limit',
         amount: 1,
         newLimit: 17
      });
      expect(readMissionUse({ ok: true, try: { won: true, claim: true, amount: 1 } })).toMatchObject({
         won: true,
         how: 'claim',
         amount: 1
      });
      expect(readMissionUse({ ok: true, try: { won: true, banked: true, saved_needs_repay: true, amount: 1 } })).toMatchObject({
         won: true,
         how: 'saved'
      });
      expect(readMissionUse({ ok: true, try: { won: true, bank_full: true } })).toMatchObject({ won: true, how: 'saved' });
      expect(readMissionUse({ ok: true, try: { won: false, luck: 2 } })).toMatchObject({ won: false, how: null });
      expect(readMissionUse({ ok: false, reason: 'needs_repay' })).toEqual({ ok: false, reason: 'needs_repay' });
   });
});

describe('the checklist', () => {
   const s = readToday(RAW) as TodayState;
   it('fresh day: spin first', () => {
      const v = todayView(s, 'en');
      expect(v.items.map((i) => i.id)).toEqual(['spin', 'feed', 'play']);
      expect(v.next).toBe('spin');
      expect(v.items[0].sub).toBe('2 spins today');
   });
   it('spun: feed next; fed: play next; played: all done', () => {
      const spun = { ...s, spin: { ...s.spin, daily: false, extra: false, left: 0, doneToday: true, last: { prize: 5, kind: 'daily' } } };
      expect(todayView(spun, 'en')).toMatchObject({ next: 'feed' });
      expect(todayView(spun, 'en').items[0].sub).toBe('+5 Pandesal');
      const fed = { ...spun, feed: { on: true, done: true } };
      expect(todayView(fed, 'en').next).toBe('play');
      expect(todayView({ ...fed, play: { on: true, done: true, left: 2 } }, 'en').next).toBeNull();
   });
   it('hub and games off: only the spin, and "all done" is reachable', () => {
      const only = { ...s, feed: { on: false, done: false }, play: { on: false, done: false, left: null } };
      expect(todayView(only, 'en').items.map((i) => i.id)).toEqual(['spin']);
      expect(todayView({ ...only, spin: { ...only.spin, left: 0 } }, 'en').next).toBeNull();
   });
   it('full for today counts as done (muted), no plays left counts as done', () => {
      const v = todayView({ ...s, spin: { ...s.spin, full: true }, play: { on: true, done: false, left: 0 } }, 'en');
      expect(v.items[0]).toMatchObject({ done: true, muted: true, sub: 'Full for today' });
      expect(v.items[2]).toMatchObject({ done: true, muted: true });
      expect(v.next).toBe('feed');
   });
   it('the goal line, with its countdown, in both languages', () => {
      expect(goalLine(s.goal, 'en')).toEqual({ line: 'Repay from Dec 18 for a sure +$1', when: 'in 5 days' });
      expect(goalLine({ kind: 'next', amount: 1 }, 'en')?.line).toBe('Your next loan: repay in the second half for +$1');
      expect(goalLine({ kind: 'loan', amount: 1, from: '2026-12-18', due: '2026-12-31', now: true, daysLeft: 0 }, 'en')?.line).toBe(
         'Repay by Dec 31 for a sure +$1'
      );
      expect(goalLine(s.goal, 'fil')?.line).toMatch(/^Magbayad simula .+ para sa siguradong \+\$1$/);
      expect(goalLine(null, 'en')).toBeNull();
   });
   it('wheel slices: at least eight, from the server list', () => {
      expect(pandesalWheelSlices([2, 3, 5, 8, 10])).toEqual([2, 3, 5, 8, 10, 2, 3, 5]);
      expect(pandesalWheelSlices([])).toEqual([]);
   });
});

describe('copy', () => {
   const BANNED = /\b(wallet|loan shark|bets?|betting|gambl\w*|jackpot|cashback|win money|tiers?|levels?|limited)\b/i;
   const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
   it('both languages, same placeholders, no banned word', () => {
      for (const [k, v] of Object.entries(TODAY_STRINGS)) {
         expect(v.en.trim(), k).not.toBe('');
         expect(v.fil.trim(), k).not.toBe('');
         expect(holes(v.fil), k).toEqual(holes(v.en));
         expect(v.en, k).not.toMatch(BANNED);
         expect(v.fil, k).not.toMatch(BANNED);
      }
   });
});

describe('the wheel in Pandesal mode', () => {
   it('lands on the server prize; no $, no limit, no badge; ends on Play / Bakery / Done', async () => {
      vi.useFakeTimers();
      const calls: string[] = [];
      const el = createElement(LimitSpinWheel, {
         amount: 5,
         toLimit: 0,
         sliceValues: pandesalWheelSlices([2, 3, 5, 8, 10]),
         teaser: false,
         sharkOffer: false,
         pandesal: {
            kind: 'daily',
            onPlay: () => calls.push('play'),
            onBakery: () => calls.push('bakery'),
            onClose: () => calls.push('close')
         }
      });
      await act(async () => root.render(el));
      expect(host.textContent).toContain('Your daily spin!');
      expect(host.textContent).not.toContain('$');
      expect(host.querySelector('[data-mode="pandesal"]')).not.toBeNull();
      const spinButton = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Spin') ?? null;
      await click(spinButton);
      await act(async () => {
         vi.advanceTimersByTime(4000);
      });
      const text = host.textContent ?? '';
      expect(text).toContain('Nice spin!');
      expect(text).toContain('+5');
      expect(text).toContain('Pandesal');
      for (const bad of ['$', 'New limit', 'limit', 'Loan paid back', 'So close', 'Shark', 'cap']) expect(text, bad).not.toContain(bad);
      expect($('pandesal-spin-next')?.textContent).toBe('Play a game');
      await click($('pandesal-spin-next'));
      await click($('pandesal-spin-bakery'));
      await click($('pandesal-spin-close'));
      expect(calls).toEqual(['play', 'bakery', 'close']);
   });
   it('Filipino, extra spin, no games and no bakery: one Done button', async () => {
      box.locale = 'fil';
      vi.useFakeTimers();
      await act(async () =>
         root.render(
            createElement(LimitSpinWheel, {
               amount: 4,
               toLimit: 0,
               sliceValues: pandesalWheelSlices([2, 3, 5]),
               teaser: false,
               pandesal: { kind: 'early', onClose: () => undefined }
            })
         )
      );
      expect(host.textContent).toContain('Extra spin dahil maaga kang nagbayad!');
      await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'I-spin') ?? null);
      await act(async () => {
         vi.advanceTimersByTime(4000);
      });
      // 4 is on no slice: the slice it stops on shows 4 (the prize is the server's, never the picture's)
      expect(host.textContent).toContain('+4');
      expect($('pandesal-spin-next')?.textContent).toBe('Tapos');
      expect($('pandesal-spin-bakery')).toBeNull();
      expect(host.textContent).not.toContain('$');
   });
});

describe('the Today card', () => {
   it('switch off: renders nothing and never asks today_state', async () => {
      await mount(createElement('div', null, createElement(TodayCard), createElement(TodayGoalLine)), 'off');
      expect(host.innerHTML).toBe('<div></div>');
      expect(log).not.toContain('today_state');
   });
   it('a failing server: renders nothing', async () => {
      await mount(createElement('div', null, createElement(TodayCard)), 'broken');
      expect(host.innerHTML).toBe('<div></div>');
   });
   it('fresh day: three items, the flame, the week, the goal; Spin opens the wheel once', async () => {
      const world = await mount(createElement(TodayCard), 'today_fresh');
      expect($('today-card')?.getAttribute('data-state')).toBe('open');
      expect($('today-flame')?.textContent).toContain('2');
      expect($('today-next')?.textContent).toBe('Spin now');
      expect($('today-goal')?.textContent).toContain('Repay from Dec 18 for a sure +$1');
      expect($('today-mission')).toBeNull(); // (the rule stands in "See all rewards")
      expect($('today-near')?.textContent).toBe('1 more day in a row: 3 Pandesal');
      // a double tap, then a tap while the wheel is up: one spin request
      await act(async () => {
         $('today-next')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         $('today-next')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await flush();
      await click($('today-next'));
      await flush();
      expect(log.filter((f) => f === 'daily_spin')).toHaveLength(1);
      expect($('today-spin-sheet')).not.toBeNull();
      expect(world.daily.daily).toBe(false);
   });
   it("arriving with ?spin=1 (the paid screen's spin button): the spin turns by itself, once", async () => {
      const render = async (preset: Parameters<typeof makeWorld>[0]) => {
         log = [];
         const api = createMockPandesalApi(makeWorld(preset), { log });
         const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
         await act(async () => {
            root.render(
               createElement(
                  QueryClientProvider,
                  { client },
                  createElement(
                     PandesalApiProvider,
                     { api },
                     createElement(MemoryRouter, { initialEntries: ['/dashboard?spin=1'] }, createElement(TodayCard))
                  )
               )
            );
         });
         await flush();
         await flush();
      };
      await render('today_fresh');
      expect(log.filter((f) => f === 'daily_spin')).toHaveLength(1);
      expect($('today-spin-sheet')).not.toBeNull();
      // already spun today: nothing is asked, no sheet
      await act(async () => root.render(createElement('div')));
      await render('today_partly');
      expect(log).not.toContain('daily_spin');
      expect($('today-spin-sheet')).toBeNull();
      // overdue: never
      await act(async () => root.render(createElement('div')));
      await render('today_overdue');
      expect(log).not.toContain('daily_spin');
   });
   it('partly done: spin ticked, feed next; feeding ticks it', async () => {
      await mount(createElement(TodayCard), 'today_partly');
      expect($('today-item-spin')?.getAttribute('data-done')).toBe('true');
      expect($('today-next')?.textContent).toBe('Feed Moodeng');
      await click($('today-next'));
      await flush();
      expect(log).toContain('feed_moodeng');
      expect($('today-item-feed')?.getAttribute('data-done')).toBe('true');
      expect($('today-next')?.textContent).toBe('Play a game');
   });
   it('not in good standing (pending, ghosted, blocked): nothing at all', async () => {
      await mount(createElement('div', null, createElement(TodayCard), createElement(TodayGoalLine)), 'today_not_now');
      expect(host.innerHTML).toBe('<div></div>');
   });
   it("the mission's lucky try: a win that landed says the new limit", async () => {
      const world = makeWorld('today_done');
      world.luckyWins = true;
      log = [];
      const api = createMockPandesalApi(world, { log });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(TodayCard)))
            )
         );
      });
      await flush();
      await click($('today-mission-use'));
      await flush();
      expect($('today-mission')?.textContent).toContain('+$1! Your limit is now $16.');
   });
   it('all done: the line, the ready mission button', async () => {
      await mount(createElement(TodayCard), 'today_done');
      expect($('today-all-done')?.textContent).toBe('All done today. See you tomorrow!');
      expect($('today-next')).toBeNull();
      await click($('today-mission-use'));
      await flush();
      expect(log).toContain('daily_mission_use');
      expect($('today-mission')?.textContent).toContain('Not this time.');
   });
   it('overdue: "Pay first to spin again", no checklist, no goal', async () => {
      await mount(createElement(TodayCard), 'today_overdue');
      expect($('today-overdue')?.textContent).toContain('Pay first to spin again');
      expect($('today-item-spin')).toBeNull();
      expect($('today-goal')).toBeNull();
   });
   it('paid screen: "You waited it out!" and the next goal', async () => {
      await mount(createElement(TodayGoalLine), 'today_waited');
      expect($('today-waited')?.textContent).toBe('You waited it out! +50 🥖');
      expect($('today-goal-line')?.textContent).toContain('Your next loan: repay in the second half for +$1');
   });
});

describe('the daily spin limit slice (20261202110000_daily_spin_limit)', () => {
   it('puts one limit slice in the middle of the wheel, none while the switch is off', async () => {
      const { wheelWithLimit } = await import('@/views/pandesal/TodayCard');
      expect(wheelWithLimit([2, 3, 5, 8, 10], null)).not.toContain('limit');
      const w = wheelWithLimit([2, 3, 5, 8, 10], { open: true, amount: 1, reason: null, opensAt: null });
      expect(w.filter((v) => v === 'limit')).toHaveLength(1);
      expect(w.indexOf('limit')).toBe(4);
   });
   it('says why a slice is locked, never the odds, and never when the month frees', async () => {
      const { limitLockedLine } = await import('@/views/pandesal/TodayCard');
      expect(limitLockedLine({ open: false, amount: 1, reason: 'month', opensAt: '2026-12-31T03:19:41Z' }, 'en')).toBe(
         'Limit spins are used up for now'
      );
      expect(limitLockedLine({ open: false, amount: 1, reason: 'week', opensAt: '2026-12-08T08:43:13Z' }, 'en')).toBe(
         'More limit spins on Dec 8'
      );
      expect(limitLockedLine({ open: false, amount: 1, reason: 'needs_repay', opensAt: null }, 'en')).toMatch(/Repay a loan on time/);
      expect(limitLockedLine({ open: false, amount: 1, reason: 'at_ceiling', opensAt: null }, 'en')).toBe('You are at your top limit');
      // A month or week lock with no date still says why (never a silent locked slice).
      expect(limitLockedLine({ open: false, amount: 1, reason: 'month', opensAt: null }, 'en')).toBe('Limit spins are used up for now');
      expect(limitLockedLine({ open: false, amount: 1, reason: 'week', opensAt: null }, 'fil')).toBe('Ubos na ang limit spins sa ngayon');
      expect(limitLockedLine({ open: true, amount: 1, reason: null, opensAt: null }, 'en')).toBeNull();
      expect(limitLockedLine({ open: false, amount: 1, reason: 'tier1', opensAt: null }, 'en')).toBeNull();
   });
});
