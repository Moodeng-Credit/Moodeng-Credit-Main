// "Money in and out" (money_history switch). With the switch off — or the switch RPC failing / missing —
// the History page renders EXACTLY what origin/staging rendered. The fixtures in
// src/test/fixtures/money-history-off/ were captured from the untouched page (MONEY_HISTORY_CAPTURE=1, before
// any edit) and must never be re-captured.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import TransactionHistory from '@/views/transactions/TransactionHistory';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIR = 'src/test/fixtures/money-history-off';
const CAPTURE = process.env.MONEY_HISTORY_CAPTURE === '1';

const supa = vi.hoisted(() => {
   const state = { mode: 'off' as 'off' | 'error' | 'missing' | 'on' };
   const rpcCalls: string[] = [];
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string) => {
      rpcCalls.push(fn);
      if (fn === 'money_history_context') {
         if (state.mode === 'error') return Promise.resolve({ data: null, error: { message: 'boom' } });
         if (state.mode === 'missing')
            return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
         if (state.mode === 'on')
            return Promise.resolve({ data: { on: true, address: '0x000000000000000000000000000000000000b001', known: [] }, error: null });
         return Promise.resolve({ data: { on: false }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
   };
   const client = new Proxy({} as Record<string, unknown>, {
      get(_t, p) {
         if (p === 'rpc') return rpc;
         return chain;
      }
   });
   return { state, client, rpcCalls };
});

const redux = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
const net = vi.hoisted(() => ({ calls: 0 }));

vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('react-redux', () => ({
   useDispatch: () => () => ({ unwrap: () => Promise.resolve([]) }),
   useSelector: (fn: (s: unknown) => unknown) => fn(redux.state)
}));
vi.mock('react-router-dom', () => ({
   useNavigate: () => vi.fn(),
   useLocation: () => ({ pathname: '/history', search: '' }),
   Link: ({ children, to, className }: { children?: unknown; to: string; className?: string }) =>
      h('a', { href: to, className }, children as never)
}));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));

const BORROWER = '00000000-0000-4000-8000-00000000b001';
const LENDER = '00000000-0000-4000-8000-00000000c001';
const loan = (o: Record<string, unknown> = {}) => ({
   id: '00000000-0000-4000-8000-0000000010a1',
   trackingId: 'MDL-1001',
   borrowerUser: BORROWER,
   lenderUser: LENDER,
   borrowerWallet: '0x000000000000000000000000000000000000b001',
   lenderWallet: '0x000000000000000000000000000000000000c001',
   loanAmount: 40,
   repaidAmount: 44,
   totalRepaymentAmount: 44,
   reason: 'Rice and school things',
   loanStatus: 'Lent',
   repaymentStatus: 'Paid',
   dueDate: '2026-11-20T00:00:00Z',
   coin: 'USDC',
   hash: [],
   createdAt: '2026-10-15T02:00:00Z',
   updatedAt: '2026-11-10T02:00:00Z',
   fundedAt: '2026-10-16T02:00:00Z',
   ...o
});

const stateFor = (role: 'borrower' | 'lender', loans: unknown[]) => ({
   auth: {
      user: {
         id: role === 'borrower' ? BORROWER : LENDER,
         username: role === 'borrower' ? 'harness_ana' : 'harness_lee',
         displayName: role === 'borrower' ? 'Ana Test' : 'Lee Test',
         userRole: role,
         walletAddress: role === 'borrower' ? '0x000000000000000000000000000000000000b001' : '0x000000000000000000000000000000000000c001',
         walletProvider: 'openfort'
      },
      userProfiles: { [LENDER]: { username: 'harness_lee' }, [BORROWER]: { username: 'harness_ana' } }
   },
   loans: { loans: { gloans: loans }, isLoading: false }
});

let container: HTMLDivElement;
let root: Root;
const realFetch = globalThis.fetch;

beforeAll(() => {
   vi.useFakeTimers({ now: new Date('2026-12-01T05:00:00Z'), toFake: ['Date'] });
});
afterAll(() => {
   vi.useRealTimers();
});
beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   supa.state.mode = 'off';
   supa.rpcCalls.length = 0;
   net.calls = 0;
   // The page must not reach the chain while the switch is off.
   globalThis.fetch = (async () => {
      net.calls += 1;
      throw new Error('no network in this test');
   }) as typeof fetch;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   globalThis.fetch = realFetch;
});

const render = async () => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => root.render(h(QueryClientProvider, { client }, h(TransactionHistory))));
   await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
   });
};

const compare = (name: string) => {
   const html = container.innerHTML;
   const file = `${DIR}/${name}.html`;
   if (CAPTURE) {
      mkdirSync(DIR, { recursive: true });
      writeFileSync(file, html);
      return;
   }
   expect(existsSync(file)).toBe(true);
   expect(html).toBe(readFileSync(file, 'utf8'));
};

const CASES: Array<[string, () => Record<string, unknown>]> = [
   [
      'borrower-loans',
      () => stateFor('borrower', [loan(), loan({ id: '00000000-0000-4000-8000-0000000010b2', repaymentStatus: 'Unpaid', repaidAmount: 0 })])
   ],
   ['borrower-empty', () => stateFor('borrower', [])],
   ['lender-loans', () => stateFor('lender', [loan()])]
];

describe('money_history off: the History page is exactly origin/staging', () => {
   for (const mode of ['off', 'error', 'missing'] as const) {
      for (const [name, state] of CASES) {
         it(`${name} (switch ${mode})`, async () => {
            supa.state.mode = mode;
            redux.state = state();
            await render();
            compare(name);
            expect(net.calls).toBe(0);
            // The borrower page really asked (so the fixture is not passing by never asking); the lender page never does.
            expect(supa.rpcCalls.includes('money_history_context')).toBe(name.startsWith('borrower'));
         });
      }
   }

   it('switch on: the borrower page differs (Loans / Money in and out) and still reads no chain until tapped', async () => {
      supa.state.mode = 'on';
      redux.state = CASES[0][1]();
      await render();
      const fixture = readFileSync(`${DIR}/borrower-loans.html`, 'utf8');
      expect(container.innerHTML).not.toBe(fixture);
      expect(container.querySelector('[data-testid="history-sections"]')?.textContent).toBe('LoansMoney in and out');
      // The loan list is still there, unchanged, under the switcher.
      expect(container.innerHTML).toContain('Rice and school things');
      expect(net.calls).toBe(0);
   });

   it('switch on: the lender page is still exactly origin/staging', async () => {
      supa.state.mode = 'on';
      redux.state = CASES[2][1]();
      await render();
      compare('lender-loans');
      expect(supa.rpcCalls).not.toContain('money_history_context');
   });
});
