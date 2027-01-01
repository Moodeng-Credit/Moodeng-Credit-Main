import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import { addArrival, takeArrivals } from '@/views/pandesal/moo/arrivals';
import { type Act, ACTS, actScript, F, HOME, isNight, MEAL_MS, nextAct, pxToW, spotFor, type Step } from '@/views/pandesal/moo/model';
import { MooPlayer, type MooState } from '@/views/pandesal/moo/player';
import { MOO_SHEETS } from '@/views/pandesal/moo/sheets';
import { landOn, pointerFrames, sliceUnder, SPIN_MS, spinPlan, wheelFrames } from '@/views/pandesal/spinPlan';
import { bt, ht } from '@/views/pandesal/strings';
import { thingsOf } from '@/views/pandesal/things';
import { ThingShelf } from '@/views/pandesal/ThingShelf';
import { type RoomId, WARDROBE_IDS } from '@/views/pandesal/types';
import { WaitHubView } from '@/views/pandesal/WaitHubPage';
import { afterSpin, nearestReward, weekRewards } from '@/views/pandesal/weekModel';

// "Moodeng alive" (2027-01-01): what she does in her room, the meal, the daily wheel, a bought thing that arrives.
// Sample numbers; the mock server.

vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: 'en' }) }));

const MORNING = Date.parse('2027-01-02T02:00:00Z'); // 10:00 in Manila
const NIGHT = Date.parse('2027-01-02T13:30:00Z'); // 21:30

describe('what she does', () => {
   beforeEach(() => void vi.useFakeTimers());
   afterEach(() => void vi.useRealTimers());
   const play = (s: Partial<MooState>, { at = MORNING, still = false, first }: { at?: number; still?: boolean; first?: Step[] } = {}) => {
      vi.setSystemTime(at);
      const seen: Step[] = [];
      const asleep: boolean[] = [];
      const p = new MooPlayer(
         { hungry: false, owned: [], sheet: MOO_SHEETS.default, ...s },
         { show: (x) => seen.push(x), onAsleep: (x) => asleep.push(x), still, first, rng: () => 0.5 }
      );
      p.resume();
      return { p, seen, asleep, frames: () => seen.map((x) => x.f), last: () => seen[seen.length - 1].f };
   };
   it('hungry: calm, then pleading, then the empty plate, and round again', () => {
      const m = play({ hungry: true });
      vi.advanceTimersByTime(14_000);
      expect(m.frames().slice(0, 10)).toEqual([F.calm, F.breathe, F.calm, F.plead, F.plate, F.calm, F.breathe, F.calm, F.plead, F.plate]);
   });
   it('fed: 0 1 0 2 0 3, and a blink is short', () => {
      const m = play({});
      vi.advanceTimersByTime(10_500);
      expect(m.frames().slice(0, 6)).toEqual([F.calm, F.breathe, F.calm, F.blink, F.calm, F.look]);
      expect(m.seen.find((x) => x.f === F.blink)?.ms).toBeLessThan(200);
   });
   it('a tap: she giggles and goes back to what she did; not more than once a second', () => {
      const m = play({ hungry: true });
      vi.advanceTimersByTime(3200);
      expect(m.last()).toBe(F.plead);
      expect(m.p.tap()).toBe('giggle');
      expect(m.p.tap()).toBeNull();
      const from = m.seen.length - 1;
      vi.advanceTimersByTime(1100);
      expect(m.frames().slice(from)).toEqual([F.giggle, F.laugh, F.giggle, F.plead]);
      expect(m.p.tap()).toBe('giggle');
   });
   it('night: she yawns, is asleep within half a minute, blinks when tapped, and wakes up in the morning', () => {
      for (const [iso, night] of [
         ['12:59', false],
         ['13:00', true],
         ['21:29', true],
         ['21:30', false]
      ] as const)
         expect(isNight(Date.parse(`2027-01-02T${iso}:00Z`)), iso).toBe(night);
      const m = play({}, { at: NIGHT });
      vi.advanceTimersByTime(30_000);
      expect(m.frames()).toContain(F.yawn);
      expect(m.last()).toBe(F.asleep);
      expect(m.asleep).toEqual([true]);
      expect(m.p.tap()).toBe('sleepy');
      expect(m.last()).toBe(F.blink);
      vi.advanceTimersByTime(600);
      expect(m.last()).toBe(F.asleep);
      vi.advanceTimersByTime(8.5 * 3_600_000);
      expect(m.asleep).toEqual([true, false]);
      expect(m.last()).not.toBe(F.asleep);
   });
   it('fed in the night: she wakes, eats, yawns and sleeps', async () => {
      const m = play({ hungry: true }, { at: NIGHT });
      vi.advanceTimersByTime(30_000);
      const from = m.seen.length;
      let full = false;
      void m.p.feed().then(() => (full = true));
      await vi.advanceTimersByTimeAsync(MEAL_MS - 20);
      expect(full).toBe(false);
      await vi.advanceTimersByTimeAsync(40);
      expect(full).toBe(true);
      m.p.set({ hungry: false, owned: [], sheet: MOO_SHEETS.default });
      await vi.advanceTimersByTimeAsync(4000);
      expect(m.frames().slice(from)).toEqual([F.plate, F.bite, F.chew, F.bite, F.chew, F.full, F.full, F.yawn, F.asleep]);
   });
   it('a meal is never held back: away from her spot, or gone from the page', async () => {
      const m = play({ owned: ['mat'] });
      await vi.advanceTimersByTimeAsync(5);
      while (m.last() !== F.sit) await vi.advanceTimersByTimeAsync(100);
      let n = 0;
      void m.p.feed().then(() => n++);
      await vi.advanceTimersByTimeAsync(MEAL_MS + 20);
      expect(n).toBe(1);
      expect(m.seen.filter((x) => x.go).pop()?.go).toEqual(HOME);
      void m.p.feed().then(() => n++);
      m.p.stop();
      await vi.advanceTimersByTimeAsync(0);
      void m.p.feed().then(() => n++);
      await vi.advanceTimersByTimeAsync(0);
      expect(n).toBe(3);
   });
   it('paused: nothing moves, and she goes on where she was', () => {
      const m = play({});
      vi.advanceTimersByTime(1000);
      m.p.pause();
      const n = m.seen.length;
      vi.advanceTimersByTime(60_000);
      expect(m.seen.length).toBe(n);
      m.p.resume();
      vi.advanceTimersByTime(1400);
      expect(m.seen.length).toBe(n + 1);
   });
   it('motion off: one frame for each state, no hop, no jump', async () => {
      for (const [s, at, f] of [
         [{ hungry: true }, MORNING, F.plead],
         [{}, MORNING, F.calm],
         [{}, NIGHT, F.asleep]
      ] as const) {
         const m = play({ ...s, owned: ['mat', 'plant', 'radio'] }, { at, still: true });
         vi.advanceTimersByTime(120_000);
         expect(new Set(m.frames())).toEqual(new Set([f]));
         expect(m.seen.some((x) => x.go || x.jump || x.drops)).toBe(false);
      }
      const m = play({ hungry: true }, { still: true });
      let full = false;
      void m.p.feed().then(() => (full = true));
      await vi.advanceTimersByTimeAsync(0);
      expect([m.last(), full]).toEqual([F.full, true]);
      m.p.set({ hungry: false, owned: [], sheet: MOO_SHEETS.default });
      await vi.advanceTimersByTimeAsync(1700);
      expect(m.last()).toBe(F.calm);
   });
});

describe('what she does with what is hers', () => {
   const turns = (owned: RoomId[], n: number) => {
      const out: Act[] = [];
      for (let i = 0; i < n; i++) out.push(nextAct(owned, out[out.length - 1] ?? null));
      return out;
   };
   it('in turn, only with what she has; a look aside with nothing', () => {
      expect(turns(['mat', 'plant', 'kitten'], 4)).toEqual(['mat', 'plant', 'kitten', 'mat']);
      expect(turns(['cushion', 'radio', 'curtains'], 3)).toEqual(['cushion', 'radio', 'cushion']);
      expect(turns(['curtains', 'clock'], 2)).toEqual(['look', 'look']);
      expect(turns([], 2)).toEqual(['look', 'look']);
   });
   it('every 12 to 20 seconds, and never while she is hungry', () => {
      vi.useFakeTimers();
      for (const rng of [0, 0.5, 0.99]) {
         const at: number[] = [];
         const t0 = Date.now();
         const p = new MooPlayer(
            { hungry: false, owned: ['rattan'], sheet: MOO_SHEETS.default },
            { show: (x) => void (x.f === F.clap && at.push(Date.now() - t0)), rng: () => rng, now: () => MORNING + Date.now() - t0 }
         );
         p.resume();
         vi.advanceTimersByTime(70_000);
         expect(at.length, String(rng)).toBeGreaterThanOrEqual(2);
         at.forEach((t, i) => expect(t - (at[i - 1] ?? 0)).toBeGreaterThan(11_900));
         // (the calm part she is in is finished first)
         at.forEach((t, i) => expect(t - (at[i - 1] ?? 0)).toBeLessThan(27_000));
         p.set({ hungry: true, owned: ['rattan'], sheet: MOO_SHEETS.default });
         const n = at.length;
         vi.advanceTimersByTime(60_000);
         expect(at.length).toBe(n);
         p.stop();
      }
      vi.useRealTimers();
   });
   it('each one ends on her own spot, in two hops there and two back, and she stays inside the picture in every outfit', () => {
      for (const [id, sheet] of Object.entries(MOO_SHEETS))
         for (const a of ACTS) {
            const steps = actScript(a, ['plant', 'wateringcan'], sheet);
            const go = steps.filter((s) => s.go);
            expect([0, 4]).toContain(go.length);
            if (go.length) expect(go[3].go).toEqual(HOME);
            for (const s of go) {
               const k = pxToW(sheet);
               const [l, r] = [sheet.ax, sheet.w - sheet.ax].map((n) => n * k);
               expect((s.go?.x ?? 0) - Math.max(l, r), `${id} ${a}`).toBeGreaterThan(0);
               expect((s.go?.x ?? 0) + Math.max(l, r), `${id} ${a}`).toBeLessThan(100);
               expect(s.go?.y).toBeGreaterThan(5);
            }
         }
   });
   it('the water comes down over the pot, and her own can leaves the floor only when she has one', () => {
      for (const [id, sheet] of Object.entries(MOO_SHEETS)) {
         const tip = spotFor('plant', sheet).x + sheet.spout[0] * pxToW(sheet);
         expect(tip, id).toBeGreaterThan(9.8);
         expect(tip, id).toBeLessThan(19.3); // the plant: 0.3 to 19.3
      }
      expect(actScript('plant', ['plant']).some((s) => s.can)).toBe(false);
      expect(
         actScript('plant', ['plant', 'wateringcan'])
            .filter((s) => s.can)
            .every((s) => s.f === F.pour && s.drops)
      ).toBe(true);
   });
   it('a sheet for her own look and for each outfit, none over 90 KB, and none asked for by the page itself', () => {
      for (const id of ['default', ...WARDROBE_IDS]) {
         const f = `public/pandesal/moo/${id}.webp`;
         expect(existsSync(f), f).toBe(true);
         expect(statSync(f).size, f).toBeLessThanOrEqual(90 * 1024);
         expect(MOO_SHEETS).toHaveProperty(id);
      }
      // the part that moves is its own file, fetched after the page has drawn
      const hub = readFileSync('src/views/pandesal/WaitHubPage.tsx', 'utf8') + readFileSync('src/views/pandesal/moo/LiveMoo.tsx', 'utf8');
      expect(hub).not.toMatch(/import (?!type)[^;]*moo\/(Moo|player)'/);
   });
});

describe('the daily wheel', () => {
   it('always stops on the slice of the prize, well off its edges, whatever the start and the luck', () => {
      for (const n of [8, 9, 10])
         for (let i = 0; i < n; i++)
            for (const from of [0, 1, 89.5, 359.9, 1440, 1873.3])
               for (const roll of [0, 0.17, 0.5, 0.83, 1]) {
                  const to = landOn(i, n, from, roll);
                  const p = spinPlan(from, to, n);
                  expect(sliceUnder(to, n)).toBe(i);
                  expect(p.at(p.ms)).toBe(to);
                  // also at the far end of the overshoot
                  expect(sliceUnder(Math.max(...[3300, 3320, 3340, 3360].map(p.at)), n)).toBe(i);
                  const deg = 360 / n;
                  const inside = (((-to % 360) + 360) % 360) - i * deg;
                  expect(Math.min(inside, deg - inside)).toBeGreaterThanOrEqual(deg * 0.25 - 1e-6);
                  expect(to - from).toBeGreaterThanOrEqual(4 * 360);
               }
   });
   it('winds up backwards, ticks slower and slower, crawls over the last two slices, and comes back a hair', () => {
      const to = landOn(3, 9, 0, 0.5);
      const p = spinPlan(0, to, 9);
      expect(p.at(300)).toBeCloseTo(-12, 0);
      expect(Math.max(...Array.from({ length: 360 }, (_, i) => p.at(i * 10)))).toBeGreaterThan(to);
      expect(Math.max(...Array.from({ length: 360 }, (_, i) => p.at(i * 10)))).toBeLessThan(to + 3);
      const gaps = p.ticks.slice(1).map((t, i) => t - p.ticks[i]);
      const late = gaps.slice(Math.floor(gaps.length / 2));
      late.forEach((g, i) => i && expect(g).toBeGreaterThanOrEqual(late[i - 1] - 4));
      let t = p.ms;
      while (p.at(t) > to - 80) t -= 10;
      expect(p.ms - t).toBeGreaterThan(900);
      expect(p.ms).toBe(SPIN_MS);
      expect(SPIN_MS).toBeLessThanOrEqual(4000);
   });
   it('the frames the browser plays end exactly there, in order', () => {
      const p = spinPlan(0, landOn(5, 9, 0, 0.2), 9);
      expect(wheelFrames(p).at(-1)?.transform).toBe(`rotate(${p.at(p.ms).toFixed(2)}deg)`);
      expect(wheelFrames(p, -1).at(-1)?.transform).toBe(`rotate(${(-p.at(p.ms)).toFixed(2)}deg)`);
      const at = pointerFrames(p).map((f) => f.offset as number);
      expect(at.every((x, i) => x >= 0 && x <= 1 && (!i || x >= at[i - 1]))).toBe(true);
   });
   it('the line under the result knows the day this spin was', async () => {
      const api = createMockPandesalApi(makeWorld('today_fresh'));
      const before = await api.today?.();
      const r = await api.dailySpin?.();
      const after = await api.today?.();
      if (!before || !after || !r?.ok) throw new Error('no state');
      expect(nearestReward(weekRewards(before, 'en'))?.near).toBe('1 more day in a row: 3 Pandesal');
      const here = afterSpin(before, r.streak);
      expect(here.streak.days).toBe(after.streak.days);
      expect(nearestReward(weekRewards(here, 'en'))?.near).not.toBe('1 more day in a row: 3 Pandesal');
      expect(afterSpin(after, after.streak.days)).toBe(after);
   });
});

/** Waits in small steps: what React has to draw is drawn between them. */
const until = async (check: () => void) => {
   for (let i = 0; ; i++) {
      try {
         return check();
      } catch (e) {
         if (i > 80) throw e;
      }
      await act(async () => void (await new Promise((ok) => setTimeout(ok, 50))));
   }
};

describe('on the screen', () => {
   let host: HTMLDivElement;
   let root: ReturnType<typeof createRoot>;
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
      takeArrivals();
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      host.remove();
      vi.useRealTimers();
   });
   const tap = (el: Element | null | undefined) => act(async () => void el?.dispatchEvent(new MouseEvent('click', { bubbles: true })));

   const wheel = (purse: { from: number; to: number }) =>
      createElement(LimitSpinWheel, {
         amount: 5,
         toLimit: 0,
         sliceValues: [2, 3, 5, 8, 2, 3, 5, 8],
         teaser: false,
         pandesal: { kind: 'daily', onClose: () => undefined, purse }
      });
   const spinButton = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Spin');
   it('the purse shows what she had, then what she has; a second tap goes to the result, a double tap does not', async () => {
      vi.useFakeTimers();
      await act(async () => root.render(wheel({ from: 12, to: 17 })));
      const purse = () => host.querySelector('[data-testid=spin-purse]')?.textContent;
      expect(purse()).toBe('12');
      await tap(spinButton());
      const stage = () => host.querySelector('[data-testid=limit-spin] svg[role=img]');
      await tap(stage());
      expect(host.querySelector('[data-testid=limit-spin-amount]')).toBeNull();
      await act(async () => void vi.advanceTimersByTime(600));
      await tap(stage());
      expect(host.querySelector('[data-testid=limit-spin-amount]')?.textContent).toBe('+5');
      await act(async () => void vi.advanceTimersByTime(1500));
      expect(purse()).toBe('17');
   });
   it('motion off: the result at once', async () => {
      const was = window.matchMedia;
      window.matchMedia = ((q: string) => ({
         matches: /reduce/.test(q),
         addEventListener: () => undefined,
         removeEventListener: () => undefined
      })) as never;
      await act(async () => root.render(wheel({ from: 12, to: 17 })));
      await tap(spinButton());
      expect(host.querySelector('[data-testid=limit-spin-amount]')?.textContent).toBe('+5');
      expect(host.querySelector('[data-testid=spin-purse]')?.textContent).toBe('17');
      window.matchMedia = was;
   });

   it('bought in the bakery: "In her room" and "See her room"; it arrives once', async () => {
      const world = makeWorld('room');
      const api = createMockPandesalApi(world);
      const state = await api.wardrobe();
      if (!state) throw new Error('no things');
      const client = new QueryClient();
      await act(async () =>
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(
                  PandesalApiProvider,
                  { api },
                  createElement(
                     MemoryRouter,
                     null,
                     createElement(ThingShelf, { lang: 'en', things: thingsOf(state, 'en'), have: state.spend, onSpend: () => undefined })
                  )
               )
            )
         )
      );
      await tap(host.querySelector('[data-ward=plant] .go'));
      await tap(host.querySelector('[data-testid=wardrobe-yes]'));
      await until(() => expect(host.querySelector('[data-testid=thing-visit]')).toBeTruthy());
      const text = host.querySelector('[data-wask=plant]')?.textContent;
      expect(text).toContain(bt('en', 'wMine'));
      expect(text).toContain(ht('en', 'roomIn'));
      expect(host.querySelector('[data-testid=thing-visit]')?.textContent).toBe('See her room');
      expect(takeArrivals()).toEqual(['plant']);
      expect(takeArrivals()).toEqual([]);
   });
   it('on the way to her room it is not there yet, then it drops in; the next visit it simply stands there', async () => {
      const world = makeWorld('room');
      if (world.room) world.room.owned = ['plant'];
      const api = createMockPandesalApi(world);
      const room = await api.wardrobe();
      const page = () => {
         const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
         return createElement(
            QueryClientProvider,
            { client },
            createElement(
               PandesalApiProvider,
               { api },
               createElement(MemoryRouter, null, createElement(WaitHubView, { phpRate: 58, room: room as never, bestStreak: 0 }))
            )
         );
      };
      addArrival('plant');
      await act(async () => root.render(page()));
      const plant = () => host.querySelector('[data-piece=plant]')?.className;
      await until(() => expect(plant()).toContain('due'));
      await until(() => expect(plant()).toContain(' in'));
      await act(async () => root.render(createElement('div')));
      await act(async () => root.render(page()));
      await until(() => expect(plant()).toBe('rm rm-plant'));
      await act(async () => void (await new Promise((ok) => setTimeout(ok, 500))));
      expect(plant()).toBe('rm rm-plant');
   });
   it('a refused meal: nothing of the show, the line of before', async () => {
      const world = makeWorld('room');
      const api = { ...createMockPandesalApi(world), feed: async () => ({ ok: false as const, reason: 'error' as const }) };
      const room = await api.wardrobe();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(
                  PandesalApiProvider,
                  { api: api as never },
                  createElement(MemoryRouter, null, createElement(WaitHubView, { phpRate: 58, room: room as never, bestStreak: 0 }))
               )
            )
         )
      );
      await until(() => expect(host.querySelector('[data-testid=hub-feed]')).toBeTruthy());
      await tap(host.querySelector('[data-testid=hub-feed]'));
      await until(() => expect(host.textContent).toContain(ht('en', 'failed')));
      expect(host.querySelector('.fx-fed,.fx-full,.tc-stamp,[data-flyroll]')).toBeNull();
      expect(host.querySelector('[data-testid=hub-feed]')).toBeTruthy();
   });
});
