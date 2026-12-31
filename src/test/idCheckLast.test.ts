// The ID check is the last step of a new borrower's first request (George, 2026-12-27): the electric bill and the
// other papers, then the video questions, then the ID check, then the request goes out by itself. Everyone here is
// made up. The steps themselves are tested in papersStepGate.test.ts and videoAnswersGate.test.ts; here, the order.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LoanRequestModal from '@/views/dashboard/components/LoanRequestModal';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// The first step loads its screen on demand: on a busy machine that alone can pass the usual 5 seconds.
vi.setConfig({ testTimeout: 30_000 });

const supa = vi.hoisted(() => {
   const state = { papers: { on: false } as unknown, videos: null as unknown };
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string) =>
      Promise.resolve({
         data: fn === 'my_papers' || fn === 'my_papers_for' ? state.papers : fn === 'my_video_questions' ? state.videos : null,
         error: null
      });
   const client = new Proxy({} as Record<string, unknown>, { get: (_t, p) => (p === 'rpc' ? rpc : chain) });
   return { state, client };
});
const idCheck = vi.hoisted(() => ({ open: vi.fn() }));
const reasonCheck = vi.hoisted(() => ({ verdict: { ok: true, checked: true, hint: '', suggestion: '', category: '' } }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
const account = vi.hoisted(() => ({ saved: [] as Array<Record<string, unknown>>, fails: false }));
vi.mock('react-redux', () => ({
   useDispatch: () => (action: { about?: Record<string, unknown> }) => {
      if (action?.about) account.saved.push(action.about);
      return account.fails ? Promise.resolve({ error: { message: 'no signal' } }) : Promise.resolve({});
   },
   useSelector: () => null
}));
vi.mock('@/store/slices/authSlice', async (importOriginal) => ({
   ...(await importOriginal<object>()),
   updateBorrowerContext: (about: Record<string, unknown>) => ({ about })
}));
vi.mock('react-router-dom', () => ({
   useNavigate: () => vi.fn(),
   useLocation: () => ({ pathname: '/dashboard', search: '' }),
   Link: () => null
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/verification/VerifyYourselfModal', () => ({ useVerifyYourself: () => ({ open: idCheck.open, modal: null }) }));
vi.mock('@/lib/useUsdcRate', () => ({ useUsdcRate: () => 58 }));
vi.mock('@/lib/loanReasonCheck', async (importOriginal) => ({
   ...(await importOriginal<object>()),
   checkLoanReason: () => Promise.resolve(reasonCheck.verdict)
}));
vi.mock('@/hooks/useIncomeAsk', () => ({ useIncomeAsk: () => ({ dashboard: false, loanRequest: false, required: false, reason: null }) }));
vi.mock('@/views/dashboard/components/ContactsStep', () => ({
   default: (p: { onContinue: () => void }) =>
      h('div', { 'data-testid': 'contacts' }, h('button', { id: 'contacts-go', type: 'button', onClick: () => p.onContinue() }))
}));
vi.mock('@/views/dashboard/components/VideoAnswersStep', () => ({
   default: (p: { onDone: (answered: boolean) => void }) =>
      h('div', { 'data-testid': 'videos' }, h('button', { id: 'answered', type: 'button', onClick: () => p.onDone(true) }))
}));

const BILL = { id: 'papers_electric', label: 'Your electric bill', hint: 'The newest one, whole page', done: false, state: 'missing' };
const papers = (state: string) => ({ on: true, park: true, papers: [{ ...BILL, state, done: state === 'done' }] });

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
   Element.prototype.scrollTo = (() => undefined) as typeof Element.prototype.scrollTo;
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
   })) as unknown as typeof window.matchMedia;
   Object.assign(supa.state, { papers: { on: false }, videos: null });
   reasonCheck.verdict = { ok: true, checked: true, hint: '', suggestion: '', category: '' };
   idCheck.open.mockClear();
   Object.assign(account, { saved: [], fails: false });
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
});

// Approved, wallet made, both chat lines on the account.
const APPROVED = {
   id: 'u-test',
   username: 'tester',
   email: 'tester@example.test',
   market: 'PH',
   userRole: 'borrower',
   loanAccessStatus: 'approved',
   walletAddress: '0x1111111111111111111111111111111111111111',
   hasMessengerLink: true,
   whatsappVerified: true,
   profession: 'Cashier',
   incomeType: 'salary'
};
const NEW = { ...APPROVED, isWorldId: 'INACTIVE' };
const VERIFIED = { ...APPROVED, isWorldId: 'ACTIVE', isDidit: 'ACTIVE' };
const FLOW = {
   showReferralStep: false,
   showBorrowerContextStep: false,
   bioPage: 1,
   showContactsStep: false,
   showVideoCallStep: false,
   contactsStepDone: true,
   videoCallStepDone: true,
   borrowerContextPromptSeen: false
};
const back = (flow: object = {}) => ({
   flow: { ...FLOW, ...flow },
   referral: null,
   borrowerContext: { incomeSetup: '', paydayWindow: '', cashGaps: [] },
   profileName: ''
});

const open = async (user: object, extra: Record<string, unknown> = {}) => {
   const props = {
      clickOutsideRef: { current: null },
      isOpen: true,
      onClose: vi.fn(),
      showVerify: user !== VERIFIED,
      user,
      loanAmount: '15',
      setLoanAmount: vi.fn(),
      totalRepaymentAmount: '16.5',
      setTotalRepaymentAmount: vi.fn(),
      reason: 'Rice and school fees for my two kids before the next payday',
      setReason: vi.fn(),
      days: '2026-12-30',
      today: '2026-11-30',
      handleDays: vi.fn(),
      handleSubmit: vi.fn(),
      onVerifyToSend: vi.fn(),
      onAutoSubmitStarted: vi.fn(),
      isSubmitting: false,
      availableCreditLimit: 15,
      startOnReferralStep: false,
      requireBorrowerContextStep: false,
      loanFlow: 'approval',
      ...extra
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
const wait = async () => {
   for (let i = 0; i < 10; i++) await settle(40);
};
const send = async () => {
   const form = container.querySelector('form') as HTMLFormElement;
   expect(form).not.toBeNull();
   await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
   });
   await wait();
};
const at = (id: string) => container.querySelector<HTMLElement>(`[data-testid=${id}]`);
const tap = async (el: Element | null) => {
   expect(el).not.toBeNull();
   await act(async () => (el as HTMLElement).click());
   await wait();
};
const formButton = () => container.querySelector('form button[type=submit]')?.textContent;

describe('a new borrower: the ID check comes last', () => {
   it('the electric bill, then the video questions, then the ID check; nothing is sent before it', async () => {
      supa.state.papers = papers('missing');
      supa.state.videos = { on: true, state: 'none' };
      const props = await open(NEW);
      expect(container.textContent).toContain('Last step: verify your ID');
      expect(formButton()).toBe('Make Your Request');
      await send();
      expect(at('papers-step')).not.toBeNull();
      expect((at('papers-send') as HTMLButtonElement).disabled).toBe(true);
      expect(idCheck.open).not.toHaveBeenCalled();
      await act(async () => root.unmount());

      // Their bill is in and our team will look at it.
      root = createRoot(container);
      supa.state.papers = papers('waiting_team');
      const next = await open(NEW);
      await send();
      // The video questions are still between this button and the ID check.
      expect(at('papers-send')?.textContent).toBe('Send request');
      await tap(at('papers-send'));
      expect(at('videos')).not.toBeNull();
      expect(idCheck.open).not.toHaveBeenCalled();
      await tap(container.querySelector('#answered'));
      expect(idCheck.open).toHaveBeenCalledTimes(1);
      // Saved first, with what they finished: none of it is asked again when they are back.
      expect(next.onVerifyToSend).toHaveBeenCalledTimes(1);
      expect(next.onVerifyToSend).toHaveBeenCalledWith({
         contactsStepDone: true,
         videoCallStepDone: true,
         borrowerContextPromptSeen: false
      });
      expect(props.handleSubmit).not.toHaveBeenCalled();
      expect(next.handleSubmit).not.toHaveBeenCalled();
   });
   it('no video questions left: the papers button says the ID check is next; closed there, a second tap goes straight back to it', async () => {
      supa.state.papers = papers('waiting_team');
      await open(NEW);
      await send();
      expect(at('papers-send')?.textContent).toBe('Verify ID & send request');
      await tap(at('papers-send'));
      expect(idCheck.open).toHaveBeenCalledTimes(1);
      expect(formButton()).toBe('Verify ID & send request');
      await send();
      expect(at('papers-step')).toBeNull();
      expect(idCheck.open).toHaveBeenCalledTimes(2);
   });
   it('Messenger or WhatsApp missing: asked before the ID check too', async () => {
      await open({ ...NEW, whatsappVerified: false });
      await send();
      expect(at('contacts')).not.toBeNull();
      expect(idCheck.open).not.toHaveBeenCalled();
      await tap(container.querySelector('#contacts-go'));
      expect(idCheck.open).toHaveBeenCalledTimes(1);
   });
   it('a reason we could not use: stopped on the form, not sent off to the ID check', async () => {
      reasonCheck.verdict = { ok: false, checked: true, hint: 'Say what it is for', suggestion: '', category: 'vague' };
      const props = await open(NEW);
      await send();
      expect(idCheck.open).not.toHaveBeenCalled();
      expect(props.onVerifyToSend).not.toHaveBeenCalled();
      expect(container.querySelector('form')).not.toBeNull();
   });
   it('still setting up (no wallet yet): the form stays locked, no papers and no ID check', async () => {
      supa.state.papers = papers('missing');
      await open({ ...NEW, walletAddress: '', loanAccessStatus: 'none' });
      await send();
      expect(at('papers-step')).toBeNull();
      expect(idCheck.open).not.toHaveBeenCalled();
   });
});

describe('a borrower whose ID is checked already', () => {
   it('never meets the ID check; the bill, then the request goes out', async () => {
      supa.state.papers = papers('waiting_team');
      const props = await open(VERIFIED);
      expect(container.textContent).not.toContain('verify your ID');
      await send();
      expect(at('papers-send')?.textContent).toBe('Send request');
      expect(props.handleSubmit).not.toHaveBeenCalled();
      await tap(at('papers-send'));
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      expect(idCheck.open).not.toHaveBeenCalled();
   });
});

describe('stopped halfway, then back', () => {
   it('left on the electric bill: the same step again, nothing sent and no ID check by itself', async () => {
      supa.state.papers = papers('missing');
      const props = await open(NEW, { resume: back({ showPapersStep: true }) });
      expect(at('papers-step')).not.toBeNull();
      expect(idCheck.open).not.toHaveBeenCalled();
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('"Send my request" on their card, everything in: that tap leads to the ID check', async () => {
      supa.state.papers = papers('done');
      const props = await open(NEW, { resume: back(), autoSubmit: true });
      await wait();
      expect(props.onAutoSubmitStarted).toHaveBeenCalledTimes(1);
      expect(idCheck.open).toHaveBeenCalledTimes(1);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('back from the ID check: sent without another tap, also while our team still has to look at the bill', async () => {
      supa.state.papers = papers('waiting_team');
      const props = await open(VERIFIED, { resume: back(), autoSubmit: true });
      await wait();
      expect(at('papers-step')).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   describe('kept while the ID check ran, then something in it no longer holds', () => {
      const note = () => at('loan-old-day')?.textContent ?? null;
      it('done the same day, or two days later with a day that still fits: sent, as always', async () => {
         supa.state.papers = papers('done');
         for (const today of ['2026-11-30', '2026-12-02']) {
            const props = await open(VERIFIED, { resume: back(), autoSubmit: true, today, days: '2026-12-15' });
            await wait();
            expect(props.handleSubmit, today).toHaveBeenCalledTimes(1);
            expect(props.handleDays, today).not.toHaveBeenCalled();
            act(() => root.unmount());
            root = createRoot(container);
         }
      });
      it.each([
         ['passed', '2026-12-08', '2026-12-07'],
         ['too close', '2026-12-02', '2026-12-07']
      ])('the day is %s: the first screen with the note, and their own tap sends it, nothing asked again', async (_name, today, days) => {
         supa.state.papers = papers('waiting_team');
         const onFlowStateChange = vi.fn();
         const props = await open(VERIFIED, { resume: back(), autoSubmit: true, today, days, onFlowStateChange });
         await wait();
         expect(props.handleSubmit).not.toHaveBeenCalled();
         expect(props.onAutoSubmitStarted).toHaveBeenCalledTimes(1);
         expect(container.querySelector('form')).not.toBeNull();
         expect(note()).toBe('You picked 7 Dec before. That day no longer works, so this is a new one.');
         expect(onFlowStateChange.mock.calls.at(-1)![0].flow).toMatchObject({
            contactsStepDone: true,
            videoCallStepDone: true,
            showPapersStep: true
         });
         await send();
         expect(at('papers-step')).toBeNull();
         expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      });
      it('over their limit today: stops, and a tap does not send it either', async () => {
         supa.state.papers = papers('done');
         const props = await open(VERIFIED, { resume: back(), autoSubmit: true, availableCreditLimit: 10, days: '2026-12-15' });
         await wait();
         expect(container.textContent).toContain('above your current limit of $10');
         await send();
         expect(props.handleSubmit).not.toHaveBeenCalled();
      });
      it('changed or sent on another phone: stops and says so, with the day picked there', async () => {
         supa.state.papers = papers('done');
         const props = await open(VERIFIED, { resume: back(), autoSubmit: true, changedElsewhere: true, days: '2026-12-18' });
         await wait();
         expect(props.handleSubmit).not.toHaveBeenCalled();
         expect(at('loan-changed-elsewhere')).not.toBeNull();
         expect(props.handleDays).not.toHaveBeenCalled();
         await send();
         expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      });
      it('a day that had to change under the papers step: "Send" there shows the new day first', async () => {
         supa.state.papers = papers('waiting_team');
         const props = await open(VERIFIED, { resume: back({ showPapersStep: true }), today: '2026-12-08', days: '2026-12-07' });
         expect(at('papers-step')).not.toBeNull();
         await tap(at('papers-send'));
         expect(props.handleSubmit).not.toHaveBeenCalled();
         expect(note()).toContain('You picked 7 Dec before.');
      });
   });
   it('"About you" answered before the ID check: the answers go out with the request, not asked again', async () => {
      supa.state.papers = papers('done');
      const about = { incomeSetup: 'full_time', paydayWindow: 'days:15,31', cashGaps: ['family_needs'], profession: 'Teacher' };
      const resume = { ...back({ borrowerContextPromptSeen: true }), borrowerContext: about };
      const props = await open(
         { ...VERIFIED, incomeType: undefined },
         { resume, autoSubmit: true, showVerify: false, requireBorrowerContextStep: true }
      );
      await wait();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      expect(props.handleSubmit.mock.calls[0][1]).toMatchObject(about);
   });
   it('did the ID check before this order, the bill still missing: asked for it, nothing sent', async () => {
      supa.state.papers = papers('missing');
      const props = await open(VERIFIED, { resume: back(), autoSubmit: true });
      await wait();
      expect(at('papers-step')).not.toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
});

describe('"About you" is on the account as soon as it is answered', () => {
   const about = {
      incomeSetup: 'full_time',
      paydayWindow: 'days:15,31',
      cashGaps: ['family_needs'],
      monthlyIncome: '20000',
      monthlyExpenses: '12000'
   };
   const onAboutYou = (more: object = {}) => ({
      ...back({ showBorrowerContextStep: true, bioPage: 2 }),
      borrowerContext: { ...about, ...more }
   });
   const NONE = { ...VERIFIED, incomeType: undefined };
   const next = () => tap([...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Submit request')) ?? null);
   it('once, at the end of the step, before anything is sent; an empty job never wipes the one on the account', async () => {
      supa.state.papers = papers('missing');
      const props = await open(NONE, { resume: onAboutYou(), requireBorrowerContextStep: true, showVerify: false });
      expect(account.saved).toEqual([]);
      await next();
      expect(account.saved).toHaveLength(1);
      expect(account.saved[0]).toMatchObject({
         incomeType: 'full-time',
         paydayDays: [15, 31],
         gapReasons: ['family_needs'],
         monthlyIncome: '20000',
         profession: 'Cashier'
      });
      expect(props.handleSubmit).not.toHaveBeenCalled();
      expect(at('papers-step')).not.toBeNull();
   });
   it('a job they typed is the one saved; no signal: the form goes on, and the answers still go with the request', async () => {
      account.fails = true;
      supa.state.papers = papers('done');
      const props = await open(NONE, {
         resume: onAboutYou({ profession: 'Teacher' }),
         requireBorrowerContextStep: true,
         showVerify: false
      });
      await next();
      expect(account.saved[0]).toMatchObject({ profession: 'Teacher' });
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      expect(props.handleSubmit.mock.calls[0][1]).toMatchObject({ ...about, profession: 'Teacher' });
   });
   it('another phone: the account has them, so the step is not shown; it has none, so it is', async () => {
      supa.state.papers = papers('missing');
      await open(VERIFIED, { requireBorrowerContextStep: true, showVerify: false, startOnBorrowerContextStep: false });
      await send();
      expect(at('papers-step')).not.toBeNull();
      await act(async () => root.unmount());
      root = createRoot(container);
      await open(NONE, { requireBorrowerContextStep: true, showVerify: false });
      await send();
      expect(at('papers-step')).toBeNull();
      expect(container.textContent).toMatch(/How moo-lenders see you/);
      expect(account.saved).toEqual([]);
   });
});
