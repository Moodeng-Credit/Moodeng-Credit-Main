// While a paper waits to be read, the loan form says so once and offers no send that cannot go out: no papers step
// with a live "Send request", the papers they sent show as received, and "OK" keeps the filled request for when they come
// back. Made-up people only.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const ELECTRIC = { id: 'papers_electric', label: 'Your electric bill', hint: 'The newest one, whole page' };
const TIER = { min: 1, months: 0, fresh: false, autoApprove: true, maxShare: null, balance: false, liveCall: false };
const sentAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
/** get_income_doc_requirement: their newest paper is in the waiting line, and nothing useful is on file. */
const WAITING = () => ({
   tiers: [TIER],
   doc: null,
   latest: { id: 'doc-1', created_at: sentAgo(20), read: false, failed: false, waiting: true, useful: false },
   last_funded_at: null
});
/** The same paper, read and good enough. */
const READ = () => ({
   tiers: [TIER],
   doc: { created_at: sentAgo(20), months: 1, read: true, approved: false },
   latest: { id: 'doc-1', created_at: sentAgo(20), read: true, failed: false, waiting: false, useful: true },
   last_funded_at: null
});

const supa = vi.hoisted(() => {
   const state = { asked: 0, papers: null as unknown, facts: null as unknown };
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
      if (fn === 'my_papers' || fn === 'my_papers_for') {
         state.asked += 1;
         return Promise.resolve({ data: state.papers, error: null });
      }
      if (fn === 'get_income_doc_requirement') return Promise.resolve({ data: state.facts, error: null });
      return Promise.resolve({ data: null, error: null });
   };
   const client = new Proxy({} as Record<string, unknown>, {
      get(_t, p) {
         if (p === 'rpc') return rpc;
         return chain;
      }
   });
   return { state, client };
});
const nav = vi.hoisted(() => ({ go: vi.fn() }));
vi.mock('@/views/dashboard/components/ContactsStep', () => ({
   default: () => h('div', { 'data-testid': 'contacts-step-stub' }, 'How can we reach you')
}));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('react-redux', () => ({ useDispatch: () => vi.fn(), useSelector: () => null }));
vi.mock('react-router-dom', () => ({
   useNavigate: () => nav.go,
   useLocation: () => ({ pathname: '/request-board', search: '' }),
   Link: () => null
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/verification/VerifyYourselfModal', () => ({ useVerifyYourself: () => ({ open: vi.fn(), modal: null }) }));
vi.mock('@/lib/useUsdcRate', () => ({ useUsdcRate: () => 58 }));
vi.mock('@/hooks/useIncomeAsk', () => ({
   useIncomeAsk: () => ({ dashboard: false, loanRequest: false, required: false, reason: null })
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
   supa.state.papers = { on: false };
   supa.state.facts = null;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const USER = {
   id: 'u-test',
   username: 'tester',
   email: 'tester@example.test',
   market: 'PH',
   loanAccessStatus: 'approved',
   hasMessengerLink: true,
   whatsappVerified: true,
   profession: 'Cashier'
} as never;
const modalProps = (extra: Record<string, unknown> = {}) => ({
   clickOutsideRef: { current: null },
   isOpen: true,
   onClose: vi.fn(),
   showVerify: false,
   user: USER,
   loanAmount: '20',
   setLoanAmount: vi.fn(),
   totalRepaymentAmount: '22',
   setTotalRepaymentAmount: vi.fn(),
   reason: 'Rice and school fees for my two kids before the next payday',
   setReason: vi.fn(),
   days: '2026-12-30',
   today: '2026-11-30',
   handleDays: vi.fn(),
   handleSubmit: vi.fn(),
   isSubmitting: false,
   availableCreditLimit: 20,
   startOnReferralStep: false,
   requireBorrowerContextStep: false,
   loanFlow: 'approval',
   onLeaveForDocuments: vi.fn(),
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
const buttons = () => [...container.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
const okButton = () => container.querySelector('[data-testid=paper-wait-ok]') as HTMLButtonElement | null;
const ALL_SENT = {
   on: true,
   park: true,
   papers: [
      { ...HISTORY, done: true, state: 'done' },
      { ...PAYSLIPS, done: false, state: 'waiting_team', wait: 'claude' },
      { ...ELECTRIC, done: false, state: 'waiting_team', none: 'said' }
   ]
};

describe('the loan form while a paper waits to be read', () => {
   it('everything is sent: no papers step with a "Send request", one screen that says we have it', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = WAITING();
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      expect(container.querySelector('[data-testid=papers-send]')).toBeNull();
      const text = container.textContent ?? '';
      expect(text).toContain('We have your paper');
      expect(text).toMatch(/We will message you when you can finish your request\. Please don’t send it again\./);
      expect(text).not.toContain('a few times a day');
      expect(props.handleSubmit).not.toHaveBeenCalled();
      // One button, and it sends nothing.
      expect(okButton()?.textContent).toBe('OK');
      for (const label of buttons()) expect(label).not.toMatch(/Send request|Send proof of income|Add photo or PDF|Send a new one/);
   });

   it('the papers they sent show as received; what they only told us is not called a paper we have', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = WAITING();
      await open(modalProps());
      await submit();
      const list = container.querySelector('[data-testid=papers-we-have]');
      expect(list).not.toBeNull();
      const rows = [...(list?.querySelectorAll('li') ?? [])].map((li) => li.textContent);
      expect(rows).toEqual(['One month of GCash or bank historyWe have this', 'Payslips for the whole monthWe have this']);
      expect(list?.querySelector('button, input, a')).toBeNull();
   });

   it('"OK" keeps the filled request for when they come back, and takes them Home', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = WAITING();
      const props = modalProps();
      await open(props);
      await submit();
      await act(async () => okButton()?.click());
      expect(props.onLeaveForDocuments).toHaveBeenCalledTimes(1);
      expect(nav.go).toHaveBeenCalledWith('/dashboard');
      // Closing the form the usual way would throw the filled request away.
      expect(props.onClose).not.toHaveBeenCalled();
   });

   it('nobody keeps the request (a preview): "OK" only closes', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = WAITING();
      const props = modalProps({ onLeaveForDocuments: undefined });
      await open(props);
      await submit();
      await act(async () => okButton()?.click());
      expect(props.onClose).toHaveBeenCalledTimes(1);
      expect(nav.go).not.toHaveBeenCalled();
   });

   it('a paper is still missing: the papers step, as before (their turn)', async () => {
      supa.state.papers = {
         on: true,
         park: true,
         papers: [
            { ...HISTORY, done: false, state: 'missing' },
            { ...PAYSLIPS, done: false, state: 'waiting_team', wait: 'claude' }
         ]
      };
      supa.state.facts = WAITING();
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      expect(container.querySelector('[data-testid=paper-wait-ok]')).toBeNull();
      expect((container.querySelector('[data-testid=papers-send]') as HTMLButtonElement).disabled).toBe(true);
   });

   it('the paper was read meanwhile: the papers step and its "Send request" are as before', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...PAYSLIPS, done: false, state: 'waiting_team' }] };
      supa.state.facts = READ();
      const props = modalProps();
      await open(props);
      await submit();
      expect(container.querySelector('[data-testid=papers-step]')).not.toBeNull();
      const send = container.querySelector('[data-testid=papers-send]') as HTMLButtonElement;
      expect(send.disabled).toBe(false);
      await act(async () => send.click());
      for (let i = 0; i < 10; i++) await settle(40);
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });

   it('back on the board with the kept request while it still waits: the same screen by itself, nothing sent', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = WAITING();
      const onAutoSubmitStarted = vi.fn();
      const props = modalProps({ autoSubmit: true, onAutoSubmitStarted });
      await open(props);
      for (let i = 0; i < 10; i++) await settle(40);
      expect(onAutoSubmitStarted).toHaveBeenCalledTimes(1);
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      expect(okButton()).not.toBeNull();
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });

   it('back on the board after the read, nothing else to do: the kept request goes out by itself', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = READ();
      const props = modalProps({ autoSubmit: true, onAutoSubmitStarted: vi.fn() });
      await open(props);
      for (let i = 0; i < 10; i++) await settle(40);
      expect(container.querySelector('[data-testid=papers-step]')).toBeNull();
      expect(okButton()).toBeNull();
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });

   it('the first screen does not say the amount "needs proof of income" while we hold their paper', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = WAITING();
      await open(modalProps());
      expect(container.textContent).not.toContain('This amount needs proof of income');
      // Nothing on file at all: the line is there, as before.
      await act(async () => root.unmount());
      root = createRoot(container);
      supa.state.facts = { tiers: [TIER], doc: null, latest: null, last_funded_at: null };
      await open(modalProps());
      expect(container.textContent).toContain('This amount needs proof of income');
   });
});

// George, 2026-12-31: send now, held until the papers are read (get_income_doc_requirement hold_unread).
describe('the server holds a request until we have read its papers', () => {
   const HELD = () => ({ ...WAITING(), hold_unread: true });
   const sendFromPapers = async (props: ReturnType<typeof modalProps>) => {
      await open(props);
      await submit();
      const send = container.querySelector('[data-testid=papers-send]') as HTMLButtonElement;
      expect(send.disabled).toBe(false);
      await act(async () => send.click());
      for (let i = 0; i < 10; i++) await settle(40);
   };

   it('their paper is only not read yet: the papers step, and "Send request" sends it', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = HELD();
      const props = modalProps();
      await sendFromPapers(props);
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      expect(okButton()).toBeNull();
      expect(container.textContent).not.toContain('We have your paper');
   });

   it('sent a minute ago and still being read: it goes too', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = { ...HELD(), latest: { ...HELD().latest, created_at: sentAgo(1), waiting: false } };
      const props = modalProps();
      await sendFromPapers(props);
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
   });

   it('read and not enough: stopped here as before, nothing is sent', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...HISTORY, done: true, state: 'done' }] };
      supa.state.facts = { ...HELD(), latest: { ...HELD().latest, read: true, waiting: false } };
      const props = modalProps();
      await open(props);
      await submit();
      expect(props.handleSubmit).not.toHaveBeenCalled();
      expect(container.textContent).toContain('Last step: your income');
   });

   it('nothing sent at all: stopped here as before', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...HISTORY, done: true, state: 'done' }] };
      supa.state.facts = { ...HELD(), latest: null };
      const props = modalProps();
      await open(props);
      await submit();
      expect(props.handleSubmit).not.toHaveBeenCalled();
      expect(container.textContent).toContain('Last step: your income');
   });

   it('another paper is still missing: "Send request" stays off', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...HISTORY, done: false, state: 'missing' }, ALL_SENT.papers[1]] };
      supa.state.facts = HELD();
      const props = modalProps();
      await open(props);
      await submit();
      expect((container.querySelector('[data-testid=papers-send]') as HTMLButtonElement).disabled).toBe(true);
      expect(props.handleSubmit).not.toHaveBeenCalled();
   });
});

describe('while the loan form works, it says so and takes no second send', () => {
   const cover = () => container.querySelector('[data-testid=sending-cover]');
   const formButton = () => container.querySelector('form button[type=submit]') as HTMLButtonElement;

   it('looking up their papers: the button says "Checking..." and a second tap asks nothing again', async () => {
      supa.state.papers = ALL_SENT;
      supa.state.facts = WAITING();
      await open(modalProps());
      const form = container.querySelector('form') as HTMLFormElement;
      const tap = () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const before = supa.state.asked;
      act(() => {
         tap();
         tap();
      });
      expect(formButton().disabled).toBe(true);
      expect(formButton().textContent).toBe('Checking...');
      act(() => void tap());
      expect(supa.state.asked - before).toBe(1);
      for (let i = 0; i < 6; i++) await settle(40);
      expect(container.textContent).toContain('We have your paper');
   });

   it('the request goes out: the card is covered, whatever step it was sent from', async () => {
      await open(modalProps());
      expect(cover()).toBeNull();
      await open(modalProps({ isSubmitting: true }));
      expect(cover()?.textContent).toContain('Sending your request…');
      expect(cover()?.textContent).toContain('No need to tap again');
      expect(formButton()?.disabled ?? true).toBe(true);
   });

   it('sent from the papers step: covered until it is out, the terms never come back with a live button', async () => {
      supa.state.papers = { on: true, park: true, papers: [{ ...PAYSLIPS, done: false, state: 'waiting_team' }] };
      supa.state.facts = READ();
      const props = modalProps();
      await open(props);
      await submit();
      await act(async () => (container.querySelector('[data-testid=papers-send]') as HTMLButtonElement).click());
      if (!props.handleSubmit.mock.calls.length) expect(cover()).not.toBeNull();
      for (let i = 0; i < 6; i++) await settle(40);
      expect(props.handleSubmit).toHaveBeenCalledTimes(1);
      expect(cover()).toBeNull();
   });
});

describe('the repayment date', () => {
   it('a second quick tap neither closes the calendar nor picks a day; later, a day and "Use" do', async () => {
      const handleDays = vi.fn();
      const now = vi.spyOn(Date, 'now');
      const start = Date.now();
      await open(modalProps({ handleDays }));
      const sheet = () => container.querySelector('[data-testid=repay-sheet]') as HTMLElement | null;
      const chosen = () => sheet()?.querySelector('[data-selected]')?.getAttribute('data-day');
      const other = () => sheet()?.querySelector('[role=gridcell]:not([data-selected]) button:not([aria-disabled])') as HTMLButtonElement;
      const use = () => sheet()?.querySelector('[data-testid=repay-day-use]') as HTMLButtonElement;
      now.mockReturnValue(start);
      await act(async () => (container.querySelector('#repaymentDate') as HTMLElement).click());
      expect(sheet()).not.toBeNull();
      const before = chosen();
      handleDays.mockClear();
      now.mockReturnValue(start + 180);
      await act(async () => other().click());
      await act(async () => use().click());
      await act(async () => (container.querySelector('[data-testid=repay-scrim]') as HTMLElement).click());
      expect(sheet()).not.toBeNull();
      expect(chosen()).toBe(before);
      expect(handleDays).not.toHaveBeenCalled();
      now.mockReturnValue(start + 900);
      const day = other().getAttribute('data-date');
      await act(async () => other().click());
      // Not in the form yet: the sheet has one button for that.
      expect(handleDays).not.toHaveBeenCalled();
      await act(async () => use().click());
      expect(handleDays).toHaveBeenCalledWith({ target: { value: day } });
      now.mockRestore();
   });
});
