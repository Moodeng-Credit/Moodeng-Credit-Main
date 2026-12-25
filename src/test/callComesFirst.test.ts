// ID already checked, but the team said yes to a call only: the "book your call" link opens the calendar, not the loan
// form. Everyone here is made up.
import { act, createElement as h } from 'react';

import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ConnectBeforeKyc from '@/views/onboarding/ConnectBeforeKyc';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const at = vi.hoisted(() => ({
   user: {} as Record<string, unknown>,
   callFirst: (() => Promise.resolve({ data: true, error: null })) as () => Promise<unknown>,
   videos: null as unknown,
   calls: [] as string[]
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (fn: string) => {
         at.calls.push(fn);
         if (fn === 'my_call_comes_first') return at.callFirst();
         return Promise.resolve({ data: fn === 'my_video_questions' ? at.videos : null, error: null });
      }
   })
}));
vi.mock('react-redux', () => ({
   useDispatch: () => vi.fn(),
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: at.user } })
}));
vi.mock('react-router-dom', () => ({
   Navigate: ({ to, state }: { to: string; state?: { openLoanRequest?: boolean } }) =>
      h('div', { 'data-testid': 'navigate', 'data-to': to, 'data-form': String(state?.openLoanRequest === true) }),
   useLocation: () => ({ pathname: '/onboarding/connect', search: '' }),
   useNavigate: () => vi.fn(),
   useSearchParams: () => [new URLSearchParams('')]
}));
// The real gate hook (@/hooks/usePreKycGate) runs here: it is what lets a checked ID through.
vi.mock('@/hooks/useCallLesson', () => ({ useCallLesson: () => ({ state: null, isLoading: false }) }));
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
vi.mock('@/views/dashboard/components/ConnectStep', () => ({
   default: (p: { page: string; goalOnFile: boolean }) =>
      h('div', { 'data-testid': 'connect', 'data-page': p.page, 'data-goal': String(p.goalOnFile) }),
   LoanAccessPendingCard: () => h('div', { 'data-testid': 'pending' }),
   LoanAccessRejectedCard: () => h('div', { 'data-testid': 'rejected' })
}));
vi.mock('@/views/onboarding/ConnectLoading', () => ({ default: () => h('div', { 'data-testid': 'loading' }) }));
vi.mock('@/views/onboarding/GrowingWalletHippo', () => ({ default: () => null }));
vi.mock('@/views/onboarding/OnboardingBio', () => ({ default: () => null }));
vi.mock('@/views/onboarding/OnboardingHeader', () => ({ OnboardingHeader: () => null }));
vi.mock('@/views/onboarding/TikTokPhoneStep', () => ({ default: () => null, wasTikTokPhoneSkipped: () => true }));
vi.mock('@/views/onboarding/CallLessonStep', () => ({ default: () => null }));
vi.mock('@/views/dashboard/components/VideoAnswersStep', () => ({ default: () => h('div', { 'data-testid': 'videos' }) }));

let container: HTMLDivElement;
let root: Root;
const see = (id: string) => container.querySelector(`[data-testid=${id}]`);
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const settle = async () => {
   for (let i = 0; i < 4; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 40))));
};
const open = async (client = newClient()) => {
   await act(async () => root.render(h(QueryClientProvider, { client }, h(ConnectBeforeKyc))));
   await settle();
};
const again = async () => {
   await act(async () => root.unmount());
   root = createRoot(container);
   at.calls.length = 0;
};
const answer = (data: unknown) => () => Promise.resolve({ data, error: null });
const failures = [() => Promise.resolve({ data: null, error: { message: 'timeout' } }), () => Promise.reject(new Error('offline'))];

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   at.user = {
      id: 'u-checked',
      userRole: 'borrower',
      username: 'checked',
      isDidit: 'ACTIVE',
      loanAccessStatus: 'none',
      hasVerifiedContact: true,
      incomeType: 'salary'
   };
   at.callFirst = answer(true);
   at.videos = null;
   at.calls.length = 0;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
});

describe('booking link for someone whose ID is checked and whose call was approved', () => {
   it('opens straight on the calendar, with what the loan is for already known', async () => {
      await open();
      expect(see('navigate')).toBeNull();
      expect(see('connect')?.getAttribute('data-page')).toBe('call');
      expect(see('connect')?.getAttribute('data-goal')).toBe('true');
   });
   it('the video questions still come first', async () => {
      at.videos = { on: true, state: 'none' };
      await open();
      expect(see('videos')).not.toBeNull();
      expect(see('connect')).toBeNull();
   });
   it('booked: they see their call, not the loan form', async () => {
      at.user = { ...at.user, loanAccessStatus: 'pending' };
      await open();
      expect(see('pending')).not.toBeNull();
      expect(see('navigate')).toBeNull();
   });
   it('while the server is asked: loading, never a jump to the loan form', async () => {
      at.callFirst = () => new Promise(() => undefined);
      await open();
      expect(see('loading')).not.toBeNull();
      expect(see('navigate')).toBeNull();
   });
   it('no, an error, or offline: the loan form, as before', async () => {
      for (const callFirst of [
         answer(false),
         answer(null),
         () => Promise.resolve({ data: null, error: { message: 'function not found' } }),
         () => Promise.reject(new Error('offline'))
      ]) {
         at.callFirst = callFirst;
         await open();
         expect(see('navigate')?.getAttribute('data-to')).toBe('/request-board');
         expect(see('navigate')?.getAttribute('data-form')).toBe('true');
         await again();
      }
   });
   it('back from Messenger on a weak line: the calendar stays open', async () => {
      for (const fail of failures) {
         at.callFirst = answer(true);
         await open();
         at.calls.length = 0;
         at.callFirst = fail;
         await act(async () => {
            focusManager.setFocused(false);
            focusManager.setFocused(true);
         });
         await settle();
         focusManager.setFocused(undefined);
         expect(at.calls).toContain('my_call_comes_first');
         expect(see('navigate')).toBeNull();
         expect(see('connect')?.getAttribute('data-page')).toBe('call');
         await again();
      }
   });
   it('just booked and the next look fails: their call, not the loan form', async () => {
      for (const fail of failures) {
         const client = newClient();
         at.user = { ...at.user, loanAccessStatus: 'none' };
         at.callFirst = answer(true);
         await open(client);
         at.callFirst = fail;
         at.user = { ...at.user, loanAccessStatus: 'pending' };
         await open(client);
         expect(see('navigate')).toBeNull();
         expect(see('pending')).not.toBeNull();
         await again();
      }
   });
   it('approved for a loan: straight to the loan form, the server is not even asked', async () => {
      at.user = { ...at.user, loanAccessStatus: 'approved' };
      await open();
      expect(see('navigate')?.getAttribute('data-form')).toBe('true');
      expect(at.calls).not.toContain('my_call_comes_first');
   });
});
