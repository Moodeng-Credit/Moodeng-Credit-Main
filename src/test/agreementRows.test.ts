// The agreement in the sign-up as rows she opens: every word stays on the page, and what the loan costs is never hidden.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AGREEMENT_TEXT, parseAgreement } from '@/app/screen/deal/agreementText';
import FirstLoanDeal from '@/app/screen/deal/FirstLoanDeal';

vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const at = <T extends HTMLElement = HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
const tap = (id: string) => act(async () => at(id)?.click());
const open = () => [0, 1, 2, 3].map((i) => at(`agreement-row-${i}`)?.getAttribute('aria-expanded'));

beforeEach(async () => {
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   await act(async () =>
      root.render(h(FirstLoanDeal, { deal: { rate: null, text: AGREEMENT_TEXT } as never, lang: 'en', onDone: () => undefined, onBack: () => undefined }))
   );
   await tap('first-loan-next');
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
   it('opens with the cost showing; one row, then all of them', async () => {
      expect(open()).toEqual(['false', 'false', 'false', 'true']);
      await tap('agreement-row-1');
      expect(open()).toEqual(['false', 'true', 'false', 'true']);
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
