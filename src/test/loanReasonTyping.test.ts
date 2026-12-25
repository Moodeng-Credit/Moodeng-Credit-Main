import { act, createElement, createRef, Profiler, useState } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { BORROWER } from '@/test/loanFormRender.helper';

// Typing the loan reason: the (very big) form is not drawn twice for each letter, and the box still grows with the text.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The live peso rate is not part of this test.
vi.mock('@/lib/useUsdcRate', async (original) => ({ ...(await original<object>()), useUsdcRate: () => ({ value: 58, isLive: false }) }));

// Nor is the AI check that starts when typing stops: it must not go off in a slow run.
vi.mock('@/lib/loanReasonCheck', async (original) => ({
   ...(await original<object>()),
   checkLoanReason: () => new Promise(() => undefined)
}));

const { default: LoanRequestModal } = await import('@/views/dashboard/components/LoanRequestModal');
const noop = () => undefined;
let draws = 0;

function Board() {
   const [reason, setReason] = useState('');
   const form = createElement(LoanRequestModal as never, {
      clickOutsideRef: createRef(),
      isOpen: true,
      onClose: noop,
      showVerify: false,
      user: BORROWER,
      loanAmount: '20',
      setLoanAmount: noop,
      totalRepaymentAmount: '22',
      setTotalRepaymentAmount: noop,
      reason,
      setReason,
      days: '30',
      today: '2026-12-10',
      handleDays: noop,
      handleSubmit: noop,
      isSubmitting: false,
      availableCreditLimit: 20,
      requireBorrowerContextStep: false,
      startOnReferralStep: false
   });
   // Told of every time the form, or anything in it, was drawn.
   return createElement(Profiler, { id: 'form', onRender: () => void (draws += 1) }, form);
}

let root: Root;
let box: HTMLElement;
let layouts = 0;
beforeEach(async () => {
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
   // One more line for every 20 letters, as a phone would lay it out.
   Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get(this: HTMLTextAreaElement) {
         layouts += 1;
         return 24 * (1 + Math.floor(this.value.length / 20));
      }
   });
   const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
   await act(async () =>
      root.render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(Board))))
   );
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
   delete (HTMLTextAreaElement.prototype as { scrollHeight?: number }).scrollHeight;
});

const field = () => document.querySelector<HTMLTextAreaElement>('#reason')!;
/** As a browser sends it: outside act(), so only what React does before the next paint has happened when it returns. */
const type = (text: string) => {
   const flags = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
   flags.IS_REACT_ACT_ENVIRONMENT = false;
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), text);
   field().dispatchEvent(new Event('input', { bubbles: true }));
   const height = field().style.height;
   flags.IS_REACT_ACT_ENVIRONMENT = true;
   return height;
};

it.each([
   ['too short to judge yet', 'School '],
   ['long enough, waiting for the check', 'I need this to buy school supplies and shoes for my two kids ']
])('%s: ten letters lay the page out ten times and do not draw the form twenty', async (_label, start) => {
   const settle = () => act(async () => undefined);
   type(start);
   await settle();
   for (const text of ['b', 'ba', 'b']) {
      type(start + text);
      await settle();
   }
   draws = 0;
   layouts = 0;
   for (let letters = 1; letters <= 10; letters++) {
      type(`${start}b${'a'.repeat(letters)}`);
      await settle();
   }
   expect(field().value).toBe(`${start}b${'a'.repeat(10)}`);
   expect(layouts).toBe(10);
   // React itself still looks at the form again after every second letter; a new state object each time made it every one.
   expect(draws).toBeLessThanOrEqual(17);
});

it('the box grows and shrinks with the text before anything is painted', () => {
   expect(type('x'.repeat(10))).toBe('24px');
   expect(type('x'.repeat(45))).toBe('72px');
   expect(type('x'.repeat(5))).toBe('24px');
});
