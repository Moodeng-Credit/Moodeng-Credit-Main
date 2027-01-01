// Morning Rush in the app: the server's answers, the street, a whole level, the card after it, the ways in, and who
// never gets there. The server is a stand-in that plays the migration's own levels (rushServer.ts).
import { act, createElement as h, type ReactNode } from 'react';

import { readFileSync, statSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { showsGoodbye } from '@/lib/goodbyeGate';
import { createRushServer, levelRows, type RushWorld } from '@/test/rushServer';
import { TansanApiContext } from '@/views/tansan/context';
import { createMockApi, mockState } from '@/views/tansan/mock';
import {
   createRushApi,
   parseFinish,
   parseLevel,
   parsePaid,
   parseRun,
   parseState,
   RushApiContext,
   type RushResult,
   type RushState
} from '@/views/tansan/rush/api';
import { type Ended, ResultCard } from '@/views/tansan/rush/Cards';
import { afterFinish, newsMark, newsOf, newsSeen, resultOf } from '@/views/tansan/rush/model';
import RushPage from '@/views/tansan/rush/RushPage';
import { layoutShop, PICTURES } from '@/views/tansan/rush/scene';
import { spotAt } from '@/views/tansan/rush/Street';
import { rushT } from '@/views/tansan/rush/strings';
import TansanPage from '@/views/tansan/TansanPage';

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => {
      throw new Error('the real client must not be built in these tests');
   },
   isSupabaseBrowserConfigured: () => false
}));

const rows = levelRows();
const levels = rows.map((r) => parseLevel(r)!);
const t = rushT('en');

beforeAll(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   window.scrollTo = () => {};
});
beforeEach(() => window.localStorage.clear());
let root: Root | null = null;
let el: HTMLDivElement;
afterEach(() => {
   act(() => root?.unmount());
   el?.remove();
   root = null;
});
const Where = () => h('div', { 'data-where': useLocation().pathname });
const tickOver = async (n = 6) => {
   for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
async function mount(path: string, node: ReactNode, over: Partial<RushWorld> = {}, races: Parameters<typeof mockState>[0] = {}) {
   const server = createRushServer(rows, over);
   const races1 = createMockApi(mockState({ delayMs: 0, toSpend: 20, ...races }));
   el = document.createElement('div');
   document.body.appendChild(el);
   root = createRoot(el);
   await act(async () => {
      root!.render(
         h(
            TansanApiContext.Provider,
            { value: races1 },
            h(
               RushApiContext.Provider,
               { value: createRushApi(server.rpc, [0, 0, 0]) },
               h(
                  MemoryRouter,
                  { initialEntries: [path] },
                  h(Routes, null, h(Route, { path, element: node }), h(Route, { path: '*', element: h(Where) }))
               )
            )
         )
      );
   });
   await tickOver();
   return { server, races: races1 };
}
const q = (s: string) => el.querySelector<HTMLElement>(s);
const click = async (s: string) => {
   expect(q(s), s).not.toBeNull();
   await act(async () => q(s)!.click());
   await tickOver();
};

describe("the server's answers", () => {
   it('a level row is read exactly, and a row that could not be played is refused', () => {
      expect(parseLevel(rows[15])).toEqual({
         level: 16,
         breads: 6,
         counter: 3,
         n: 24,
         gap: 2200,
         sizes: '122',
         patience: 5300,
         twos: 20,
         oven: true,
         family: true,
         shark: true
      });
      for (const bad of [
         null,
         {},
         { ...rows[0], breads: 7 },
         { ...rows[0], counter: 0 },
         { ...rows[0], sizes: '4' },
         { ...rows[0], n: 'x' }
      ])
         expect(parseLevel(bad)).toBeNull();
   });
   it('off, not now, junk and no answer are four different things', () => {
      expect(parseState({ ok: false, reason: 'off' })).toEqual({ ok: false, reason: 'off' });
      expect(parseState({ ok: false, reason: 'not_now' })).toEqual({ ok: false, reason: 'not_now' });
      expect(parseState({ ok: false, reason: 'early' })).toEqual({ ok: false, reason: 'other' });
      for (const junk of [null, 'x', [], { ok: true, levels: [] }]) expect(parseState(junk)).toEqual({ ok: false, reason: 'error' });
      expect(parseRun({ ok: true, run: 'r' })).toEqual({ ok: false, reason: 'error' });
      expect(parsePaid({ ok: true, paid: 4, owed: 0, left_today: 8, to_spend: 24 })).toEqual({
         ok: true,
         paid: 4,
         owed: 0,
         leftToday: 8,
         toSpend: 24
      });
   });
   it('"replayed" with its stars is the result; without them it is a no', () => {
      const first = { stars: 3, served: 10, n: 10, new_stars: 3, paid: 3, owed: 0, left_today: 9, to_spend: 23 };
      expect(parseFinish({ ok: false, reason: 'replayed', ...first })).toEqual({
         ok: true,
         stars: 3,
         served: 10,
         n: 10,
         newStars: 3,
         paid: 3,
         owed: 0,
         leftToday: 9,
         toSpend: 23
      });
      expect(parseFinish({ ok: false, reason: 'replayed', stars: null })).toEqual({ ok: false, reason: 'replayed' });
   });
   it('a finish whose answer is lost is asked again and comes back whole; the server paid once', async () => {
      const s = createRushServer(rows, { fail: { rush_finish: 2 } });
      const api = createRushApi(s.rpc, [0, 0, 0, 0]);
      const run = await api.start(1);
      const r = await api.finish(run.ok ? run.run : '', 10, 0, {
         v: 1,
         ms: 40000,
         taps: 10,
         oops: 0,
         bakes: 0,
         hidden: false,
         still: false
      });
      expect(r).toMatchObject({ ok: true, stars: 3, paid: 3, toSpend: 23 });
      expect(s.calls.filter((c) => c.fn === 'rush_finish')).toHaveLength(3);
      expect(s.w.toSpend).toBe(23);
   });
   it('a refusal is not asked again; no answer at all ends as "error"', async () => {
      const s = createRushServer(rows);
      const trace = { v: 1, ms: 1, taps: 0, oops: 0, bakes: 0, hidden: false, still: false } as const;
      expect(await createRushApi(s.rpc, [0, 0]).finish('nope', 1, 1, trace)).toEqual({ ok: false, reason: 'other' });
      expect(s.calls).toHaveLength(1);
      s.w.fail.rush_finish = 'error';
      expect(await createRushApi(s.rpc, [0, 0]).finish('nope', 1, 1, trace)).toEqual({ ok: false, reason: 'error' });
   });
});

const state = (over: Partial<RushState> = {}): RushState => ({
   ok: true,
   levels,
   stars: {},
   openLevel: 1,
   daily: { open: false, pay: 2, stars: null, done: false },
   leftToday: 12,
   owed: 0,
   toSpend: 20,
   ...over
});
const res = (over: Partial<RushResult> = {}): RushResult => ({
   ok: true,
   stars: 3,
   served: 10,
   n: 10,
   newStars: 3,
   paid: 3,
   owed: 0,
   leftToday: 9,
   toSpend: 23,
   ...over
});

describe('what a level brings', () => {
   it('each new thing is shown once, at its own level', () => {
      const all = levels.map((l, i) => newsOf(l, levels[i - 1]).map((n) => n.key + (n.vars ? `:${n.vars.bread}` : '')));
      expect(Object.fromEntries(all.map((a, i) => [i + 1, a] as const).filter(([, a]) => a.length))).toEqual({
         1: ['how1'],
         3: ['newTwo'],
         4: ['newBread:Spanish bread'],
         7: ['newOven', 'newBread:ube cheese pandesal'],
         8: ['newChild', 'newLola'],
         11: ['newThree', 'newBread:pan de coco'],
         12: ['newShark'],
         16: ['newBread:monay']
      });
      expect(newsSeen(7)).toBe(false);
      newsMark(7);
      expect([newsSeen(7), newsSeen(8)]).toEqual([true, false]);
   });
   it('the card after a level says the next step, and only true things about Pandesal', () => {
      const after = (
         level: number | 'daily',
         r: RushResult,
         s = state({ stars: Object.fromEntries(Array.from({ length: 4 }, (_, i) => [i + 1, 2])), openLevel: 5 })
      ) => resultOf(afterFinish(s, level, r), level, r);
      expect(after(5, res())).toEqual({ title: 'res3', lines: [], main: 'next', again: true });
      expect(after(5, res({ stars: 0, newStars: 0, paid: 0 })).main).toBe('again');
      expect(after(3, res({ stars: 2, newStars: 0, paid: 0 })).lines.map((l) => l.id)).toEqual(['nonew']);
      // three stars already: there is nothing more to get here, so nothing is said
      expect(after(3, res({ stars: 3, newStars: 0, paid: 0 }), state({ stars: { 1: 3, 2: 3, 3: 3 }, openLevel: 4 })).lines).toEqual([]);
      expect(after(5, res({ paid: 1, owed: 2 })).lines).toEqual([{ key: 'owed', vars: { n: 2 }, id: 'owed' }]);
      const all = state({ stars: Object.fromEntries(Array.from({ length: 29 }, (_, i) => [i + 1, 1])), openLevel: 30 });
      expect(after(30, res(), all)).toMatchObject({ main: 'all', lines: [{ id: 'alldone' }] });
      const day = state({ openLevel: 6, daily: { open: true, pay: 2, stars: null, done: false } });
      expect(after('daily', res({ stars: 1, newStars: 0, paid: 1 }), day)).toMatchObject({
         main: 'again',
         lines: [{ id: 'daily', key: 'dailyL' }]
      });
      expect(after('daily', res({ newStars: 0, paid: 2 }), day)).toMatchObject({ main: 'all', lines: [{ key: 'dailyDone' }] });
   });
   it("today's rush opens with level 5", () => {
      const s = state({ stars: { 1: 1, 2: 1, 3: 1, 4: 1 }, openLevel: 5 });
      expect(afterFinish(s, 5, res({ stars: 1 }))).toMatchObject({ openLevel: 6, daily: { open: true } });
      expect(afterFinish(s, 5, res({ stars: 0 }))).toMatchObject({ openLevel: 5, daily: { open: false } });
   });
});

describe('the field', () => {
   const PHONES = [
      [320, 400],
      [320, 460],
      [320, 568],
      [360, 560],
      [390, 740],
      [412, 820],
      [844, 310],
      [768, 900]
   ];
   it('trays are at least 56 px both ways at every size, apart from each other, and inside', () => {
      for (const [w, ht] of PHONES)
         for (let n = 2; n <= 6; n++) {
            const l = layoutShop(w, ht, n > 4 ? 3 : 2, n);
            const px = l.trays.map((r) => ({ x: (r.x + l.ox) * l.k, y: r.y * l.k, w: r.w * l.k, h: r.h * l.k }));
            px.forEach((a, i) => {
               // (a phone held sideways is lower than the whole shop: everything is drawn smaller there)
               if (ht >= 372) expect(Math.min(a.w, a.h), `${w}x${ht}, ${n} trays`).toBeGreaterThanOrEqual(56);
               expect(a.x >= 0 && a.x + a.w <= w + 0.5 && a.y + a.h <= ht).toBe(true);
               px.slice(i + 1).forEach((b) =>
                  expect(a.x + a.w + 5 <= b.x || a.y + a.h + 5 <= b.y || b.x + b.w + 5 <= a.x, `${w}x${ht}, ${n} trays`).toBe(true)
               );
            });
         }
   });
   it('a bubble never leaves the top, and she never stands on the trays', () => {
      for (const [w, ht] of PHONES)
         for (const [places, n] of [
            [1, 2],
            [2, 3],
            [2, 4],
            [3, 6]
         ]) {
            const l = layoutShop(w, ht, places, n);
            expect(l.sill - 0.86 * l.guest * (167 / 160) - 45, `${w}x${ht}`).toBeGreaterThanOrEqual(-1);
            expect(l.table).toBeLessThan(l.trays[0].y);
            expect(l.sill).toBeLessThan(l.table);
         }
   });
   it('thirty spots on the road, a thumb apart on the smallest phone', () => {
      const px = levels.map((l) => spotAt(l.level)).map(([x, y]) => [(x * 288) / 100, (y * 432) / 100]);
      px.forEach(([x, y], i) => px.slice(i + 1).forEach(([a, b]) => expect(Math.hypot(a - x, b - y)).toBeGreaterThan(50)));
   });
   it('the pictures before the first level stay under 300 KB in all', () => {
      const files = [...PICTURES, 'rush/table.webp', 'rush/street.webp', 'roll.webp'];
      expect(files.reduce((k, f) => k + statSync(`public/tansan/${f}`).size, 0) / 1024).toBeLessThan(300);
   });
});

describe('/play/rush', () => {
   it('switch off, or someone who may not play: the dashboard, and nothing is started', async () => {
      for (const over of [{ on: false }, { ok: false }]) {
         const { server } = await mount('/play/rush', h(RushPage), over);
         expect(q('[data-where]')?.dataset.where).toBe('/dashboard');
         expect(server.calls.map((c) => c.fn)).toEqual(['rush_state']);
         act(() => root?.unmount());
      }
   });
   it('no answer: a way to ask again, not the dashboard', async () => {
      const { server } = await mount('/play/rush', h(RushPage), { fail: { rush_state: 'error' } });
      expect(el.textContent).toContain('That did not work. Tap again.');
      server.w.fail = {};
      await click('[data-act=reload]');
      expect(el.querySelectorAll('[data-stop]')).toHaveLength(30);
   });
   it('a newcomer: level 1, the rest shut, no rush of the day, and how to play before the first start', async () => {
      const { server, races } = await mount('/play/rush', h(RushPage));
      expect([q('[data-stop="1"]')?.dataset.k, q('[data-stop="2"]')?.dataset.k, q('[data-daily]')]).toEqual(['open', 'shut', null]);
      await click('[data-stop="9"]');
      expect(el.textContent).toContain('Clear level 8 first.');
      expect(server.calls.some((c) => c.fn === 'rush_start')).toBe(false);
      await click('[data-act=level]');
      expect(q('[data-news]')?.textContent).toContain('Tap the bread your customer wants.');
      expect(server.calls.some((c) => c.fn === 'rush_start')).toBe(false);
      await click('[data-act=newsok]');
      expect(server.calls.at(-1)).toMatchObject({ fn: 'rush_start', args: { p_level: '1' } });
      expect(q('[data-testid=rush-level]')).not.toBeNull();
      expect([...el.querySelectorAll('[data-tray]')].map((x) => x.getAttribute('aria-label'))).toEqual(['pandesal', 'ensaymada']);
      expect(races.events.map((e) => e.kind)).toEqual(['rush_open', 'rush_start']);
      // leaving: back on the street, nothing else happens
      await click('.rback');
      expect(q('[data-testid=rush-street]')).not.toBeNull();
   });
   it('owed stars are paid when the street opens, and it says so', async () => {
      const { server, races } = await mount('/play/rush', h(RushPage), { stars: { 1: 3, 2: 3 }, owed: 4 });
      expect(server.calls.map((c) => c.fn)).toEqual(['rush_state', 'rush_collect']);
      expect(q('[data-collected]')?.textContent).toBe('+4 Pandesal from your stars.');
      expect(q('[data-purse]')?.textContent).toBe('24');
      expect(races.events.at(-1)).toEqual({ kind: 'rush_collect', amount: 4 });
   });
   it("today's rush: open after level 5, done after three stars", async () => {
      const stars = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 };
      const { server } = await mount('/play/rush', h(RushPage), { stars });
      await click('[data-daily=open]');
      expect(server.calls.at(-1)).toMatchObject({ fn: 'rush_start', args: { p_level: 'daily' } });
      act(() => root?.unmount());
      await mount('/play/rush', h(RushPage), { stars, dayParts: 2, dayStars: 3 });
      expect(q('[data-daily=done]')?.textContent).toContain('Done for today. Come back tomorrow.');
   });
   it('a whole level: nobody is served, the finish is sent once, and the card offers another go', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
      try {
         newsMark(1);
         const server = createRushServer(rows);
         el = document.createElement('div');
         document.body.appendChild(el);
         root = createRoot(el);
         await act(async () => {
            root!.render(
               h(
                  TansanApiContext.Provider,
                  { value: createMockApi(mockState({ delayMs: 0 })) },
                  h(RushApiContext.Provider, { value: createRushApi(server.rpc, [0]) }, h(MemoryRouter, null, h(RushPage)))
               )
            );
         });
         const run = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
         await run(50);
         await act(async () => q('[data-act=level]')!.click());
         await run(50);
         expect(q('[data-testid=rush-level]')).not.toBeNull();
         await run(200_000);
         const sent = server.calls.filter((c) => c.fn === 'rush_finish');
         expect(sent).toHaveLength(1);
         expect(sent[0].args).toMatchObject({ p_served: 0, p_missed: 10, p_trace: { v: 1, taps: 0 } });
         expect(q('[data-testid=rush-result]')?.dataset.stars).toBe('0');
         expect(el.textContent).toContain('Not yet. Try again?');
         expect([...el.querySelectorAll('.rcard button')].map((b) => b.textContent)).toEqual(['Play again', 'All levels']);
      } finally {
         vi.useRealTimers();
      }
   });
});

describe('the card after a level', () => {
   const show = async (e: Ended, s = state({ stars: { 1: 3 }, openLevel: 2 })) => {
      el = document.createElement('div');
      document.body.appendChild(el);
      root = createRoot(el);
      await act(async () =>
         root!.render(h(ResultCard, { e, state: s, t, rm: true, busy: false, onNext: () => {}, onAgain: () => {}, onAll: () => {} }))
      );
   };
   it('while it is being saved it shows what is known and no button', async () => {
      await show({ level: 1, served: 9, n: 10, r: 'saving' });
      expect(el.textContent).toContain('Served 9 of 10');
      expect(el.querySelectorAll('button')).toHaveLength(0);
   });
   it('no connection says so; a refusal does not blame the connection', async () => {
      await show({ level: 1, served: 10, n: 10, r: 'lost' });
      expect(el.textContent).toContain('No connection. This level was not saved. Play it again.');
      act(() => root?.unmount());
      await show({ level: 1, served: 10, n: 10, r: 'refused' });
      expect(el.textContent).not.toContain('connection');
      expect(el.textContent).toContain('This level was not saved. Play it again.');
      expect(el.querySelector('.bigstars')).toBeNull();
   });
   it('three stars: paid, next level in gold, three gold stars', async () => {
      await show({ level: 1, served: 10, n: 10, r: res() });
      expect(q('.pay')?.textContent).toBe('+3 Pandesal');
      expect(q('.gold')?.textContent).toBe('Next level');
      expect(el.querySelectorAll('.bigstars .st-on')).toHaveLength(3);
   });
});

describe('the ways in', () => {
   it('/play: a tile and a link with the switch on; with it off, or no answer, exactly the page without them', async () => {
      await mount('/play', h(TansanPage), { on: false });
      const off = el.innerHTML;
      expect(off).not.toMatch(/rush/i);
      act(() => root?.unmount());
      await mount('/play', h(TansanPage), { fail: { rush_state: 'error' } });
      expect(el.innerHTML).toBe(off);
      act(() => root?.unmount());
      await mount('/play', h(TansanPage));
      const tile = q('[data-rush]')!;
      expect(tile.getAttribute('href')).toBe('/play/rush');
      expect(tile.textContent).toBe("Morning RushServe Moodeng's customersNew · Free to play");
      tile.remove();
      expect(el.innerHTML).toBe(off);
   });
   it('with the games off the rush is not even asked for', async () => {
      const { server } = await mount('/play', h(TansanPage), {}, { gamesOn: false, unpeeled: [{ id: 'c', design: 1 }] });
      expect(server.calls).toEqual([]);
   });
   it('turned-down people get the goodbye screen on the address itself', () => {
      const user = { id: 'u', userRole: 'borrower', loanAccessStatus: 'rejected', loanAccessRetryAt: null } as unknown as Parameters<
         typeof showsGoodbye
      >[0];
      expect(showsGoodbye(user, '/play/rush')).toBe(true);
      expect(showsGoodbye(user, '/play')).toBe(true);
   });
   it('the game is its own file: no other page brings its code or its style sheet along', () => {
      const app = readFileSync('src/App.tsx', 'utf8');
      expect(app).toContain("lazyPage(() => import('@/views/tansan/rush/RushPage'))");
      for (const f of [
         'src/views/tansan/TansanPage.tsx',
         'src/views/tansan/rush/Tile.tsx',
         'src/views/tansan/rush/api.ts',
         'src/views/tansan/rush/strings.ts',
         'src/views/pandesal/WaitHubPage.tsx'
      ]) {
         const real = [...readFileSync(f, 'utf8').matchAll(/^import (?!type)[^;]*from '(@\/views\/tansan\/rush\/[^']+)'/gm)]
            .filter((m) => !/^import \{\s*(type \w+,?\s*)+\}/.test(m[0]))
            .map((m) => m[1].split('/').pop());
         expect(
            real.filter((m) => !['api', 'strings', 'Tile'].includes(m!)),
            f
         ).toEqual([]);
      }
   });
});
