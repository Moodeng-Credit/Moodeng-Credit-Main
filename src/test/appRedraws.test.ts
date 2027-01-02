import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter, type NavigateFunction, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real App, its real routes, stores and overdue check, with the pages and the network stood in: what may redraw a
// page, and where a late or blocked borrower is sent. Everyone here is made up.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seen = vi.hoisted(() => ({ draws: {} as Record<string, number>, answers: [] as Array<(answer: unknown) => void> }));
const page = vi.hoisted(() => (name: string) => () => {
   seen.draws[name] = (seen.draws[name] ?? 0) + 1;
   return name;
});
vi.mock('@/views/dashboard-v2/DashboardV2', () => ({ default: page('home') }));
vi.mock('@/components/goodbye/GoodbyeScreen', () => ({ default: page('goodbye') }));
vi.mock('@/views/repay/RepayRoute', () => ({ default: page('repay') }));
// As the real one: it makes its own overdue check, and sends them on to Home when they owe nothing late.
vi.mock('@/app/account-restricted/page', async () => {
   const { createElement: draw } = await import('react');
   const { useSelector } = await import('react-redux');
   const { Navigate } = await import('react-router-dom');
   const { useDefaultedBorrowerSupport } = await import('@/hooks/useDefaultedBorrowerSupport');
   type State = { auth: { user: { id: string; accountStatus: string } }; loans: { userLoansFetchedAt: number | null } };
   const Restricted = () => {
      const user = useSelector((state: State) => state.auth.user);
      const check = useDefaultedBorrowerSupport(
         user.id,
         useSelector((state: State) => state.loans.userLoansFetchedAt)
      );
      const isFine = user.accountStatus === 'active' && !check.isLoading && !check.error && check.support.overdueAmount <= 0;
      return isFine ? draw(Navigate, { to: '/dashboard', replace: true }) : 'restricted';
   };
   return { default: Restricted };
});

vi.mock('@/lib/supabase/client', () => {
   const query = { select: () => query, eq: () => query, neq: () => new Promise((resolve) => seen.answers.push(resolve)) };
   const client = {
      from: () => query,
      rpc: async () => ({ data: null, error: null }),
      auth: {
         onAuthStateChange: () => undefined,
         mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null }) }
      }
   };
   return { isSupabaseBrowserConfigured: () => true, getSupabaseBrowserClient: () => client };
});
vi.mock('@/lib/myLoanFeeDiscounts', () => ({
   fetchMyLoanFeeDiscounts: async () => [],
   withMyFeeDiscounts: async (_client: unknown, rows: unknown[]) => rows
}));

const nothing = vi.hoisted(() => () => null);
vi.mock('@/components/AccountMergeGate', () => ({ AccountMergeGate: nothing }));
vi.mock('@/components/auth/PendingCodeBanner', () => ({ PendingCodeBanner: nothing }));
vi.mock('@/components/BottomNav', () => ({ default: nothing }));
vi.mock('@/components/DuplicateAccountGate', () => ({ DuplicateAccountGate: nothing }));
vi.mock('@/components/ExpiredLoanRequestNotifier', () => ({ ExpiredLoanRequestNotifier: nothing }));
vi.mock('@/components/Footer', () => ({ default: nothing }));
vi.mock('@/components/funding/LenderFundingPrompt', () => ({ LenderFundingPrompt: nothing }));
vi.mock('@/components/funding/LenderHomeScreenPushPrompt', () => ({ default: nothing }));
vi.mock('@/components/GuestAccountGate', () => ({ GuestAccountGate: nothing }));
vi.mock('@/components/Header/Header', () => ({ default: nothing }));
vi.mock('@/components/InAppBrowserNotice', () => ({ default: nothing }));
vi.mock('@/components/landing/LandingSessionCookie', () => ({ LandingSessionCookie: nothing }));
vi.mock('@/components/Loading', () => ({ default: nothing }));
vi.mock('@/components/marketing/MarketingPageShell', () => ({ default: nothing }));
vi.mock('@/components/NewUserPauseGate', () => ({ NewUserPauseGate: nothing, NewUserPauseScreen: nothing }));
vi.mock('@/components/onboarding/JourneyNudgeHost', () => ({ JourneyNudgeHost: nothing }));
vi.mock('@/components/OpenInBrowserPrompt', () => ({ default: nothing, OpenInBrowserScreen: { preload: async () => undefined } }));
vi.mock('@/components/SafariHelpSheet', () => ({ default: nothing }));
vi.mock('@/components/SocialContactRequiredNotifier', () => ({ SocialContactRequiredNotifier: nothing }));
vi.mock('@/components/verification/KycDeclinedNotifier', () => ({ KycDeclinedNotifier: nothing }));
vi.mock('@/components/verification/VerificationUnsuccessfulModal', () => ({ VerificationUnsuccessfulModal: nothing }));
vi.mock('@/components/verification/VerifiedCelebrationNotifier', () => ({ VerifiedCelebrationNotifier: nothing }));
// It comes with every page that uses a wallet (src/lib/walletPage.tsx).
vi.mock('@/components/WalletStack', () => ({ WalletStack: ({ children }: { children?: unknown }) => children ?? null, WalletSync: nothing }));
vi.mock('@/hooks/useCardSwitches', () => ({ useCardSwitchesLoader: nothing }));
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitchesLoader: nothing }));
vi.mock('@/hooks/usePendingInviteRedemption', () => ({ usePendingInviteRedemption: nothing }));
vi.mock('@/hooks/useMustConnect', () => ({ useMustConnect: () => false }));
vi.mock('@/hooks/usePostLoginReturn', () => ({ usePostLoginReturn: nothing }));
vi.mock('@/hooks/usePreloadNextPages', () => ({ usePreloadNextPages: nothing }));
vi.mock('@/hooks/usePushNotifications', () => ({ usePushNotifications: nothing }));
vi.mock('@/hooks/useRecordDeviceTimezone', () => ({ useRecordDeviceTimezone: nothing }));
vi.mock('@/lib/aboutYou', async (original) => ({ ...(await original<object>()), saveParkedAboutYou: async () => undefined }));
vi.mock('@/lib/householdPledge', async (original) => ({ ...(await original<object>()), saveParkedHouseholdPledge: async () => undefined }));
vi.mock('@/lib/attribution', async (original) => ({
   ...(await original<object>()),
   describeBrowser: () => ({}),
   recordSignupContext: nothing,
   recordSignupSource: nothing
}));
vi.mock('@/lib/metaPixel', async (original) => ({ ...(await original<object>()), trackNewAccount: nothing, trackMetaEvent: nothing }));
vi.mock('@/lib/preScreening', async (original) => ({
   ...(await original<object>()),
   claimPreScreening: nothing,
   joinPrescreenPath: async () => false,
   redeemParkedTeamCode: async () => undefined
}));

const { default: App } = await import('@/App');
const { default: authReducer, fetchUser } = await import('@/store/slices/authSlice');
const { default: loanReducer, confirmLoanPayment, getUserLoans } = await import('@/store/slices/loanSlice');

const ME = 'user-1';
const row = (over: object = {}) => ({
   id: 'loan-1',
   borrower_user_id: ME,
   loan_status: 'Lent',
   repayment_status: 'Unpaid',
   repaid_amount: 0,
   total_repayment_amount: 22,
   due_date: '2020-01-01T00:00:00Z',
   ...over
});
/** The same loan as the app keeps it. */
const kept = (from: ReturnType<typeof row>) =>
   ({
      id: from.id,
      borrowerUser: from.borrower_user_id,
      loanStatus: from.loan_status,
      repaymentStatus: from.repayment_status,
      repaidAmount: from.repaid_amount,
      totalRepaymentAmount: from.total_repayment_amount,
      dueDate: from.due_date
   }) as never;
const LATE = row();
const NOT_DUE = row({ due_date: '2099-01-01T00:00:00Z' });

let root: Root;
let box: HTMLElement;
let go: NavigateFunction;
let path = '';
let store: ReturnType<typeof newStore>;
const newStore = (user: object) => {
   const auth = { ...authReducer(undefined, { type: 'start' }), user, username: 'tester', isAuthChecked: true };
   return configureStore({
      reducer: { auth: (state = auth as never, action) => authReducer(state as never, action), loans: loanReducer },
      middleware: (get) => get({ serializableCheck: false })
   });
};
const Where = () => {
   go = useNavigate();
   path = useLocation().pathname;
   return null;
};
const me = (over: object = {}) => ({
   id: ME,
   username: 'tester',
   userRole: 'borrower',
   accountStatus: 'active',
   createdAt: '2020-01-01T00:00:00Z',
   ...over
});
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
const open = async (at: string, user: object = me()) => {
   store = newStore(user);
   await act(async () =>
      root.render(
         createElement(Provider, {
            store,
            children: createElement(
               QueryClientProvider,
               { client: new QueryClient() },
               createElement(MemoryRouter, { initialEntries: [at] }, createElement(Where), createElement(App))
            )
         })
      )
   );
   await settle();
};
const shows = (text: string) =>
   vi.waitFor(async () => {
      await settle();
      expect(box.textContent).toBe(text);
   });
const nothingAsked = async () => {
   await settle();
   expect(seen.answers).toHaveLength(0);
};
/** Waits for the overdue check, answers every one that is on its way, and says how many there were. */
const answerCheck = async (rows: object[], error: object | null = null) => {
   await vi.waitFor(() => expect(seen.answers).not.toHaveLength(0));
   const waiting = seen.answers.splice(0);
   await act(async () => waiting.forEach((resolve) => resolve({ data: error ? null : rows, error })));
   await settle();
   return waiting.length;
};
const send = async (action: unknown) => {
   await act(async () => void store.dispatch(action as never));
   await settle();
};
const readLoans = (rows: Array<ReturnType<typeof row>>, whose = ME) => send(getUserLoans.fulfilled(rows.map(kept), 'r', { userId: whose }));
const visit = async (to: string) => {
   await act(async () => void go(to));
   await settle();
   return path;
};

beforeEach(() => {
   seen.draws = {};
   seen.answers = [];
   box = document.createElement('div');
   root = createRoot(box);
});
afterEach(async () => {
   act(() => root.unmount());
   // A check still on its way would answer the next test too.
   seen.answers.forEach((resolve) => resolve({ data: [], error: null }));
   await settle();
});

describe('what redraws a page', () => {
   it('a profile read that brings nothing new does not', async () => {
      await open('/dashboard');
      await answerCheck([]);
      await shows('home');
      // The first read of a visit always goes in; copies of it in the next minute do not (keepRecentEqual).
      await send(fetchUser.fulfilled({ ...store.getState().auth.user } as never, 'r', undefined));
      const before = seen.draws.home;
      await send(fetchUser.pending('r', undefined));
      // As the server sends it: the same words in a new object.
      await send(fetchUser.fulfilled({ ...store.getState().auth.user } as never, 'r', undefined));
      await send(fetchUser.rejected(new Error('offline'), 'r', undefined));
      expect(seen.draws.home).toBe(before);
   });

   it('a changed profile still does', async () => {
      await open('/dashboard');
      await answerCheck([]);
      await shows('home');
      const before = seen.draws.home;
      await send(fetchUser.fulfilled(me({ cs: 30 }) as never, 'r', undefined));
      expect(seen.draws.home).toBeGreaterThan(before);
   });
});

describe('late and blocked borrowers', () => {
   it('late: sent to the restricted page from everywhere but Repay', async () => {
      await open('/dashboard');
      expect(path).toBe('/dashboard');
      await answerCheck([LATE]);
      expect(path).toBe('/account-restricted');
      expect(await visit('/repay')).toBe('/repay');
      await shows('repay');
      expect(await visit('/dashboard')).toBe('/account-restricted');
   });

   it('late, waiting on Repay: the same loans again ask nothing; paid by itself asks at once and lifts it', async () => {
      await open('/repay');
      await answerCheck([LATE]);
      for (let polls = 0; polls < 5; polls++) await readLoans([LATE]);
      await nothingAsked();
      expect(await visit('/dashboard')).toBe('/account-restricted');
      // The page and the app ask there, in one read.
      expect(await answerCheck([LATE])).toBe(1);
      expect(path).toBe('/account-restricted');
      await visit('/repay');
      await nothingAsked();

      await readLoans([row({ repayment_status: 'Paid', repaid_amount: 22 })]);
      expect(await answerCheck([])).toBe(1);
      expect(await visit('/dashboard')).toBe('/dashboard');
   });

   it('late, paid with the button: asked right after the payment, and lifted', async () => {
      await open('/repay');
      await answerCheck([LATE]);
      await readLoans([LATE]);
      await nothingAsked();
      await send(confirmLoanPayment.fulfilled(kept(row({ repayment_status: 'Paid', repaid_amount: 22 })), 'r', {} as never, {} as never));
      expect(await answerCheck([])).toBe(1);
      expect(await visit('/dashboard')).toBe('/dashboard');
   });

   it('late, and the payment lands on the server without the app seeing it: the restricted page lets them go, once', async () => {
      await open('/repay');
      await answerCheck([LATE]);
      await readLoans([LATE]);
      await nothingAsked();
      expect(await visit('/dashboard')).toBe('/account-restricted');
      // Paid by now. The page and the app must hear it together: one sends to Home what the other sends back.
      expect(await answerCheck([])).toBe(1);
      expect(path).toBe('/dashboard');
      // The loans kept from before still say late: asked once more, and nobody is sent back meanwhile.
      await shows('home');
      expect(await answerCheck([])).toBe(1);
      expect(path).toBe('/dashboard');
      await nothingAsked();
   });

   it('blocked: held on the restricted page, where every loans read is still followed by a check', async () => {
      await open('/dashboard', me({ accountStatus: 'blocked' }));
      expect(path).toBe('/account-restricted');
      await answerCheck([NOT_DUE]);
      await readLoans([NOT_DUE]);
      expect(await answerCheck([NOT_DUE])).toBe(1);
      expect(await visit('/dashboard')).toBe('/account-restricted');
   });

   it('a check that failed is asked again with the next loans, and then holds them', async () => {
      await open('/dashboard');
      await answerCheck([], { message: 'offline' });
      expect(path).toBe('/dashboard');
      await readLoans([]);
      expect(await answerCheck([LATE])).toBe(1);
      expect(path).toBe('/account-restricted');
   });
});

describe('turned down for good', () => {
   const closed = (over: object = {}) => me({ loanAccessStatus: 'rejected', ...over });

   it('the goodbye wherever they go, and Repay still opens', async () => {
      await open('/dashboard', closed());
      await answerCheck([NOT_DUE]);
      await shows('goodbye');
      expect(await visit('/request-board')).toBe('/request-board');
      await shows('goodbye');
      await visit('/repay');
      await shows('repay');
      expect(seen.draws.home).toBeUndefined();
   });

   it('late on a loan: the restricted page first, as everybody', async () => {
      await open('/dashboard', closed());
      await answerCheck([LATE]);
      expect(path).toBe('/account-restricted');
   });

   it('approved after all: the app opens again by itself', async () => {
      await open('/dashboard', closed());
      await answerCheck([]);
      await shows('goodbye');
      await send(fetchUser.fulfilled(me({ loanAccessStatus: 'approved' }) as never, 'r', undefined));
      await shows('home');
   });
});
