// What stands at the top of "Your money now", "Your pay" and the older "Your family" card. Made-up answers.
import { act, createElement, type ReactElement } from 'react';

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FamilyStep from '@/components/aboutYou/FamilyStep';
import MoneyNowStep from '@/components/aboutYou/MoneyNowStep';
import PayStep from '@/components/aboutYou/PayStep';

import { LocalizationProvider } from '@/i18n';

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

const root = process.cwd();

describe('the pictures of the cards', () => {
   let host: HTMLDivElement;
   let view: Root;
   beforeEach(() => {
      host = document.createElement('div');
      document.body.appendChild(host);
      view = createRoot(host);
   });
   afterEach(() => {
      act(() => view.unmount());
      host.remove();
   });
   const show = (card: ReactElement) => act(() => view.render(createElement(LocalizationProvider, null, card)));
   const pictures = () => [...host.querySelectorAll('img')].map((img) => img.getAttribute('src'));

   it('"Your money now" and "Your pay" each open with their own', () => {
      show(createElement(MoneyNowStep, { known: {}, mode: 'full', onDone: () => undefined }));
      expect(pictures()).toContain('/hippos/about-you/money-now.webp');
      show(createElement(PayStep, { offered: null, onDone: () => undefined }));
      expect(pictures()).toContain('/hippos/about-you/your-pay.webp');
   });

   it('"Your family" shows the family, one more for each number they tap', () => {
      show(createElement(FamilyStep, { kidsBefore: 1, onDone: () => undefined }));
      const there = () => [...host.querySelectorAll<HTMLElement>('[data-person]')].map((el) => el.dataset.person);
      const pick = (row: string, n: number) =>
         act(() => host.querySelectorAll<HTMLButtonElement>(`[data-testid="${row}"] button`)[n].click());
      expect(there()).toEqual(['kid1']);
      pick('family-kids', 2);
      pick('family-others', 2);
      expect(there()).toEqual(['kid1', 'kid2', 'lola', 'lolo']);
      // The band stays in view while the card scrolls only when nothing around it cuts it off.
      for (let el = host.querySelector('.fs-hold')?.parentElement; el && el.dataset.testid !== 'family-step'; el = el.parentElement)
         expect(el.className).not.toContain('overflow-');
   });

   it.each(['money-now', 'your-pay'])('%s is small', (name) => {
      expect(statSync(resolve(root, `public/hippos/about-you/${name}.webp`)).size).toBeLessThanOrEqual(12 * 1024);
   });

   it('no screen asks for the heart frame any more; the file stays for phones with an old copy of the app', () => {
      const files = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' });
      const asking = files.filter(
         (file) =>
            /\.(tsx?|css)$/.test(file) &&
            !file.startsWith('test') &&
            readFileSync(join(root, 'src', file), 'utf8').includes('about-you/family.webp')
      );
      expect(asking).toEqual([]);
      expect(statSync(resolve(root, 'public/hippos/about-you/family.webp')).size).toBeGreaterThan(0);
   });
});
