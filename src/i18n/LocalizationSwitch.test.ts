import { act, createElement } from 'react';

import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocalizationDomBridge } from '@/i18n/LocalizationDomBridge';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// English from the start doesn't watch the page. This is the proof that switching language in the middle of a visit
// still works both ways, including for text that shows up after the switch. One test, in order: "nothing translated
// yet" is a fact about the whole page load.
const ENGLISH = 'View Borrower Details';
const add = (text: string) => {
   const p = document.createElement('p');
   p.textContent = text;
   p.title = text;
   document.body.appendChild(p);
   return p;
};
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

describe('switching language mid-visit', () => {
   afterEach(() => vi.restoreAllMocks());

   it('English watches nothing; Filipino translates old and new text; back in English everything returns', async () => {
      const observe = vi.spyOn(MutationObserver.prototype, 'observe');
      const watchesBody = () => observe.mock.calls.filter(([target]) => target === document.body).length;
      const before = add(ENGLISH);
      const root = createRoot(document.createElement('div'));
      const show = (locale: 'en' | 'fil') => act(async () => root.render(createElement(LocalizationDomBridge, { locale })));

      await show('en');
      expect(watchesBody()).toBe(0);
      expect(before.textContent).toBe(ENGLISH);

      await show('fil');
      await vi.waitFor(() => expect(before.textContent).not.toBe(ENGLISH), { timeout: 20_000 });
      const filipino = before.textContent;
      expect(before.title).toBe(filipino);
      expect(watchesBody()).toBeGreaterThan(0);
      const during = add(ENGLISH);
      await settle();
      expect(during.textContent).toBe(filipino);
      // Taken off the page while in Filipino (a closed screen), put back later in English.
      during.remove();

      await show('en');
      expect(before.textContent).toBe(ENGLISH);
      expect(before.title).toBe(ENGLISH);
      document.body.appendChild(during);
      await settle();
      expect(during.textContent).toBe(ENGLISH);
      const after = add(ENGLISH);
      await settle();
      expect(after.textContent).toBe(ENGLISH);

      await show('fil');
      await vi.waitFor(() => expect(after.textContent).toBe(filipino));
      act(() => root.unmount());
   }, 60_000);
});
