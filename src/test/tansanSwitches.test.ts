import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => {
      throw new Error('the real client must not be built in these tests');
   },
   isSupabaseBrowserConfigured: () => false
}));

import CapHandoff from '@/views/tansan/CapHandoff';
import { TansanApiContext } from '@/views/tansan/context';
import { createMockApi, type MockState, mockState } from '@/views/tansan/mock';
import TansanPage from '@/views/tansan/TansanPage';

beforeAll(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let el: HTMLDivElement | null = null;
afterEach(() => {
   act(() => root?.unmount());
   el?.remove();
   root = null;
});

function Where() {
   return h('div', { 'data-where': useLocation().pathname });
}

async function mount(over: Partial<MockState>, path: string, node: ReturnType<typeof h>) {
   const api = createMockApi(mockState({ delayMs: 0, ...over }));
   el = document.createElement('div');
   document.body.appendChild(el);
   root = createRoot(el);
   await act(async () => {
      root!.render(
         h(
            TansanApiContext.Provider,
            { value: api },
            h(MemoryRouter, { initialEntries: [path] }, h(Routes, null, h(Route, { path, element: node }), h(Route, { path: '*', element: h(Where) })))
         )
      );
   });
   for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
   return { api, el: el! };
}

const cap = [{ id: 'cap-1', design: 6 }];

describe('every tansan surface is hidden unless its switch is on', () => {
   it('/play with spend off goes back to the dashboard, asking nothing else', async () => {
      const { el: e, api } = await mount({ spendOn: false, unpeeled: cap }, '/play', h(TansanPage));
      expect(e.querySelector('[data-where]')?.getAttribute('data-where')).toBe('/dashboard');
      expect(api.calls.some((c) => c.fn === 'game_start' || c.fn === 'peel_cap')).toBe(false);
   });
   it('/play with caps and games both off goes back to the dashboard', async () => {
      const { el: e } = await mount({ capsOn: false, gamesOn: false, unpeeled: cap }, '/play', h(TansanPage));
      expect(e.querySelector('[data-where]')?.getAttribute('data-where')).toBe('/dashboard');
   });
   it('games on, caps off: the fiesta shows, no cap chip', async () => {
      const { el: e } = await mount({ capsOn: false, unpeeled: cap }, '/play', h(TansanPage));
      expect(e.querySelector('[data-plays]')).not.toBeNull();
      expect(e.querySelector('[data-act=tocap]')).toBeNull();
      // four games: three race stalls (Bangka Race out since 2026-12-01) + the Shark Chomp tile
      expect(e.querySelectorAll('[data-stall]').length).toBe(3);
      expect(e.querySelectorAll('[data-chomp]').length).toBe(1);
   });
   it('caps on, games off: /play/cap shows the cap; no stall, no race', async () => {
      const { el: e } = await mount({ gamesOn: false, unpeeled: cap }, '/play/cap', h(TansanPage, { startAt: 'cap' }));
      expect(e.querySelector('[data-act=peel]')).not.toBeNull();
      expect(e.querySelector('[data-stall]')).toBeNull();
   });
   it('a failing my_pandesal reads as off (no error screen)', async () => {
      const { el: e } = await mount({ fail: { my_pandesal: 'error' }, unpeeled: cap }, '/play', h(TansanPage));
      expect(e.querySelector('[data-where]')?.getAttribute('data-where')).toBe('/dashboard');
   });
   it('hand-off: shows only with caps on AND a cap waiting; one tile even when two are mounted', async () => {
      const both = h('div', null, h(CapHandoff, { where: 'spin', lost: true }), h(CapHandoff, { where: 'repay' }));
      let r = await mount({ unpeeled: cap }, '/x', both);
      expect(r.el.querySelectorAll('[data-testid=cap-handoff]').length).toBe(1);
      expect(r.el.textContent).toContain('…but you got a cap!');
      act(() => root?.unmount());
      r = await mount({ unpeeled: [] }, '/x', both);
      expect(r.el.querySelector('[data-testid=cap-handoff]')).toBeNull();
      act(() => root?.unmount());
      r = await mount({ capsOn: false, unpeeled: cap }, '/x', both);
      expect(r.el.querySelector('[data-testid=cap-handoff]')).toBeNull();
      act(() => root?.unmount());
      r = await mount({ fail: { my_caps: 'error' }, unpeeled: cap }, '/x', both);
      expect(r.el.querySelector('[data-testid=cap-handoff]')).toBeNull();
   });
});
