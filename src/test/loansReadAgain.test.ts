import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A phone with no signal: the loans can't be read, so the home screen says there is no loan to pay.
// When the signal is back it must read them again by itself.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ signal: false, count: 0 }));
vi.mock('@/hooks/usePace', () => ({ usePace: () => ({ pace: null, known: true }) }));
vi.mock('@/lib/ladderGate', () => ({ useLadderLive: () => false }));
vi.mock('@/store/slices/authSlice', () => ({ fetchUser: () => () => ({ unwrap: async () => null }) }));
vi.mock('@/store/slices/loanSlice', () => ({
   getUserLoans:
      ({ userId }: { userId: string }) =>
      (dispatch: (action: unknown) => void) => ({
         unwrap: async () => {
            read.count += 1;
            if (!read.signal) throw new Error('Failed to fetch');
            dispatch({ type: 'loans-read', userId });
         }
      })
}));

const { useDashboardData } = await import('@/views/profile/components/tabs/useDashboardData');

const user = { id: 'user-1', cs: 15 };
const loan = { id: 'loan-1', borrowerUser: 'user-1', loanStatus: 'Lent', repaymentStatus: 'Unpaid', loanAmount: 15, dueDate: '2099-01-01' };
const newStore = () =>
   configureStore({
      reducer: {
         auth: (state = { user }) => state,
         loans: (
            state: Record<string, unknown> = { loans: { gloans: [], floans: [] }, userLoansFetchedFor: null, userLoansFetchedAt: null },
            action: { type: string; userId?: string }
         ) =>
            action.type === 'loans-read'
               ? { loans: { gloans: [loan], floans: [] }, userLoansFetchedFor: action.userId, userLoansFetchedAt: Date.now() }
               : state
      }
   });

let seen = { isReady: false, active: 0 };
function Probe() {
   const { isReady, stats } = useDashboardData('borrower');
   seen = { isReady, active: stats.active.count };
   return null;
}

let root: ReturnType<typeof createRoot>;
const open = () =>
   act(async () => {
      root = createRoot(document.createElement('div'));
      root.render(createElement(Provider, { store: newStore() } as never, createElement(Probe)));
   });
const signalBack = () => act(async () => void window.dispatchEvent(new Event('online')));

beforeEach(() => {
   read.signal = false;
   read.count = 0;
});
afterEach(() => act(async () => root.unmount()));

describe('loans that could not be read', () => {
   it('are read again when the signal is back', async () => {
      await open();
      expect(seen).toEqual({ isReady: true, active: 0 });
      read.signal = true;
      await signalBack();
      expect(seen).toEqual({ isReady: true, active: 1 });
      expect(read.count).toBe(2);
   });

   it('are read again when they come back to the page, and every time until it works', async () => {
      await open();
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(read.count).toBe(2);
      expect(seen.active).toBe(0);
      read.signal = true;
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(seen.active).toBe(1);
   });

   it('nothing is read twice when the first read worked', async () => {
      read.signal = true;
      await open();
      await signalBack();
      expect(seen.active).toBe(1);
      expect(read.count).toBe(1);
   });

   it('coming back to the page reads loans that are 30 seconds old, once, and leaves newer ones', async () => {
      const back = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      const clock = vi.spyOn(Date, 'now');
      try {
         const opened = 1_800_000_000_000;
         clock.mockReturnValue(opened);
         read.signal = true;
         await open();
         clock.mockReturnValue(opened + 20_000);
         await back();
         expect(read.count).toBe(1);
         clock.mockReturnValue(opened + 31_000);
         await back();
         await back();
         expect(read.count).toBe(2);
         // Back from another window: the page was never hidden, so only focus tells.
         clock.mockReturnValue(opened + 62_000);
         await act(async () => void window.dispatchEvent(new Event('focus')));
         expect(read.count).toBe(3);
      } finally {
         clock.mockRestore();
      }
   });
});
