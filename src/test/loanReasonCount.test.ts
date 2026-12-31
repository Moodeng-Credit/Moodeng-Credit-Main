// The loan reason: the line under the box counts exactly what the button checks, and the button leads to the box.
import { act, createElement, createRef, useState } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocalizationProvider } from '@/i18n/LocalizationProvider';
import { REASON_MIN_LENGTH, reasonLeft, reasonLength, reasonMissing } from '@/lib/reasonQuality';
import { BORROWER } from '@/test/loanFormRender.helper';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// What comes after the first screen is not part of this one.
vi.mock('@/views/dashboard/components/ContactsStep', () => ({ default: () => null, ContactsStep: () => null }));
vi.mock('@/lib/useUsdcRate', async (original) => ({ ...(await original<object>()), useUsdcRate: () => ({ value: 58, isLive: false }) }));
vi.mock('@/lib/loanReasonCheck', async (original) => ({
   ...(await original<object>()),
   checkLoanReason: () => new Promise(() => undefined)
}));
const { default: LoanRequestModal } = await import('@/views/dashboard/components/LoanRequestModal');
// The helper's stand-in, the one the form got.
const { default: posthog } = await import('posthog-js');
vi.spyOn(posthog, 'capture');
const noop = () => undefined;
const sent = vi.fn();

function Board() {
   const [reason, setReason] = useState('');
   return createElement(LoanRequestModal as never, {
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
      days: '2027-01-09',
      today: '2026-12-10',
      handleDays: noop,
      handleSubmit: (e: Event) => {
         e.preventDefault();
         sent();
      },
      isSubmitting: false,
      availableCreditLimit: 20,
      requireBorrowerContextStep: false,
      startOnReferralStep: false
   });
}

let root: Root;
let box: HTMLElement;
beforeEach(async () => {
   vi.stubEnv('PROD', true);
   vi.mocked(posthog.capture).mockClear();
   sent.mockClear();
   Element.prototype.scrollIntoView = noop;
   Element.prototype.scrollTo = noop;
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
   const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
   await act(async () =>
      root.render(
         createElement(
            QueryClientProvider,
            { client },
            createElement(MemoryRouter, null, createElement(LocalizationProvider, null, createElement(Board)))
         )
      )
   );
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
   vi.unstubAllEnvs();
});
const field = () => document.querySelector<HTMLTextAreaElement>('#reason')!;
const count = () => document.querySelector('#reason-count')?.textContent ?? '';
const example = () => document.querySelector('[data-testid="reason-example"]');
const alertText = () => field().parentElement?.querySelector('[role=alert]')?.textContent ?? '';
const type = (text: string) =>
   act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), text);
      field().dispatchEvent(new Event('input', { bubbles: true }));
   });
const tap = () => act(async () => document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
const events = (name: string) =>
   vi
      .mocked(posthog.capture)
      .mock.calls.filter(([e]) => e === name)
      .map(([, p]) => p as Record<string, unknown>);
const LONG = 'I need this to pay the school fees of my son on Friday';

describe('counting', () => {
   it('spaces around it do not count, the ones inside do', () => {
      expect(reasonLength('  a b  ')).toBe(3);
      expect(reasonMissing('  a b  ')).toBe(REASON_MIN_LENGTH - 3);
      expect(reasonMissing('x'.repeat(REASON_MIN_LENGTH))).toBe(0);
      expect(reasonLeft('x'.repeat(179))).toBeNull();
      expect(reasonLeft('x'.repeat(192))).toBe(8);
   });
});

describe('the reason box', () => {
   it('the count and the button agree at every length, trailing spaces included', async () => {
      for (const text of [LONG.slice(0, 1), LONG.slice(0, 28), `${LONG.slice(0, 28)}      `, `  ${LONG.slice(0, 39)}`]) {
         await type(text);
         const missing = REASON_MIN_LENGTH - text.trim().length;
         expect(count()).toBe(`${missing} more letter${missing === 1 ? '' : 's'}`);
         await tap();
         expect(alertText()).toBe(`${missing} more letter${missing === 1 ? '' : 's'}, in English.`);
      }
      const exact = LONG.slice(0, REASON_MIN_LENGTH);
      await type(exact);
      expect(count()).toBe('Long enough');
      await tap();
      // Forty is enough: the form goes on to its next step.
      expect(field()).toBeNull();
   });

   it('near the end it says what still fits', async () => {
      await type(
         `${LONG} and also for his books, his shoes and the bus to school every day of the week until I get paid again at the end of this month by my work, thank you so much for reading`.slice(
            0,
            190
         )
      );
      expect(count()).toBe('10 letters left');
   });

   it('the example is there only while the box is empty, and is not something to tap', async () => {
      const words = example()!.querySelector('[lang=en]')!.textContent!;
      expect(reasonMissing(words)).toBe(0);
      expect(example()!.closest('button,a,[role=button]')).toBeNull();
      expect(example()!.querySelector('button,a')).toBeNull();
      await act(async () => (example() as HTMLElement).click());
      expect(field().value).toBe('');
      await type('S');
      expect(example()).toBeNull();
   });

   it('tapping the button with a short reason puts them in the box, after what they wrote', async () => {
      await type('School fees');
      field().blur();
      await tap();
      expect(document.activeElement).toBe(field());
      expect(field().selectionStart).toBe('School fees'.length);
      expect(sent).not.toHaveBeenCalled();
      // They go on typing: the red line is gone and the count is back.
      await type('School fees of');
      expect([alertText(), count()]).toEqual(['', '26 more letters']);
   });

   it('tells how long it was and whether the next try passed, never the words', async () => {
      await type('School fees');
      await tap();
      expect(events('loan_form_validation_error')[0]).toMatchObject({
         reason: 'too_short',
         fields: ['reason'],
         reason_length: 11,
         reason_try: 1
      });
      expect(events('loan_reason_next_try')).toEqual([]);
      await type('School fees for my son');
      await tap();
      await type(LONG);
      await tap();
      expect(events('loan_reason_next_try')).toMatchObject([
         { passed: false, before: 'too_short', length_before: 11, length: 22, tries: 2 },
         { passed: true, before: 'too_short', length_before: 22, length: LONG.length, tries: 3 }
      ]);
      expect(JSON.stringify(vi.mocked(posthog.capture).mock.calls)).not.toContain('School fees');
   });
});
