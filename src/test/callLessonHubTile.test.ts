// "While you wait" (/while-you-wait) gets a "Before your call" tile only while the call_lesson switch is on for
// this person. Off (or the switch RPC failing) = no tile and the hub's markup is unchanged.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import WaitHubPage from '@/views/pandesal/WaitHubPage';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const state = { answer: { data: { on: false }, error: null } as { data: unknown; error: unknown } };
   const calls: string[] = [];
   return {
      state,
      calls,
      client: {
         rpc: (fn: string) => {
            calls.push(fn);
            return Promise.resolve(fn === 'call_lesson_context' ? state.answer : { data: null, error: { message: 'not here' } });
         }
      }
   };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/useUsdcRate', () => ({ useUsdcRate: () => ({ value: 58.5 }) }));
vi.mock('react-redux', async (orig) => ({
   ...((await orig()) as Record<string, unknown>),
   useSelector: (fn: (s: unknown) => unknown) => fn({ auth: { user: { id: '00000000-0000-4000-8000-0000000ab1e5' } } })
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   supa.calls.length = 0;
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});

const render = async () => {
   const api = createMockPandesalApi(makeWorld('base'), { delayMs: 0 });
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => {
      root.render(h(QueryClientProvider, { client }, h(PandesalApiProvider, { api }, h(MemoryRouter, null, h(WaitHubPage)))));
   });
   for (let i = 0; i < 8; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const tile = () => host.querySelector('[data-tile="call-lesson"]');
const withoutTile = () => host.innerHTML;

describe('"While you wait": the Before your call tile', () => {
   it('off: no tile, and the same hub as when the switch RPC fails or is missing', async () => {
      supa.state.answer = { data: { on: false }, error: null };
      await render();
      expect(tile()).toBeNull();
      expect(supa.calls).toContain('call_lesson_context');
      const off = withoutTile();
      for (const answer of [
         { data: null, error: { message: 'boom' } },
         { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
      ]) {
         await act(async () => root.unmount());
         root = createRoot(host);
         supa.state.answer = answer;
         await render();
         expect(tile()).toBeNull();
         expect(withoutTile()).toBe(off);
      }
   });

   it('on: the tile, with its line before and after the lesson is done', async () => {
      supa.state.answer = { data: { on: true, done: false, skipped: true, shown: true }, error: null };
      await render();
      expect(tile()?.textContent).toContain('Before your call');
      expect(tile()?.textContent).toContain('3 things to know. Play them in 2 minutes.');
      await act(async () => root.unmount());
      root = createRoot(host);
      supa.state.answer = { data: { on: true, done: true, skipped: false, shown: true }, error: null };
      await render();
      expect(tile()?.textContent).toContain('Done. Play it again anytime.');
   });
});
