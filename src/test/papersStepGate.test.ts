// The loan form's papers step (papers_rule, migration 20261215230000): the modal gate. Switch off (my_papers
// {on:false}) = the form exactly as before, the request goes straight out; on with a paper missing = the step,
// nothing sent, no skip; the check failing = the request goes out (the trigger + proof guard behind it).
// Made-up people only.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as JourneyModule from '@/hooks/useVerificationJourney';

import { clearSickAnswers, keepSickAnswers } from '@/lib/sickReason';
import LoanRequestModal from '@/views/dashboard/components/LoanRequestModal';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HISTORY = {
   id: 'papers_history',
   label: 'One month of GCash or bank history',
   hint: 'The last 30 days, or last month’s full statement, with the dates showing'
};
const PAYSLIPS = {
   id: 'papers_payslips',
   label: 'Payslips for the whole month',
   hint: 'Paid twice a month? Send both payslips. A COE with your pay also works'
};

const supa = vi.hoisted(() => {
   const state = {
      papers: null as unknown,
      papersError: false,
      slow: false,
      afterCash: null as unknown,
      afterChange: null as unknown,
      changeFails: false,
      noBillOk: false,
      nameOk: true,
      user: null as string | null
   };
   const rpcCalls: Array<{ fn: string; args: unknown }> = [];
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      if (fn === 'my_papers' || fn === 'my_papers_for') {
         const answer = state.papersError ? { data: null, error: { message: 'boom' } } : { data: state.papers, error: null };
         return state.slow ? new Promise((r) => setTimeout(() => r(answer), 300)) : Promise.resolve(answer);
      }
      // "I'm paid in cash": the server saves it, and my_papers then shows that row waiting for the team.
      if (fn === 'say_paid_in_cash') {
         if (state.afterCash) state.papers = state.afterCash;
         return Promise.resolve({ data: { ok: true }, error: null });
      }
      // "I don't have one" on the electric bill: saved, and that row then waits for the team.
      if (fn === 'say_no_electric_bill') {
         if (!state.noBillOk) return Promise.resolve({ data: null, error: { message: 'down' } });
         const p = state.papers as { papers: Array<Record<string, unknown>> };
         state.papers = {
            ...p,
            papers: p.papers.map((x) => (x.id === 'papers_electric' ? { ...x, state: 'waiting_team', none: 'said' } : x))
         };
         return Promise.resolve({ data: { ok: true }, error: null });
      }
      // Whose name is on the bill: saved, and the row then carries the answer.
      if (fn === 'say_bill_name') {
         if (!state.nameOk) return Promise.resolve({ data: null, error: { message: 'down' } });
         const a = args as { p_who: string; p_name: string | null; p_words: string | null };
         const p = state.papers as { papers: Array<Record<string, unknown>> };
         const said = (w: object) => ({
            ...w,
            who: a.p_who,
            ...(a.p_name ? { name: a.p_name } : {}),
            ...(a.p_words ? { words: a.p_words } : {})
         });
         state.papers = { ...p, papers: p.papers.map((x) => (x.whose ? { ...x, whose: said(x.whose as object) } : x)) };
         return Promise.resolve({ data: { ok: true }, error: null });
      }
      // "Not BPI? Change it": saved, and my_papers then asks for the other account, or for nothing.
      if (fn === 'change_pay_account') {
         if (state.changeFails) return Promise.resolve({ data: { ok: false, reason: 'not_needed' }, error: null });
         state.papers = state.afterChange;
         return Promise.resolve({ data: { ok: true }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
   };
   const client = new Proxy({} as Record<string, unknown>, {
      get(_t, p) {
         if (p === 'rpc') return rpc;
         if (p === 'auth' && state.user) return { getUser: () => Promise.resolve({ data: { user: { id: state.user } }, error: null }) };
         return chain;
      }
   });
   return { state, client, rpcCalls };
});
vi.mock('@/views/dashboard/components/ContactsStep', () => ({
   default: () => h('div', { 'data-testid': 'contacts-step-stub' }, 'How can we reach you')
}));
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
const ask = vi.hoisted(() => ({
   value: { dashboard: false, loanRequest: false, required: false, reason: null } as Record<string, unknown>
}));
vi.mock('@/hooks/useIncomeAsk', () => ({ useIncomeAsk: () => ask.value }));
// Past onboarding (the front step needs it); the real hook elsewhere, so the markup fixture stays comparable.
const journey = vi.hoisted(() => ({ done: false }));
vi.mock('@/hooks/useVerificationJourney', async (importOriginal) => {
   const real = await importOriginal<typeof JourneyModule>();
   return {
      ...real,
      useVerificationJourney: (...args: Parameters<typeof real.useVerificationJourney>) =>
         journey.done
            ? ({ onboarding: false, stage: 'done' } as unknown as ReturnType<typeof real.useVerificationJourney>)
            : real.useVerificationJourney(...args)
   };
});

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
   supa.state.papers = { on: false };
   supa.state.papersError = false;
   supa.state.slow = false;
   supa.state.afterCash = null;
   supa.rpcCalls.length = 0;
   ask.value = { dashboard: false, loanRequest: false, required: false, reason: null };
   journey.done = false;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const MODAL_USER = { id: 'u-test', username: 'tester', email: 'tester@example.test', market: 'PH', loanAccessStatus: 'approved' } as never;
const LINKED_USER = { ...(MODAL_USER as object), hasMessengerLink: true, whatsappVerified: true, profession: 'Cashier' } as never;
const modalProps = (extra: Record<string, unknown> = {}) => ({
   clickOutsideRef: { current: null },
   isOpen: true,
   onClose: vi.fn(),
   showVerify: false,
   user: LINKED_USER,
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
   requireBorrowerContextStep: false,
   // Approved through the call flow already: no call to book at the send.
   loanFlow: 'approval',
   ...extra
});

const open = async (props: ReturnType<typeof modalProps>) => {
   await act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
            h(LoanRequestModal, props as never)
         )
      )
   );
   await settle(120);
};
const submit = async () => {
   const form = container.querySelector('form') as HTMLFormElement;
   expect(form).not.toBeNull();
   await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
   });
   for (let i = 0; i < 10; i++) await settle(40);
};
const papersCallsAtSend = () =>
   supa.rpcCalls.filter((c) => c.fn.startsWith('my_papers') && (c.args as { p_reason?: string }).p_reason !== '');
const sendButton = () => container.querySelector('[data-testid=papers-send]') as HTMLButtonElement | null;

describe('papers step: switched off', () => {
   it('my_papers {on:false}: the request goes straight out, no step, no papers check at the send', async () => {
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      if (!props.handleSubmit.mock.calls.length) console.log('AT', container.textContent?.slice(0, 1500));
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      expect(papersCallsAtSend()).toHaveLength(0);
   });
   it('my_papers {on:false}: the form markup is the one from before the step (statement-off fixture)', async () => {
      const file = 'src/test/fixtures/statement-off/loan-form.html';
      expect(existsSync(file)).toBe(true);
      vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-30T03:00:00Z') });
      await open(modalProps({ user: MODAL_USER, reason: '', loanFlow: 'open' }));
      vi.useRealTimers();
      expect(container.innerHTML).toBe(readFileSync(file, 'utf8'));
   });
   it('the check fails (error, or the function is not there yet): the request goes out; the backstop checks it', async () => {
      supa.state.papersError = true;
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
});

describe('the IncomeAskStep ("show your income", Not now)', () => {
   it('switch off: as today, at the front of the form', async () => {
      journey.done = true;
      ask.value = { dashboard: false, loanRequest: true, required: false, reason: 'no_proof' };
      const onLeaveForDocuments = vi.fn();
      await open(modalProps({ onLeaveForDocuments }));
      expect(container.querySelector('[data-testid=income-ask-step]')).not.toBeNull();
      expect(container.textContent).toContain('Not now');
      // Before the terms were on the screen: what they send there never makes the request go out by itself.
      const add = [...container.querySelectorAll('[data-testid=income-ask-step] button')].find((b) => !b.textContent?.includes('Not now'));
      await act(async () => (add as HTMLElement).click());
      expect(onLeaveForDocuments).toHaveBeenCalledExactlyOnceWith(false);
   });
   it('switch on: replaced by the papers step (no "Not now" for these people)', async () => {
      journey.done = true;
      ask.value = { dashboard: false, loanRequest: true, required: false, reason: 'no_proof' };
      supa.state.papers = { on: true, park: true, papers: [{ ...PAYSLIPS, done: false, state: 'missing' }] };
      const props = modalProps();
      await open(props);
      expect(container.querySelector('[data-testid=income-ask-step]')).toBeNull();
      await submit();
      expect(container.querySelector('[data-testid=income-ask-step]')).toBeNull();
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      // The sheet keeps one height here: it moved up and down under the finger each time a picture landed (CLS 0.34).
      expect(container.querySelector('section.max-h-\\[94dvh\\]')?.classList.contains('h-[94dvh]')).toBe(true);
      expect(container.textContent).not.toContain('Not now');
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
});

describe('a history: add 10, add 10 more, then check them', () => {
   const HISTORY = {
      id: 'papers_history',
      label: 'Two months of GCash or bank history',
      hint: '',
      state: 'missing',
      code: null,
      days: null,
      doc: null
   };
   const on = (over: object = {}) => ({ on: true, park: true, two_months: { over: 20, have: false }, papers: [{ ...HISTORY, ...over }] });
   const $ = (id: string) => container.querySelector(`[data-testid=${id}]`) as HTMLElement | null;
   const choose = async (files: File[]) => {
      const input = $('paper-input-papers_history') as HTMLInputElement;
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      await act(async () => {
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
   };
   const tap = async (id: string) => {
      await act(async () => $(id)?.click());
      await settle(60);
   };
   beforeEach(() => {
      URL.createObjectURL ??= () => 'blob:x';
      URL.revokeObjectURL ??= () => undefined;
      supa.state.papers = on();
   });
   // All pictures at once, sorted (George, 2026-12-31: "so they can just mass dump as many photos as they want"). The name of a
   // made-up file says what the look finds on it: "<kind> <app> <from> <to>".
   const sorting = async (batches: 'ok' | 'stops' = 'ok') => {
      const up = await import('@/app/documents/incomeDocUpload');
      const look = await import('@/lib/pictureSortApi');
      supa.state.user = 'u1';
      vi.spyOn(up, 'uploadPaper').mockImplementation((_u, f) =>
         Promise.resolve({ path: `u1/${f.name}`, name: f.name, mime: f.type, size: f.size })
      );
      vi.spyOn(look, 'fetchUnsent').mockResolvedValue([]);
      const dropped = vi.spyOn(look, 'dropPictures').mockResolvedValue();
      vi.spyOn(look, 'lookAt').mockImplementation((path, name) => {
         const [kind, app, from, to] = name.replace(/( #\d+)?\.png$/, '').split(' ');
         return Promise.resolve({ path, name, mime: 'image/png', size: 1, hash: name.replace(/ #\d+/, ''), kind: kind as 'money_history', app: app ?? null, from: from ?? null, to: to ?? from ?? null, have: false }); // prettier-ignore
      });
      const sent = vi
         .spyOn(up, 'submitPaperBatches')
         .mockImplementation((_p, files, _t, onIn) =>
            batches === 'ok'
               ? (onIn?.(0, files.length), Promise.resolve({ ok: true, count: files.length, id: 'd1' }))
               : (onIn?.(0, 10), Promise.resolve({ ok: false, error: 'failed', sent: 10 }))
         );
      return { sent, dropped };
   };
   const addAll = async (files: File[]) => {
      const input = $('sorter-input') as HTMLInputElement;
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      await act(async () => {
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle(400);
   };
   const dayAgo = (n: number) => new Date(Date.now() + 8 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);
   const page = (n: number, tag = '') =>
      new File(['x'], `money_history maribank ${dayAgo(n)}${tag}.png`, { type: 'image/png', lastModified: 1 });
   const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => page(from + i));
   const over20 = { ...modalProps(), loanAmount: '25', totalRepaymentAmount: '27.5', availableCreditLimit: 60 };
   afterEach(() => {
      supa.state.user = null;
      vi.restoreAllMocks();
   });

   it('41 at once from the history row: none is refused, and the button names the open days', async () => {
      const { sent } = await sorting();
      await open(over20);
      await submit();
      await choose([...days(0, 19), ...days(30, 50)]);
      await settle(400);
      expect($('paper-sorter')?.querySelector('[data-pile=papers_history]')?.getAttribute('data-pictures')).toBe('41');
      // 10 days in the middle and the oldest 11 (10 when the oldest one is the last day of a month).
      expect($('paper-sorter')?.textContent).toMatch(/Only 2[01] days are missing/);
      expect($('sorter-add')?.textContent).toMatch(/^Add \d+\s\w+ to \d+\s\w+ and \d+\s\w+ to \d+\s\w+$/);
      expect(sent).not.toHaveBeenCalled();
      // The rest: all 62 days, one tap, one paper, oldest day first.
      await addAll([...days(20, 29), ...days(51, 61)]);
      expect($('paper-sorter')?.textContent).toContain('Everything is here');
      await tap('sorter-send');
      expect(sent).toHaveBeenCalledTimes(1);
      expect(sent.mock.calls[0][0]).toBe('papers_history');
      const names = sent.mock.calls[0][1].map((f) => f.name);
      expect(names).toHaveLength(62);
      expect(names).toEqual([...names].sort());
   });
   it('mixed papers go to their own rows; doubles and what we do not need stay out, and are taken away', async () => {
      const { sent, dropped } = await sorting();
      supa.state.papers = {
         on: true,
         park: true,
         two_months: { over: 20, have: false },
         papers: [
            { ...HISTORY, state: 'missing' },
            { ...PAYSLIPS, state: 'missing' }
         ]
      };
      await open(over20);
      await submit();
      const paper = (name: string) => new File(['x'], `${name}.png`, { type: 'image/png', lastModified: 1 });
      await addAll([paper('payslip'), ...days(0, 61), paper('other'), page(3, ' #2'), paper('payslip #1')]);
      const pile = (id: string) => $('paper-sorter')?.querySelector(`[data-pile=${id}]`)?.getAttribute('data-pictures');
      expect([pile('papers_history'), pile('papers_payslips')]).toEqual(['62', '1']);
      expect($('paper-sorter')?.textContent).toContain('3 left out: 2 sent twice, 1 we don’t need');
      await tap('sorter-send');
      expect(sent.mock.calls.map((c) => [c[0], c[1].length])).toEqual([
         ['papers_history', 62],
         ['papers_payslips', 1]
      ]);
      expect(dropped).toHaveBeenCalledTimes(1);
      expect(dropped.mock.calls[0][0]).toHaveLength(3);
      expect($('sorter-start-over')).toBeNull();
   });
   it('it stops halfway: what went in is off the list, the rest is one tap away', async () => {
      await sorting('stops');
      await open(over20);
      await submit();
      await addAll(days(0, 61));
      await tap('sorter-send');
      expect($('paper-sorter')?.querySelector('[data-pile=papers_history]')?.getAttribute('data-pictures')).toBe('52');
      expect($('paper-sorter')?.textContent).toContain('That didn’t send. Try again.');
   });
   it('"Send request" waits while pictures are on the list', async () => {
      await sorting();
      supa.state.papers = on({ state: 'waiting_team' });
      await open(over20);
      await submit();
      expect(($('papers-send') as HTMLButtonElement | null)?.disabled ?? false).toBe(false);
   });
   it('a blurry batch and days missing: both are said', async () => {
      const window = { from: '2026-10-23', to: '2026-12-23', seen: [{ from: '2026-11-23', to: '2026-12-23' }] };
      supa.state.papers = on({ state: 'not_enough', code: 'unreadable', from: '2026-10-23', window });
      await open({ ...modalProps(), loanAmount: '25', totalRepaymentAmount: '27.5', availableCreditLimit: 60 });
      await submit();
      expect($('paper-fault')?.textContent).toContain('We can’t read your history');
      expect($('paper-fix')?.textContent?.replaceAll('\u00a0', ' ')).toBe('Send a clearer one.Now add 23 Oct to 22 Nov.');
   });
});

describe('over $20 needs two months: said at the amount field', () => {
   const HISTORY = {
      id: 'papers_history',
      label: 'One month of GCash or bank history',
      hint: '',
      state: 'done',
      code: null,
      days: 31,
      doc: null
   };
   const line = () => container.querySelector('[data-testid=amount-two-months]');
   it('over the line with one month on file: the line; at $20, or with two months on file: nothing', async () => {
      supa.state.papers = { on: true, park: true, two_months: { over: 20, have: false }, papers: [HISTORY] };
      await open({ ...modalProps(), loanAmount: '25' });
      expect(line()?.textContent).toBe('Over $20 needs two months of GCash or bank history.');
      await open({ ...modalProps(), loanAmount: '20' });
      expect(line()).toBeNull();
   });
   it('two months on file, or an older server: nothing', async () => {
      supa.state.papers = { on: true, park: true, two_months: { over: 20, have: true }, papers: [HISTORY] };
      await open({ ...modalProps(), loanAmount: '60' });
      expect(line()).toBeNull();
   });
});

describe('papers step: a send before the open-time answer came', () => {
   const mountNow = async (props: ReturnType<typeof modalProps>) => {
      await act(async () =>
         root.render(
            h(
               QueryClientProvider,
               { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
               h(LoanRequestModal, props as never)
            )
         )
      );
      await settle(20);
   };
   it('switch off, answer still on its way (auto-submit, fast tap): waits for it, then goes out once', async () => {
      supa.state.slow = true;
      const props = modalProps();
      await mountNow(props);
      await submit();
      for (let i = 0; i < 15 && !props.handleSubmit.mock.calls.length; i++) await settle(60);
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it('switch on, answer still on its way: the step, nothing sent', async () => {
      supa.state.slow = true;
      supa.state.papers = { on: true, park: true, papers: [{ ...PAYSLIPS, done: false, state: 'missing' }] };
      const props = modalProps();
      await mountNow(props);
      await submit();
      for (let i = 0; i < 15 && !container.querySelector('[data-testid=papers-step]'); i++) await settle(60);
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
});

describe('papers step: back after a reload (draft resume)', () => {
   const resume = {
      flow: {
         showBorrowerContextStep: false,
         bioPage: 1,
         showContactsStep: false,
         showVideoCallStep: false,
         contactsStepDone: false,
         videoCallStepDone: false,
         borrowerContextPromptSeen: false,
         showPapersStep: true
      },
      referral: null,
      borrowerContext: { incomeSetup: '', paydayWindow: '', cashGaps: [] },
      profileName: ''
   };
   it('the step is there again with what the server has now; nothing is sent by itself', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: true, state: 'done' },
            { ...PAYSLIPS, done: false, state: 'reading' }
         ]
      };
      const props = modalProps({ resume });
      await open(props);
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      expect(container.querySelector('[data-testid=paper-papers_payslips]')?.getAttribute('data-state')).toBe('reading');
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it.each([
      ['no answer (no signal): the draft and the team’s copy still say the papers step', undefined, true],
      ['nothing left on it: they no longer do', { on: true, park: true, papers: [{ ...HISTORY, done: true, state: 'done' }] }, false]
   ])('%s', async (_name, answer, kept) => {
      supa.state.papers = answer as typeof supa.state.papers;
      const onFlowStateChange = vi.fn();
      const props = modalProps({ resume, onFlowStateChange });
      await open(props);
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      const last = onFlowStateChange.mock.calls.at(-1)![0];
      expect(last.flow.showPapersStep).toBe(kept);
      expect(last.stopStep === 'papers').toBe(kept);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   const missing = { on: true, park: true, papers: [{ ...HISTORY, done: false, state: 'missing' }] };
   it('the day they had picked stays, not the suggested one', async () => {
      supa.state.papers = missing;
      const props = modalProps({ resume, days: '2026-12-10T00:00:00.000Z' });
      await open(props);
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      expect(props.handleDays).not.toHaveBeenCalled();
   });
   it.each<[string, { amount?: true; date: true }]>([
      ['the day', { date: true }],
      ['over the limit', { amount: true, date: true }]
   ])('from the card with something that no longer holds (%s): that first, then the papers', async (_name, check) => {
      supa.state.papers = missing;
      const onFlowStateChange = vi.fn();
      const flow = { ...resume.flow, showPapersStep: false, contactsStepDone: true };
      const props = modalProps({
         resume: { ...resume, flow, check },
         days: '2026-12-03',
         onFlowStateChange,
         ...(check.amount ? { availableCreditLimit: 15 } : {})
      });
      await open(props);
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      expect(container.querySelector('[data-testid=loan-old-day]')?.textContent).toContain('You picked 3 Dec before.');
      expect(props.handleDays.mock.calls[0][0].target.value).toBe('2026-12-30');
      expect(container.textContent?.includes('above your current limit of $15')).toBe(Boolean(check.amount));
      // Leaving from here loses nothing: the draft and the team's copy still say the papers step.
      const last = onFlowStateChange.mock.calls.at(-1)![0];
      expect(last).toMatchObject({ stopStep: 'papers', flow: { showPapersStep: true, contactsStepDone: true } });
      await submit();
      expect(container.querySelector('[data-testid=papers-step]') !== null).toBe(!check.amount);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('a slow line: the terms show first, and nothing can be sent from them until we know what is on the step', async () => {
      supa.state.slow = true;
      supa.state.papers = { on: true, park: true, papers: [{ ...HISTORY, done: false, state: 'missing' }] };
      const props = modalProps({ resume });
      await act(async () =>
         root.render(
            h(
               QueryClientProvider,
               { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
               h(LoanRequestModal, props as never)
            )
         )
      );
      await settle(20);
      const form = container.querySelector('form')!;
      expect(form.textContent).toContain('Checking');
      await act(async () => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      for (let i = 0; i < 15 && !container.querySelector('[data-testid=papers-step]'); i++) await settle(60);
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('everything done meanwhile: the filled-in form, not sent until they tap', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...HISTORY, done: true, state: 'done' }] };
      const props = modalProps({ resume });
      await open(props);
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      expect(container.querySelector('form')).not.toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
});

describe('papers step: switched on', () => {
   it('a paper missing: the step shows, nothing is sent, no skip, "Send request" off', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: false, state: 'missing' },
            { ...PAYSLIPS, done: false, state: 'missing' }
         ]
      };
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      // Its progress is in the form's own top bar, next to the close button.
      expect(container.querySelector('header [data-testid=papers-pill-words]')?.textContent).toBe('0 of 2 in. Next: your history');
      // The strip on the left edge that closes the form by a swipe lies under the pill, and is still there for the rest of the edge.
      const layer = (el: Element | null | undefined) =>
         Number(
            /(?:^|\s)z-(?:\[(\d+)\]|(\d+))/
               .exec(el?.className ?? '')
               ?.slice(1)
               .find(Boolean)
         );
      const strip = container.querySelector('[aria-label="Swipe right to close loan form"]');
      expect(layer(container.querySelector('[data-testid=papers-pill]')?.parentElement)).toBeGreaterThan(layer(strip));
      expect(container.querySelector('[data-testid=papers-pill]')?.hasAttribute('data-no-press')).toBe(true);
      expect(container.textContent).toContain('Before you send');
      expect(container.textContent).toContain('All your screenshots, any order. We sort them.');
      expect(container.textContent).not.toContain('Not now');
      expect(container.querySelector('[data-testid=income-ask-step]')).toBeNull();
      expect(sendButton()?.disabled).toBe(true);
      await act(async () => sendButton()?.click());
      expect(props.handleSubmit).not.toHaveBeenCalled();
      expect(container.querySelectorAll('[data-testid=papers-step] [data-testid^=paper-input-]')).toHaveLength(2);
      expect(container.textContent).toContain('I can’t get this');
   });
   it('"What to send": the first upload tap shows the example over the form; its button opens the picker; Escape closes only the example', async () => {
      window.localStorage.removeItem('papers_guide_seen:papers_history');
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: false, state: 'missing' },
            { ...PAYSLIPS, done: false, state: 'missing' }
         ]
      };
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=says-vs-lands]')).not.toBeNull();
      const input = container.querySelector('[data-testid=paper-input-papers_history]') as HTMLInputElement;
      const clicks = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      const upload = () =>
         Array.from(container.querySelectorAll('[data-testid=paper-papers_history] button')).find((b) =>
            /Add photo or PDF/.test(b.textContent ?? '')
         ) as HTMLButtonElement;
      await act(async () => upload().click());
      expect(document.querySelector('[data-testid=guide-sheet]')).not.toBeNull();
      await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
      expect(document.querySelector('[data-testid=guide-sheet]')).toBeNull();
      expect(props.onClose).not.toHaveBeenCalled();
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      // Seen once: the next tap goes straight to the picker.
      await act(async () => upload().click());
      expect(document.querySelector('[data-testid=guide-sheet]')).toBeNull();
      expect(clicks).toHaveBeenCalledTimes(1);
      // The pictures open it again any time; its one button is the picker.
      await act(async () =>
         (container.querySelector('[data-testid=paper-papers_history] [data-testid=guide-strip]') as HTMLButtonElement).click()
      );
      await act(async () => (document.querySelector('[data-testid=guide-sheet-pick]') as HTMLButtonElement).click());
      expect(document.querySelector('[data-testid=guide-sheet]')).toBeNull();
      expect(clicks).toHaveBeenCalledTimes(2);
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      window.localStorage.removeItem('papers_guide_seen:papers_history');
   });
   it('real case: a returning borrower, 91-day wallet history on file, no pay paper, $60, says "Okay", no file: not sendable', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: true, state: 'done' },
            { ...PAYSLIPS, done: false, state: 'missing' }
         ]
      };
      const props = modalProps({
         loanAmount: '60',
         totalRepaymentAmount: '66',
         reason: 'Okay. Food and fare for the family until my next payday',
         availableCreditLimit: 60,
         user: { ...(LINKED_USER as object), instagram: 'none', tiktok: 'none', socialAsked: true } as never
      });
      await open(props);
      for (let round = 0; round < 3 && !container.querySelector('[data-testid=papers-step]'); round++) {
         // $60 may ask its own steps first (e.g. more ways to reach them): whatever comes, nothing goes out.
         expect(props.handleSubmit).not.toHaveBeenCalled();
         const next = Array.from(container.querySelectorAll('button')).find((b) => /I don.t use these/.test(b.textContent ?? ''));
         if (container.querySelector('form')) await submit();
         else if (next) {
            await act(async () => next.click());
            await settle(120);
         }
      }
      const step = container.querySelector('[data-testid=papers-step]');
      expect(step).not.toBeNull();
      expect(container.querySelector('[data-testid=paper-papers_history]')?.getAttribute('data-state')).toBe('done');
      expect(container.querySelector('[data-testid=paper-papers_payslips]')?.getAttribute('data-state')).toBe('missing');
      expect(sendButton()?.disabled).toBe(true);
      await act(async () => sendButton()?.click());
      // Nothing to type on this step: no text box counts, only files.
      expect(step?.querySelectorAll('textarea, input[type=text]')).toHaveLength(0);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('every paper done: straight out (the step is not shown)', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: true, state: 'done' },
            { ...PAYSLIPS, done: true, state: 'done' }
         ]
      };
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it('sent, our read failed or took over 3 minutes, proof guard on: "Send request" goes; the request will be parked', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: true, state: 'done' },
            { ...PAYSLIPS, done: false, state: 'waiting_team' }
         ]
      };
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      expect(container.textContent).toContain('Sent. Our team will check it.');
      expect(sendButton()?.disabled).toBe(false);
      await act(async () => sendButton()?.click());
      for (let i = 0; i < 10; i++) await settle(40);
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it('the same with the proof guard off: it would reach the board unchecked, so it waits', async () => {
      supa.state.papers = { on: true, park: false, papers: [{ ...PAYSLIPS, done: false, state: 'waiting_team' }] };
      const props = modalProps();
      await open(props);
      await submit();
      expect(sendButton()?.disabled).toBe(true);
      expect(props.handleSubmit).not.toHaveBeenCalled();
      // not for ever: they can send it again
      expect(container.querySelector('[data-testid=paper-papers_payslips]')?.textContent).toContain('Send a new one');
   });
   it('a send being read: "Reading…", off; a read that needs a fix says the one thing', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: false, state: 'not_enough', code: 'short_history', days: 12 },
            { ...PAYSLIPS, done: false, state: 'reading' }
         ]
      };
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.textContent).toContain('Your history shows 12 days');
      expect(container.textContent).toContain('Send the last 30 days, or all of last month.');
      expect(container.textContent).toContain('Reading…');
      expect(sendButton()?.disabled).toBe(true);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('the reason goes with the check (a bill reason adds the bill)', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...HISTORY, done: true, state: 'done' }] };
      const reason = 'Our Meralco bill this month, due before my payday';
      await open(modalProps({ reason }));
      await submit();
      expect(papersCallsAtSend().map((c) => (c.args as { p_reason: string }).p_reason)).toContain(reason);
      // The amount goes with it: over $20 the history is two months.
      expect(papersCallsAtSend().every((c) => c.fn === 'my_papers_for' && Number((c.args as { p_amount?: number }).p_amount) > 0)).toBe(
         true
      );
   });
   it('"Emergency" + "A bill that can\u2019t wait": the check hears it is for a bill', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...HISTORY, done: true, state: 'done' }] };
      const reason = 'Emergency at home this month, due before my payday';
      keepSickAnswers('u-test', reason, { what_happened: 'bill', who: null, severity: null, more_costs: null, payer: null });
      try {
         await open(modalProps({ reason }));
         await submit();
         expect(papersCallsAtSend().map((c) => (c.args as { p_reason: string }).p_reason)).toContain(`${reason} / a bill that can't wait`);
      } finally {
         clearSickAnswers();
      }
   });
});

describe('papers step: paid in cash (20261215250000)', () => {
   const PAY_LANDS = {
      id: 'papers_pay_lands',
      label: 'Where your pay arrives',
      hint: 'The history of the account your pay goes into, showing your last payday'
   };
   it('"I\u2019m paid in cash" only on the pay row; the tap saves it and that row waits for the team; nothing else is loosened', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: true, state: 'done' },
            { ...PAYSLIPS, done: false, state: 'missing' },
            { ...PAY_LANDS, done: false, state: 'missing', cash: 'offer' }
         ]
      };
      supa.state.afterCash = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: true, state: 'done' },
            { ...PAYSLIPS, done: false, state: 'missing' },
            { ...PAY_LANDS, done: false, state: 'waiting_team', cash: 'said' }
         ]
      };
      const props = modalProps();
      await open(props);
      await submit();
      const links = container.querySelectorAll('[data-testid=paper-paid-cash]');
      expect(links.length).toBe(1);
      expect(container.querySelector('[data-testid=paper-papers_pay_lands] [data-testid=paper-paid-cash]')?.textContent).toBe(
         'I’m paid in cash'
      );
      await act(async () => (links[0] as HTMLButtonElement).click());
      for (let i = 0; i < 6; i++) await settle(40);
      expect(supa.rpcCalls.filter((c) => c.fn === 'say_paid_in_cash')).toHaveLength(1);
      const row = container.querySelector('[data-testid=paper-papers_pay_lands]');
      expect(row?.getAttribute('data-state')).toBe('waiting_team');
      expect(row?.textContent).toContain('Your request can go out without it.');
      expect(container.querySelector('[data-testid=paper-paid-cash]')).toBeNull();
      // The payslips are still missing: nothing else is loosened.
      expect(sendButton()?.disabled).toBe(true);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('an older database (no "cash" on the row): the paper is asked, the link is not shown', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...PAY_LANDS, done: false, state: 'missing' }] };
      await open(modalProps());
      await submit();
      expect(container.querySelector('[data-testid=paper-papers_pay_lands]')?.textContent).toContain('Add photo or PDF');
      expect(container.querySelector('[data-testid=paper-paid-cash]')).toBeNull();
   });
   it('paid in cash with the proof guard off: the request can go out', async () => {
      supa.state.papers = { on: true, park: false, papers: [{ ...PAY_LANDS, done: false, state: 'waiting_team', cash: 'said' }] };
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.textContent).toContain('Your request can go out without it.');
      expect(container.querySelector('[data-testid=paper-papers_pay_lands] input[type=file]')).toBeNull();
      expect(sendButton()?.disabled).toBe(false);
   });
   it('no link while that row is being read, waiting, or done', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: false, state: 'missing' },
            { ...PAY_LANDS, done: false, state: 'reading' }
         ]
      };
      await open(modalProps());
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      expect(container.querySelector('[data-testid=paper-paid-cash]')).toBeNull();
   });
});

describe('papers step: the pay arrives in another account (20261217200000)', () => {
   const row = (account: string) => ({
      id: 'papers_pay_lands',
      label: 'Where your pay arrives',
      hint: `The history of your ${account}, from 1 Dec to today`,
      from: '2026-12-01',
      cash: 'offer',
      done: false,
      state: 'missing'
   });
   const asks = (...papers: unknown[]) => ({ on: true, park: true, papers });
   const at = (id: string) => container.querySelector<HTMLButtonElement>(`[data-testid=${id}]`);
   const chip = (text: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('[data-testid=pay-account-picker] button')].find((b) => b.textContent === text);
   const tap = (el: HTMLElement | null | undefined) => act(async () => el!.click());
   const wait = async () => {
      for (let i = 0; i < 6; i++) await settle(40);
   };
   beforeEach(() => Object.assign(supa.state, { changeFails: false, afterChange: null }));

   it('"Not BPI? Change it": GCash is saved, a history we already hold is enough, and the request can go out', async () => {
      supa.state.papers = asks({ ...HISTORY, done: true, state: 'done' }, row('BPI'));
      supa.state.afterChange = asks({ ...HISTORY, done: true, state: 'done' });
      const props = modalProps();
      await open(props);
      await submit();
      expect(at('pay-account-change')?.textContent).toBe('Not BPI? Change it');
      await tap(at('pay-account-change'));
      // No cash here (the row has its own link), and BPI is not offered again.
      expect(chip('Cash')).toBeUndefined();
      await tap(chip('Bank'));
      expect(chip('BDO')).toBeDefined();
      expect(chip('BPI')).toBeUndefined();
      expect(at('pay-account-save')?.disabled).toBe(true);
      await tap(chip('GCash'));
      await tap(at('pay-account-save'));
      await wait();
      expect(supa.rpcCalls.filter((c) => c.fn === 'change_pay_account').map((c) => c.args)).toEqual([
         { p_where: 'gcash', p_account: null }
      ]);
      expect(container.querySelector('[data-testid=paper-papers_pay_lands]')).toBeNull();
      expect(sendButton()?.disabled).toBe(false);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('no history of the new account yet: that one is asked for, and the request still waits', async () => {
      supa.state.papers = asks(row('BPI'));
      supa.state.afterChange = asks(row('Maribank'));
      await open(modalProps());
      await submit();
      await tap(at('pay-account-change'));
      await tap(chip('Bank'));
      await tap(chip('Another one'));
      const box = container.querySelector<HTMLInputElement>('[data-testid=pay-route-bank-name] input')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'Maribank');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await tap(at('pay-account-save'));
      await wait();
      expect(supa.rpcCalls.find((c) => c.fn === 'change_pay_account')?.args).toEqual({ p_where: 'bank', p_account: 'Maribank' });
      expect(container.querySelector('[data-testid=paper-papers_pay_lands]')?.textContent).toContain('The history of your Maribank');
      expect(at('pay-account-change')?.textContent).toBe('Not Maribank? Change it');
      expect(sendButton()?.disabled).toBe(true);
   });
   it('not saved: it says so, the row stays, nothing goes out', async () => {
      supa.state.papers = asks(row('BPI'));
      supa.state.changeFails = true;
      await open(modalProps());
      await submit();
      await tap(at('pay-account-change'));
      await tap(chip('Maya'));
      await tap(at('pay-account-save'));
      await wait();
      expect(at('pay-account-picker')?.textContent).toContain('Couldn’t save');
      expect(sendButton()?.disabled).toBe(true);
   });
   it('no account named on the row, or the row waits for the team: no link', async () => {
      supa.state.papers = asks(
         { ...row('BPI'), hint: 'The history of the account your pay goes into, from 1 Dec to today' },
         { ...HISTORY, done: false, state: 'missing' }
      );
      await open(modalProps());
      await submit();
      expect(at('pay-account-change')).toBeNull();
   });
});

describe('papers step: no electric bill (20261217220000)', () => {
   const ELECTRIC = { id: 'papers_electric', label: 'Your electric bill', hint: 'The newest one, whole page. Another name on it is fine' };
   const type = async (value: string) => {
      const box = container.querySelector<HTMLTextAreaElement>('[data-testid=paper-no-bill-box] textarea')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, value);
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
   };
   const boxButton = () => container.querySelector<HTMLButtonElement>('[data-testid=paper-no-bill-box] button');
   const start = async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: true, state: 'done' },
            { ...ELECTRIC, done: false, state: 'missing', none: 'offer' }
         ]
      };
      await open(modalProps());
      await submit();
      await act(async () => container.querySelector<HTMLButtonElement>('[data-testid=paper-no-bill]')!.click());
   };
   const at = (id: string) => container.querySelector(`[data-testid=${id}]`);
   const noLastBill = () => act(async () => container.querySelector<HTMLButtonElement>('[data-testid=paper-no-last-bill]')!.click());
   it('"I don’t have one" asks for last month’s bill first: nothing is saved and the request waits', async () => {
      await start();
      const row = container.querySelector('[data-testid=paper-papers_electric]');
      expect(row?.textContent).toContain('Last month’s bill is fine too.');
      expect(row?.textContent).toContain('Add last month’s bill');
      expect(row?.textContent).not.toContain('Add photo or PDF');
      expect(at('paper-no-bill-box')).toBeNull();
      expect(supa.rpcCalls.filter((c) => c.fn === 'say_no_electric_bill')).toEqual([]);
      expect(sendButton()?.disabled).toBe(true);
      // Its button is the row's own upload: the same file picker, so the bill is sent as the electric bill.
      const picker = container.querySelector<HTMLInputElement>('[data-testid=paper-input-papers_electric]')!;
      let opened = 0;
      picker.click = () => void opened++;
      const add = [...row!.querySelectorAll('button')].find((b) => b.textContent?.includes('Add last month’s bill'))!;
      await act(async () => add.click());
      await settle(40);
      expect(opened).toBe(1);
      // No last month's bill either: now how they pay.
      await noLastBill();
      expect(at('paper-no-bill-box')).not.toBeNull();
      expect(at('paper-last-bill')).toBeNull();
      expect(row?.textContent).toContain('Add photo or PDF');
   });
   it('they say how they pay: saved, the row waits for the team with their words, and the request can go', async () => {
      supa.state.noBillOk = true;
      await start();
      await noLastBill();
      expect(sendButton()?.disabled).toBe(true);
      expect(boxButton()?.disabled).toBe(true);
      await type('I pay my landlord 800');
      await act(async () => boxButton()!.click());
      for (let i = 0; i < 6; i++) await settle(40);
      expect(supa.rpcCalls.filter((c) => c.fn === 'say_no_electric_bill').map((c) => c.args)).toEqual([{ p_how: 'I pay my landlord 800' }]);
      const row = container.querySelector('[data-testid=paper-papers_electric]');
      expect(row?.getAttribute('data-state')).toBe('waiting_team');
      expect(row?.textContent).toContain('I pay my landlord 800');
      expect(sendButton()?.disabled).toBe(false);
   });
   it('not saved: the words stay in the box and the request waits', async () => {
      supa.state.noBillOk = false;
      await start();
      await noLastBill();
      await type('Included in my rent');
      await act(async () => boxButton()!.click());
      await settle(60);
      expect(container.querySelector<HTMLTextAreaElement>('[data-testid=paper-no-bill-box] textarea')?.value).toBe('Included in my rent');
      expect(container.textContent).toContain('That didn’t send. Try again.');
      expect(sendButton()?.disabled).toBe(true);
   });
});

describe('papers step: whose name is on the bill (20261218020000)', () => {
   const ELECTRIC = { id: 'papers_electric', label: 'Your electric bill', hint: 'H', done: true, state: 'done' };
   const start = async (whose: object) => {
      supa.state.nameOk = true;
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: true, state: 'done' },
            { ...ELECTRIC, whose: { key: 'bills:bill', ...whose } }
         ]
      };
      await open(modalProps());
      await submit();
   };
   const wait = async () => {
      for (let i = 0; i < 5; i++) await settle(40);
   };
   const tap = async (who: string) => {
      await act(async () => container.querySelector<HTMLButtonElement>(`[data-testid=bill-who-${who}]`)!.click());
      await wait();
   };
   const type = async (id: string, value: string) => {
      const box = container.querySelector<HTMLInputElement>(`[data-testid=${id}]`)!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, value);
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
   };
   const save = () => container.querySelector<HTMLButtonElement>('[data-testid=bill-name-save]');
   const said = () => container.querySelector('[data-testid=bill-name-said]')?.textContent;
   const asked = () => supa.rpcCalls.filter((c) => c.fn === 'say_bill_name').map((c) => c.args);
   it('another name: one tap is the whole answer, and the request can go', async () => {
      await start({ read: true, name: 'Lorna Cruz' });
      expect(container.textContent).toContain('This is under Lorna Cruz. Who is that to you?');
      expect(sendButton()?.disabled).toBe(true);
      await tap('landlord');
      expect(asked()).toEqual([{ p_key: 'bills:bill', p_who: 'landlord', p_name: null, p_words: null }]);
      expect(said()).toContain('Lorna Cruz · My landlord');
      expect(sendButton()?.disabled).toBe(false);
   });
   it('someone else: in their words', async () => {
      await start({ read: true, name: 'Lorna Cruz' });
      await tap('other');
      expect([asked().length, save()?.disabled]).toEqual([0, true]);
      await type('bill-name-words', 'my aunt');
      await act(async () => save()!.click());
      await wait();
      expect(said()).toContain('Lorna Cruz · my aunt');
      expect(sendButton()?.disabled).toBe(false);
   });
   it('a name we could not read: they type it', async () => {
      await start({ read: false });
      expect(container.textContent).toContain('Whose name is on this bill?');
      await tap('parent');
      await type('bill-name-name', 'Rosa Cruz');
      await act(async () => save()!.click());
      await wait();
      expect(asked()).toEqual([{ p_key: 'bills:bill', p_who: 'parent', p_name: 'Rosa Cruz', p_words: null }]);
      expect(said()).toContain('Rosa Cruz · My parent');
   });
   it('not saved: says so, and they can tap again', async () => {
      await start({ read: true, name: 'Lorna Cruz' });
      supa.state.nameOk = false;
      await tap('parent');
      expect(container.textContent).toContain('That didn’t save. Try again.');
      expect(sendButton()?.disabled).toBe(true);
      supa.state.nameOk = true;
      await tap('parent');
      expect(sendButton()?.disabled).toBe(false);
   });
});
