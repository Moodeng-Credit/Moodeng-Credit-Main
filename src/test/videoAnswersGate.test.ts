// The surprise video questions in the loan form: the last thing before the request goes out, and never in the way
// when they are off, done, or the check fails. Everyone here is made up.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LoanRequestModal from '@/views/dashboard/components/LoanRequestModal';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const state = { papers: { on: false } as unknown, videos: null as unknown, videosError: false };
   const calls: string[] = [];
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
      calls.push(fn);
      if (fn === 'my_papers' || fn === 'my_papers_for') return Promise.resolve({ data: state.papers, error: null });
      if (fn === 'my_video_questions')
         return Promise.resolve(state.videosError ? { data: null, error: { message: 'boom' } } : { data: state.videos, error: null });
      return Promise.resolve({ data: null, error: null });
   };
   const client = new Proxy({} as Record<string, unknown>, { get: (_t, p) => (p === 'rpc' ? rpc : chain) });
   return { state, client, calls };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('react-redux', () => ({ useDispatch: () => vi.fn(), useSelector: () => null }));
vi.mock('react-router-dom', () => ({
   useNavigate: () => vi.fn(),
   useLocation: () => ({ pathname: '/dashboard', search: '' }),
   Link: () => null
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/verification/VerifyYourselfModal', () => ({ useVerifyYourself: () => ({ open: vi.fn(), modal: null }) }));
vi.mock('@/lib/useUsdcRate', () => ({ useUsdcRate: () => 58 }));
vi.mock('@/hooks/useIncomeAsk', () => ({ useIncomeAsk: () => ({ dashboard: false, loanRequest: false, required: false, reason: null }) }));
vi.mock('@/views/dashboard/components/ContactsStep', () => ({ default: () => null }));
// The card itself is tested in videoAnswersStep.test.ts; here, only where it sits.
vi.mock('@/views/dashboard/components/VideoAnswersStep', () => ({
   default: (p: { context: string; onDone: (answered: boolean) => void; onBack?: () => void }) =>
      h(
         'div',
         { 'data-testid': 'videos', 'data-context': p.context },
         h('button', { id: 'answered', type: 'button', onClick: () => p.onDone(true) }),
         h('button', { id: 'passed', type: 'button', onClick: () => p.onDone(false) }),
         h('button', { id: 'back', type: 'button', onClick: () => p.onBack?.() })
      )
}));

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 60) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   Element.prototype.scrollIntoView = () => undefined;
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
   })) as unknown as typeof window.matchMedia;
   Object.assign(supa.state, { papers: { on: false }, videos: null, videosError: false });
   supa.calls.length = 0;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
});

const open = async () => {
   const props = {
      clickOutsideRef: { current: null },
      isOpen: true,
      onClose: vi.fn(),
      showVerify: false,
      user: {
         id: 'u-test',
         username: 'tester',
         email: 'tester@example.test',
         market: 'PH',
         loanAccessStatus: 'approved',
         hasMessengerLink: true,
         whatsappVerified: true,
         profession: 'Cashier'
      },
      loanAmount: '20',
      setLoanAmount: vi.fn(),
      totalRepaymentAmount: '22',
      setTotalRepaymentAmount: vi.fn(),
      reason: 'Rice and school fees for my two kids before the next payday',
      setReason: vi.fn(),
      days: '30',
      today: '2026-11-30',
      handleDays: vi.fn(),
      handleSubmit: vi.fn(),
      isSubmitting: false,
      availableCreditLimit: 20,
      startOnReferralStep: false,
      requireBorrowerContextStep: false,
      loanFlow: 'approval'
   };
   await act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
            h(LoanRequestModal, props as never)
         )
      )
   );
   await settle(150);
   return props;
};
const send = async () => {
   const form = container.querySelector('form') as HTMLFormElement;
   expect(form).not.toBeNull();
   await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
   });
   for (let i = 0; i < 10; i++) await settle(40);
};
const videos = () => container.querySelector('[data-testid=videos]');
const tap = async (id: string) => {
   await act(async () => (container.querySelector(`#${id}`) as HTMLButtonElement).click());
   for (let i = 0; i < 10; i++) await settle(40);
};

describe('surprise video questions in the loan form', () => {
   it('off, done, or the check failing: the request goes straight out, as before', async () => {
      for (const [state, broken] of [
         [null, false],
         [{ on: false }, false],
         [{ on: true, state: 'done' }, false],
         [{ on: true, state: 'none' }, true]
      ] as const) {
         Object.assign(supa.state, { videos: state, videosError: broken });
         const props = await open();
         expect(supa.calls).toContain('my_video_questions');
         await send();
         expect(videos()).toBeNull();
         expect(props.handleSubmit).toHaveBeenCalledTimes(1);
         await act(async () => root.unmount());
         root = createRoot(container);
      }
   });
   it('due: asked at the send, then the same request goes out once, by itself', async () => {
      supa.state.videos = { on: true, state: 'none' };
      const props = await open();
      expect(videos()).toBeNull();
      await send();
      expect(videos()?.getAttribute('data-context')).toBe('loan');
      expect(props.handleSubmit).not.toHaveBeenCalled();
      await tap('answered');
      expect(videos()).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it('the server has no questions for them (onDone(false)): the request goes out all the same', async () => {
      supa.state.videos = { on: true, state: 'none' };
      const props = await open();
      await send();
      await tap('passed');
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it('back: the filled-in form, nothing sent; the next send asks again', async () => {
      supa.state.videos = { on: true, state: 'open', total: 3, saved: 1 };
      const props = await open();
      await send();
      await tap('back');
      expect(videos()).toBeNull();
      expect(container.querySelector('form')).not.toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
      await send();
      expect(videos()).not.toBeNull();
   });
   it('papers missing: those first, no video yet', async () => {
      supa.state.videos = { on: true, state: 'none' };
      supa.state.papers = {
         on: true,
         park: true,
         papers: [{ id: 'papers_history', label: 'History', hint: 'One month', done: false, state: 'missing' }]
      };
      const props = await open();
      await send();
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      expect(videos()).toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('papers all there: the videos, then out, without the papers step coming back', async () => {
      supa.state.videos = { on: true, state: 'none' };
      supa.state.papers = {
         on: true,
         park: true,
         papers: [{ id: 'papers_history', label: 'History', hint: 'One month', done: true, state: 'done' }]
      };
      const props = await open();
      await send();
      expect(videos()).not.toBeNull();
      const checks = supa.calls.filter((c) => c.startsWith('my_papers')).length;
      await tap('answered');
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      expect(supa.calls.filter((c) => c.startsWith('my_papers')).length).toBe(checks);
   });
});
