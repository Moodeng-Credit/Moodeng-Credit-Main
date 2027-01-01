// The "How do you get paid?" card itself, rendered: nobody is ever stuck on it, and what is shown is what was saved.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { payPickOf } from '@/app/admin/scorecard/payRouteView';
import PayRouteStep from '@/components/aboutYou/PayRouteStep';
import { indonesianByScreen } from '@/i18n/coverage/byScreen/id';
import { thaiByScreen } from '@/i18n/coverage/byScreen/th';
import { vietnameseByScreen } from '@/i18n/coverage/byScreen/vi';
import { eachFromMonth, payApart, type PayRoute } from '@/lib/payRoute';

const fake = vi.hoisted(() => ({
   save: (_: unknown): Promise<boolean> => Promise.resolve(true),
   ask: (): Promise<string | null> => Promise.resolve('2026-11-30'),
   send: (): Promise<{ ok: boolean; error?: string }> => Promise.resolve({ ok: true }),
   saved: [] as unknown[],
   state: { show: true, net: null, days: [] } as object,
   picks: [] as unknown[],
   pickOk: [] as boolean[],
   events: [] as unknown[][],
   changed: [] as unknown[]
}));
vi.mock('posthog-js', () => ({ default: { capture: (...e: unknown[]) => void fake.events.push(e) } }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/papersApi', () => ({ sendPaper: () => fake.send() }));
vi.mock('@/lib/payRoute', async (real) => ({
   ...(await real<typeof import('@/lib/payRoute')>()),
   payRouteState: () => Promise.resolve(fake.state),
   savePayPick: (pick: unknown) => {
      fake.picks.push(pick);
      return Promise.resolve(fake.pickOk.shift() ?? true);
   },
   savePayRoute: (route: PayRoute) => {
      fake.saved.push(route);
      return fake.save(route);
   },
   changePayAccount: (where: string, account: string | null) => {
      fake.changed.push([where, account]);
      return Promise.resolve(true);
   },
   payRouteAsksFrom: () => fake.ask()
}));

const never = new Promise<never>(() => undefined);
let box: HTMLDivElement;
let root: Root;
const done = vi.fn();

beforeEach(async () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   Object.assign(fake, { save: () => Promise.resolve(true), ask: () => Promise.resolve('2026-11-30'), send: () => Promise.resolve({ ok: true }), saved: [], changed: [], picks: [], pickOk: [], events: [], state: { show: true, net: null, days: [] } });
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

   it('they named the wrong account: change it on the same screen; the new one is asked for, or nothing more', async () => {
      await toName();
      await tap('Continue');
      await tap('Not BPI? Change it');
      for (const t of ['Maya', 'Save']) await tap(t);
      expect(box.textContent).toContain('Show us your Maya');
      expect(done).not.toHaveBeenCalled();
      // A GCash history we already hold covers it: straight on to the form.
      fake.ask = () => Promise.resolve(null);
      await tap('Not Maya? Change it');
      for (const t of ['GCash', 'Save']) await tap(t);
      expect(fake.changed).toEqual([['maya', null], ['gcash', null]]);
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
      for (const t of ['Continue', 'Yes, that’s right', 'My employer']) await tap(t);
      await type('pay-route-name', 'Sample Trading');
      await tap('My family');
      expect(field('pay-route-name').value).toBe('');
   });

   const toTwice = async () => {
      for (const t of ['Bank', 'BPI', 'Continue', 'Twice a month', '5', '20']) await tap(t);
      await type('pay-route-amount', '20000');
      await tap('Continue');
   };
   const onScreen = () => box.querySelector('[data-testid="pay-route-step"]')!.getAttribute('data-step');

   it('paid twice a month: asks it back as a month; "No" asks the amount again, and what is saved is the new one', async () => {
      await toTwice();
      expect(box.textContent).toContain('₱20,000 each time = ₱40,000 a month. Right?');
      expect(fake.saved).toEqual([]);
      await tap('No, change it');
      expect(onScreen()).toBe('1');
      expect(field('pay-route-amount').value).toBe('');
      expect(button('Continue').disabled).toBe(true);
      expect(box.textContent).toContain('Just one payday, not the whole month.');
      // The days stay: only the amount was wrong.
      expect([...box.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent)).toEqual(['5', '20']);
      await type('pay-route-amount', '8000');
      await tap('Continue');
      expect(box.textContent).toContain('₱8,000 each time = ₱16,000 a month. Right?');
      for (const t of ['Yes, that’s right', 'My employer']) await tap(t);
      await type('pay-route-name', 'Sample Trading');
      await tap('Continue');
      expect(fake.saved).toEqual([{ where: 'bank', account: 'BPI', when: 'twice', days: [5, 20], amount: 8000, who: 'employer', from: 'Sample Trading' }]);
   });

   it('asks once per answer: not again after Back, but again for another amount or another "how often"', async () => {
      await toTwice();
      await tap('Yes, that’s right');
      expect(onScreen()).toBe('2');
      for (const t of ['Back', 'Continue']) await tap(t);
      expect(onScreen()).toBe('2');
      await tap('Back');
      await type('pay-route-amount', '12000');
      await tap('Continue');
      expect(onScreen()).toBe('month');
      for (const t of ['Yes, that’s right', 'Back', 'Every week']) await tap(t);
      await type('pay-route-amount', '3000');
      await tap('Continue');
      expect(box.textContent).toContain('₱3,000 every week = about ₱13,000 a month. Right?');
   });

   it('once a month, or "it changes": the amount is the month already, so nothing is asked back', async () => {
      await toAmount();
      await tap('Continue');
      expect(onScreen()).toBe('2');
      for (const t of ['Back', 'It changes']) await tap(t);
      await type('pay-route-amount', '18000');
      await tap('Continue');
      expect(onScreen()).toBe('2');
   });

   it('is never recorded', () => {
      const card = box.querySelector('[data-testid="pay-route-step"]')!;
      expect(card.classList.contains('ph-no-capture')).toBe(true);
      expect(card.getAttribute('data-clarity-mask')).toBe('true');
   });
});

describe('her two numbers for a month of pay', () => {
   const again = async (state: object) => {
      fake.state = { show: true, net: 13500, days: [], ...state };
      await act(async () => root.unmount());
      root = createRoot(box);
      await act(async () => root.render(createElement(PayRouteStep, { onDone: done })));
   };
   const toTwice = async (each: string) => {
      for (const t of ['GCash', 'Continue', 'Twice a month', '15', '30']) await tap(t);
      await type('pay-route-amount', each);
      await tap('Continue');
   };
   const finish = async () => {
      await tap('My customers');
      await tap('Continue');
   };
   const names = () => fake.events.map(([, p]) => p as Record<string, unknown>).filter((p) => String(p.action).startsWith('apart'));

   it('more than 10 % apart: one question with both numbers; her pick of the month puts the right amount in this box', async () => {
      await again({});
      await toTwice('8000');
      expect(box.querySelector('[data-testid="pay-route-apart"]')?.textContent).toBe(
         'You said ₱8,000 each time, twice a month. That is ₱16,000 a month. Earlier you said ₱13,500 a month.'
      );
      expect(box.textContent).not.toContain('Yes, that’s right');
      await tap('₱13,500 a month');
      await finish();
      expect(fake.picks).toEqual([{ when: 'twice', each: 8000, said: 13500, picked: 'month', currency: null }]);
      expect(fake.saved).toMatchObject([{ when: 'twice', amount: 6750 }]);
      expect(names()).toEqual([{ action: 'apart_shown', when: 'twice' }, { action: 'apart_picked', when: 'twice', picked: 'month' }]);
   });

   it('her pick of each time keeps this box; Back and on again never asks the same pair twice', async () => {
      await again({});
      await toTwice('8000');
      await tap('₱16,000 a month');
      await tap('Back');
      expect(field('pay-route-amount').value).toBe('8,000');
      await tap('Continue');
      expect(box.textContent).toContain('Who sends it?');
      await finish();
      expect(fake.saved).toMatchObject([{ amount: 8000 }]);
      expect(fake.picks).toHaveLength(1);
   });

   it('the same pair after a reload is not asked again: her pick stands', async () => {
      await again({ pick: { when: 'twice', each: 8000, said: 13500, picked: 'month', currency: null } });
      await toTwice('8000');
      await finish();
      expect(fake.saved).toMatchObject([{ amount: 6750 }]);
      expect(names()).toEqual([]);
   });

   it('inside 10 %, or nothing said before: the question from before, never this one', async () => {
      await again({ net: 15000 });
      await toTwice('8000');
      expect(box.textContent).toContain('₱8,000 each time = ₱16,000 a month. Right?');
      await again({ net: null });
      await toTwice('8000');
      expect(box.textContent).toContain('Right?');
      expect(names()).toEqual([]);
   });

   it('neither: back to the box, empty; a pick that did not save is tried once more and never holds her', async () => {
      await again({});
      await toTwice('8000');
      await tap('Neither, change it');
      expect(field('pay-route-amount').value).toBe('');
      fake.pickOk = [false, false];
      await type('pay-route-amount', '9000');
      await tap('Continue');
      await tap('₱18,000 a month');
      await finish();
      expect(fake.picks).toHaveLength(2);
      expect(done.mock.calls.length + (box.textContent!.includes('Show us your') ? 1 : 0)).toBe(1);
   });
});

describe('the sums', () => {
   it('over 10 % both ways, each way of being paid', () => {
      expect(payApart({ when: 'twice', amount: 8000 }, 13500)).toBe(16000);
      expect(payApart({ when: 'twice', amount: 4000 }, 13500)).toBe(8000);
      expect(payApart({ when: 'once', amount: 11000 }, 10000)).toBeNull();
      expect(payApart({ when: 'once', amount: 11001 }, 10000)).toBe(11001);
      expect(payApart({ when: 'weekly', amount: 4000 }, 13500)).toBe(17333);
      expect(payApart({ when: 'once', amount: 9000 }, null)).toBeNull();
      for (const when of ['once', 'twice', 'weekly', 'changes'] as const)
         expect(payApart({ when, amount: eachFromMonth(13500, when) }, 13500)).toBeNull();
   });
   it('the team line: corrected, or over the pay before deductions', () => {
      const pick = { pay_when: 'twice', each_php: 8000, month_php: 16000, said_php: 13500, gross_php: 18000, picked: 'each', corrected: true };
      expect(payPickOf({ pay_pick: pick })).toMatchObject({ ask: false });
      expect(payPickOf({ pay_pick: pick })?.text).toContain('they picked ₱16,000 a month');
      const over = payPickOf({ pay_pick: { ...pick, gross_php: 15000, corrected: false } });
      expect(over?.ask).toBe(true);
      expect(over?.text).toMatch(/^They say ₱16,000 a month lands; their pay before deductions is typed as ₱15,000\. /);
      expect(payPickOf({})).toBeNull();
   });
   it('the new words are there in Indonesian, Thai and Vietnamese', () => {
      for (const list of [indonesianByScreen, thaiByScreen, vietnameseByScreen] as Record<string, string>[])
         for (const text of ['Which is right?', 'Neither, change it']) expect(list[text], text).toBeTruthy();
   });
});
