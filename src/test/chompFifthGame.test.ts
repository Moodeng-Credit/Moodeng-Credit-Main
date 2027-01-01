import { act, createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { HouseRoom } from '@/app/chomp/page';
import { type LevelReward, parseChompPandesal, parseLevelReward } from '@/lib/chompRewards';
import '@/test/showRaiseAmounts';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import { HUB_STRINGS } from '@/views/pandesal/strings';
import { WaitHubView } from '@/views/pandesal/WaitHubPage';
import { TansanApiContext } from '@/views/tansan/context';
import { createMockApi, mockState } from '@/views/tansan/mock';
import { BANNED_WORDS, TANSAN_STRINGS } from '@/views/tansan/strings';
import TansanPage from '@/views/tansan/TansanPage';

// Shark Chomp as the fifth game (2026-12-01, migration 20261201150000_chomp_fifth_game). With the `games` switch
// OFF every surface it touches renders exactly what staging rendered before: the fixtures under
// src/test/fixtures/chomp-fifth/ were written on staging d0f3b5124 BEFORE any change (the only edit then:
// `export` on Chomp's HouseRoom so it can be rendered). Mock server and made-up numbers only.

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => {
      throw new Error('the real client must not be built in these tests');
   },
   isSupabaseBrowserConfigured: () => false
}));
const box = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: box.locale }) }));

const FIX = './fixtures/chomp-fifth';
const flush = async () => {
   for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};

beforeAll(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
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

/** The hub's "Play" card, hub on, `games` on or off. */
const hubPlay = async (games: boolean) => {
   const world = makeWorld('base');
   world.on.games = games;
   const api = createMockPandesalApi(world);
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => {
      root.render(
         createElement(
            QueryClientProvider,
            { client },
            createElement(
               PandesalApiProvider,
               { api },
               createElement(MemoryRouter, null, createElement(WaitHubView, { phpRate: 58.5, initialView: 'play' }))
            )
         )
      );
   });
   await flush();
   return host.innerHTML;
};

/** Moodeng's House after a level, with the typing finished (fake clock). */
const house = async (reward: LevelReward | null) => {
   vi.useFakeTimers();
   const el: ReactElement = createElement(HouseRoom, {
      wave: 3,
      coins: 5,
      pending: [],
      wheel: { due: false, spun: null, angle: 0 },
      callLabel: null,
      joinUrl: null,
      onBuy: () => undefined,
      onSpin: () => undefined,
      onExit: () => undefined,
      reward,
      luck: null
   });
   act(() => root.render(el));
   act(() => vi.advanceTimersByTime(20_000));
   return host.innerHTML;
};

// The server's answers with `games` off: exactly what chomp_level_reward answered before.
const OFF_ANSWERS = {
   nothing: { points: 0, bonus: false, banked: false },
   lost: { points: 0, bonus: false, banked: false, lucky: { won: false, luck: 2, notches: 2, notches_for: 5 } },
   claim: { points: 0, bonus: false, banked: false, lucky: { won: true, luck: 3, claim: true, amount: 1 } }
};

describe('games off: every surface is exactly staging', () => {
   for (const locale of ['en', 'fil']) {
      it(`hub Play card (${locale})`, async () => {
         box.locale = locale;
         await expect(await hubPlay(false)).toMatchFileSnapshot(`${FIX}/hub-play.games-off.${locale}.html`);
      });
   }
   for (const [name, answer] of Object.entries(OFF_ANSWERS)) {
      it(`house after a level: ${name}`, async () => {
         await expect(await house(parseLevelReward(answer))).toMatchFileSnapshot(`${FIX}/house.${name}.html`);
      });
   }
   it('parseLevelReward reads the games-off answers as before', () => {
      expect(parseLevelReward(OFF_ANSWERS.nothing)).toBeNull();
      expect(parseLevelReward(OFF_ANSWERS.lost)).toEqual({
         points: 0,
         bonus: false,
         banked: false,
         // The old bar to a sure +$1 (notches) is ignored since 2026-12-06.
         lucky: { won: false, luck: 2 }
      });
      expect(parseLevelReward(OFF_ANSWERS.claim)).toEqual({
         points: 0,
         bonus: false,
         banked: false,
         lucky: { won: true, luck: 3, claim: true, amount: 1 }
      });
   });
});

describe('games on: Shark Chomp is the fifth game', () => {
   it('hub Play card: Chomp as the fourth game (Bangka out), its own art and "Free to play" (en / fil)', async () => {
      for (const [locale, note] of [
         ['en', 'Free to play'],
         ['fil', 'Libreng laruin']
      ]) {
         box.locale = locale;
         await hubPlay(true);
         const games = [...host.querySelectorAll('.games .game')];
         // Bangka Race left on 2026-12-01: Munch, Big Bite, Tug of War, then Shark Chomp in Bangka's slot
         expect(games.slice(0, 4).map((g) => g.getAttribute('href'))).toEqual(['/play', '/play', '/play', '/chomp']);
         expect(host.textContent).not.toMatch(/Bangka/);
         const chomp = games[3];
         expect(chomp.hasAttribute('data-free')).toBe(true);
         expect(chomp.querySelector('img')?.getAttribute('src')).toBe('/chomp/chomp-open.webp');
         expect(chomp.querySelector('small')?.textContent).toBe(note);
         expect(host.querySelectorAll('[data-free]').length).toBe(1);
         act(() => root.render(createElement('div')));
      }
   });
   it('/play: Chomp as the fourth tile after the three race stalls (Bangka out), opening /chomp, "Free to play"; no second Chomp link', async () => {
      const api = createMockApi(mockState({ delayMs: 0 }));
      await act(async () => {
         root.render(
            createElement(
               TansanApiContext.Provider,
               { value: api },
               createElement(
                  MemoryRouter,
                  { initialEntries: ['/play'] },
                  createElement(Routes, null, createElement(Route, { path: '/play', element: createElement(TansanPage) }))
               )
            )
         );
      });
      await flush();
      // Bangka Race is out of the picker (2026-12-01): three races + Shark Chomp as the fourth tile
      expect(host.querySelectorAll('[data-stall]').length).toBe(3);
      expect(host.querySelector('[data-stall=bangka]')).toBeNull();
      const tiles = host.querySelectorAll('[data-chomp]');
      expect(tiles.length).toBe(1);
      const tile = tiles[0];
      expect(tile.parentElement).toBe(host.querySelector('[data-stall]')?.parentElement);
      expect(tile.previousElementSibling?.getAttribute('data-stall')).toBe('tug');
      expect(tile.getAttribute('href')).toBe('/chomp');
      expect(tile.querySelector('b')?.textContent).toBe('Shark Chomp');
      expect(tile.querySelector('.cost.free')?.textContent).toBe('Free to play');
      expect(tile.querySelector('img[src="/chomp/chomp-open.webp"]')).not.toBeNull(); // its own picture, in a stall like the others
   });
   it('house: "+1 🥖" and what is left today', async () => {
      const r = parseLevelReward({ points: 0, bonus: false, banked: false, pandesal: { earned: 1, left_today: 4, to_spend: 9 } });
      expect(r).toEqual({ points: 0, bonus: false, banked: false, pandesal: { earned: 1, leftToday: 4 } });
      const html = await house(r);
      expect(html).toContain('+1 🥖');
      expect(html).toContain('4 more 🥖 from Shark Chomp today');
   });
   it('house: nothing more today, nothing earned (no "+0")', async () => {
      const html = await house(
         parseLevelReward({ points: 0, bonus: false, banked: false, pandesal: { earned: 0, left_today: 0, to_spend: 9 } })
      );
      expect(html).not.toContain('+0');
      expect(html).not.toContain('data-chomp-pandesal="earned"');
      expect(html).toContain("That's all the 🥖 from Shark Chomp today. Play for fun!");
   });
   it('house: with the lucky try, both lines; Filipino', async () => {
      box.locale = 'fil';
      const html = await house(
         parseLevelReward({
            points: 0,
            bonus: false,
            banked: false,
            lucky: { won: false, luck: 1 },
            pandesal: { earned: 1, left_today: 2, to_spend: 3 }
         })
      );
      expect(html).toContain('🍀 Walang panalo ngayon. Subukan ulit bukas');
      expect(html).toContain('+1 🥖');
      expect(html).toContain('2 pang 🥖 mula sa Shark Chomp ngayong araw');
   });
   it('parseChompPandesal: only whole, non-negative numbers; otherwise nothing', () => {
      expect(parseChompPandesal({ earned: 1, left_today: 0 })).toEqual({ earned: 1, leftToday: 0 });
      expect(parseChompPandesal({ earned: 1.9, left_today: 3.2 })).toEqual({ earned: 1, leftToday: 3 });
      expect(parseChompPandesal(null)).toBeUndefined();
      expect(parseChompPandesal({ earned: -1, left_today: 2 })).toBeUndefined();
      expect(parseChompPandesal({ earned: '1', left_today: 2 })).toBeUndefined();
      expect(parseLevelReward({ points: 0, bonus: false, banked: false, pandesal: 'x' })).toBeNull();
   });
   it('the new words: both languages, no banned word', () => {
      for (const k of ['free', 'chompGot', 'chompLeft', 'chompLeft0'] as const) {
         expect(TANSAN_STRINGS[k].en && TANSAN_STRINGS[k].fil).toBeTruthy();
         expect(BANNED_WORDS.test(TANSAN_STRINGS[k].en) || BANNED_WORDS.test(TANSAN_STRINGS[k].fil)).toBe(false);
      }
      expect(HUB_STRINGS.gFree).toEqual({ en: 'Free to play', fil: 'Libreng laruin' });
   });
});
