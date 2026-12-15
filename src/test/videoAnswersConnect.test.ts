// The surprise video questions for a new borrower: after the pre-screening ✅, before the call calendar, and never in
// the way when they are off, done, slow or failing. Everyone here is made up.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ConnectBeforeKyc from '@/views/onboarding/ConnectBeforeKyc';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const at = vi.hoisted(() => ({
   user: {} as Record<string, unknown>,
   prescreen: null as Record<string, unknown> | null,
   videos: (() => Promise.resolve({ data: null, error: null })) as () => Promise<unknown>,
   calls: [] as string[]
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (fn: string) => {
         at.calls.push(fn);
         return fn === 'my_video_questions' ? at.videos() : Promise.resolve({ data: null, error: null });
      }
   })
}));
vi.mock('react-redux', () => ({ useDispatch: () => vi.fn(), useSelector: () => at.user }));
vi.mock('react-router-dom', () => ({
   Navigate: ({ to }: { to: string }) => h('div', { 'data-testid': 'navigate', 'data-to': to }),
   useLocation: () => ({ pathname: '/onboarding/connect', search: '' }),
   useNavigate: () => vi.fn(),
   useSearchParams: () => [new URLSearchParams('')]
}));
vi.mock('@/hooks/usePreKycGate', () => ({
   JOURNEY_V2_PATH: '/v2',
   PRESCREEN_PATH: '/prescreen',
   needsJourneyV2: () => false,
   needsPrescreen: (p: { on_path?: boolean; done?: boolean } | null) => Boolean(p?.on_path && !p.done),
   usePreKycGate: () => ({ isGated: true, isLoading: false, prescreen: at.prescreen, v2: null })
}));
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
   default: (p: { page: string }) => h('div', { 'data-testid': 'connect', 'data-page': p.page }),
   LoanAccessPendingCard: () => h('div', { 'data-testid': 'pending' }),
   LoanAccessRejectedCard: () => h('div', { 'data-testid': 'rejected' })
}));
vi.mock('@/views/onboarding/ConnectLoading', () => ({ default: () => h('div', { 'data-testid': 'loading' }) }));
vi.mock('@/views/onboarding/GrowingWalletHippo', () => ({ default: () => null }));
vi.mock('@/views/onboarding/OnboardingBio', () => ({ default: () => null }));
vi.mock('@/views/onboarding/OnboardingHeader', () => ({ OnboardingHeader: () => null }));
vi.mock('@/views/onboarding/TikTokPhoneStep', () => ({ default: () => null, wasTikTokPhoneSkipped: () => true }));
vi.mock('@/views/onboarding/CallLessonStep', () => ({ default: () => null }));
// The card itself is tested in videoAnswersStep.test.ts; here, only where it sits.
vi.mock('@/views/dashboard/components/VideoAnswersStep', () => ({
   default: (p: { context: string; onDone: (answered: boolean) => void }) =>
      h(
         'div',
         { 'data-testid': 'videos', 'data-context': p.context },
         h('button', { id: 'answered', type: 'button', onClick: () => p.onDone(true) }),
         h('button', { id: 'passed', type: 'button', onClick: () => p.onDone(false) })
      )
}));

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 40) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const open = async () => {
   await act(async () =>
      root.render(
         h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(ConnectBeforeKyc))
      )
   );
   for (let i = 0; i < 4; i++) await settle();
};
const see = (id: string) => container.querySelector(`[data-testid=${id}]`);
const tap = async (id: string) => {
   await act(async () => (container.querySelector(`#${id}`) as HTMLButtonElement).click());
   await settle();
};
const reply = (data: unknown) => () => Promise.resolve({ data, error: null });
const DUE = { on: true, state: 'none' };

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   at.user = {
      id: 'u-new',
      userRole: 'borrower',
      username: 'newbie',
      loanAccessStatus: 'none',
      hasVerifiedContact: true,
      incomeType: 'salary'
   };
   at.prescreen = { on_path: true, done: true };
   at.videos = reply(DUE);
   at.calls.length = 0;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
});

describe('surprise video questions for a new borrower', () => {
   it('due: before the calendar; answered, or nothing to ask: the calendar opens', async () => {
      for (const button of ['answered', 'passed']) {
         await open();
         expect(see('videos')?.getAttribute('data-context')).toBe('new');
         expect(see('connect')).toBeNull();
         await tap(button);
         expect(see('videos')).toBeNull();
         expect(see('connect')?.getAttribute('data-page')).toBe('call');
         await act(async () => root.unmount());
         root = createRoot(container);
      }
   });
   it('off, done, or the check failing: the calendar, as before', async () => {
      for (const videos of [
         reply(null),
         reply({ on: false }),
         reply({ on: true, state: 'done' }),
         () => Promise.resolve({ data: null, error: { message: 'boom' } }),
         () => Promise.reject(new Error('offline'))
      ]) {
         at.videos = videos;
         await open();
         expect(see('videos')).toBeNull();
         expect(see('connect')?.getAttribute('data-page')).toBe('call');
         await act(async () => root.unmount());
         root = createRoot(container);
      }
   });
   it('the check never answers: after five seconds the calendar opens', async () => {
      at.videos = () => new Promise(() => undefined);
      await open();
      expect(see('loading')).not.toBeNull();
      await settle(5200);
      expect(see('videos')).toBeNull();
      expect(see('connect')?.getAttribute('data-page')).toBe('call');
   }, 20_000);
   it('not yet: no Facebook, no pre-screening, a call booked, or rejected', async () => {
      const cases: Array<[Record<string, unknown>, Record<string, unknown> | null, string]> = [
         [{ hasVerifiedContact: false }, { on_path: true, done: true }, 'connect'],
         [{}, { on_path: true, done: false }, 'navigate'],
         [{ loanAccessStatus: 'pending' }, { on_path: true, done: true }, 'pending'],
         [{ loanAccessStatus: 'rejected' }, { on_path: true, done: true }, 'rejected']
      ];
      const base = at.user;
      for (const [user, prescreen, shown] of cases) {
         at.user = { ...base, ...user };
         at.prescreen = prescreen;
         await open();
         expect(see('videos'), shown).toBeNull();
         expect(see(shown), shown).not.toBeNull();
         await act(async () => root.unmount());
         root = createRoot(container);
      }
   });
});
