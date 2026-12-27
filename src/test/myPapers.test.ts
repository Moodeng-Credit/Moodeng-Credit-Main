import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MyPapersPage from '@/app/papers/page';
import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';

// moodeng.app/papers: the button of the Home card when papers are missing. Made-up links only.
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

const TOKEN = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4';

describe('moodeng.app/papers', () => {
   let host: HTMLDivElement;
   let root: Root;
   const Where = () => createElement('i', null, useLocation().pathname);
   const open = () =>
      act(async () =>
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: ['/papers'] },
               createElement(
                  Routes,
                  null,
                  createElement(Route, { path: '/papers', element: createElement(MyPapersPage) }),
                  createElement(Route, { path: '*', element: createElement(Where) })
               )
            )
         )
      );
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
      rpc.mockReset();
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });

   it('opens the one link that asks for every missing paper', async () => {
      rpc.mockResolvedValue({ data: { token: TOKEN }, error: null });
      await open();
      expect(rpc).toHaveBeenCalledExactlyOnceWith('open_my_papers');
      expect(host.querySelector('i')?.textContent).toBe(`/proof/${TOKEN}`);
   });
   it('nothing is missing any more, or an answer that is not a link: their dashboard', async () => {
      for (const token of [null, '../admin', 'https://made-up.example']) {
         rpc.mockResolvedValue({ data: { token }, error: null });
         await act(async () => root.render(null));
         await open();
         expect(host.querySelector('i')?.textContent, String(token)).toBe('/dashboard');
      }
   });
   it('could not be read: it says so, and "Try again" asks again', async () => {
      rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
      await open();
      expect(host.textContent).toContain('This page did not open');
      rpc.mockResolvedValue({ data: { token: TOKEN }, error: null });
      await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Try again'))!.click());
      expect(host.querySelector('i')?.textContent).toBe(`/proof/${TOKEN}`);
   });
   it('its words are there in all four languages', async () => {
      const missing: string[] = [];
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const text of ['This page did not open', 'Check your connection and try again.', 'Try again'])
            if (!getTranslation(map, text)) missing.push(`${locale}: ${text}`);
      }
      expect(missing).toEqual([]);
   }, 60_000);
});
