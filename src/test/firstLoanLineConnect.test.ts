// The real sign-up page (/onboarding/connect) passes the SERVER's answer about a first loan to the Connect Messenger
// screen: yes = the line with the server's rate, no = none and no empty room, never after a missed call or when the
// call comes first. It waits a moment for the answer before the screen is first drawn. Everyone here is made up.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOAN_LINE_WAIT_MS } from '@/lib/firstLoanLine';
import ConnectBeforeKyc from '@/views/onboarding/ConnectBeforeKyc';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const at = vi.hoisted(() => ({
   user: {} as Record<string, unknown>,
   callFirst: false,
   deal: (() => Promise.resolve({ data: null, error: null })) as () => Promise<unknown>,
   calls: [] as string[],
   // Every answer the Connect Messenger screen was drawn with, in order.
   drawn: [] as string[]
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (fn: string) => {
         at.calls.push(fn);
         if (fn === 'first_loan_agreement_state') return at.deal();
         const data =
            fn === 'my_pre_kyc_gate'
               ? true
               : fn === 'my_call_comes_first'
                 ? at.callFirst
                 : fn === 'my_prescreen_path'
                   ? { on_path: false }
                   : null;
         return Promise.resolve({ data, error: null });
      }
   })
}));
vi.mock('react-redux', () => ({
   useDispatch: () => vi.fn(),
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: at.user } })
}));
vi.mock('react-router-dom', () => ({
   Navigate: ({ to }: { to: string }) => h('div', { 'data-testid': 'navigate', 'data-to': to }),
   useLocation: () => ({ pathname: '/onboarding/connect', search: '' }),
   useNavigate: () => vi.fn(),
   useSearchParams: () => [new URLSearchParams('')]
}));
vi.mock('@/hooks/useCallLesson', () => ({ useCallLesson: () => ({ state: null, isLoading: false }) }));
vi.mock('@/hooks/useVideoQuestions', () => ({ useVideoQuestions: () => ({ isLoading: false, due: false, markDone: () => undefined }) }));
vi.mock('@/lib/callLesson', () => ({ callLessonDue: () => false }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useOptionalLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/walletProvider', () => ({ hasWalletAddressOnAccount: () => true }));
vi.mock('@/lib/phoneAuth', () => ({ isTikTokAccountEmail: () => false }));
vi.mock('@/store/slices/authSlice', () => ({ fetchUser: vi.fn() }));
vi.mock('@/views/indonesia/idFlow', () => ({ useIdTrackStatus: () => ({ isLoading: false, isIndo: false }) }));
vi.mock('@/views/dashboard/components/connectKit', () => ({
   ApprovedNextSteps: () => null,
   CONNECT_HIPPOS: {},
   StepCelebration: () => null,
   StepTrail: () => null
}));
// The screen itself has its own test (firstLoanLine.test.ts): here it only says what it was given.
vi.mock('@/views/dashboard/components/ConnectStep', () => ({
   default: (p: { page: string; firstLoan?: { answer: { rate: number | null } | null | undefined } }) => {
      const given = p.firstLoan?.answer;
      const answer = !p.firstLoan
         ? 'not passed'
         : given === undefined
           ? 'on its way'
           : given === null
             ? 'no line'
             : `line, rate ${given.rate}`;
      at.drawn.push(answer);
      return h('div', { 'data-testid': 'connect', 'data-page': p.page, 'data-loan': answer });
   },
   LoanAccessPendingCard: () => h('div', { 'data-testid': 'pending' }),
   LoanAccessRejectedCard: () => h('div', { 'data-testid': 'rejected' })
}));
vi.mock('@/views/onboarding/ConnectLoading', () => ({ default: () => h('div', { 'data-testid': 'loading' }) }));
vi.mock('@/views/onboarding/GrowingWalletHippo', () => ({ default: () => null }));
vi.mock('@/views/onboarding/OnboardingBio', () => ({ default: () => null }));
vi.mock('@/views/onboarding/OnboardingHeader', () => ({ OnboardingHeader: () => null }));
vi.mock('@/views/onboarding/TikTokPhoneStep', () => ({ default: () => null, wasTikTokPhoneSkipped: () => true }));
vi.mock('@/views/onboarding/CallLessonStep', () => ({ default: () => null }));
vi.mock('@/views/dashboard/components/VideoAnswersStep', () => ({ default: () => null }));

let container: HTMLDivElement;
let root: Root;
const see = (id: string) => container.querySelector(`[data-testid=${id}]`);
const loan = () => see('connect')?.getAttribute('data-loan');
const pause = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const open = async () => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => root.render(h(QueryClientProvider, { client }, h(ConnectBeforeKyc))));
   for (let i = 0; i < 4; i++) await pause(40);
};
const says =
   (data: unknown, afterMs = 0) =>
   () =>
      new Promise((r) => setTimeout(() => r({ data, error: null }), afterMs));
const YES = { needed: true, rate: 57.25, text: { en: 'made-up words' } };

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   at.user = { id: 'u-new', userRole: 'borrower', username: 'new', loanAccessStatus: 'none', incomeType: 'salary' };
   at.callFirst = false;
   at.deal = says(YES);
   at.calls.length = 0;
   at.drawn.length = 0;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
});

describe('Connect Messenger at sign-up, on the real page', () => {
   it('never had a loan: the line, with the rate the server gave', async () => {
      await open();
      expect(see('connect')?.getAttribute('data-page')).toBe('contact');
      expect(loan()).toBe('line, rate 57.25');
      // Drawn once the answer was there: never first without it.
      expect(new Set(at.drawn)).toEqual(new Set(['line, rate 57.25']));
   });

   it.each([
      ['had a loan or switched off', says({ needed: false })],
      ['a server error', () => Promise.resolve({ data: null, error: { message: 'boom' } })],
      ['offline', () => Promise.reject(new Error('offline'))]
   ])('%s: no line, and no empty room kept for one', async (_why, deal) => {
      at.deal = deal as typeof at.deal;
      await open();
      expect(loan()).toBe('no line');
      expect(new Set(at.drawn)).toEqual(new Set(['no line']));
   });

   it('a "no" that takes a moment: loading meanwhile, then the full screen with no room', async () => {
      at.deal = says({ needed: false }, 300);
      await open();
      expect(see('loading')).not.toBeNull();
      expect(see('connect')).toBeNull();
      await pause(250);
      expect(loan()).toBe('no line');
      expect(at.drawn).not.toContain('on its way');
   });

   it('an answer slower than the wait: the screen opens anyway, and the line comes into the room kept for it', async () => {
      at.deal = says(YES, LOAN_LINE_WAIT_MS + 500);
      await open();
      expect(see('connect')).toBeNull();
      await pause(LOAN_LINE_WAIT_MS);
      expect(loan()).toBe('on its way');
      await pause(600);
      expect(loan()).toBe('line, rate 57.25');
   });

   it('after a missed call: not asked, no line', async () => {
      at.user = { ...at.user, missedLastCall: true };
      await open();
      expect(at.calls).not.toContain('first_loan_agreement_state');
      expect(loan()).toBe('no line');
   });

   it('ID already checked and the call comes first: no line, whatever the server says', async () => {
      at.user = { ...at.user, isDidit: 'ACTIVE' };
      at.callFirst = true;
      await open();
      expect(see('connect')).not.toBeNull();
      expect(loan()).toBe('no line');
   });

   it('already booked: their call, the amount is not asked for', async () => {
      at.user = { ...at.user, loanAccessStatus: 'pending' };
      await open();
      expect(see('pending')).not.toBeNull();
      expect(at.calls).not.toContain('first_loan_agreement_state');
   });
});
