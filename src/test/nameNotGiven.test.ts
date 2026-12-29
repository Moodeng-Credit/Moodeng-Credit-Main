import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The server names a borrower only to whoever needs it (20261228060000_profiles_need_to_know.sql). A screen that gets
// no name says so in words, never shows the account id, and links to no empty profile page.
vi.mock('@/hooks/useIsFundingAdmin', () => ({ useIsFundingAdmin: () => false }));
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
const { default: ProfileCard } = await import('@/views/profile/components/Card');

const ID = '3f9a2c1b-0000-4000-8000-000000000001';
const loan = {
   id: 'loan-1',
   borrowerUser: ID,
   lenderUser: 'me',
   loanAmount: 20,
   totalRepaymentAmount: 22,
   repaidAmount: 0,
   dueDate: '2030-02-01T00:00:00Z',
   createdAt: new Date().toISOString(),
   loanStatus: 'Requested',
   repaymentStatus: 'Unpaid',
   reason: 'School books'
};

let box: HTMLElement;
let root: Root;
beforeEach(() => {
   vi.useFakeTimers();
   window.sessionStorage.clear();
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
   vi.useRealTimers();
});

const show = async (card: ReturnType<typeof createElement>, named: boolean) => {
   const userProfiles = named ? { [ID]: { id: ID, username: 'anareyes', displayName: 'Ana Reyes' } } : {};
   const store = configureStore({
      reducer: { auth: () => ({ user: { id: 'me' }, userProfiles }), loans: () => ({ loans: [] }) },
      middleware: (get) => get({ serializableCheck: false })
   });
   await act(async () => root.render(createElement(Provider, { store, children: createElement(MemoryRouter, null, card) })));
   // Past both tries at the name (0.3 s, then 3 s).
   for (let i = 0; i < 3; i += 1) await act(async () => vi.advanceTimersByTime(3100));
};
const profileLinks = () => [...box.querySelectorAll('a')].map((a) => a.getAttribute('href')).filter((href) => href?.startsWith('/user/'));

describe('a request card on the board', () => {
   for (const isBorrower of [true, false]) {
      const viewer = isBorrower ? 'a borrower' : 'a lender';
      const card = () =>
         createElement(UserCard, {
            ...loan,
            lenderUser: null,
            currentUserId: 'me',
            isBorrower,
            isAuthenticated: true,
            openByDefault: true
         } as never);
      it(`${viewer}, name given: the name and a link to the profile`, async () => {
         await show(card(), true);
         expect(box.textContent).toContain('Ana Reyes');
         expect(profileLinks()).toContain('/user/anareyes');
      });
      it(`${viewer}, no name: "a Moodeng borrower", no id, no link`, async () => {
         await show(card(), false);
         expect(box.textContent).toContain('a Moodeng borrower');
         expect(box.innerHTML).not.toContain(ID);
         expect(profileLinks()).toEqual([]);
      });
   }
});

describe('a funded loan on the profile page', () => {
   const card = () => createElement(ProfileCard, { loan: { ...loan, loanStatus: 'Lent' }, type: true } as never);
   it('name given: linked', async () => {
      await show(card(), true);
      expect(profileLinks()).toEqual(['/user/anareyes', '/user/anareyes']);
   });
   it('no name: "Unknown", no id, no link', async () => {
      await show(card(), false);
      expect(box.textContent).toContain('Unknown');
      expect(box.innerHTML).not.toContain(ID);
      expect(profileLinks()).toEqual([]);
   });
});
