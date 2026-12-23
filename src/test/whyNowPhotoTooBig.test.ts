import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_BYTES } from '@/app/documents/incomeDocUpload';
import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { WHY_NOW_MORE_LABEL, WHY_NOW_PHOTO_TOO_BIG } from '@/lib/whyNowCopy';
import WhyNowStep from '@/views/dashboard/components/WhyNowStep';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const photo = (name: string, size: number) => {
   const file = new File(['x'], name, { type: 'image/jpeg' });
   Object.defineProperty(file, 'size', { value: size });
   return file;
};

let container: HTMLDivElement;
let root: Root;
const pick = async (file: File) => {
   const input = container.querySelector<HTMLInputElement>('input[type="file"]:not([capture])');
   Object.defineProperty(input, 'files', { value: [file], configurable: true });
   await act(async () => {
      input?.dispatchEvent(new Event('change', { bubbles: true }));
   });
};
const alert = () => container.querySelector('[role="alert"]')?.textContent;

beforeEach(() => {
   container = document.body.appendChild(document.createElement('div'));
   root = createRoot(container);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('"Why now?" photo over the size limit', () => {
   for (const question of [null, 'repay_plan'] as const) {
      it(`${question ? 'short' : 'full'} card: says it, and the next pick clears it`, async () => {
         await act(async () => root.render(createElement(WhyNowStep, { onNext: vi.fn(), question })));
         if (question) {
            const more = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(WHY_NOW_MORE_LABEL));
            await act(async () => more?.click());
         }
         expect(alert()).toBeUndefined();
         await pick(photo('huge.jpg', MAX_BYTES + 1));
         expect(alert()).toBe(WHY_NOW_PHOTO_TOO_BIG);
         expect(container.textContent).not.toContain('huge.jpg');
         await pick(photo('fine.jpg', MAX_BYTES));
         expect(alert()).toBeUndefined();
         expect(container.textContent).toContain('fine.jpg');
      });
   }

   it('is translated in every language', async () => {
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         expect(getTranslation(buildPhraseMap(locale, await loadScreenCoverage(locale)), WHY_NOW_PHOTO_TOO_BIG), locale).toBeTruthy();
      }
   });
});
