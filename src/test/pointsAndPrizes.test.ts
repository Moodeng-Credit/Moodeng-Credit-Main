// Points and prizes (2027-01-02): what her Pandesal can get and in which order, her goal, the line after a payout, the sale
// window, the gifts of Morning Rush, the prizes earned by playing, and the week in one strip. Mock server; sample numbers.
import { act, createElement as h, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/test/showRaiseAmounts';
import { createPandesalApi, readPlayPrizes, readToday, readWardrobe } from '@/views/pandesal/api';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { BakeryView } from '@/views/pandesal/BakeryPage';
import { readGoal, saveGoal } from '@/views/pandesal/goal';
import { createMockPandesalApi, makeWorld, type MockWorld, ROOM_GIFTS, ROOM_PRICES } from '@/views/pandesal/mockApi';
import { NearestLine, PurseButton } from '@/views/pandesal/Purse';
import { manilaTime, useRoom } from '@/views/pandesal/Room';
import { PLAY_PRIZES, playPrizes, ROOM_ART, shortList } from '@/views/pandesal/roomModel';
import { bakeryView, getView, nearestLine, nearestThing, onlyLine, type Thing, thingsOf } from '@/views/pandesal/things';
import TodayCard from '@/views/pandesal/TodayCard';
import { type PandesalApi, ROOM_IDS, type TodayState, type WardrobeState } from '@/views/pandesal/types';
import { WaitHubView } from '@/views/pandesal/WaitHubPage';
import { nearestReward, weekMarks, weekRewards } from '@/views/pandesal/weekModel';

const box = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fil' }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));

const stateOf = async (change: (w: MockWorld) => void = () => undefined, ...presets: string[]) => {
   const w = makeWorld('room', ...presets);
   change(w);
   return (await createMockPandesalApi(w).wardrobe()) as WardrobeState;
};
const ids = (t: Thing[]) => t.map((x) => x.id);

describe('the migration and the app name the same things', () => {
   const sql = readFileSync('supabase/migrations/20270102130000_points_and_prizes.sql', 'utf8');
   it('ids, prices, the gifts and their levels', () => {
      const rows = [...sql.matchAll(/\('(\w+)', (\d+), 2\d\d, 'room'(?:, (\d+)|, '([\d-]+)', '([\d-]+)')?\)/g)];
      expect(rows).toHaveLength(12);
      for (const [, id, price, level, , until] of rows) {
         expect(ROOM_IDS).toContain(id);
         if (level) expect(ROOM_GIFTS[id as keyof typeof ROOM_GIFTS]).toBe(Number(level));
         else expect(ROOM_PRICES[id as keyof typeof ROOM_PRICES]).toBe(Number(price));
         expect(Boolean(until)).toBe(id === 'fruits');
      }
   });
});

describe('the order', () => {
   it('the sheet: what she can have now, rooms and outfits together, cheapest first; the ONE nearest thing; the gifts', async () => {
      const v = getView(thingsOf(await stateOf(), 'en'), 20, null);
      expect(ids(v.now)).toEqual([
         'wateringcan',
         'mat',
         'sampaguita',
         'plant',
         'cushion',
         'curtains',
         'fruits',
         'clock',
         'fan',
         'lights',
         'radio',
         'salakot'
      ]);
      expect([v.next?.thing.id, v.next?.more, v.next?.goal]).toEqual(['guitar', 2, false]);
      expect(ids(v.gifts)).toEqual(['breadbasket', 'pugon', 'goldpin']);
      expect(v.complete).toBe(false);
   });
   it('her goal takes the place of the nearest thing; a goal she can have already does not', async () => {
      const t = thingsOf(await stateOf(), 'en');
      expect(getView(t, 20, 'sewing').next).toMatchObject({ thing: { id: 'sewing' }, more: 20, goal: true });
      expect(getView(t, 20, 'mat').next).toMatchObject({ thing: { id: 'guitar' }, goal: false });
      expect(getView(t, 20, 'breadbasket').next).toMatchObject({ thing: { id: 'guitar' }, goal: false });
   });
   it('can have nothing / has everything', async () => {
      const none = getView(thingsOf(await stateOf(), 'en'), 2, null);
      expect([none.now.length, none.next?.thing.id, none.next?.more]).toEqual([0, 'wateringcan', 4]);
      const all = getView(thingsOf(await stateOf(undefined, 'complete'), 'en'), 500, null);
      expect(all).toEqual({ now: [], next: null, gifts: [], complete: true });
   });
   it('the bakery: now, then the rest cheapest first with the gifts last, then what is hers', async () => {
      const s = await stateOf((w) => {
         w.room?.owned.push('mat');
         w.wardrobe.owned.push('salakot');
         w.played.cleared = [10];
      });
      const v = bakeryView(thingsOf(s, 'en'), 30);
      expect(v.now.every((t, i) => i === 0 || v.now[i - 1].price <= t.price)).toBe(true);
      expect(ids(v.later)).toEqual([
         'alkansya',
         'painting',
         'raincoat',
         'sewing',
         'jersey',
         'fishbowl',
         'barong',
         'gradcap',
         'pugon',
         'goldpin'
      ]);
      expect(ids(v.hats)).toEqual(['salakot']);
      expect(ids(v.room)).toEqual(['mat', 'breadbasket']);
   });
   it('the short list in her room: the three cheapest, a gift only when nothing is left to buy', async () => {
      expect(shortList((await stateOf()).room ?? [])).toEqual(['wateringcan', 'mat', 'sampaguita']);
      const s = await stateOf((w) => w.room?.owned.push(...ROOM_IDS.filter((i) => !ROOM_GIFTS[i] && i !== 'fishbowl')));
      expect(shortList(s.room ?? [])).toEqual(['fishbowl', 'breadbasket', 'pugon']);
   });
});

describe('the line after a payout', () => {
   const line = async (have: number, goal: string | null, lang: 'en' | 'fil' = 'en', change?: (w: MockWorld) => void, ...p: string[]) => {
      const n = nearestThing(thingsOf(await stateOf(change, ...p), lang), have, goal);
      return n && nearestLine(n, lang);
   };
   it('short, can afford, a goal, everything owned', async () => {
      expect(await line(2, null)).toBe('4 more for the watering can');
      expect(await line(6, null)).toBe('You can get the watering can now');
      expect(await line(20, 'clock')).toBe('You can get the wall clock now');
      expect(await line(20, 'sewing')).toBe('20 more for the sewing machine');
      expect(await line(20, 'sewing', 'fil')).toBe('20 pa para sa makinang panahi');
      expect(await line(6, null, 'fil')).toBe('Makukuha mo na ang pandilig');
      expect(await line(99, null, 'en', undefined, 'complete')).toBeNull();
   });
   it('a goal that is hers by now, a gift or an unknown thing counts as none', async () => {
      for (const g of ['mat', 'goldpin', 'sofa'])
         expect(await line(2, g, 'en', (w) => w.room?.owned.push('mat'))).toBe('4 more for the watering can');
   });
});

describe('the goal is remembered on the phone, per person', () => {
   beforeEach(() => window.localStorage.clear());
   it('set, read, another person, cleared, junk', () => {
      saveGoal('a', { id: 'clock' });
      expect(readGoal('a')).toEqual({ id: 'clock' });
      expect(readGoal('b')).toBeNull();
      saveGoal('a', null);
      expect(readGoal('a')).toBeNull();
      expect(window.localStorage.length).toBe(0);
      window.localStorage.setItem('moodeng-goal:a', '{oops');
      expect(readGoal('a')).toBeNull();
   });
   it('no storage on this phone: it lasts as long as the page', () => {
      const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
         throw new Error('full');
      });
      saveGoal('c', { id: 'mat' });
      expect(readGoal('c')).toEqual({ id: 'mat' });
      set.mockRestore();
      saveGoal('c', null);
      expect(readGoal('c')).toBeNull();
   });
});

describe('the thing of the month and the gifts, as the server sends them', () => {
   const read = (room: unknown[]) => readWardrobe({ ok: true, to_spend: 9, worn: null, items: [{ id: 'chef', price: 30 }], room })?.room;
   it('reads the last day of a sale, and a gift without a price', () => {
      expect(
         read([
            { id: 'fruits', price: 15, owned: false, until: '2027-01-31' },
            { id: 'pugon', price: null, owned: false, gift: 20 }
         ])
      ).toEqual([
         { id: 'fruits', price: 15, owned: false, until: '2027-01-31' },
         { id: 'pugon', price: 0, owned: false, gift: 20 }
      ]);
      expect(read([{ id: 'clock', price: null }])).toBeUndefined();
   });
   it('"Only in January", and nothing for a month without words', () => {
      expect(onlyLine('2027-01-31', 'en')).toBe('Only in January');
      expect(onlyLine('2027-01-31', 'fil')).toBe('Ngayong Enero lang');
      expect(onlyLine('2027-02-28', 'en')).toBeNull();
      expect(onlyLine(undefined, 'en')).toBeNull();
   });
   it('a gift says where it comes from, until it is hers', async () => {
      const t = thingsOf(await stateOf((w) => (w.played.cleared = [10])), 'en');
      expect(t.find((x) => x.id === 'pugon')).toMatchObject({ gift: 'A gift at Morning Rush level 20', owned: false, level: 20 });
      expect(t.find((x) => x.id === 'breadbasket')?.owned).toBe(true);
   });
});

describe('earned by playing', () => {
   const at = (stars: number | null, wins: number) =>
      playPrizes({ stars, wins }, 'en').map((p) => `${p.id}${p.earned ? '' : `? ${p.line}`}`);
   it('every earned one, then the next of each kind with what is missing', () => {
      expect(at(0, 0)).toEqual(['stars-30? 30 more stars to earn this', 'wins-10? 10 more wins to earn this']);
      expect(at(61, 9)).toEqual(['stars-30', 'stars-60', 'stars-90? 29 more stars to earn this', 'wins-10? 1 more win to earn this']);
      expect(at(90, 30)).toEqual(['stars-30', 'stars-60', 'stars-90', 'wins-10', 'wins-25']);
      expect(at(null, 10)).toEqual(['wins-10', 'wins-25? 15 more wins to earn this']);
      expect(playPrizes({ stars: 29, wins: 0 }, 'fil')[0]).toMatchObject({ name: '30 bituin', line: '1 bituin pa para makuha ito' });
   });
   it('the read: my_play_prizes, off = no shelf', async () => {
      const rpc = vi.fn(async () => ({ data: { ok: true, stars: 31, wins: 4 }, error: null }));
      expect(await createPandesalApi(rpc).playPrizes?.()).toEqual({ stars: 31, wins: 4 });
      expect(rpc).toHaveBeenCalledWith('my_play_prizes', undefined);
      expect(readPlayPrizes({ ok: false, reason: 'off' })).toBeNull();
      expect(readPlayPrizes({ ok: true, stars: null, wins: 0 })).toEqual({ stars: null, wins: 0 });
   });
   it('pictures: every prize 2 to 6 KB, every icon of the daily card too', () => {
      const kb = (f: string) => statSync(f).size / 1024;
      for (const p of PLAY_PRIZES) expect(kb(`public${ROOM_ART(`play-${p.kind}-${p.step}`)}`)).toBeLessThanOrEqual(6.1);
      for (const f of readdirSync('public/pandesal/today')) expect(kb(`public/pandesal/today/${f}`), f).toBeLessThanOrEqual(6);
      for (const f of ['spin', 'feed', 'play', 'flame']) expect(existsSync(`public/pandesal/today/${f}.webp`)).toBe(true);
   });
});

describe('the clock on her wall', () => {
   it('is the time in Manila', () => {
      expect(manilaTime(Date.parse('2027-01-02T00:05:30Z'))).toEqual({ h: 8, m: 5 });
      expect(manilaTime(Date.parse('2027-01-02T16:59:59Z'))).toEqual({ h: 0, m: 59 });
   });
});

describe('the week', () => {
   const raw = (over: Record<string, unknown> = {}) =>
      readToday({
         ok: true,
         on: true,
         day: '2027-01-06', // a Wednesday
         spin: { left: 1 },
         feed: { on: true },
         play: { on: true, left: 3 },
         streak: { days: 1, next: { at: 3, amount: 3 } },
         mission: { days: 1, need: 5 },
         week: {
            days: ['2027-01-04', '2027-01-05'],
            steps: [
               { at: 3, amount: 3 },
               { at: 7, amount: 6 },
               { at: 14, amount: 10 }
            ],
            play: { days: 1, today: false, luck: 3 },
            feed: { every: 7, amount: 5, to: 7 }
         },
         ...over
      }) as TodayState;
   const week = (over: Record<string, unknown>) => ({ ...(raw().week as object), ...over });
   const near = (s: TodayState, lang: 'en' | 'fil' = 'en') => nearestReward(weekRewards(s, lang))?.near ?? null;
   const done = { at: 99, amount: 1 };

   it('Monday to Sunday, today ringed, her days filled', () => {
      const m = weekMarks(raw(), 'en');
      expect(m.map((x) => x.letter).join('')).toBe('MTWTFSS');
      expect(m.map((x) => Number(x.on)).join('')).toBe('1100000');
      expect(m.findIndex((x) => x.today)).toBe(2);
      expect(m[2].name).toBe('Wednesday');
      expect(
         weekMarks(raw(), 'fil')
            .map((x) => x.letter)
            .join('')
      ).toBe('LMMHBSL');
      expect(weekMarks(raw({ day: '2027-01-10' }), 'en').findIndex((x) => x.today)).toBe(6);
   });
   it('each rule in turn is the nearest', () => {
      expect(near(raw({ streak: { days: 1, next: { at: 3, amount: 3 } } }))).toBe('2 more days in a row: 3 Pandesal');
      expect(near(raw({ streak: { days: 6, next: { at: 7, amount: 6 } } }))).toBe('1 more day in a row: 6 Pandesal');
      const far = { streak: { days: 0, next: done } };
      expect(near(raw({ ...far, week: week({ feed: { every: 7, amount: 5, to: 1 } }) }))).toBe('Feed her 1 more day: 5 Pandesal');
      expect(near(raw(far))).toBe('2 more days this week: better luck on your spin');
      expect(near(raw({ ...far, week: week({ play: { days: 4, today: true, luck: 3 } }), mission: { days: 4, need: 5 } }))).toBe(
         '1 more day this week: a free lucky try'
      );
      expect(near(raw({ ...far, week: week({ play: { days: 2, today: true, luck: 3 } }) }), 'fil')).toBe(
         '1 araw pa ngayong linggo: mas swerte ang spin mo'
      );
   });
   it('a reward this week has no days left for is not promised', () => {
      // Saturday, played today: one day left, two missing
      const s = raw({
         day: '2027-01-09',
         streak: { days: 0, next: null },
         week: week({ play: { days: 1, today: true, luck: 3 }, feed: null }),
         mission: null
      });
      expect(near(s)).toBeNull();
      // not played yet today: two days left, two missing
      const t = raw({
         day: '2027-01-09',
         streak: { days: 0, next: null },
         week: week({ play: { days: 1, today: false, luck: 3 }, feed: null }),
         mission: null
      });
      expect(near(t)).toBe('2 more days this week: better luck on your spin');
   });
   it('equally near: the one that needs the least', () => {
      const s = raw({
         streak: { days: 2, next: { at: 3, amount: 3 } },
         week: week({ feed: { every: 7, amount: 5, to: 1 }, play: { days: 2, today: false, luck: 3 } })
      });
      expect(nearestReward(weekRewards(s, 'en'))?.id).toBe('back');
   });
   it('the list: every rule as it is, and where she stands', () => {
      const list = weekRewards(
         raw({ streak: { days: 4, next: { at: 7, amount: 6 } }, week: week({ feed: { every: 7, amount: 5, to: 3 } }) }),
         'en'
      );
      expect(list.map((r) => [r.id, r.rule.map((x) => `${x.text}${x.had ? ' *' : ''}`), r.stand])).toEqual([
         ['back', ['Day 3: +3 Pandesal *', 'Day 7: +6 Pandesal', 'Day 14: +10 Pandesal'], '4-day streak'],
         ['feed', ['Feed Moodeng 7 days in a row: +5 Pandesal'], '4 of 7 days'],
         ['luck', ['Play 3 days this week for better luck'], '1 of 3 days'],
         ['try', ['Play 5 days this week: a free lucky try'], '1 of 5 days']
      ]);
   });
   it('an older server: no marks, the rules it does send', () => {
      const s = raw({ week: undefined });
      expect(weekMarks(s, 'en')).toEqual([]);
      expect(weekRewards(s, 'en').map((r) => r.id)).toEqual(['back', 'try']);
   });
});

describe('on the page', () => {
   let host: HTMLDivElement;
   let root: ReturnType<typeof createRoot>;
   beforeEach(() => {
      box.locale = 'en';
      window.localStorage.clear();
      window.history.replaceState(null, '');
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });
   const flush = async () => {
      for (let i = 0; i < 8; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
      await act(async () => new Promise((r) => setTimeout(r, 25))); // (the sheet's list comes a frame after the sheet)
   };
   const Where = () => h('i', { 'data-where': useLocation().pathname + useLocation().hash });
   const mount = async (el: ReactElement, world: MockWorld, change?: (api: PandesalApi) => Partial<PandesalApi>) => {
      act(() => root.unmount());
      root = createRoot(host);
      const mock = createMockPandesalApi(world);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
         root.render(
            h(
               QueryClientProvider,
               { client },
               h(PandesalApiProvider, { api: { ...mock, ...change?.(mock) } }, h(MemoryRouter, { initialEntries: ['/play'] }, el, h(Where)))
            )
         );
      });
      await flush();
   };
   const $ = (sel: string) => document.body.querySelector<HTMLElement>(sel);
   const tap = async (sel: string) => {
      const el = $(sel);
      expect(el, sel).toBeTruthy();
      await act(async () => el?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await flush();
   };
   const world = (change: (w: MockWorld) => void = () => undefined, ...p: string[]) => {
      const w = makeWorld('room', ...p);
      change(w);
      return w;
   };
   const purse = (have: number, onSpend?: (n: number) => void) => h(PurseButton, { have, lang: 'en', onSpend, children: String(have) });

   it('the number opens the sheet at once, also while the things are still read; then they come', async () => {
      let go: () => void = () => undefined;
      const wait = new Promise<void>((r) => (go = r));
      await mount(purse(20), world(), (api) => ({ wardrobe: () => wait.then(() => api.wardrobe()) }));
      await tap('[data-purse]');
      expect($('[data-have]')?.textContent).toContain('20');
      expect($('.wyg-wait')).toBeTruthy();
      go();
      await flush();
      expect(document.querySelectorAll('[data-get=now] li')).toHaveLength(12);
      expect($('[data-get=next]')?.textContent).toContain('Almost there');
      expect($('[data-get=next] li')?.getAttribute('data-thing')).toBe('guitar');
      expect($('[data-get=now] [data-thing=fruits]')?.textContent).toContain('Only in January');
      expect(document.querySelector('[data-thing=breadbasket] button')).toBeNull();
   });
   it('focus goes in and comes back; closes by the button, a tap outside, Escape and the back gesture', async () => {
      await mount(purse(20), world());
      const btn = $('[data-purse]');
      for (const close of [
         () => tap('[data-testid=sheet-close]'),
         () => tap('[data-testid=get-sheet]'),
         async () => {
            await act(async () => $('.wyg-box')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
            await flush();
         },
         async () => {
            await act(async () => window.history.back());
            await act(async () => new Promise((r) => setTimeout(r, 30)));
         }
      ]) {
         btn?.focus();
         await tap('[data-purse]');
         expect(document.activeElement?.className).toBe('wyg-box');
         await close();
         await act(async () => new Promise((r) => setTimeout(r, 30)));
         expect($('[data-testid=get-sheet]')).toBeNull();
         expect(document.activeElement).toBe(btn);
         expect((window.history.state as { sheet?: boolean } | null)?.sheet).toBeFalsy();
      }
   });
   it('buying from the sheet: the same question, paid once, the row stays, the page hears the new number', async () => {
      const w = world((x) => (x.spend = 20));
      const spent: number[] = [];
      const Page = () => purse(w.spend, (n) => spent.push(n));
      await mount(h(Page), w);
      await tap('[data-purse]');
      await tap('[data-thing=clock] .wyg-get');
      expect($('[data-thing=clock]')?.textContent).toContain('Get the wall clock for 16 Pandesal?');
      expect(w.spend).toBe(20);
      await tap('[data-testid=sheet-yes]');
      expect([w.spend, spent, w.room?.owned]).toEqual([4, [4], ['clock']]);
      expect($('[data-thing=clock]')?.textContent).toContain('In her room');
      expect(w.events.map((e) => e.kind)).toEqual(['sheet_open', 'room_pick', 'room_buy']);
   });
   it('nothing to get yet; and everything hers', async () => {
      await mount(purse(2), world());
      await tap('[data-purse]');
      expect($('.wyg-none')?.textContent).toBe('Nothing yet. 4 more for the watering can.');
      expect($('[data-get=next] li')?.getAttribute('data-thing')).toBe('wateringcan');
      await tap('[data-testid=sheet-close]');
      await mount(purse(2), world(undefined, 'complete'));
      await tap('[data-purse]');
      expect($('.wyg-none')?.textContent).toBe('She has everything now. Her room is lovely.');
      expect($('[data-get]')).toBeNull();
      await tap('[data-testid=sheet-close]');
   });
   it('the quiet links: the ways to earn, the bakery', async () => {
      await mount(purse(2), world());
      await tap('[data-purse]');
      await tap('[data-testid=sheet-how]');
      expect($('[data-where]')?.dataset.where).toBe('/bakery#earn');
   });
   it('a goal: the ring and its words on every purse; reached, it hops once; bought, it is gone', async () => {
      const w = world((x) => (x.spend = 20));
      const Page = () => purse(w.spend);
      await mount(h(Page), w);
      expect($('[data-purse]')?.getAttribute('data-ring')).toBeNull();
      expect($('[data-purse]')?.getAttribute('aria-label')).toBe('Pandesal to spend: 20');
      await tap('[data-purse]');
      await tap('[data-goal-set=guitar]');
      expect($('[data-purse]')?.getAttribute('data-ring')).toBe('91');
      expect($('[data-purse]')?.getAttribute('aria-label')).toBe('Pandesal to spend: 20. 2 more for your goal, the guitar');
      expect($('[data-get=next]')?.textContent).toContain('Your goal');
      await tap('[data-testid=sheet-close]');
      w.spend = 22;
      await mount(h(Page), w);
      expect($('[data-purse]')?.getAttribute('data-ring')).toBe('100');
      expect($('[data-purse]')?.className).toContain('hop');
      expect(readGoal('me')).toEqual({ id: 'guitar', hopped: true });
      await mount(h(Page), w);
      expect($('[data-purse]')?.className).not.toContain('hop');
      await tap('[data-purse]');
      await tap('[data-thing=guitar] .wyg-get');
      await tap('[data-testid=sheet-yes]');
      expect(readGoal('me')).toBeNull();
      expect($('[data-purse]')?.getAttribute('data-ring')).toBeNull();
      await tap('[data-testid=sheet-close]');
   });
   it('the line: "See it" opens the sheet; short of it there is no button; nothing when all is hers or the shelf is off', async () => {
      await mount(h(NearestLine, { have: 6, lang: 'en' }), world());
      expect($('.purse-near')?.textContent).toBe('You can get the watering can nowSee it');
      await tap('[data-testid=near-see]');
      expect($('[data-testid=get-sheet]')).toBeTruthy();
      await tap('[data-testid=sheet-close]');
      await mount(h(NearestLine, { have: 5, lang: 'en' }), world());
      expect($('.purse-near')?.textContent).toBe('1 more for the watering can');
      await mount(h(NearestLine, { have: 5, lang: 'en' }), world(undefined, 'complete'));
      expect($('.purse-near')).toBeNull();
      await mount(h(NearestLine, { have: 5, lang: 'en' }), makeWorld('base'));
      expect($('.purse-near')).toBeNull();
   });

   it('the bakery: now, the open shelf, the rest, hers, the ways to earn, and what is closed at the very bottom', async () => {
      const w = world((x) => {
         x.spend = 19;
         x.feeOff = true;
         x.never = true;
         x.room?.owned.push('mat');
         x.wardrobe.owned.push('salakot');
      });
      await mount(h(BakeryView), w);
      expect([...host.querySelectorAll('[data-things],[data-earn]')].map((e) => e.getAttribute('data-things') ?? 'earn')).toEqual([
         'now',
         'later',
         'hats',
         'room',
         'earn',
         'shut'
      ]);
      const shut = $('[data-things=shut]');
      expect(shut?.textContent).toContain('Not open yet');
      expect(shut?.querySelector('[data-item=fee]')?.textContent).toContain('Coming soon');
      expect(shut?.textContent).not.toMatch(/You have|need/);
      expect(shut?.querySelector('.gbar,[data-gap],button')).toBeNull();
      expect($('[data-ward=guitar]')?.textContent).toContain('3 more to go');
      await tap('[data-goal-set=guitar]');
      expect($('.btag-b')?.getAttribute('data-ring')).toBe('86');
      expect($('[data-ward=pugon]')?.textContent).toContain('A gift at Morning Rush level 20');
      expect($('[data-ward=pugon] button')).toBeNull();
      expect($('[data-own=mat]')).toBeTruthy();
      await tap('[data-ward=clock] [data-wbtn=buy]');
      await tap('[data-testid=wardrobe-yes]');
      expect([w.spend, $('[data-spend]')?.textContent]).toEqual([3, '3']);
      await tap('[data-testid=thing-visit]');
      expect($('[data-where]')?.dataset.where).toBe('/while-you-wait');
   });
   it('what can be traded for stays on the shelf, between what she can have and the rest', async () => {
      await mount(
         h(BakeryView),
         world((x) => (x.spend = 30))
      );
      expect([...host.querySelectorAll('[data-things=shelf] [data-item]')].map((e) => e.getAttribute('data-item'))).toEqual([
         'limit',
         'fee',
         'lucky'
      ]);
      expect($('[data-things=shut]')).toBeNull();
   });

   const Place = ({ best = 3 }: { best?: number | null }) => {
      const { pending, room } = useRoom();
      return h(WaitHubView, {
         phpRate: 58.5,
         room,
         roomPending: pending,
         bestStreak: best
      });
   };
   it('her place: the room and the feed button, today, the games, her room, the two shelves', async () => {
      await mount(
         h(Place),
         world((x) => (x.played = { cleared: [], stars: 34, wins: 3 }))
      );
      const order = [
         '[data-room]',
         '[data-testid=hub-feed]',
         '[data-testid=today-card]',
         '.tiles',
         '[data-roomlist]',
         '[data-trophies]',
         '[data-playprizes]'
      ];
      const all = [...host.querySelectorAll(order.join())];
      expect(all.map((e) => order.find((o) => e.matches(o)))).toEqual(order);
      expect([...host.querySelectorAll('[data-prize]')].map((e) => [e.getAttribute('data-prize'), e.hasAttribute('data-earned')])).toEqual([
         ['stars-30', true],
         ['stars-60', false],
         ['wins-10', false]
      ]);
      expect(host.querySelector('[data-playprizes] button')).toBeNull();
      expect(host.querySelector('[data-tile=play],[data-feet]')).toBeNull();
   });
   it('no tile stands alone beside a hole: an odd last one goes wide', async () => {
      await mount(
         h(Place),
         world((x) => (x.jar = null))
      );
      const t = [...host.querySelectorAll('[data-tile]')];
      expect(t).toHaveLength(5);
      expect(t.map((e) => e.classList.contains('wide'))).toEqual([false, false, false, false, true]);
   });
   it('"See all rewards": a list on the page; the days she played still open their page', async () => {
      await mount(h(Place), world());
      expect($('[data-testid=today-rewards]')).toBeNull();
      await tap('[data-testid=today-all-rewards]');
      expect([...host.querySelectorAll('[data-rule]')].map((e) => e.getAttribute('data-rule'))).toEqual(['back', 'feed', 'luck', 'try']);
      await tap('[data-rule=luck]');
      expect(host.querySelector('.t-play')).toBeTruthy();
   });
   it('fed: the line under the room says what it brings nearer', async () => {
      await mount(
         h(Place),
         world((x) => (x.spend = 3))
      );
      expect($('.purse-near')).toBeNull();
      await tap('[data-testid=hub-feed]');
      expect($('.purse-near')?.textContent).toBe('3 more for the watering can');
   });
   it('everything hers: 22 things in the room, the clock with the time in Manila, no list to buy from', async () => {
      await mount(h(Place, { best: 10 }), world(undefined, 'complete'));
      expect(host.querySelectorAll('[data-piece]')).toHaveLength(22);
      expect($('[data-piece=clock]')?.dataset.time).toMatch(/^\d{1,2}:\d{2}$/);
      expect(host.querySelectorAll('[data-prize][data-earned]')).toHaveLength(5);
      expect($('[data-roomlist]')?.textContent).toContain('She has everything now.');
   });
   it('the daily card carries no emoji and no gradient, in both looks', async () => {
      for (const look of ['app', 'cream'] as const) {
         await mount(
            h(TodayCard, { look }),
            world((x) => (x.daily.waitedOut = 50))
         );
         const html = $('[data-testid=today-card]')?.outerHTML ?? '';
         expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
         expect(html).not.toContain('gradient');
         expect($('[data-testid=today-waited]')?.textContent).toBe('You waited it out! +50');
      }
   });
   it('fed from the dashboard card: the line comes there too', async () => {
      await mount(
         h(TodayCard),
         world((x) => (x.daily.daily = false))
      );
      await tap('[data-testid=today-next]');
      await act(async () => new Promise((r) => setTimeout(r, 50)));
      expect($('.purse-near')?.textContent).toBe('You can get the watering can nowSee it');
   });
});
