// The "How do you get paid?" card itself, rendered: nobody is ever stuck on it, and what is shown is what was saved.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PayRouteStep from '@/components/aboutYou/PayRouteStep';
import type { PayRoute } from '@/lib/payRoute';

const fake = vi.hoisted(() => ({
   save: (_: unknown): Promise<boolean> => Promise.resolve(true),
   ask: (): Promise<string | null> => Promise.resolve('2026-11-30'),
   send: (): Promise<{ ok: boolean; error?: string }> => Promise.resolve({ ok: true }),
   saved: [] as unknown[]
}));
vi.mock('posthog-js', () => ({ default: { capture: () => undefined } }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/papersApi', () => ({ sendPaper: () => fake.send() }));
vi.mock('@/lib/payRoute', async (real) => ({
   ...(await real<typeof import('@/lib/payRoute')>()),
   payRouteState: () => Promise.resolve({ show: true, net: null, days: [] }),
   savePayRoute: (route: PayRoute) => {
      fake.saved.push(route);
      return fake.save(route);
   },
   payRouteAsksFrom: () => fake.ask()
}));

const never = new Promise<never>(() => undefined);
let box: HTMLDivElement;
let root: Root;
const done = vi.fn();

beforeEach(async () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   Object.assign(fake, { save: () => Promise.resolve(true), ask: () => Promise.resolve('2026-11-30'), send: () => Promise.resolve({ ok: true }), saved: [] });
   done.mockClear();
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
   await act(async () => root.render(createElement(PayRouteStep, { onDone: done })));
});
afterEach(async () => {
   await act(async () => root.unmount());
   box.remove();
});

const button = (text: string) => {
   const b = [...box.querySelectorAll('button')].find((x) => x.textContent === text);
   if (!b) throw new Error(`no "${text}" button in: ${box.textContent}`);
   return b;
};
const tap = (text: string) => act(async () => button(text).click());
const field = (id: string) => box.querySelector<HTMLInputElement>(`[data-testid="${id}"] input`)!;
const type = (id: string, text: string) =>
   act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(id), text);
      field(id).dispatchEvent(new Event('input', { bubbles: true }));
   });
const toAmount = async () => {
   for (const t of ['Bank', 'BPI', 'Continue', 'Once a month', '30']) await tap(t);
   await type('pay-route-amount', '18000');
};
const toName = async () => {
   await toAmount();
   for (const t of ['Continue', 'My employer']) await tap(t);
   await type('pay-route-name', 'Sample Trading');
};
const pickFile = () =>
   act(async () => {
      const input = box.querySelector<HTMLInputElement>('[data-testid="pay-route-file"]')!;
      Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
   });

describe('the "How do you get paid?" card', () => {
   it('asks to see the account that was saved, then goes on once it is sent', async () => {
      await toName();
      await tap('Continue');
      expect(box.textContent).toContain('Show us your BPI');
      expect(fake.saved).toEqual([{ where: 'bank', account: 'BPI', when: 'once', days: [30], amount: 18000, who: 'employer', from: 'Sample Trading' }]);
      await pickFile();
      expect(done).toHaveBeenCalledTimes(1);
   });

   it('a send that hangs never keeps them: "I’ll send it later" still works', async () => {
      fake.send = () => never;
      await toName();
      await tap('Continue');
      await pickFile();
      expect(box.textContent).toContain('Sending…');
      await tap('I’ll send it later');
      expect(done).toHaveBeenCalledTimes(1);
   });

   it('a send that breaks says so and can be tried again', async () => {
      fake.send = () => Promise.reject(new Error('gone'));
      await toName();
      await tap('Continue');
      await pickFile();
      expect(box.querySelector('[role="alert"]')?.textContent).toBe('That didn’t send. Try again.');
      expect(box.textContent).toContain('Add photos or PDF');
   });

   it('while it saves, Back is off: the answer on screen stays the one being saved', async () => {
      fake.save = () => never;
      await toName();
      await act(async () => button('Continue').click());
      expect(button('Back').disabled).toBe(true);
   });

   it('a save that fails twice lets them go on to the form', async () => {
      fake.save = () => Promise.resolve(false);
      await toName();
      await tap('Continue');
      expect(box.querySelector('[role="alert"]')?.textContent).toBe('Couldn’t save. Try again.');
      expect(done).not.toHaveBeenCalled();
      await tap('Continue');
      expect(done).toHaveBeenCalledTimes(1);
   });

   it('another "how often" asks the amount again; another sender asks the name again', async () => {
      await toAmount();
      await tap('Every week');
      expect(field('pay-route-amount').value).toBe('');
      await type('pay-route-amount', '9999999');
      expect(field('pay-route-amount').value).toBe('2,000,000');
      for (const t of ['Continue', 'My employer']) await tap(t);
      await type('pay-route-name', 'Sample Trading');
      await tap('My family');
      expect(field('pay-route-name').value).toBe('');
   });

   it('is never recorded', () => {
      const card = box.querySelector('[data-testid="pay-route-step"]')!;
      expect(card.classList.contains('ph-no-capture')).toBe(true);
      expect(card.getAttribute('data-clarity-mask')).toBe('true');
   });
});
