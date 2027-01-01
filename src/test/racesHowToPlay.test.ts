// How to play and the races (2027-01-02): what a race costs in plain words, the cups, a practice that leaves no trace, the start line
// that changes nothing, and no dead end.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => {
      throw new Error('the real client must not be built in these tests');
   },
   isSupabaseBrowserConfigured: () => false
}));

import { parsePandesal, parseRaceRecords } from '@/views/tansan/api';
import { COUNTDOWN, COUNTDOWN_MS, DT, RACES, stepCost } from '@/views/tansan/config';
import { TansanApiContext } from '@/views/tansan/context';
import { costLine } from '@/views/tansan/cost';
import { cupEarned, cupNext, cupOf, cupWon } from '@/views/tansan/cups';
import { createMockApi, type MockState, mockState } from '@/views/tansan/mock';
import { practiceStart } from '@/views/tansan/practice';
import { finishPictures } from '@/views/tansan/render/games';
import { RushApiContext, type RushApi } from '@/views/tansan/rush/api';
import { createMunch } from '@/views/tansan/sims/munch';
import { hit, resetTansanSound, setSoundOn, SOUND_LOG, tone } from '@/views/tansan/sound';
import { tansanT } from '@/views/tansan/strings';
import TansanPage from '@/views/tansan/TansanPage';

const en = tansanT('en');
const fil = tansanT('fil');

describe('what a race costs', () => {
   it("plain words, from the server's numbers", () => {
      expect(costLine(en, [5, 4, 3, 3], 3, 'page')).toBe('Win +2, second +1. Play and you never lose your 3.');
      expect(costLine(en, [5, 4, 3, 3], 3, 'card')).toBe('3 Pandesal to enter. First place wins 5, second 4. Third and fourth get their 3 back. If you enter and do not play, nothing comes back.');
      expect(costLine(en, [9, 6, 4, 4], 4, 'page')).toBe('Win +5, second +2. Play and you never lose your 4.');
      expect(costLine(fil, [5, 4, 3, 3], 3, 'page')).toBe('Panalo +2, ikalawa +1. Basta maglaro ka, hindi mababawas ang 3 mo.');
   });
   it('only while third and fourth really get the entry back: else the table, as before', () => {
      for (const [pay, entry] of [[[5, 4, 3, 2], 3], [[5, 4, 2, 2], 3], [[5, 4, 3, 3], 4], [[5, 3, 3, 3], 3], [[5, 4, 3, 3], 0]] as const)
         for (const where of ['page', 'card'] as const)
            expect(costLine(en, pay, entry, where)).toBe(`Prizes: 1st ${pay[0]} · 2nd ${pay[1]} · 3rd ${pay[2]} · 4th ${pay[3]}`);
      expect(costLine(en, [], 3, 'page')).toBeNull();
   });
});

describe('the cups', () => {
   it('bronze at 1, silver at 5, gold at 15', () => {
      expect([0, 1, 4, 5, 14, 15, 40].map(cupOf)).toEqual([null, 'bronze', 'bronze', 'silver', 'silver', 'gold', 'gold']);
      expect([0, 1, 4, 5, 14, 15].map((n) => cupNext(en, n))).toEqual(['Win once for the bronze cup', '4 more wins for silver', '1 more win for silver', '10 more wins for gold', '1 more win for gold', null]);
      expect(cupNext(fil, 4)).toBe('1 panalo pa para sa pilak');
   });
   it('earned by this race only when this race was won and is the 1st, 5th or 15th', () => {
      expect([0, 1, 2, 4, 5, 6, 14, 15, 16].map((n) => cupEarned(n, true)?.id ?? null)).toEqual([null, 'bronze', null, null, 'silver', null, null, 'gold', null]);
      expect([1, 5, 15].map((n) => cupEarned(n, false))).toEqual([null, null, null]);
      expect(cupWon(en, cupEarned(5, true)!, 'tug')).toBe('You won the silver cup in Tug of War!');
   });
   it("reads the server's races; an older server has none", () => {
      expect(parseRaceRecords({ ok: true, stars: 3, wins: 3, races: { bamboo: { wins: 2, best: 61 }, tug: { wins: 1, best: 40 }, chess: { wins: 9 } } })).toEqual({ munch: { wins: 2, best: 61 }, tug: { wins: 1, best: 40 } });
      expect(parseRaceRecords({ ok: true, stars: 3, wins: 3 })).toBeNull();
      expect(parseRaceRecords({ ok: false, reason: 'off' })).toBeNull();
      expect(parsePandesal({ ok: true, on: { spend: true, games: true, hub: true } })?.hubOn).toBe(true);
   });
});

describe('the start line', () => {
   it('3, 2, 1 takes 1.8 s, the race itself exactly as long as before', () => {
      let before = 0;
      let race = 0;
      const s = createMunch([]);
      while (!s.core.R.over) {
         const c = stepCost(s.core.R.t);
         if (s.core.R.t < 0) before += c;
         else race += c;
         s.step(DT);
      }
      expect(before * 1000).toBeCloseTo(COUNTDOWN_MS, -1.3);
      expect(race).toBeCloseTo(RACES.munch.secs, 1);
      // the steps are the same ones: what is logged and sent counts them
      expect(Math.abs(s.core.R.tick - (COUNTDOWN + RACES.munch.secs) / DT)).toBeLessThanOrEqual(1);
   });
});

describe('the finish pictures', () => {
   it('the three moods, the podium and the winner; no frames with motion off', () => {
      expect(finishPictures('tug', false)).toEqual(expect.arrayContaining(['h-star.webp', 'hop-1.webp', 'h-think.webp', 'felt/bamboo.webp', 'felt/tala-1.webp']));
      expect(finishPictures('tug', true).filter((f) => /felt\/[a-z]+\.webp/.test(f))).toEqual([]);
   });
});

describe('sound and shake', () => {
   const shakes: unknown[] = [];
   beforeEach(() => {
      shakes.length = 0;
      Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (p: unknown) => shakes.push(p) });
      resetTansanSound();
      setSoundOn(true);
   });
   afterEach(() => {
      Reflect.deleteProperty(navigator, 'vibrate');
      setSoundOn(true);
   });
   it('a tap shakes for 8 to 12 ms, never twice within 40 ms; its sound not within 120 ms', () => {
      for (const at of [1000, 1020, 1039, 1040, 1085]) hit('bite', at);
      expect(shakes).toEqual([10, 10, 10]);
      expect(SOUND_LOG.map((s) => s.start)).toEqual([1000]);
   });
   it('a win has its own short pattern; nothing at all with the sound off', () => {
      tone('win', 5000);
      expect(shakes).toHaveLength(1);
      expect((shakes[0] as number[]).reduce((a, b) => a + b, 0)).toBeLessThan(250);
      setSoundOn(false);
      hit('tick', 9000);
      tone('win', 9500);
      expect(shakes).toHaveLength(1);
      expect(SOUND_LOG).toHaveLength(1);
   });
   it('a phone that cannot shake is fine', () => {
      Reflect.deleteProperty(navigator, 'vibrate');
      expect(() => hit('tick', 20000)).not.toThrow();
   });
});

// ── the page ──
let root: Root | null = null;
let el: HTMLDivElement | null = null;
beforeAll(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   HTMLCanvasElement.prototype.getContext = (() => null) as never;
   Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => window.localStorage.clear());
afterEach(() => {
   act(() => root?.unmount());
   el?.remove();
   root = null;
});
const Where = () => h('div', { 'data-where': useLocation().pathname });
const rush = (ok: boolean) => ({ state: async () => (ok ? { ok: true } : { ok: false, reason: 'off' }) }) as unknown as RushApi;
async function mount(over: Partial<MockState>, rushOn = true) {
   const api = createMockApi(mockState({ delayMs: 0, toSpend: 10, ...over }));
   el = document.createElement('div');
   document.body.appendChild(el);
   root = createRoot(el);
   await act(async () => {
      root!.render(
         h(RushApiContext.Provider, { value: rush(rushOn) }, h(TansanApiContext.Provider, { value: api }, h(MemoryRouter, { initialEntries: ['/play'] }, h(Routes, null, h(Route, { path: '/play', element: h(TansanPage) }), h(Route, { path: '*', element: h(Where) })))))
      );
   });
   for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
   return { api, q: (s: string) => el!.querySelector<HTMLElement>(s), text: () => el!.textContent ?? '' };
}
const press = (e: HTMLElement | null) => act(async () => e!.click());

describe('the picker', () => {
   it('says what the race is, her best and her cups, and offers a try only for a race she never finished', async () => {
      const { q, text } = await mount({ best: { munch: 61 }, wins: { munch: 5 } });
      expect(q('[data-about=munch]')?.textContent).toBe('Tap tap tap!Your best: 61 bites');
      expect(q('[data-stall=munch] [data-stallcup]')?.dataset.stallcup).toBe('silver');
      expect(q('[data-stall=tug] [data-stallcup]')?.dataset.stallcup).toBe('');
      expect(q('[data-act=tryfirst]')).toBeNull();
      expect(text()).toContain('Win +2, second +1. Play and you never lose your 3.');
      expect(q('[data-act=home]')?.getAttribute('href')).toBe('/while-you-wait');
      await press(q('[data-stall=tug]'));
      expect(q('[data-about=tug]')?.textContent).toBe('Swipe right');
      expect(q('[data-act=tryfirst]')).not.toBeNull();
   });
   it('an older server: no cup anywhere, her best from the board, and everything else as it is', async () => {
      const { q } = await mount({ best: { munch: 1 }, wins: { munch: 1 }, noRaces: true });
      expect(q('[data-stallcup]')).toBeNull();
      expect(q('[data-best]')?.textContent).toBe('Your best: 1 bite');
      expect(q('[data-act=tryfirst]')).toBeNull();
   });
   it('how to play: what to do, how to win, what it costs', async () => {
      const { q } = await mount({});
      await press(q('[data-act=howto]'));
      const lines = [...q('[data-how=munch]')!.querySelectorAll('p')].map((p) => p.textContent);
      expect(lines).toEqual(['Tap the screen as fast as you can. Every tap is one bite of bamboo.', 'Finish ahead of Pio, Kiko and Tala.', '3 Pandesal to enter. First place wins 5, second 4. Third and fourth get their 3 back. If you enter and do not play, nothing comes back.']);
      expect(q('[data-how=munch] [data-demo=munch]')).not.toBeNull();
   });
});

describe('a practice', () => {
   it('asks the server nothing and keeps nothing, left half way or played to its end', async () => {
      let frame: FrameRequestCallback | null = null;
      const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => ((frame = f), 1));
      const { api, q, text } = await mount({});
      const calls = api.calls.length;
      const kept = JSON.stringify({ ...window.localStorage });
      await press(q('[data-act=tryfirst]'));
      expect(q('[data-practice]')?.textContent).toBe('Practice');
      await press(q('[data-act=leave]'));
      expect(q('[data-testid=tansan-game]')).toBeNull();
      await press(q('[data-act=tryfirst]'));
      let now = 1000;
      await act(async () => {
         for (let i = 0; i < 400 && !q('[data-tried]'); i++) {
            const f = frame;
            frame = null;
            f?.((now += 90));
         }
      });
      expect(q('[data-tried=munch]')).not.toBeNull();
      expect(text()).toContain('That was practice. Nothing was spent.');
      expect(api.calls.slice(calls)).toEqual([]);
      expect(JSON.stringify({ ...window.localStorage })).toBe(kept);
      expect([api.state.toSpend, api.state.playsLeft, api.state.best]).toEqual([10, 3, {}]);
      await press(q('[data-act=trystart]'));
      expect(api.calls.slice(calls).map((c) => c.fn)).toEqual(['game_start']);
      raf.mockRestore();
   });
   it('the friends go at an easy, fixed pace, the same whatever the seed', () => {
      for (const g of ['munch', 'bite', 'tug'] as const) expect(practiceStart(g, 1).rivals.map((r) => r.target)).toEqual(practiceStart(g, 99).rivals.map((r) => r.target));
      expect(practiceStart('munch', 1).rivals.map((r) => r.target)).toEqual([20, 28, 36]);
   });
});

describe('no dead end', () => {
   it('no races left: said once, two free games', async () => {
      const { q, text } = await mount({ playsLeft: 0 });
      expect(q('[data-out] h2')?.textContent).toBe('No races left today. Morning Rush and Shark Chomp are free.');
      expect(q('[data-act=freerush]')?.getAttribute('href')).toBe('/play/rush');
      expect(q('[data-act=freechomp]')?.getAttribute('href')).toBe('/chomp');
      expect(q('[data-act=play]')).toBeNull();
      expect(text()).not.toContain('No more plays today');
   });
   it('too few Pandesal: how many more, the free games, and where she gets some', async () => {
      const { q } = await mount({ toSpend: 1 });
      expect(q('[data-need]')?.textContent).toBe('You need 2 more Pandesal to race. Spin, feed Moodeng or play Morning Rush to get some.');
      expect(q('[data-short] [data-act=freerush]')).not.toBeNull();
      expect(q('[data-short] [data-act=freechomp]')).not.toBeNull();
      expect(q('[data-short] [data-act=earn]')?.getAttribute('href')).toBe('/while-you-wait');
      expect(q('[data-act=play]')).toBeNull();
   });
   it('Morning Rush off for her: it is not promised', async () => {
      const a = await mount({ playsLeft: 0 }, false);
      expect(a.q('[data-out] h2')?.textContent).toBe("That's your 3 plays for today.");
      expect(a.q('[data-act=freerush]')).toBeNull();
      expect(a.q('[data-act=freechomp]')).not.toBeNull();
      act(() => root?.unmount());
      const b = await mount({ toSpend: 1 }, false);
      expect(b.q('[data-need]')?.textContent).toBe('You need 3 Pandesal to race. You have 1.');
   });
});
