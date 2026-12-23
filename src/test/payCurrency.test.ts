// The pay questions in the money of the country they are in (20261224000000). Made-up numbers.
import { act, createElement } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PayRouteStep from '@/components/aboutYou/PayRouteStep';
import PayStep from '@/components/aboutYou/PayStep';

import { answersIn, type PayAnswers, payAnswersFrom, paySaid, validPayAnswers } from '@/lib/payAnswers';
import { inPesos, maxTyped, nameOf, otherCurrency, signedMoney } from '@/lib/payCurrency';
import { type PayRoute, payRouteSaid, validPayRoute } from '@/lib/payRoute';
import { MAX_PESOS } from '@/lib/pesos';

import { landedInstead } from '../../supabase/functions/_shared/payLanded.ts';
import { payRouteFrom, payRouteSaid as payRouteSaidServer } from '../../supabase/functions/_shared/payRouteLine.ts';

const fake = vi.hoisted(() => ({
   state: {} as Record<string, unknown>,
   route: [] as unknown[],
   pay: [] as unknown[],
   late: null as Promise<void> | null
}));
vi.mock('posthog-js', () => ({ default: { capture: () => undefined } }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/papersApi', () => ({ sendPaper: () => Promise.resolve({ ok: true }) }));
vi.mock('@/lib/payRoute', async (real) => ({
   ...(await real<typeof import('@/lib/payRoute')>()),
   payRouteState: async () => {
      await fake.late;
      return { show: true, net: null, days: [], ...fake.state };
   },
   savePayRoute: (r: unknown) => Promise.resolve(fake.route.push(r) > 0),
   payRouteAsksFrom: () => Promise.resolve(null)
}));
vi.mock('@/lib/payAnswers', async (real) => ({
   ...(await real<typeof import('@/lib/payAnswers')>()),
   savePayAnswers: (a: unknown) => Promise.resolve(fake.pay.push(a) > 0)
}));

const sql = readFileSync('supabase/migrations/20261224000000_pay_currency_by_country.sql', 'utf8');
const offered = [...new Set([...sql.matchAll(/when '[A-Z]{2}' then '([A-Z]{3})'/g)].map((m) => m[1]))];

describe('the currencies', () => {
   it('knows a sign and a name for every currency the server can offer', () => {
      expect(offered).toHaveLength(22);
      for (const c of offered) expect([c, otherCurrency(c), nameOf(c) !== c]).toEqual([c, c, true]);
   });
   it('leaves pesos, rupiah and unknown ones out', () => {
      for (const v of ['PHP', 'IDR', 'XYZ', '', null, undefined, 5]) expect(otherCurrency(v)).toBeNull();
   });
   it('makes the same pesos as the server, never 0 for something', () => {
      expect([inPesos(200000, 'JPY'), inPesos(1, 'JPY'), inPesos(0, 'JPY'), inPesos(18000, null)]).toEqual([69091, 1, 0, 18000]);
   });
   it('the most they can type fits the box and the peso cap', () => {
      for (const c of offered) {
         expect(maxTyped(c)).toBeLessThanOrEqual(9_999_999);
         expect(inPesos(maxTyped(c), c)).toBeLessThanOrEqual(MAX_PESOS);
      }
      expect(maxTyped(null)).toBe(MAX_PESOS);
   });
   it('writes the money', () => {
      expect([signedMoney(200000, 'JPY'), signedMoney(3000, 'SAR'), signedMoney(18000, null)]).toEqual([
         '¥200,000',
         'SAR 3,000',
         '₱18,000'
      ]);
   });
});

const route: PayRoute = {
   where: 'bank',
   account: 'Sample Bank',
   when: 'once',
   days: [25],
   amount: 69091,
   currency: 'JPY',
   typed: 200000,
   who: 'employer',
   from: 'Sample Trading'
};
const pay: PayAnswers = { gross: 250000, net: 200000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 30000 };

describe('what is saved and what the team reads', () => {
   it('the route keeps their yen beside the pesos', () => {
      expect(validPayRoute(route)).toBe(true);
      expect(validPayRoute({ ...route, currency: undefined })).toBe(false);
      expect(validPayRoute({ ...route, typed: 1.5 })).toBe(false);
      expect(validPayRoute({ ...route, currency: 'XYZ' })).toBe(false);
      expect(payRouteFrom(route)).toMatchObject({ amount: 69091, currency: 'JPY', typed: 200000 });
      expect(payRouteFrom({ ...route, currency: undefined, typed: undefined })).not.toHaveProperty('currency');
   });
   it('says both, the same in the app and in the team posts', () => {
      expect(payRouteSaid(route)).toContain('JPY 200,000 (about ₱69,091) ');
      expect(payRouteSaidServer(route as never)).toContain('JPY 200,000 (about ₱69,091) ');
      expect(payRouteSaid({ ...route, currency: undefined, typed: undefined })).toContain('₱69,091 ');
   });
   it('"Your pay": pesos in every amount, the yen kept', () => {
      const a = answersIn(pay, 'JPY');
      expect(a).toMatchObject({
         gross: 86364,
         net: 69091,
         remit: 10364,
         advance: 0,
         currency: 'JPY',
         typed: { gross: 250000, net: 200000 }
      });
      expect(validPayAnswers(a)).toBe(true);
      expect(payAnswersFrom(a)).toEqual(a);
      expect(paySaid(a, 'net')).toBe('JPY 200,000 (about ₱69,091)');
      expect(answersIn(pay, null)).toBe(pay);
      expect(paySaid(pay, 'net')).toBe('₱200,000');
      expect(validPayAnswers({ ...a, typed: undefined })).toBe(false);
      expect(validPayAnswers({ ...pay, currency: 'PHP' })).toBe(true);
   });
   it('the landing note is in their own money too', () => {
      const landing = {
         status: 'landed',
         payslip_net: 20000,
         currency: 'JPY',
         payday: '2026-12-25',
         landed_on: '2026-12-25',
         checked_at: '2026-12-26T00:00:00Z',
         detail: ''
      };
      const said = landedInstead(route, { status: 'not_found', payday: '2026-12-25' }, landing);
      expect(said?.text).toMatch(/^Not JPY 200,000 \(about ₱69,091\): the payslip’s pay, JPY 20,000/);
   });
});

let box: HTMLDivElement;
let root: Root;
const done = vi.fn();
beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   Object.assign(fake, { state: {}, route: [], pay: [], late: null });
   done.mockClear();
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
});
afterEach(async () => {
   await act(async () => root.unmount());
   box.remove();
});
const show = (el: ReturnType<typeof createElement>) => act(async () => root.render(el));
const buttons = () => [...box.querySelectorAll('button')];
const tap = (text: string) =>
   act(async () => {
      const b = buttons().find((x) => x.textContent === text);
      if (!b) throw new Error(`no "${text}" button in: ${box.textContent}`);
      b.click();
   });
const field = (id: string) => box.querySelector<HTMLInputElement>(`[data-testid="${id}"] input`)!;
const type = (id: string, text: string) =>
   act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(id), text);
      field(id).dispatchEvent(new Event('input', { bubbles: true }));
   });
const toAmount = async (...when: string[]) => {
   for (const t of ['Bank', 'BPI', 'Continue', ...when]) await tap(t);
};
const finish = async () => {
   for (const t of ['Continue', 'My employer']) await tap(t);
   await type('pay-route-name', 'Sample Trading');
   await tap('Continue');
};

describe('"How do you get paid?" for someone in Japan', () => {
   it('asks in yen, and saves pesos with the yen beside', async () => {
      fake.state = { currency: 'JPY' };
      await show(createElement(PayRouteStep, { onDone: done }));
      await toAmount('Once a month', '25');
      expect(box.textContent).toContain('¥');
      expect(box.textContent).not.toContain('₱');
      await type('pay-route-amount', '200000');
      await finish();
      expect(fake.route).toEqual([
         {
            where: 'bank',
            account: 'BPI',
            when: 'once',
            days: [25],
            amount: 69091,
            currency: 'JPY',
            typed: 200000,
            who: 'employer',
            from: 'Sample Trading'
         }
      ]);
   });
   it('one tap for pesos: the number starts again and no yen is saved', async () => {
      fake.state = { currency: 'JPY', net: 18000 };
      await show(createElement(PayRouteStep, { onDone: done }));
      await toAmount('Once a month', '25');
      // The pesos we know are never put in a yen box.
      expect(field('pay-route-amount').value).toBe('');
      await type('pay-route-amount', '200000');
      await tap('Paid in pesos instead?');
      expect(field('pay-route-amount').value).toBe('18,000');
      expect(buttons().some((b) => b.textContent === 'Paid in yen instead?')).toBe(true);
      await finish();
      expect(fake.route[0]).toMatchObject({ amount: 18000 });
      expect(fake.route[0]).not.toHaveProperty('currency');
   });
   it('uses what "Your pay" said: the yen typed there, or pesos', async () => {
      fake.state = { currency: 'JPY', net: 69091, netTyped: 200000 };
      await show(createElement(PayRouteStep, { onDone: done }));
      await toAmount('Once a month', '25');
      expect(field('pay-route-amount').value).toBe('200,000');
      await act(async () => root.unmount());
      root = createRoot(box);
      fake.state = { currency: 'JPY', net: 18000, pesosPicked: true };
      await show(createElement(PayRouteStep, { onDone: done }));
      await toAmount('Once a month', '25');
      expect(field('pay-route-amount').value).toBe('18,000');
   });
   it('the country came late, after they typed: their number stays pesos', async () => {
      let go = () => undefined as void;
      fake.late = new Promise<void>((r) => (go = r));
      fake.state = { currency: 'JPY' };
      await show(createElement(PayRouteStep, { onDone: done }));
      await toAmount('Once a month', '25');
      await type('pay-route-amount', '18000');
      await act(async () => go());
      expect(field('pay-route-amount').value).toBe('18,000');
      expect(box.textContent).toContain('₱');
   });
   it('at home: no yen, no extra tap', async () => {
      await show(createElement(PayRouteStep, { onDone: done }));
      await toAmount('Once a month', '25');
      expect(box.textContent).toContain('₱');
      expect(box.querySelector('[data-testid="pay-currency-switch"]')).toBeNull();
   });
});

describe('"Your pay" for someone in Japan', () => {
   const answer = async () => {
      await tap('Continue');
      await tap('No loan');
      await tap('Continue');
      for (const id of ['pay-advance', 'pay-paluwagan', 'pay-remit'])
         await act(async () =>
            [...box.querySelectorAll<HTMLButtonElement>(`[data-testid="${id}"] button`)].find((b) => b.textContent === 'No')!.click()
         );
      await tap('Continue');
   };
   it('asks in yen and saves both', async () => {
      await show(createElement(PayStep, { onDone: done, offered: 'JPY' }));
      expect(box.textContent).toContain('¥');
      await type('pay-gross', '250000');
      await type('pay-net', '200000');
      await answer();
      expect(fake.pay[0]).toMatchObject({ gross: 86364, net: 69091, currency: 'JPY', typed: { gross: 250000, net: 200000, remit: 0 } });
      expect(done).toHaveBeenCalledTimes(1);
   });
   it('pesos chosen: the boxes start again, and the choice is kept for the next card', async () => {
      await show(createElement(PayStep, { onDone: done, offered: 'JPY' }));
      await type('pay-gross', '250000');
      await tap('Paid in pesos instead?');
      expect(field('pay-gross').value).toBe('');
      await type('pay-gross', '20000');
      await type('pay-net', '18000');
      await answer();
      expect(fake.pay[0]).toMatchObject({ gross: 20000, net: 18000, currency: 'PHP' });
      expect(fake.pay[0]).not.toHaveProperty('typed');
   });
   it('at home: exactly as before', async () => {
      await show(createElement(PayStep, { onDone: done }));
      await type('pay-gross', '20000');
      await type('pay-net', '18000');
      await answer();
      expect(fake.pay).toEqual([
         { gross: 20000, net: 18000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 }
      ]);
   });
});
