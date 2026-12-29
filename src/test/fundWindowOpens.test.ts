import { act, createElement, useState } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The Fund window is its own file: the team's "Send Your Help" must still open it, and nobody else may download it.
const seen = vi.hoisted(() => ({ admin: false, loads: 0, draws: 0 }));
vi.mock('@/components/funding/FundingMethodModal', () => {
   seen.loads += 1;
   return {
      default: ({ target, onClose }: { target: { loanId: string; principal: number }; onClose: () => void }) =>
         createElement('button', { onClick: onClose, 'data-testid': 'fund-window' }, `${target.loanId} ${target.principal}`)
   };
});
const checks = vi.hoisted(() => ({ startFundChecks: vi.fn() }));
vi.mock('@/components/funding/fundChecks', () => checks);
// Asked once each time a card draws, so it counts the draws too.
vi.mock('@/hooks/useIsFundingAdmin', () => ({
   useIsFundingAdmin: () => {
      seen.draws += 1;
      return seen.admin;
   }
}));
vi.mock('@/hooks/useWallet', () => ({
   default: () => ({ payUsdc: vi.fn() }),
   toSettlementMethod: () => 'wallet',
   useActivePaymentMethod: () => 'wallet'
}));
vi.mock('@/config/wagmiConfig', () => ({ config: {} }));
vi.mock('wagmi', () => ({
   useAccount: () => ({ address: undefined, isConnected: false }),
   useSwitchChain: () => ({ switchChainAsync: vi.fn() })
}));
vi.mock('wagmi/actions', () => ({ getAccount: () => ({}) }));
vi.mock('@rainbow-me/rainbowkit', () => ({ useConnectModal: () => ({ openConnectModal: vi.fn() }) }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/views/dashboard/components/VideoCallStep', () => ({ default: () => null }));

const { default: UserCard } = await import('@/views/dashboard/components/UserCard');

const loan = {
   id: 'loan-1',
   borrowerUser: 'u1',
   borrowerWallet: '0x2222222222222222222222222222222222222222',
   loanAmount: 20,
   totalRepaymentAmount: 22,
   dueDate: '2030-02-01T00:00:00Z',
   createdAt: new Date().toISOString(),
   loanStatus: 'Requested',
   repaymentStatus: 'Unpaid',
   reason: 'School books'
};

let box: HTMLElement;
let root: Root;
beforeEach(() => {
   window.sessionStorage.clear();
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
});

const show = async () => {
   const store = configureStore({
      reducer: { auth: () => ({ user: { id: 'me' }, userProfiles: {} }), loans: () => ({ loans: [] }) },
      middleware: (get) => get({ serializableCheck: false })
   });
   const card = createElement(UserCard, { ...loan, currentUserId: 'me', isBorrower: false, openByDefault: true } as never);
   await act(async () => root.render(createElement(Provider, { store, children: createElement(MemoryRouter, null, card) })));
};
const fundWindow = () => box.querySelector<HTMLButtonElement>('[data-testid=fund-window]');

// In this order: once the file is in, it stays in.
it('a normal lender never downloads the Fund window', async () => {
   seen.admin = false;
   await show();
   await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
   expect(box.textContent).toContain('Send Your Help');
   expect(seen.loads).toBe(0);
   expect(checks.startFundChecks).not.toHaveBeenCalled();
});

it('the team gets it early, one tap opens it on this loan, and it closes', async () => {
   seen.admin = true;
   await show();
   await vi.waitFor(() => expect(seen.loads).toBe(1));
   // The window's checks run while they read the details, before the tap.
   await vi.waitFor(() => expect(checks.startFundChecks).toHaveBeenCalledWith('loan-1'));
   expect(fundWindow()).toBeNull();
   const help = [...box.querySelectorAll('button')].find((b) => b.textContent?.includes('Send Your Help'));
   await act(async () => help?.click());
   await vi.waitFor(() => expect(fundWindow()?.textContent).toBe('loan-1 20'));
   await act(async () => fundWindow()?.click());
   expect(fundWindow()).toBeNull();
});

it('comes back by itself after connecting a wallet redrew the board', async () => {
   seen.admin = true;
   window.sessionStorage.setItem('moodeng:fund-modal-resume', JSON.stringify({ loanId: 'loan-1', method: 'vault', at: Date.now() }));
   await show();
   await vi.waitFor(() => expect(fundWindow()).not.toBeNull());
});

it('a letter typed over the board does not draw the cards again; a changed request does', async () => {
   seen.admin = false;
   let type: (letters: string) => void = () => undefined;
   let change: (request: typeof loan) => void = () => undefined;
   const store = configureStore({
      reducer: { auth: () => ({ user: { id: 'me' }, userProfiles: {} }), loans: () => ({ loans: [] }) },
      middleware: (get) => get({ serializableCheck: false })
   });
   const Board = () => {
      const [letters, setLetters] = useState('');
      const [request, setRequest] = useState(loan);
      type = setLetters;
      change = setRequest;
      return createElement(
         'div',
         { title: letters },
         createElement(UserCard, { ...request, currentUserId: 'me', isBorrower: false } as never)
      );
   };
   await act(async () =>
      root.render(createElement(Provider, { store, children: createElement(MemoryRouter, null, createElement(Board)) }))
   );
   const before = seen.draws;
   for (const letters of ['F', 'Fo', 'For']) await act(async () => type(letters));
   expect(box.querySelector('[title=For]')).not.toBeNull();
   expect(seen.draws).toBe(before);
   await act(async () => change({ ...loan, reason: 'Rice for the week' }));
   expect(box.textContent).toContain('Rice for the week');
});
