import { act, createElement, type ReactNode } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ functions: { invoke }, rpc })
}));

import { EarlyPayerMedal } from '@/components/feeDiscount/EarlyPayerMedal';
import { FeeDiscountLine, useFeeDiscountForRequest } from '@/components/feeDiscount/FeeDiscountLine';

// The two borrower cards: the fee line on the request form (F1) and the Early Payer medal (C1).
describe('fee discount cards', () => {
   let container: HTMLDivElement;
   let root: Root | null = null;

   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement('div');
      document.body.appendChild(container);
      invoke.mockReset();
      rpc.mockReset();
      vi.useFakeTimers();
   });
   afterEach(() => {
      const mounted = root;
      if (mounted) act(() => mounted.unmount());
      root = null;
      container.remove();
      vi.useRealTimers();
   });

   const render = async (node: ReactNode) => {
      const next = createRoot(container);
      root = next;
      await act(async () => {
         next.render(node);
      });
   };
   const unmount = () => {
      const mounted = root;
      if (mounted) act(() => mounted.unmount());
      root = null;
   };
   const settle = async (ms = 0) => {
      await act(async () => {
         await vi.advanceTimersByTimeAsync(ms);
      });
   };

   // The request form's wiring: the hook decides, the line shows.
   function Form({ amount, total, split = false }: { amount: number; total: number; split?: boolean }) {
      const discount = useFeeDiscountForRequest(amount, total, split, true);
      return createElement(
         'div',
         null,
         createElement('span', { 'data-testid': 'pay-back' }, `$${(total - discount).toFixed(2)}`),
         createElement(FeeDiscountLine, { amount, total, discount })
      );
   }
   const text = () => container.textContent ?? '';
   const line = () => container.querySelector('[data-testid="fee-discount-line"]');

   it('switch off: nothing is shown, the server is never asked for a quote, the form says $22', async () => {
      rpc.mockResolvedValue({ data: { enabled: false, available: false }, error: null });
      await render(createElement(Form, { amount: 20, total: 22 }));
      await settle(2000);
      expect(line()).toBeNull();
      expect(text()).toBe('$22.00');
      expect(invoke).not.toHaveBeenCalled();
      expect(rpc).toHaveBeenCalledTimes(1);
   });

   it('before the migration exists (the read fails): nothing is shown', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'does not exist' } });
      await render(createElement(Form, { amount: 20, total: 22 }));
      await settle(2000);
      expect(line()).toBeNull();
      expect(invoke).not.toHaveBeenCalled();
   });

   it('server says yes: fee $2 struck to $1, the tag, and they pay back $21', async () => {
      rpc.mockResolvedValue({ data: { enabled: true, available: true, amount: 1 }, error: null });
      invoke.mockResolvedValue({ data: { ok: true, amount: 1 }, error: null });
      await render(createElement(Form, { amount: 20, total: 22 }));
      expect(line()).toBeNull(); // not before the server answered
      await settle(700);
      expect(line()).not.toBeNull();
      expect(line()?.querySelector('s')?.textContent).toBe('$2');
      expect(container.querySelector('[data-testid="fee-discount-new-fee"]')?.textContent).toBe('$1');
      expect(text()).toContain('−$1 for paying early');
      expect(text()).toContain('Your discount is used on this loan.');
      expect(container.querySelector('[data-testid="pay-back"]')?.textContent).toBe('$21.00');
      expect(text()).not.toMatch(/wallet/i);
      expect(invoke).toHaveBeenCalledWith('confirm-loan-payment', { body: { action: 'fee_discount_quote', loanAmount: 20, total: 22, split: false } });
   });

   it('server says no (reserve empty): the normal fee, no line', async () => {
      rpc.mockResolvedValue({ data: { enabled: true, available: true, amount: 1 }, error: null });
      invoke.mockResolvedValue({ data: { ok: false, reason: 'reserve' }, error: null });
      await render(createElement(Form, { amount: 20, total: 22 }));
      await settle(700);
      expect(line()).toBeNull();
      expect(text()).toBe('$22.00');
   });

   it('a two-payment request is never asked about', async () => {
      rpc.mockResolvedValue({ data: { enabled: true, available: true, amount: 1 }, error: null });
      await render(createElement(Form, { amount: 80, total: 88, split: true }));
      await settle(2000);
      expect(invoke).not.toHaveBeenCalled();
      expect(line()).toBeNull();
   });

   it('the amount changes: the old answer is not shown for the new amount', async () => {
      rpc.mockResolvedValue({ data: { enabled: true, available: true, amount: 1 }, error: null });
      invoke.mockResolvedValue({ data: { ok: true, amount: 1 }, error: null });
      await render(createElement(Form, { amount: 20, total: 22 }));
      await settle(700);
      expect(line()).not.toBeNull();
      invoke.mockResolvedValue({ data: { ok: false, reason: 'fee_too_small' }, error: null });
      await act(async () => {
         root?.render(createElement(Form, { amount: 10, total: 11 }));
      });
      expect(line()).toBeNull(); // at once, before the new answer
      await settle(700);
      expect(line()).toBeNull();
      expect(text()).toBe('$11.00');
   });

   it('the medal: shown right after an early repayment earned one', async () => {
      rpc.mockResolvedValue({
         data: { enabled: true, available: true, earned_amount: 1, earned_at: new Date(Date.now() - 5000).toISOString() },
         error: null
      });
      await render(createElement(EarlyPayerMedal));
      await settle(0);
      expect(container.querySelector('[data-testid="early-payer-medal"]')).not.toBeNull();
      expect(text()).toContain('You paid early!');
      expect(text()).toContain('−$1 on your next fee');
      expect(text()).toContain('Use it within 60 days.');
      expect(text()).not.toMatch(/wallet/i);
   });

   it('the medal: nothing when the switch is off, nothing in preview, nothing for an old one', async () => {
      rpc.mockResolvedValue({ data: { enabled: false, available: false }, error: null });
      await render(createElement(EarlyPayerMedal));
      await settle(0);
      expect(text()).toBe('');
      unmount();

      rpc.mockClear();
      await render(createElement(EarlyPayerMedal, { isPreview: true }));
      await settle(0);
      expect(rpc).not.toHaveBeenCalled();
      expect(text()).toBe('');
      unmount();

      rpc.mockResolvedValue({
         data: { enabled: true, available: true, earned_amount: 1, earned_at: new Date(Date.now() - 3 * 86400000).toISOString() },
         error: null
      });
      await render(createElement(EarlyPayerMedal));
      await settle(0);
      expect(text()).toBe('');
   });
});
