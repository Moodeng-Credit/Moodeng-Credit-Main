// The agreement in the sign-up as rows she opens: every word stays on the page, and what the loan costs is never hidden.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AGREEMENT_TEXT, parseAgreement } from '@/app/screen/deal/agreementText';
import FirstLoanDeal from '@/app/screen/deal/FirstLoanDeal';

const steps = vi.hoisted(() => ({ track: vi.fn(), back: vi.fn() }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: steps.track }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const at = <T extends HTMLElement = HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
const tap = (id: string) => act(async () => at(id)?.click());
const open = () => [0, 1, 2, 3].map((i) => at(`agreement-row-${i}`)?.getAttribute('aria-expanded'));

beforeEach(async () => {
   steps.track.mockClear();
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   await act(async () =>
      root.render(h(FirstLoanDeal, { deal: { rate: 58, text: AGREEMENT_TEXT } as never, lang: 'en', onDone: () => undefined, onBack: steps.back }))
   );
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('the agreement as rows', () => {
   it('has every saved line, word for word and in order, in both languages', async () => {
      for (const lang of ['en', 'fil'] as const) {
         await tap(`agreement-lang-${lang}`);
         const lines = [...host.querySelectorAll('h2, li')].map((el) => el.textContent);
         expect(lines).toEqual(parseAgreement(AGREEMENT_TEXT[lang]).flatMap((g) => [g.heading, ...g.points]));
      }
   });
   it('what the loan costs stands above them, in the language she reads', async () => {
      const price = () => at('first-loan-price')?.textContent;
      for (const s of ['First loans are usually', '$15', '₱870', 'Fee (10%)', '+ $1.50', 'You pay back', '$16.50', '₱957', 'You pick the day: 7 to 31 days'])
         expect(price()).toContain(s);
      await tap('agreement-lang-fil');
      for (const s of ['Kadalasan, ang unang loan ay', '$15', 'Babayaran mo', '$16.50', '7 hanggang 31 araw']) expect(price()).toContain(s);
   });
   it('is counted as both steps once, the agreement last; Back leaves at once', async () => {
      await tap('agreement-row-0');
      expect(steps.track.mock.calls.map(([step]) => step)).toEqual(['first_loan', 'papers_agreement']);
      await tap('agreement-back');
      expect(steps.back).toHaveBeenCalledTimes(1);
   });
   it('all closed on arrival; one row, then all of them', async () => {
      expect(open()).toEqual(['false', 'false', 'false', 'false']);
      await tap('agreement-row-1');
      expect(open()).toEqual(['false', 'true', 'false', 'false']);
      expect(at('agreement-open-all')?.textContent).toBe('Open all');
      await tap('agreement-open-all');
      expect(open()).toEqual(['true', 'true', 'true', 'true']);
      expect(at('agreement-open-all')?.textContent).toBe('Close all');
      // The other language keeps the same rows open.
      await tap('agreement-row-0');
      await tap('agreement-lang-fil');
      expect(open()).toEqual(['false', 'true', 'true', 'true']);
   });
   it('still asks for a first and a last name', async () => {
      const box = at<HTMLInputElement>('agreement-name');
      const type = (v: string) =>
         act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, v);
            box?.dispatchEvent(new Event('input', { bubbles: true }));
         });
      await type('Maria');
      expect(at<HTMLButtonElement>('agreement-sign')?.disabled).toBe(true);
      await type('Maria Santos');
      expect(at<HTMLButtonElement>('agreement-sign')?.disabled).toBe(false);
      expect(at('agreement-signature')?.textContent).toBe('Maria Santos');
   });
});
