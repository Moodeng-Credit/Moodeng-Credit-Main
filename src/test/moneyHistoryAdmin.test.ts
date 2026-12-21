// Admin user page "Money in and out" (app/admin/user/MoneyHistoryRow): closed until opened (no RPC, no chain read),
// then asks money_history_context FOR that user and lists the same labelled rows. Made-up addresses only.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearMoneyHistoryCache } from '@/hooks/useMoneyHistory';

import { MoneyHistoryRow } from '@/app/admin/user/MoneyHistoryRow';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = '0x000000000000000000000000000000000000b001';
const LENDER = '0x000000000000000000000000000000000000c001';
const supa = vi.hoisted(() => ({ calls: [] as { fn: string; args: unknown }[], answer: null as unknown }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args: unknown) => {
         supa.calls.push({ fn, args });
         return { data: supa.answer, error: null };
      }
   }),
   isSupabaseBrowserConfigured: () => false
}));
vi.mock('react-redux', () => ({ useSelector: (fn: (s: unknown) => unknown) => fn({ auth: { user: { id: 'admin-1' } } }) }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const realFetch = globalThis.fetch;
let chainCalls = 0;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
   clearMoneyHistoryCache();
   supa.calls.length = 0;
   chainCalls = 0;
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      chainCalls += 1;
      const p = JSON.parse(String(init?.body)).params[0];
      const transfers = p.toAddress
         ? [
              {
                 uniqueId: '0xf:log:1',
                 hash: '0xfund',
                 from: LENDER,
                 to: ME,
                 value: 40,
                 metadata: { blockTimestamp: new Date(Date.now() - 3_600_000).toISOString() }
              }
           ]
         : [];
      return new Response(JSON.stringify({ result: { transfers } }), { status: 200 });
   }) as typeof fetch;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   globalThis.fetch = realFetch;
});

const settle = async () => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
   });
};

describe('admin Money in and out', () => {
   it('closed: no RPC and no chain read; open: asks for that user and lists labelled rows', async () => {
      supa.answer = { on: true, address: ME, known: [{ k: 'lender', a: LENDER }] };
      await act(async () => root.render(h(QueryClientProvider, { client: new QueryClient() }, h(MoneyHistoryRow, { userId: 'user-7' }))));
      await settle();
      expect(supa.calls).toHaveLength(0);
      expect(chainCalls).toBe(0);
      await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
      await settle();
      expect(supa.calls).toEqual([{ fn: 'money_history_context', args: { p_user: 'user-7' } }]);
      const rows = container.querySelectorAll('[data-testid="admin-money-row"]');
      expect(rows).toHaveLength(1);
      expect(rows[0].textContent).toContain('Loan from a lender');
      expect(rows[0].textContent).toContain('+$40.00');
   });

   it('server says no (not an admin): nothing listed, no chain read', async () => {
      supa.answer = { on: false };
      await act(async () => root.render(h(QueryClientProvider, { client: new QueryClient() }, h(MoneyHistoryRow, { userId: 'user-7' }))));
      await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
      await settle();
      expect(container.textContent).toContain('Not available');
      expect(chainCalls).toBe(0);
   });
});
