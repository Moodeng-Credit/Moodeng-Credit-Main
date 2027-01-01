// The switch wallet_last: her wallet is made when she sends her loan request. Everyone here is made up; no wallet service is called.
import { act, createElement as h } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useWalletMadeAtSend } from '@/hooks/useWalletMadeAtSend';
import { createLoan } from '@/store/slices/loanSlice';
import WalletLastStep from '@/views/dashboard/components/WalletLastStep';

const made = vi.hoisted(() => ({ on: true, loading: false, indo: false, error: null as string | null, gate: null as string | null, connect: vi.fn(), db: {} as Record<string, unknown> }));
vi.mock('@/hooks/useWalletLast', () => ({ useWalletLast: () => ({ walletLast: made.on, isLoading: made.loading }) }));
vi.mock('@/views/indonesia/idFlow', () => ({ useIdTrackStatus: () => ({ isIndo: made.indo, isLoading: false }) }));
vi.mock('wagmi', () => ({ useDisconnect: () => ({ disconnectAsync: async () => undefined }) }));
vi.mock('@/views/onboarding/GrowingWalletHippo', () => ({ default: () => null }));
vi.mock('@/lib/web3/openfort/OpenfortContext', () => ({
   useOpenfort: () => ({ connect: made.connect, error: made.error, gateCode: made.gate, isConfigured: true })
}));
vi.mock('@/lib/supabase/client', async (real) => ({ ...(await real<object>()), getSupabaseBrowserClient: () => made.db }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const store = (user: object) => configureStore({ reducer: { auth: () => ({ user }) } });
const draw = (el: ReturnType<typeof h>, user: object = {}) =>
   act(async () => root.render(h(Provider, { store: store(user) } as never, h(MemoryRouter, null, el))));
const button = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t));

beforeEach(() => {
   Object.assign(made, { on: true, loading: false, indo: false, error: null, gate: null });
   made.connect.mockReset();
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

describe('whose wallet is made when she sends', () => {
   const Ask = () => h('i', null, JSON.stringify(useWalletMadeAtSend()));
   const ask = async (user: object) => {
      await draw(h(Ask), user);
      return JSON.parse(host.textContent ?? '{}') as { later: boolean; isLoading: boolean };
   };
   it('a borrower with no wallet, and nobody else', async () => {
      expect((await ask({ userRole: 'borrower' })).later).toBe(true);
      expect((await ask({ userRole: 'borrower', walletAddress: '0x1111111111111111111111111111111111111111' })).later).toBe(false);
      expect((await ask({ userRole: 'lender' })).later).toBe(false);
      made.indo = true;
      expect((await ask({ userRole: 'borrower' })).later).toBe(false);
   });
   it('off = as before, not read yet = not known', async () => {
      made.on = false;
      expect(await ask({ userRole: 'borrower' })).toEqual({ later: false, isLoading: false });
      made.loading = true;
      expect(await ask({ userRole: 'borrower' })).toEqual({ later: false, isLoading: true });
   });
});

describe('the last step', () => {
   const step = (onDone = vi.fn(), onClose = vi.fn()) => h(WalletLastStep, { onDone, onClose });
   it('makes the wallet by itself and goes on', async () => {
      made.connect.mockResolvedValue('0x2222222222222222222222222222222222222222');
      const onDone = vi.fn();
      await draw(step(onDone));
      expect(made.connect).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledWith('0x2222222222222222222222222222222222222222');
   });
   it('failed: one line, one button, and three quick taps ask once', async () => {
      made.error = "We couldn't reach the wallet service. Check your internet and try again.";
      made.connect.mockResolvedValueOnce(null).mockReturnValue(new Promise(() => undefined));
      await draw(step());
      expect(host.textContent).toContain('Your request is saved.');
      expect(host.textContent).toContain('Check your internet');
      const again = button('Try again');
      await act(async () => {
         again?.click();
         again?.click();
         again?.click();
      });
      expect(made.connect).toHaveBeenCalledTimes(2);
   });
   it('offers what helps: a person when refused for good, a sign-in when the session ended, a scan when one is asked', async () => {
      made.connect.mockResolvedValue(null);
      for (const [gate, error, words] of [
         ['FACE_DUPLICATE', 'x', 'Message us'],
         ['FACE_PENDING', 'x', 'Try again'],
         ['FACE_REQUIRED', 'x', 'Quick face check'],
         [null, 'Please sign in again, then try creating your wallet.', 'Sign in again']
      ] as const) {
         Object.assign(made, { gate, error });
         await draw(h('div', { key: words + gate }, step()));
         expect(button(words), words).toBeTruthy();
         expect(host.querySelectorAll('button')).toHaveLength(2);
      }
   });
   it('slow: says so after 10 seconds, gives a way out after 45', async () => {
      vi.useFakeTimers();
      made.connect.mockReturnValue(new Promise(() => undefined));
      await draw(step());
      expect(host.querySelectorAll('button')).toHaveLength(0);
      await act(async () => void vi.advanceTimersByTime(10_000));
      expect(host.textContent).toContain('Still working. Keep this page open.');
      await act(async () => void vi.advanceTimersByTime(35_000));
      expect(button('Try again')).toBeTruthy();
   });
});

describe('a request whose answer got lost', () => {
   const loan = { borrowerUserId: 'u1', borrowerWallet: '0x2', loanAmount: 15, totalRepaymentAmount: 16.5, reason: 'Groceries', dueDate: '2027-01-31' } as never;
   const sent: string[] = [];
   const server = (arrives: boolean, answers: boolean, finds: boolean) => {
      made.db = {
         rpc: () => Object.assign(Promise.resolve({ data: [{ can_create: true }], error: null }), { single: async () => ({ data: { can_create: true }, error: null }) }),
         from: () => ({
            insert: (row: { tracking_id: string }) => {
               sent.push(row.tracking_id);
               const data = arrives && answers ? { ...row, id: 'l1' } : null;
               return { select: () => ({ single: async () => ({ data, error: data ? null : { message: 'Failed to fetch' } }) }) };
            },
            select: () => ({ eq: (_: string, id: string) => ({ maybeSingle: async () => ({ data: finds ? { id: 'l1', tracking_id: id } : null }) }) })
         })
      };
   };
   const go = () => configureStore({ reducer: { x: () => 0 } }).dispatch(createLoan(loan) as never) as unknown as Promise<{ type: string; payload?: { id: string } }>;
   it('is found, and the next tap never makes a second one', async () => {
      server(true, false, false);
      expect((await go()).type).toBe('loans/create/rejected');
      server(true, false, true);
      const second = await go();
      expect(second.payload?.id).toBe('l1');
      expect(sent[1]).toBe(sent[0]);
      // Gone out: the next request is a new one.
      server(true, true, false);
      await go();
      expect(sent[2]).not.toBe(sent[0]);
   });
});
