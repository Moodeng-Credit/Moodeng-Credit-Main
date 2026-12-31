// Edit a pending request (public.edit_loan_request): the sheet starts on the request's own terms, shows the new
// 10% total as you type, refuses a higher amount before calling the server, and saves the day as YYYY-MM-DD.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canEditLoanRequest } from '@/lib/editLoanRequest';
import { paydayDueDay, paydayDueSuggestion } from '@/lib/paydayDates';
import type { Loan } from '@/types/loanTypes';
import EditLoanRequestModal from '@/views/dashboard/components/EditLoanRequestModal';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
const reasonCheck = vi.hoisted(() => vi.fn());
vi.mock('@/lib/loanReasonCheck', () => ({ checkLoanReason: reasonCheck }));

const REASON = 'Rice and school supplies for my two kids until my salary comes in on the 15th.';
const inDays = (n: number) => {
   const d = new Date();
   const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
   return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const loan = {
   id: 'loan-1',
   loanStatus: 'Requested',
   loanAmount: 20,
   totalRepaymentAmount: 22,
   dueDate: `${inDays(20)}T00:00:00.000Z`,
   reason: REASON,
   borrowerUser: 'me'
} as unknown as Loan;

let container: HTMLDivElement;
let root: Root;

const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
   const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
   Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
   el.dispatchEvent(new Event('input', { bubbles: true }));
};
/** The day in the date field, YYYY-MM-DD. */
const dateValue = () => container.querySelector('#editRepaymentDate [data-day]')?.getAttribute('data-day');
const sheet = () => container.querySelector('[data-testid="repay-sheet"]');
const sheetDay = (day: string) => sheet()?.querySelector(`[data-date="${day}"]`) as HTMLButtonElement;
const useDay = () => sheet()?.querySelector('[data-testid="repay-day-use"]') as HTMLButtonElement;
/** Opens the calendar, past the moment in which a second tap still counts for the field. */
const openSheet = () => {
   act(() => (container.querySelector('#editRepaymentDate') as HTMLButtonElement).click());
   const later = Date.now() + 1000;
   vi.spyOn(Date, 'now').mockReturnValue(later);
};
const saveButton = () => [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Save')) as HTMLButtonElement;

beforeEach(() => {
   rpc.mockReset().mockResolvedValue({ error: null });
   reasonCheck.mockReset().mockResolvedValue({ ok: true, hint: '', category: 'good', suggestion: '', checked: true });
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
   vi.restoreAllMocks();
});

const render = (onSaved = vi.fn(), shown: Loan = loan) => {
   act(() => {
      root.render(h(EditLoanRequestModal, { loan: shown, clickOutsideRef: { current: null }, onClose: vi.fn(), onSaved }));
   });
   return onSaved;
};

describe('EditLoanRequestModal', () => {
   it('starts on the request and shows the 10% total', () => {
      render();
      const amount = container.querySelector('input[type="number"]') as HTMLInputElement;
      expect(amount.value).toBe('20');
      expect(dateValue()).toBe(inDays(20));
      expect(container.textContent).toContain('pay back $22.00');
   });

   it('a lower amount re-prices and saves through the server function', async () => {
      const onSaved = render();
      const amount = container.querySelector('input[type="number"]') as HTMLInputElement;
      act(() => setValue(amount, '15'));
      expect(container.textContent).toContain('pay back $16.50');
      await act(async () => saveButton().click());
      expect(rpc).toHaveBeenCalledWith('edit_loan_request', {
         p_loan_id: 'loan-1',
         p_loan_amount: 15,
         p_due_day: inDays(20),
         p_reason: REASON,
         p_split: false
      });
      // The reason didn't change, so no AI check.
      expect(reasonCheck).not.toHaveBeenCalled();
      expect(onSaved).toHaveBeenCalled();
   });

   it('a higher amount is refused before the server is asked', async () => {
      render();
      act(() => setValue(container.querySelector('input[type="number"]') as HTMLInputElement, '50'));
      await act(async () => saveButton().click());
      expect(rpc).not.toHaveBeenCalledWith('edit_loan_request', expect.anything());
      expect(container.textContent).toContain('only lower the amount');
   });

   it('a changed reason is checked and a weak one stops the save', async () => {
      reasonCheck.mockResolvedValue({ ok: false, hint: 'Say what the money is for.', category: 'vague', suggestion: '', checked: true });
      render();
      act(() => setValue(container.querySelector('textarea') as HTMLTextAreaElement, 'I need some money for things and stuff, thanks a lot.'));
      await act(async () => saveButton().click());
      expect(reasonCheck).toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalledWith('edit_loan_request', expect.anything());
      expect(container.textContent).toContain('Say what the money is for.');
   });

   it('shows the server message when the server refuses', async () => {
      rpc.mockResolvedValue({ error: { message: 'A moo-lender already funded this request, so it can\'t be changed.' } });
      const onSaved = render();
      await act(async () => saveButton().click());
      expect(onSaved).not.toHaveBeenCalled();
      expect(container.textContent).toContain('already funded');
   });
});

// The request's day is 20 days out. A payday 24 days out makes it a day off; a payday 19 days out makes it right.
describe('payday advice on the edit sheet', () => {
   const advice = () => container.querySelector('[data-testid="payday-date-advice"]');
   const use = () => container.querySelector('[data-testid="payday-date-use"]') as HTMLButtonElement;
   const openWith = async (info: unknown) => {
      rpc.mockImplementation(async (name: string) => (name === 'my_payday_due' ? { data: info, error: null } : { error: null }));
      render();
      // The payday read settles.
      await act(async () => undefined);
   };
   /** The day of the month `n` days from now: a payday whose day after is n + 1 days out. */
   const dayOfMonth = (n: number) => Number(inDays(n).slice(8));

   it('a day off their payday: says so, and one tap uses 2 days after payday', async () => {
      const payday = dayOfMonth(24);
      await openWith({ on: true, due: null, days: null, paydays: [payday], exact: true });
      const wanted = paydayDueSuggestion([payday], inDays(0), inDays(20)) as string;
      expect(advice()?.textContent).toContain('Right after payday is safer.');
      act(() => use().click());
      expect(dateValue()).toBe(wanted);
      expect(advice()).toBeNull();
      await act(async () => saveButton().click());
      expect(rpc).toHaveBeenCalledWith('edit_loan_request', expect.objectContaining({ p_due_day: wanted }));
   });

   it('it is advice only: their own day still saves', async () => {
      await openWith({ on: true, due: null, days: null, paydays: [dayOfMonth(24)], exact: true });
      expect(advice()).not.toBeNull();
      await act(async () => saveButton().click());
      expect(rpc).toHaveBeenCalledWith('edit_loan_request', expect.objectContaining({ p_due_day: inDays(20) }));
   });

   it('nothing when the day is 1 day after payday, the payday changes, is only an old range, or the switch is off', async () => {
      for (const info of [
         { on: true, due: null, days: null, paydays: [dayOfMonth(19)], exact: true },
         { on: true, due: null, days: null, paydays: [], exact: true },
         { on: true, due: null, days: null, paydays: [dayOfMonth(24)], exact: false },
         { on: false }
      ]) {
         await openWith(info);
         expect(advice(), JSON.stringify(info)).toBeNull();
         act(() => root.unmount());
         root = createRoot(container);
      }
   });
});

// Holidays and their birthday (George, 2026-12-31): the calendar shows them, says what they are, and never picks them.
describe('a holiday or their birthday on the edit sheet', () => {
   const says = () => sheet()?.querySelector('[role="status"]')?.textContent;
   const openWith = async (noDays: { day: string; why: string; name?: string }[]) => {
      const info = { on: true, due: null, days: null, paydays: [], exact: true, no_days: noDays };
      rpc.mockImplementation(async (name: string) => (name === 'my_payday_due' ? { data: info, error: null } : { error: null }));
      render();
      await act(async () => undefined);
   };

   it('a tap on one says which and picks nothing; a free day is used and saved', async () => {
      await openWith([
         { day: inDays(12), why: 'birthday' },
         { day: inDays(15), why: 'holiday', name: 'Rizal Day' }
      ]);
      openSheet();
      act(() => sheetDay(inDays(12)).click());
      expect(says()).toContain('is your birthday. Nobody pays that day.');
      act(() => sheetDay(inDays(15)).click());
      expect(says()).toContain('is Rizal Day. Nobody pays that day.');
      expect(sheet()?.querySelector('[data-selected]')?.getAttribute('data-day')).toBe(inDays(20));
      act(() => sheetDay(inDays(17)).click());
      act(() => useDay().click());
      expect(dateValue()).toBe(inDays(17));
      await act(async () => saveButton().click());
      expect(rpc).toHaveBeenCalledWith('edit_loan_request', expect.objectContaining({ p_due_day: inDays(17) }));
   });

   it('a request that is already on such a day opens on the next free one, and says why', async () => {
      await openWith([{ day: inDays(20), why: 'holiday', name: 'Rizal Day' }]);
      expect(dateValue()).toBe(inDays(21));
      expect(container.querySelector('[data-testid="repay-why"]')?.textContent).toContain('is Rizal Day, so you pay on');
   });
});

// 31 days at most (George, 2026-12-28; was 40): requests sent before that can be due later.
describe('a request due past the new limit', () => {
   const old = { ...loan, dueDate: `${inDays(40)}T00:00:00.000Z` } as Loan;

   it('opens on the day after their payday, and saves it', async () => {
      const paydays = [5, 20];
      rpc.mockImplementation(async (name: string) =>
         name === 'my_payday_due' ? { data: { on: true, due: null, days: null, paydays, exact: true }, error: null } : { error: null }
      );
      render(vi.fn(), old);
      await act(async () => undefined);
      const wanted = paydayDueDay(paydays, inDays(0)) as string;
      expect(wanted <= inDays(31)).toBe(true);
      expect(dateValue()).toBe(wanted);
      expect(container.querySelector('[data-testid="payday-date-advice"]')).toBeNull();
      await act(async () => saveButton().click());
      expect(rpc).toHaveBeenCalledWith('edit_loan_request', expect.objectContaining({ p_due_day: wanted }));
   });

   it('no payday on file: opens on day 31, and a later day is refused', async () => {
      render(vi.fn(), old);
      await act(async () => undefined);
      expect(dateValue()).toBe(inDays(31));
      openSheet();
      const last = [...(sheet()?.querySelectorAll('[data-date]:not([aria-disabled])') ?? [])].pop();
      expect(last?.getAttribute('data-date')).toBe(inDays(31));
      act(() => sheetDay(inDays(6))?.click());
      expect(sheet()?.querySelector('[role="status"]')?.textContent).toContain('Pick a day from');
      act(() => useDay().click());
      expect(dateValue()).toBe(inDays(31));
   });
});

describe('canEditLoanRequest', () => {
   it('only Philippines requests that are still open', () => {
      expect(canEditLoanRequest({ loanStatus: 'Requested', market: null, onHoldReason: undefined } as never)).toBe(true);
      expect(canEditLoanRequest({ loanStatus: 'Requested', market: 'ID', onHoldReason: undefined } as never)).toBe(false);
      expect(canEditLoanRequest({ loanStatus: 'Lent', market: null, onHoldReason: undefined } as never)).toBe(false);
      expect(canEditLoanRequest({ loanStatus: 'Requested', market: null, onHoldReason: 'id_payout_in_progress' } as never)).toBe(false);
   });
});
