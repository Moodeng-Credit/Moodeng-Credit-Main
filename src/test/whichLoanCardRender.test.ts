import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { whichLoanView } from '@/lib/whichLoan';
import WhichLoanCard from '@/views/dashboard/components/WhichLoanCard';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// The accessible fallback: press a handle once to arm it ("Tap again to choose"), again to choose.

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
   vi.useFakeTimers();
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

const knob = (choice: 'full' | 'small') => host.querySelector<HTMLButtonElement>(`[data-testid="which-loan-slide-${choice}"] button`);

describe('WhichLoanCard', () => {
   it('shows both options with the borrower amount, and the second press chooses', () => {
      const onChoose = vi.fn();
      act(() => root.render(createElement(WhichLoanCard, { view: whichLoanView({ amount: 20, full: 'grow' }, 'en'), onChoose })));
      expect(host.textContent).toContain('Which loan do you want?');
      expect(host.textContent).toContain('Borrow your full $20. Pay it back and it grows.');
      expect(host.textContent).toContain('Borrow less than $20. Your limit stays the same.');

      act(() => knob('small')?.click());
      expect(knob('small')?.getAttribute('aria-label')).toBe('A smaller loan: Tap again to choose');
      expect(onChoose).not.toHaveBeenCalled();
      // Arming the other one disarms this one.
      act(() => knob('full')?.click());
      expect(knob('small')?.getAttribute('aria-label')).toBe('A smaller loan: Slide to choose');
      act(() => knob('full')?.click());
      act(() => vi.runAllTimers());
      expect(onChoose).toHaveBeenCalledWith('full');
      expect(onChoose).toHaveBeenCalledTimes(1);
   });
   it('at the top: "My full limit", no Credit-building tag', () => {
      act(() => root.render(createElement(WhichLoanCard, { view: whichLoanView({ amount: 35, full: 'top' }, 'en'), onChoose: vi.fn() })));
      expect(host.textContent).toContain('My full limit');
      expect(host.textContent).toContain('Borrow your full $35.');
      expect(host.textContent).not.toContain('Credit-building');
      expect(host.textContent).not.toContain('grows');
   });
});
