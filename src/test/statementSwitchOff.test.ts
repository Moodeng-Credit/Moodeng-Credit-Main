// Statement step (spec 3.11 update): with statement_required off (or my_statement_state() failing, or
// missing), the three places it hooks into render EXACTLY the markup they rendered before the step was
// added. The fixtures in src/test/fixtures/statement-off/ were captured on the base commit (61854a774,
// before any statement code) with STATEMENT_CAPTURE=1; this test compares against them.
import { act, createElement as h, type ReactElement } from 'react';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIR = 'src/test/fixtures/statement-off';
const CAPTURE = process.env.STATEMENT_CAPTURE === '1';

// Anything the components ask Supabase: an empty answer. my_statement_state answers "off" (or fails).
const supa = vi.hoisted(() => {
   const state = { mode: 'off' as 'off' | 'error' | 'missing' | 'on' | 'slow-on' };
   const rpcCalls: string[] = [];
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
      rpcCalls.push(fn);
      if (fn === 'my_statement_state') {
         if (state.mode === 'error') return Promise.resolve({ data: null, error: { message: 'boom' } });
         if (state.mode === 'missing') return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
         if (state.mode === 'slow-on')
            return new Promise((r) =>
               setTimeout(() => r({ data: { required: true, stale: true, last_at: null, reason: 'never', source_hint: null, min_days: 28, refresh_days: 30, open_id: null, test: false }, error: null }), 400)
            );
         if (state.mode === 'on')
            return Promise.resolve({ data: { required: true, stale: true, last_at: '2026-10-14T03:00:00Z', reason: 'older_than', source_hint: 'gcash', min_days: 28, refresh_days: 30, open_id: null, test: false }, error: null });
         return Promise.resolve({ data: { required: false, stale: false, last_at: null, reason: null, source_hint: null, min_days: 28 }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
   };
   const client = new Proxy({} as Record<string, unknown>, {
      get(_t, p) {
         if (p === 'rpc') return rpc;
         return chain;
      }
   });
   return { state, client, rpcCalls };
});
// The contact step needs providers this file does not mount; a marker is enough to see where it sits.
vi.mock('@/views/dashboard/components/ContactsStep', () => ({ default: () => h('div', { 'data-testid': 'contacts-step-stub' }, 'How can we reach you') }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('react-redux', () => ({ useDispatch: () => vi.fn(), useSelector: () => null }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ pathname: '/dashboard', search: '' }), Link: () => null }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/verification/VerifyYourselfModal', () => ({ useVerifyYourself: () => ({ open: vi.fn(), modal: null }) }));
vi.mock('@/lib/useUsdcRate', () => ({ useUsdcRate: () => 58 }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/components/support/MessengerChatButton', () => ({ messengerSupportLinkProps: () => ({ href: '#m', onClick: () => undefined }) }));
const api = vi.hoisted(() => ({
   startInterview: vi.fn(),
   saveStep: vi.fn(async () => true),
   classifySaved: vi.fn(async () => ({ failed: true })),
   readSavedVideo: vi.fn(async () => null),
   followWording: vi.fn(async () => null),
   finishInterview: vi.fn(async () => undefined),
   helpTurn: vi.fn(),
   uploadInterviewClip: vi.fn(async () => null),
   waitMessengerVideo: vi.fn(async () => true)
}));
vi.mock('@/lib/intake/interviewApi', () => api);
vi.mock('@/lib/intake/api', () => ({ uploadIntakeFiles: vi.fn(), readIntakeCard: vi.fn(), saveIntakeCard: vi.fn(), READ_TIMEOUT_MS: 20_000 }));

import InterviewFlow from '@/app/screen/intake/InterviewFlow';
import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import LoanRequestModal from '@/views/dashboard/components/LoanRequestModal';

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
};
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
   window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
   supa.state.mode = 'off';
   supa.rpcCalls.length = 0;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const compare = (name: string) => {
   const html = container.innerHTML;
   const file = `${DIR}/${name}.html`;
   if (CAPTURE) {
      mkdirSync(DIR, { recursive: true });
      writeFileSync(file, html);
      return;
   }
   expect(existsSync(file)).toBe(true);
   expect(html).toBe(readFileSync(file, 'utf8'));
};

const TOKEN = 'a'.repeat(32);
const PROOF = { files: [{ path: `${TOKEN}/intake-proof-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] };
const PROOF_READ = { path: `${TOKEN}/intake-proof-1.jpg`, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 7_500, period_days: 30, currency: 'PHP', warnings: [] };
/** Invented answers that reach the old intake's "Show your last 30 days in GCash" card. */
const TO_GCASH = {
   work: 'job',
   payday: 'd1530',
   wait: 'days',
   worktime: { type: 'full', days: 6 },
   band: 'u10',
   side: { has: 'no' },
   proof: PROOF,
   rent: { mode: 'pay', amount: 1500 },
   bills: { none: false, amount: 800 },
   late: { v: 'no' },
   debts: { has: 'no', who: [], monthly: null, late: null },
   bill: PROOF
};

const MODAL_USER = { id: 'u-test', username: 'tester', email: 'tester@example.test', market: 'PH', loanAccessStatus: 'approved' } as never;
// Messenger + WhatsApp already connected: the contact step has nothing to ask, so the statement step is first.
const LINKED_USER = { ...(MODAL_USER as object), hasMessengerLink: true, whatsappVerified: true } as never;
const modalProps = () => ({
   clickOutsideRef: { current: null },
   isOpen: true,
   onClose: vi.fn(),
   showVerify: false,
   user: MODAL_USER,
   loanAmount: '20',
   setLoanAmount: vi.fn(),
   totalRepaymentAmount: '22',
   setTotalRepaymentAmount: vi.fn(),
   reason: '',
   setReason: vi.fn(),
   days: '30',
   today: '2026-11-30',
   handleDays: vi.fn(),
   handleSubmit: vi.fn(),
   isSubmitting: false,
   availableCreditLimit: 20,
   startOnReferralStep: false,
   requireBorrowerContextStep: false
});

describe('statement step switched off: identical markup', () => {
   it('registration, old intake: the GCash 30-day card', async () => {
      await mount(h(IntakeFlow, { token: TOKEN, boot: { answers: TO_GCASH, reads: { proof: PROOF_READ } }, locale: 'en', interview: false, onFinish: vi.fn(), onExitBack: vi.fn() } as never));
      await settle();
      if (!container.textContent?.includes('Show your last 30 days in GCash')) console.log('INTAKE AT', container.textContent?.slice(0, 300));
      expect(container.textContent).toContain('Show your last 30 days in GCash');
      compare('intake-gcash');
   });
   it('registration, interviewer: the history question', async () => {
      api.startInterview.mockResolvedValueOnce({ on: true, steps: [], answers: { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 6 }, band: 'u10', proof: PROOF, debts: { has: 'no', who: [], monthly: null, late: null } }, reads: { proof: PROOF_READ } });
      await mount(h(InterviewFlow, { token: TOKEN, locale: 'en', onDone: vi.fn() }));
      await settle();
      expect(container.querySelector('.ivx')?.getAttribute('data-card')).toBe('photo');
      compare('interview-history');
   });
   for (const mode of ['off', 'error', 'missing'] as const) {
      it(`loan request form (my_statement_state ${mode})`, async () => {
         supa.state.mode = mode;
         vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-30T03:00:00Z') });
         await mount(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(LoanRequestModal, modalProps() as never)));
         await settle(120);
         vi.useRealTimers();
         expect(container.textContent).toContain('Set your loan terms');
         compare('loan-form');
      });
   }
   it('switched on (required, stale): the step is at the front of the form, the form is not there yet', async () => {
      supa.state.mode = 'on';
      const props = { ...modalProps(), user: LINKED_USER };
      await mount(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(LoanRequestModal, props as never)));
      for (let i = 0; i < 10 && !container.querySelector('.ivx'); i++) await settle(100);
      expect(container.querySelector('[data-testid=statement-step] .ivx')).not.toBeNull();
      expect(container.textContent).toContain('Your last 30 days');
      expect(container.textContent).not.toContain('Set your loan terms');
      expect(container.querySelector('form')).toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('switched on, Messenger / WhatsApp still missing: the contact step comes before the statement step; nothing is sent', async () => {
      supa.state.mode = 'on';
      const props = modalProps();
      await mount(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(LoanRequestModal, props as never)));
      for (let i = 0; i < 10 && !container.textContent?.includes('How can we reach you'); i++) await settle(100);
      expect(container.textContent).toContain('How can we reach you');
      expect(container.querySelector('[data-testid=statement-step]')).toBeNull();
      expect(container.textContent).not.toContain('Set your loan terms');
      expect(container.textContent).toContain('Step 1 of');
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('Indonesia (ID loan rules): never asked, the form as before', async () => {
      supa.state.mode = 'on';
      await mount(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(LoanRequestModal, { ...modalProps(), idLoanRules: { amounts: [5, 10], terms: [] } } as never)));
      await settle(120);
      expect(container.querySelector('[data-testid=statement-step]')).toBeNull();
      expect(supa.rpcCalls).not.toContain('my_statement_state');
   });
   it('a send while the answer is still loading (auto-submit / back from KYC use the same handler) waits, then shows the step; nothing is sent', async () => {
      supa.state.mode = 'slow-on';
      const props = { ...modalProps(), user: LINKED_USER, reason: 'Rice and school fees for my two kids', autoSubmit: true };
      await mount(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(LoanRequestModal, props as never)));
      await settle(30);
      const form = container.querySelector('form') as HTMLFormElement;
      expect(form).not.toBeNull();
      await act(async () => {
         form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      for (let i = 0; i < 30 && !container.querySelector('.ivx'); i++) await settle(100);
      expect(container.querySelector('[data-testid=statement-step] .ivx')).not.toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
      // The waiting send shares the call on its way: no loop of calls.
      expect(supa.rpcCalls.filter((c) => c === 'my_statement_state').length).toBeLessThanOrEqual(2);
   });
   it('inside the loan form: "I can\'t do this" → "I don\'t have one" → "None of these" → a teammate → the form', async () => {
      supa.state.mode = 'on';
      window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
      const props = { ...modalProps(), user: LINKED_USER };
      await mount(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(LoanRequestModal, props as never)));
      for (let i = 0; i < 10 && !container.querySelector('.ivx'); i++) await settle(100);
      const click = async (el: Element | null | undefined) => {
         if (!el) throw new Error(`nothing to click: ${container.textContent}`);
         await act(async () => (el as HTMLElement).click());
         await settle(80);
      };
      const btn = (t: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === t);
      expect(Array.from(container.querySelectorAll('[data-testid=dialogue] .line')).map((l) => l.getAttribute('aria-label')).join(' ')).toContain('Your last one is from 14 October.');
      await click(btn('I can’t do this'));
      await click(container.querySelector('.opt[data-id=none]'));
      await click(container.querySelector('[data-main]'));
      await click(btn('None of these'));
      expect(supa.rpcCalls).toContain('statement_open');
      expect(container.textContent).toContain('Thank you. A teammate will look at it.');
      await click(btn('Continue to your request'));
      expect(container.querySelector('[data-testid=statement-step]')).toBeNull();
      expect(container.textContent).toContain('Set your loan terms');
      expect(container.querySelector('form')).not.toBeNull();
   });
});
