import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useLimitGrowth } from '@/hooks/useLimitGrowth';

import type { LimitGrowth } from '@/lib/limitGrowth';

// The real read path (my_limit_growth + my_limit_claims): while a raise waits for its "Claim" tap, or we can't tell,
// the month's numbers that would give it away never reach a screen (George, 2026-12-17). Made-up numbers.

const server = { waiting: 0 as number | 'error' | 'pending' };
vi.mock('react-redux', () => ({
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: { id: 'user-1' } } }),
   useDispatch: () => () => undefined
}));
vi.mock('@/store/slices/authSlice', () => ({ fetchUser: () => ({ type: 'x' }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (name: string) => {
         if (name === 'my_limit_growth') {
            return { data: { on: true, tier: 2, budget: 3, used: 2, left: 1, limit: 17, usable_limit: 17, ceiling: 25 }, error: null };
         }
         if (server.waiting === 'pending') return new Promise(() => undefined);
         return server.waiting === 'error'
            ? { data: null, error: new Error('down') }
            : { data: { total: server.waiting, items: [] }, error: null };
      }
   })
}));

let root: Root | null = null;
let seen: (LimitGrowth | null)[] = [];
function Probe() {
   seen.push(useLimitGrowth({ enabled: true }));
   return null;
}
const read = async () => {
   root = createRoot(document.createElement('div'));
   const client = new QueryClient();
   act(() => root?.render(createElement(QueryClientProvider, { client }, createElement(Probe))));
   // The claims read starts once the growth answer is on screen: a few turns.
   for (let turn = 0; turn < 5; turn += 1) await act(async () => new Promise((done) => setTimeout(done, 10)));
   return seen[seen.length - 1];
};

describe('useLimitGrowth while a raise waits', () => {
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      seen = [];
   });
   afterEach(() => {
      act(() => root?.unmount());
      root = null;
   });
   it.each([2, 'pending', 'error'] as const)('waiting = %s: never the budget, what is used or the usable limit', async (waiting) => {
      server.waiting = waiting;
      expect(await read()).toMatchObject({ on: true, left: 1, budget: null, used: null, usableLimit: null });
      // Not for one frame either.
      for (const growth of seen) expect(growth?.used ?? null).toBeNull();
   });
   it('nothing waiting: the whole answer', async () => {
      server.waiting = 0;
      expect(await read()).toMatchObject({ budget: 3, used: 2, limit: 17, usableLimit: 17 });
   });
});
