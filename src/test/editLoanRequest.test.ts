// Edit a pending request (public.edit_loan_request): the sheet starts on the request's own terms, shows the new
// 10% total as you type, refuses a higher amount before calling the server, and saves the day as YYYY-MM-DD.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canEditLoanRequest } from '@/lib/editLoanRequest';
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
});

const render = (onSaved = vi.fn()) => {
   act(() => {
      root.render(h(EditLoanRequestModal, { loan, clickOutsideRef: { current: null }, onClose: vi.fn(), onSaved }));
   });
   return onSaved;
};

describe('EditLoanRequestModal', () => {
   it('starts on the request and shows the 10% total', () => {
      render();
      const amount = container.querySelector('input[type="number"]') as HTMLInputElement;
      const date = container.querySelector('input[type="date"]') as HTMLInputElement;
      expect(amount.value).toBe('20');
      expect(date.value).toBe(inDays(20));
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

describe('canEditLoanRequest', () => {
   it('only Philippines requests that are still open', () => {
      expect(canEditLoanRequest({ loanStatus: 'Requested', market: null, onHoldReason: undefined } as never)).toBe(true);
      expect(canEditLoanRequest({ loanStatus: 'Requested', market: 'ID', onHoldReason: undefined } as never)).toBe(false);
      expect(canEditLoanRequest({ loanStatus: 'Lent', market: null, onHoldReason: undefined } as never)).toBe(false);
      expect(canEditLoanRequest({ loanStatus: 'Requested', market: null, onHoldReason: 'id_payout_in_progress' } as never)).toBe(false);
   });
});
