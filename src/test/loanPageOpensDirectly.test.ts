import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A loan's own page, opened by its address or refreshed: the loans are not read yet on the first draw. It used to
// give up right there and jump to the list.

const read = vi.hoisted(() => ({ finish: () => {} }));
vi.mock('wagmi', () => ({ useAccount: () => ({ isConnected: false }) }));
vi.mock('@/hooks/useWallet', () => ({ default: () => ({ payUsdc: async () => null }), useWallet: () => ({ payUsdc: async () => null }) }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({
   default: () => ({ showToast: () => {} }),
   useToast: () => ({ showToast: () => {} })
}));
vi.mock('@/store/slices/loanSlice', async (original) => ({
   ...(await original<object>()),
   getUserLoans: () => (dispatch: (action: unknown) => void) => ({
      unwrap: () =>
         new Promise<void>((done) => {
            read.finish = () => {
               dispatch({ type: 'loans-read' });
               done();
            };
         })
   })
}));

const { default: TransactionDetail } = await import('@/views/transactions/TransactionDetail');

const loan = {
   id: 'loan-1',
   borrowerUser: 'user-1',
   lenderUser: 'lender-1',
   loanStatus: 'Lent',
   repaymentStatus: 'Paid',
   loanAmount: 25,
   repaidAmount: 27.5,
   totalRepaymentAmount: 27.5,
   reason: 'School supplies',
   dueDate: '2099-01-01T00:00:00Z',
   createdAt: '2026-12-01T00:00:00Z',
   updatedAt: '2026-12-01T00:00:00Z',
   fundedAt: '2026-12-01T00:00:00Z',
   repaidAt: '2026-12-10T00:00:00Z',
   coin: 'USDC',
   hash: []
};

let root: ReturnType<typeof createRoot>;
const box = document.createElement('div');
const open = (address: string) => {
   const store = configureStore({
      middleware: (getDefault) => getDefault({ serializableCheck: false }),
      reducer: {
         auth: (state = { user: { id: 'user-1' }, userProfiles: { 'lender-1': { id: 'lender-1', username: 'kindlender' } } }) => state,
         loans: (
            state: { loans: { gloans: unknown[] }; isLoading: boolean } = { loans: { gloans: [] }, isLoading: false },
            action: { type: string }
         ) => (action.type === 'loans-read' ? { ...state, loans: { gloans: [loan] } } : state)
      }
   });
   return act(async () => {
      root = createRoot(box);
      root.render(
         createElement(
            Provider,
            { store } as never,
            createElement(
               MemoryRouter,
               { initialEntries: [address] },
               createElement(
                  Routes,
                  null,
                  createElement(Route, { path: '/history', element: 'THE LIST' }),
                  createElement(Route, { path: '/history/:loanId', element: createElement(TransactionDetail) })
               )
            )
         )
      );
   });
};
afterEach(() => act(async () => root.unmount()));

it('waits for the loans, then shows the loan', async () => {
   await open('/history/loan-1');
   expect(box.textContent).not.toContain('THE LIST');
   await act(async () => read.finish());
   expect(box.textContent).toContain('School supplies');
   expect(box.textContent).toContain('Lent by kindlender');
   // Paid in full: "$0.00" left is not a warning.
   const left = [...box.querySelectorAll('span')].find((x) => x.textContent === '$0.00');
   expect(left?.className).not.toContain('red');
});

it('a loan that is not theirs goes to the list, once the loans are read', async () => {
   await open('/history/someone-elses');
   expect(box.textContent).not.toContain('THE LIST');
   await act(async () => read.finish());
   expect(box.textContent).toContain('THE LIST');
});

it('shows the due day everyone else sees, also for a lender in America', async () => {
   vi.stubEnv('TZ', 'America/New_York');
   await open('/history/loan-1');
   await act(async () => read.finish());
   expect(box.textContent).toContain('Jan 01, 2099');
   vi.unstubAllEnvs();
});
