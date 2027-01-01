// "Which do you use most?" (George, 2026-12-30): WhatsApp or Viber and the number, the last question of a loan request. It must
// never hold a request up. Everyone and every number here is made up. The frame is the one of idCheckLast.test.ts.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { secondContactLine } from '@/app/admin/user/secondContactApi';
import { redactBody } from '@/lib/analytics/replayMasking';
import { secondContactDigits, secondContactLink, showSecondContact } from '@/lib/secondContact';
import LoanRequestModal from '@/views/dashboard/components/LoanRequestModal';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// The first step loads its screen on demand: on a busy machine that alone can pass the usual 5 seconds.
vi.setConfig({ testTimeout: 30_000 });

const supa = vi.hoisted(() => {
   const state = {
      papers: { on: false } as unknown,
      videos: null as unknown,
      asks: true as unknown,
      asksFails: false,
      save: 'ok' as 'ok' | 'fails' | 'refused' | 'never'
   };
   const saved: unknown[] = [];
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string, args?: unknown) => {
      if (fn === 'second_contact_asks_me')
         return state.asks === 'never'
            ? new Promise(() => undefined)
            : Promise.resolve(state.asksFails ? { data: null, error: { message: 'no such function' } } : { data: state.asks, error: null });
      if (fn === 'save_my_second_contact') {
         saved.push(args);
         if (state.save === 'never') return new Promise(() => undefined);
         return Promise.resolve(
            state.save === 'fails' ? { data: null, error: { message: 'down' } } : { data: state.save === 'ok', error: null }
         );
      }
      return Promise.resolve({
         data: fn === 'my_papers' || fn === 'my_papers_for' ? state.papers : fn === 'my_video_questions' ? state.videos : null,
         error: null
      });
   };
   const client = new Proxy({} as Record<string, unknown>, { get: (_t, p) => (p === 'rpc' ? rpc : chain) });
   return { state, saved, client };
});
const idCheck = vi.hoisted(() => ({ open: vi.fn() }));
const reasonCheck = vi.hoisted(() => ({ verdict: { ok: true, checked: true, hint: '', suggestion: '', category: '' } }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('react-redux', () => ({ useDispatch: () => vi.fn(), useSelector: () => null }));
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
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
   })) as unknown as typeof window.matchMedia;
   Object.assign(supa.state, { papers: { on: false }, videos: null, asks: true, asksFails: false, save: 'ok' });
   supa.saved.length = 0;
   vi.spyOn(console, 'error').mockImplementation(() => undefined);
   reasonCheck.verdict = { ok: true, checked: true, hint: '', suggestion: '', category: '' };
   idCheck.open.mockClear();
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
const step = () => at('second-contact-step');
const pick = (app: 'whatsapp' | 'viber') => tap(container.querySelector(`input[value=${app}]`));
const field = () => container.querySelector<HTMLInputElement>('#second-contact-number');
const type = async (value: string) => {
   const input = field() as HTMLInputElement;
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === text) ?? null;

describe('the number, as it will be saved', () => {
   it('reads every way people write a Philippine number', () => {
      for (const raw of ['0917 000 0001', '917-000-0001', '+63 917 000 0001', '+63 0917 000 0001', '639170000001', '0063 917 000 0001'])
         expect(secondContactDigits(raw), raw).toBe('639170000001');
      expect(showSecondContact('639170000001')).toBe('+63 917 000 0001');
   });
   it('a digit missing or too many, a landline, or nothing: not a number', () => {
      for (const raw of ['', '+63 ', '+63 917 000 000', '0917 000 00011', '+63 2 8000 0001', '12345678', 'abc', '+0123456789'])
         expect(secondContactDigits(raw), raw).toBeNull();
   });
   it('another country with its own code', () => {
      expect(secondContactDigits('+971 50 000 0001')).toBe('971500000001');
      expect(secondContactDigits('00971500000001')).toBe('971500000001');
      expect(secondContactDigits('+1234567')).toBeNull();
      expect(secondContactDigits('+1234567890123456')).toBeNull();
   });
   it('opens the app they named', () => {
      expect(secondContactLink('whatsapp', '639170000001')).toBe('https://wa.me/639170000001');
      expect(secondContactLink('viber', '639170000001')).toBe('viber://chat?number=%2B639170000001');
   });
});

describe('when it is asked', () => {
   it('last, right before the request goes out; the number is shown back and saved, then it is sent', async () => {
      const props = await open(VERIFIED);
      await send();
      expect(step()).not.toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
      expect(field()).toBeNull();
      expect(button('Continue')).toBeNull();
      await pick('viber');
      expect(field()?.value).toBe('+63 ');
      await type('0917 000 0001');
      expect(step()?.textContent).toContain('We’ll save +63 917 000 0001');
      await tap(button('Continue'));
      expect(supa.saved).toEqual([{ p_app: 'viber', p_number: '639170000001' }]);
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it('after the papers and the video questions, and before the ID check', async () => {
      supa.state.papers = papers('waiting_team');
      supa.state.videos = { on: true, state: 'none' };
      const props = await open(NEW);
      await send();
      expect(at('papers-send')?.textContent).toBe('Send request');
      await tap(at('papers-send'));
      expect(step()).toBeNull();
      await tap(container.querySelector('#answered'));
      expect(step()).not.toBeNull();
      expect(idCheck.open).not.toHaveBeenCalled();
      await tap(button('I use neither'));
      expect(supa.saved).toEqual([{ p_app: 'none', p_number: null }]);
      expect(idCheck.open).toHaveBeenCalledTimes(1);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('a wrong number: said under the field, nothing saved', async () => {
      const props = await open(VERIFIED);
      await send();
      await pick('whatsapp');
      await type('+63 917 000');
      await tap(button('Continue'));
      expect(step()?.textContent).toContain('Check the number');
      expect(supa.saved).toEqual([]);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
   it('Back: the terms again, nothing saved', async () => {
      const props = await open(VERIFIED);
      await send();
      await tap(button('Back'));
      expect(step()).toBeNull();
      expect(container.querySelector('#borrow-amount')).not.toBeNull();
      expect(supa.saved).toEqual([]);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
});

describe('it never holds a request up', () => {
   it.each([
      ['the server says no', { asks: false }],
      ['no answer yet', { asks: 'never' }],
      ['the check fails', { asksFails: true }]
   ])('%s: sent without it', async (_name, state) => {
      Object.assign(supa.state, state);
      const props = await open(VERIFIED);
      await send();
      expect(step()).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it.each(['fails', 'refused'] as const)('saving %s: sent all the same, and not asked twice', async (save) => {
      supa.state.save = save;
      const props = await open(VERIFIED);
      await send();
      await tap(button('I use neither'));
      expect(step()).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      expect(console.error).toHaveBeenCalled();
   });
   it('saving never answers: sent after 6 seconds', async () => {
      supa.state.save = 'never';
      const props = await open(VERIFIED);
      await send();
      await tap(button('I use neither'));
      expect(props.handleSubmit).not.toHaveBeenCalled();
      await settle(6200);
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it('a request that sends itself (back from the ID check) is not stopped by it', async () => {
      const props = await open(VERIFIED, { resume: back(), autoSubmit: true });
      await wait();
      expect(step()).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });
   it('Indonesia: not even asked of the server', async () => {
      await open({ ...VERIFIED, market: 'ID' }, { idLoanRules: { amounts: [5, 10], termDays: [7, 14], maxTermDays: 14 } });
      expect(container.textContent).not.toContain('WhatsApp or Viber');
   });
});

describe('the team side', () => {
   const row = { second_contact_app: 'whatsapp', second_contact_number: '639170000001', second_contact_checked_at: null };
   it('says the app, the number, and whether it was checked', () => {
      expect(secondContactLine(row)).toMatchObject({
         label: 'Second contact: WhatsApp',
         value: '+63 917 000 0001',
         href: 'https://wa.me/639170000001',
         note: 'not checked yet'
      });
      expect(secondContactLine({ ...row, second_contact_checked_at: '2026-12-31T00:00:00Z' })?.note).toBe('checked');
      expect(secondContactLine({ ...row, second_contact_app: 'viber' })?.href).toBe('viber://chat?number=%2B639170000001');
      const checked = { ...row, second_contact_checked_at: '2026-12-31T00:00:00Z' };
      expect(secondContactLine(checked)?.title).toBe('A WhatsApp message from this number has reached us');
      expect(secondContactLine({ ...checked, second_contact_app: 'viber' })?.title).toBe('A Viber message from this number has reached us');
   });
   it('never answered: no line; neither: said so', () => {
      expect(secondContactLine(null)).toBeNull();
      expect(secondContactLine({ second_contact_app: null, second_contact_number: null, second_contact_checked_at: null })).toBeNull();
      expect(secondContactLine({ ...row, second_contact_app: 'none', second_contact_number: null })?.value).toContain('neither');
   });
   it('the number stays out of recordings', () => {
      expect(redactBody('{"p_app":"viber","p_number":"639170000001"}', '/rest/v1/rpc/save_my_second_contact')).toBe('[redacted body]');
      expect(String(redactBody('[{"id":"u","second_contact_number":"639170000001"}]', '/rest/v1/users'))).not.toContain('639170000001');
   });
});
