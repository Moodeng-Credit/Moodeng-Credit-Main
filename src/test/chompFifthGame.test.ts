import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HouseRoom } from '@/app/chomp/page';
import { type LevelReward, parseLevelReward } from '@/lib/chompRewards';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import { WaitHubView } from '@/views/pandesal/WaitHubPage';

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
            createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(WaitHubView, { phpRate: 58.5, initialView: 'play' })))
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
      expect(parseLevelReward(OFF_ANSWERS.lost)).toEqual({ points: 0, bonus: false, banked: false, lucky: { won: false, luck: 2, notches: 2, notchesFor: 5 } });
      expect(parseLevelReward(OFF_ANSWERS.claim)).toEqual({ points: 0, bonus: false, banked: false, lucky: { won: true, luck: 3, claim: true, amount: 1 } });
   });
});
