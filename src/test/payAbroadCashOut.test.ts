// @vitest-environment jsdom
// Cash out abroad (the off-ramp): the borrower's card on the Withdraw screen, the team's boxes, and the rules that keep
// the money safe. All people, wallets, accounts and amounts are made up.
import { act, createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PayAbroadCashOuts from '@/app/admin/PayAbroadCashOuts';
import PayAbroadTryChange from '@/app/admin/PayAbroadTryChange';
import { filipinoByScreen } from '@/i18n/coverage/byScreen/fil';
import { filRepay } from '@/i18n/coverage/byScreen/fil/repay';
import { filWithdraw } from '@/i18n/coverage/byScreen/fil/withdraw';
import type { CashCard, TeamCashOut } from '@/lib/payAbroadCashOut';
import CashOutAbroadCard from '@/views/withdraw/CashOutAbroadCard';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const io = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke: io.invoke } }) }));

const FLOAT = '0x00000000000000000000000000000000000000f1';
const ID = '44444444-4444-4444-8444-444444444444';
const OFFER: CashCard = {
   state: 'offer',
   fiat: 'MOP',
   usd: 35,
   balance: 35,
   apps: [
      { app: 'M Pay', local: 280, extraUsd: 0.35 },
      { app: 'Bank Transfer', local: 277, extraUsd: 0.7 }
   ]
};
const SEND: CashCard = { state: 'send', id: ID, usd: 20, fiat: 'MOP', local: 160, app: 'M Pay', floatWallet: FLOAT, minutes: 25 };

let box: HTMLDivElement;
let root: Root;
const show = async (node: ReturnType<typeof h>) => {
   await act(async () => root.render(h(MemoryRouter, null, node)));
   for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
};
const text = (sel: string) => box.querySelector(sel)?.textContent ?? '';
const type = async (testid: string, value: string) => {
   const input = box.querySelector<HTMLInputElement>(`[data-testid="${testid}"]`);
   if (!input) throw new Error(`no input ${testid}`);
   const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
   await act(async () => {
      setter?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const card = (preview: CashCard, send = vi.fn()) =>
   h(CashOutAbroadCard, { isPreview: false, spendable: 35, send, preview, key: JSON.stringify(preview) });

beforeEach(() => {
   io.invoke.mockReset();
   window.localStorage.clear();
   box = document.createElement('div');
   document.body.appendChild(box);
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
});

const AT_HOME: CashCard = {
   state: 'offer',
   fiat: 'PHP',
   usd: 20,
   balance: 20,
   least: 8,
   apps: [
      { app: 'Gcash', local: 1281.8, extraUsd: 0.08 },
      { app: 'Banco De Oro (BDO)', local: 1265.2, extraUsd: 0.34 }
   ]
};

describe('at home in the Philippines: to your bank account or GCash', () => {
   const openForm = async () => {
      await show(card(AT_HOME));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-offer"]')?.click());
   };
   const go = async () => act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-continue"]')?.click());

   it('is the recommended one, says where the money goes and how many pesos', async () => {
      await show(card(AT_HOME));
      const row = text('[data-testid="cash-abroad-offer"]');
      expect(row).toContain('Recommended');
      expect(row).toContain('To your bank account or GCash');
      expect(row).toContain('For your $20.00 you get about ₱ 1,281.80');
   });

   it('never promises GCash when nobody pays into GCash today', async () => {
      await show(card({ ...AT_HOME, apps: [AT_HOME.apps[1]] } as CashCard));
      expect(text('[data-testid="cash-abroad-offer"]')).toContain('To your bank account');
      expect(text('[data-testid="cash-abroad-offer"]')).not.toContain('GCash');
   });

   it('says the wait before they send anything', async () => {
      await openForm();
      expect(box.textContent).toContain('A person on our team does this by hand. At night it can take until morning.');
      expect(box.textContent).toContain('The least is $8.');
      // The real GCash mark, not a picture with a wrong address (it was broken until 2027-01-02).
      expect(box.querySelector('[data-app="Gcash"] img[src="gcash"]')).toBeNull();
   });

   const button = () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-continue"]');
   const leave = async () =>
      act(async () => {
         box.querySelector('[data-testid="cash-abroad-number"]')?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      });

   it('stops a wrong number before anything is asked: a short GCash number, a phone number for a bank', async () => {
      await openForm();
      await type('cash-abroad-name', 'Maria Santos');
      await type('cash-abroad-number', '0917 123 456');
      await leave();
      expect(text('[role="alert"]')).toContain('It has 11 digits and starts with 09.');
      await type('cash-abroad-number-again', '0917 123 456');
      expect(button()?.disabled).toBe(true);
      await act(async () => box.querySelector<HTMLButtonElement>('[data-app="Banco De Oro (BDO)"]')?.click());
      // Another bank is another account: nothing of the old number stays.
      expect(box.querySelector<HTMLInputElement>('[data-testid="cash-abroad-number"]')?.value).toBe('');
      expect(box.querySelector<HTMLInputElement>('[data-testid="cash-abroad-number-again"]')?.value).toBe('');
      await type('cash-abroad-number', '0917 123 4567');
      await type('cash-abroad-number-again', '0917 123 4567');
      await leave();
      expect(text('[role="alert"]')).toContain('Copy it from your bank app');
      expect(button()?.disabled).toBe(true);
      expect(io.invoke).not.toHaveBeenCalled();
   });

   it('wants the number twice, like a password: one other digit stops it, and it says so', async () => {
      await openForm();
      await type('cash-abroad-name', 'Maria Santos');
      await type('cash-abroad-number', '0917 123 4567');
      expect(button()?.disabled).toBe(true);
      await type('cash-abroad-number-again', '0917 12');
      // Halfway is not a mistake yet.
      expect(box.querySelector('[role="alert"]')).toBeNull();
      await type('cash-abroad-number-again', '0917 123 4576');
      expect(text('[role="alert"]')).toContain('The two numbers are not the same.');
      expect(button()?.disabled).toBe(true);
      expect(box.querySelector('[data-testid="cash-abroad-readback"]')).toBeNull();
   });

   it('shows the whole account before the last tap, and sends that number', async () => {
      io.invoke.mockResolvedValue({ data: { ok: true, card: SEND }, error: null });
      await openForm();
      await type('cash-abroad-name', 'Maria Santos');
      await type('cash-abroad-number', '09171234567');
      // Written another way, still the same phone.
      await type('cash-abroad-number-again', '+63 917 123 4567');
      const back = text('[data-testid="cash-abroad-readback"]');
      expect(back).toContain('GCash');
      expect(back).toContain('0917 123 4567');
      expect(back).toContain('Maria Santos');
      expect(button()?.textContent).toBe('Yes, this is my account');
      await go();
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', {
         body: { payAbroadMine: 'cash_ask', usd: '20', app: 'Gcash', name: 'Maria Santos', number: '09171234567' }
      });
   });

   it('names their own app on the last button, and never says the name of the coin', async () => {
      for (const [app, says] of [
         ['Gcash', 'Send to my GCash'],
         ['Paymaya', 'Send to my Maya'],
         ['Banco De Oro (BDO)', 'Send to my BDO'],
         ['Bank Transfer', 'Send to my bank account']
      ]) {
         await show(card({ ...SEND, fiat: 'PHP', local: 1281.8, app } as CashCard));
         expect(text('[data-testid="cash-abroad-send"] button')).toBe(says);
         expect(box.textContent).not.toContain('USDC');
      }
      await openForm();
      expect(box.textContent).not.toContain('USDC');
   });

   it('does not take a paste in the second box: a copy would copy the mistake', async () => {
      await openForm();
      const second = box.querySelector<HTMLInputElement>('[data-testid="cash-abroad-number-again"]');
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      await act(async () => void second?.dispatchEvent(paste));
      expect(paste.defaultPrevented).toBe(true);
      expect(box.textContent).toContain('Please type it here, do not paste.');
   });

   it('tells the list when it is there, so only one way is called recommended', async () => {
      const onShown = vi.fn();
      await show(h(CashOutAbroadCard, { isPreview: false, spendable: 20, send: vi.fn(), preview: AT_HOME, onShown, key: 'a' }));
      expect(onShown).toHaveBeenLastCalledWith('open');
      io.invoke.mockResolvedValue({ data: { card: { state: 'none' } }, error: null });
      await show(h(CashOutAbroadCard, { isPreview: false, spendable: 20, send: vi.fn(), onShown, key: 'b' }));
      expect(onShown).toHaveBeenLastCalledWith('none');
      // The server does not answer: the other ways lead, nobody waits for ever.
      io.invoke.mockResolvedValue({ data: null, error: new Error('down') });
      await show(h(CashOutAbroadCard, { isPreview: false, spendable: 20, send: vi.fn(), onShown, key: 'c' }));
      expect(onShown).toHaveBeenLastCalledWith('none');
      expect(box.querySelector('[data-testid="cash-abroad-asking"]')).toBeNull();
   });
});

describe('her card: to your bank account or e-wallet', () => {
   it('shows nothing unless the server offers it', async () => {
      await show(card({ state: 'none' }));
      expect(box.querySelector('[data-testid="cash-abroad-card"], [data-testid="cash-abroad-offer"]')).toBeNull();
   });

   it('is one more choice in the list, with about what she gets, and opens into the form', async () => {
      await show(card(OFFER));
      const row = text('[data-testid="cash-abroad-offer"]');
      expect(row).toContain('To your bank account or e-wallet');
      expect(row).toContain('MOP$ 280.00');
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-offer"]')?.click());
      expect(text('[data-testid="cash-abroad-card"]')).toContain('Where do you want to be paid?');
      expect(box.querySelectorAll('[role="radio"]').length).toBe(2);
   });

   it('names the one cost with whose it is, says Moodeng takes none, and works the amount out for what she types', async () => {
      await show(card(OFFER));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-offer"]')?.click());
      await type('cash-abroad-amount', '17.50');
      const estimate = text('[data-testid="cash-abroad-estimate"]');
      // Half the dollars, half the patacas and half the cost.
      expect(estimate).toContain('MOP$ 140.00');
      expect(estimate).toContain('The money changer’s price takes about $0.18');
      expect(estimate).toContain('As always, Moodeng’s fees are 0.');
      expect(box.textContent).not.toMatch(/our fee|Moodeng[’']s fee(?!s are 0)|BitRepo|Binance|USDT/);
   });

   it('asks only with the name and number of HER account, and says plainly that the money goes there', async () => {
      io.invoke.mockResolvedValue({ data: { ok: true, card: SEND }, error: null });
      await show(card(OFFER));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-offer"]')?.click());
      expect(box.textContent).toContain('This is where your money is sent. Check it twice.');
      const go = () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-continue"]');
      expect(go()?.disabled).toBe(true);
      await type('cash-abroad-name', 'Maria Santos');
      await type('cash-abroad-number', '6600 1234');
      await type('cash-abroad-number-again', '66001234');
      expect(go()?.disabled).toBe(false);
      await act(async () => go()?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', {
         body: { payAbroadMine: 'cash_ask', usd: '35', app: 'M Pay', name: 'Maria Santos', number: '6600 1234' }
      });
      // The next step is on the screen at once: send the USDC.
      expect(text('[data-testid="cash-abroad-card"]')).toContain('Is this right?');
   });

   it('says in her words why an ask was not taken', async () => {
      io.invoke.mockResolvedValue({ data: { ok: false, why: 'not_offered' }, error: null });
      await show(card(OFFER));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-offer"]')?.click());
      await type('cash-abroad-name', 'Maria Santos');
      await type('cash-abroad-number', '6600 1234');
      await type('cash-abroad-number-again', '66001234');
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-continue"]')?.click());
      expect(text('[role="alert"]')).toBe('Nobody can pay into that app right now. Choose another one or try later.');
   });

   it('sends exactly the amount to the wallet the server named, through the app’s own send, and reports the transaction', async () => {
      const send = vi.fn(async (_to: string, _amount: string, _label: string, onSubmitted?: () => void) => {
         onSubmitted?.();
         return { hash: `0x${'c'.repeat(64)}`, confirmed: true };
      });
      io.invoke.mockResolvedValue({ data: { ok: true }, error: null });
      await show(card(SEND, send));
      expect(text('[data-testid="cash-abroad-card"]')).toContain('$20.00');
      expect(text('[data-testid="cash-abroad-card"]')).toContain('MOP$ 160.00');
      // The one gold button of the card: this is the step that moves her money.
      const gold = box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-send"] button');
      expect(gold?.textContent).toBe('Send to my MPay');
      await act(async () => gold?.click());
      for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0].slice(0, 3)).toEqual([FLOAT, '20.00', 'Cash out abroad']);
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', {
         body: { payAbroadMine: 'cash_sent', id: ID, txHash: `0x${'c'.repeat(64)}` }
      });
   });

   it('says nothing left her wallet when the send did not happen, and never asks twice when it may have', async () => {
      const failed = vi.fn(async () => null);
      await show(card(SEND, failed));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-send"] button')?.click());
      expect(text('[role="alert"]')).toBe('Not sent. Your money is safe: nothing left your wallet.');
      // Approved in the wallet, and no answer came back: the card waits and the button is gone.
      const unsure = vi.fn(async (_to: string, _amount: string, _label: string, onSubmitted?: () => void) => {
         onSubmitted?.();
         return null;
      });
      await show(card({ ...SEND, id: '55555555-5555-4555-8555-555555555555' }, unsure));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-send"] button')?.click());
      expect(text('[data-testid="cash-abroad-card"]')).toContain('Do not send again.');
      expect(box.querySelector('[data-testid="cash-abroad-send"]')).toBeNull();
      // Also after a reload: the same cash-out still shows "checking", not the button.
      act(() => root.unmount());
      root = createRoot(box);
      await show(card({ ...SEND, id: '55555555-5555-4555-8555-555555555555' }, vi.fn()));
      expect(box.querySelector('[data-testid="cash-abroad-send"]')).toBeNull();
   });

   it('says plainly what to do in every later state, and never shows who buys or anything from Binance', async () => {
      const says: Array<[CashCard, string]> = [
         [{ state: 'waiting', id: ID, usd: 20, fiat: 'MOP', local: 160, app: 'M Pay' }, 'We are finding someone to pay you'],
         [{ state: 'paying', id: ID, usd: 20, fiat: 'MOP', local: 160, app: 'M Pay', paid: false }, 'Your money is on its way'],
         [{ state: 'paying', id: ID, usd: 20, fiat: 'MOP', local: 160, app: 'M Pay', paid: true }, 'Your money was sent'],
         [{ state: 'checking', id: ID, fiat: 'MOP', local: 160 }, 'You do not need to do anything more.'],
         [{ state: 'done', id: ID, fiat: 'MOP', local: 160 }, 'You got your money'],
         [{ state: 'given_back', id: ID, usd: 20 }, 'Your money is back in your wallet'],
         [{ state: 'problem', id: ID, kind: 'buyer_waits', canConfirm: false }, 'Your money is safe'],
         [{ state: 'problem', id: ID, kind: 'released_early', canConfirm: true }, 'Did the money reach your account?']
      ];
      for (const [c, words] of says) {
         await show(card(c));
         expect(box.textContent, JSON.stringify(c)).toContain(words);
         expect(box.textContent, JSON.stringify(c)).not.toMatch(/Binance|USDT|buyer/i);
         // "I got it" is there exactly when the money may be with her, and it is never the gold button.
         const got = box.querySelector<HTMLButtonElement>('[data-testid="cash-abroad-got"]');
         expect(Boolean(got), JSON.stringify(c)).toBe(c.state === 'paying' || (c.state === 'problem' && c.canConfirm));
         if (got) expect(got.className).not.toContain('ffbe1a');
      }
   });

   it('has a Filipino line for every sentence it shows', () => {
      const source = readFileSync('src/views/withdraw/CashOutAbroadCard.tsx', 'utf8');
      const lib = readFileSync('src/lib/payAbroadCashOut.ts', 'utf8');
      const sentences = new Set<string>();
      for (const m of source.matchAll(/>\s*([A-Z][^<>{}\n]{2,})\s*</g)) sentences.add(m[1].trim());
      for (const m of source.matchAll(/(?:placeholder|aria-label)="([^"]+)"/g)) sentences.add(m[1]);
      for (const m of source.matchAll(/[:?(]\s*'([A-Z][^'\n]{8,})'/g)) sentences.add(m[1]);
      for (const m of lib.slice(lib.indexOf('export const ASK_WHY'), lib.indexOf('/** They ask')).matchAll(/: '([A-Z][^'\n]{8,})'/g))
         sentences.add(m[1]);
      sentences.delete('Promise');
      expect(sentences.size).toBeGreaterThan(45);
      const known = { ...filRepay, ...filWithdraw };
      expect([...sentences].filter((s) => !(s in known))).toEqual([]);
      // And the whole-app list really carries them.
      expect(filipinoByScreen['To your bank account or GCash']).toBe('Sa bank account o GCash mo');
   });
});

describe('the team’s box for a cash-out', () => {
   const row = (over: Partial<TeamCashOut> = {}): TeamCashOut => ({
      id: ID,
      user_id: '11111111-1111-4111-8111-111111111111',
      status: 'locked',
      problem: null,
      fiat: 'MOP',
      usd: 20,
      app: 'M Pay',
      pay_to_name: 'Maria Santos',
      pay_to_number: '6600 1234',
      local_amount: 160,
      extra_usd: 0.2,
      buyer: 'buyer-one',
      adv_no: '77777777777777777777',
      pay_minutes: 15,
      tx_hash: `0x${'c'.repeat(64)}`,
      binance_status: null,
      name: 'Maria Santos',
      wallet: '0x00000000000000000000000000000000000000a1',
      proofUrl: null,
      minutesLeft: null,
      created_at: '2027-02-10T10:00:00Z',
      updated_at: '2027-02-10T10:00:00Z',
      ...over
   });
   const list = (rows: TeamCashOut[], linked = false) =>
      io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'cash_orders'
            ? { data: { cashOuts: rows, binance: { linked, ok: linked ? true : null } }, error: null }
            : { data: { ok: true }, error: null }
      );
   const button = (label: string) => [...box.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label);

   it('shows nothing when there is no cash-out', async () => {
      list([]);
      await show(h(PayAbroadCashOuts));
      expect(box.querySelector('[data-testid="abroad-cash-outs"]')).toBeNull();
   });

   it('while she has not sent her USDC there is nothing to do, and it says so', async () => {
      list([row({ status: 'asked', minutesLeft: 25, tx_hash: null })]);
      await show(h(PayAbroadCashOuts));
      expect(text('[data-testid="cash-asked"]')).toContain('Nothing to do yet');
      // Her account is on the box all the time, and says it is for later.
      expect(text('[data-testid="cash-account"]')).toContain('for later. Do not give it to anybody yet');
      expect(text('[data-testid="cash-account"]')).toContain('6600 1234');
   });

   it('once her USDC is in the float: who to sell to, how much, HER account to give the buyer, and to ask first', async () => {
      list([row()]);
      await show(h(PayAbroadCashOuts));
      expect(text('[data-testid="cash-locked"]')).toContain('Sell 20 USDT to buyer-one in Binance.');
      expect(box.querySelector('a[href="https://c2c.binance.com/en/adv?code=77777777777777777777"]')).not.toBeNull();
      const account = text('[data-testid="cash-account"]');
      expect(account).toContain('Maria Santos');
      expect(account).toContain('6600 1234');
      expect(box.textContent).toContain('will you pay a friend’s account?');
      expect(box.querySelector('[data-cash]')?.getAttribute('data-tone')).toBe('butter');
      await act(async () => button('I opened the sale')?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroad: 'cash_move', id: ID, to: 'selling' } });
   });

   it('shows her account while the money is still being changed, and after the buyer paid', async () => {
      for (const over of [{ coin_state: 'coming' }, { status: 'paid' as const }, { status: 'got' as const }]) {
         io.invoke.mockResolvedValue({ data: { cashOuts: [row(over)], binance: { linked: true, ok: true } }, error: null });
         await show(h(PayAbroadCashOuts, { key: JSON.stringify(over) }));
         expect(box.querySelectorAll('[data-testid="cash-account"]').length).toBe(1);
         expect(text('[data-testid="cash-account"]')).toContain('Maria Santos');
         expect(text('[data-testid="cash-account"]')).toContain('6600 1234');
      }
   });

   it('opened from a Telegram post: that one cash-out with everything about it, and no other', async () => {
      const other = row({ id: '55555555-5555-4555-8555-555555555555', name: 'Ana Reyes' });
      io.invoke.mockResolvedValue({ data: { cashOuts: [other, row({ coin_state: 'coming' })], binance: { linked: true, ok: true } }, error: null });
      await show(h(PayAbroadCashOuts, { only: ID }));
      expect(box.querySelectorAll('[data-cash]').length).toBe(1);
      expect(box.querySelector('[data-cash]')?.getAttribute('data-cash')).toBe(ID);
      expect(text('[data-testid="cash-account"]')).toContain('6600 1234');
      // The best buyer and price are there before it can be sold, without a button to press too early.
      expect(text('[data-testid="cash-best-now"]')).toContain('Best buyer right now: buyer-one');
      expect(box.querySelector('a[href*="binance"]')).toBeNull();
      await show(h(PayAbroadCashOuts, { only: 'gone', key: 'gone' }));
      expect(text('[data-testid="abroad-one-cash-out"]')).toContain('more than two days ago');
   });

   it('says who goes first when two look the same, and shows no account to give away meanwhile', async () => {
      io.invoke.mockResolvedValue({
         data: { cashOuts: [row({ buyer: null, adv_no: null, waitsFor: 'Ana Reyes' })], binance: { linked: true, ok: true } },
         error: null
      });
      await show(h(PayAbroadCashOuts));
      expect(text('[data-testid="cash-waits"]')).toContain('finish Ana’s first');
      expect(box.querySelector('[data-testid="cash-account"]')).toBeNull();
      expect(box.querySelector('[data-cash]')?.getAttribute('data-tone')).toBe('white');
   });

   it('says so when nobody is buying for her app, and looks again on a tap', async () => {
      list([row({ buyer: null, adv_no: null })]);
      await show(h(PayAbroadCashOuts));
      expect(text('[data-testid="cash-no-buyer"]')).toContain('nobody is buying for M Pay right now');
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-refresh"]')?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroad: 'cash_move', id: ID, to: 'refresh' } });
   });

   it('there is no way to release before she says the money arrived', async () => {
      for (const status of ['locked', 'selling', 'paid'] as const) {
         list([row({ status })]);
         await show(h(PayAbroadCashOuts, { key: status }));
         expect(box.querySelector('[data-testid="cash-done"]'), status).toBeNull();
      }
      expect(text('[data-testid="cash-paid-line"]')).toContain('Do NOT release yet');
   });

   it('when she says "I got it": her screenshot, and the one tap that is the team’s', async () => {
      list([row({ status: 'got', proofUrl: 'https://example.test/proof.jpg' })]);
      await show(h(PayAbroadCashOuts));
      expect(text('[data-testid="cash-got-line"]')).toContain('release the USDT in Binance');
      expect(box.querySelector('img')?.getAttribute('src')).toBe('https://example.test/proof.jpg');
      await act(async () => button('I released it')?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroad: 'cash_move', id: ID, to: 'done' } });
   });

   it('with Binance linked the steps it can see are a small way out, not a button', async () => {
      list([row({ status: 'selling' })], true);
      await show(h(PayAbroadCashOuts));
      expect(text('[data-testid="cash-selling-line"]')).toContain('This box moves on by itself when Binance shows it.');
      const paid = box.querySelector<HTMLButtonElement>('[data-testid="cash-paid"]');
      expect([paid?.className, paid?.textContent]).toEqual(['bento-link', 'Binance does not show it? The buyer paid']);
   });

   it('a cash-out that holds her USDC can be given back, never just dropped; and not once the buyer paid her', async () => {
      list([row({ status: 'selling' })]);
      await show(h(PayAbroadCashOuts));
      expect(button('Stop this cash-out')).toBeUndefined();
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-give-back"]')?.click());
      const back = text('[data-testid="cash-back"]');
      expect(back).toContain('Send $20.00 USDC on Base from the float back to Maria’s wallet');
      expect(back).toContain('0x00000000000000000000000000000000000000a1');
      const prompts = vi.spyOn(window, 'prompt').mockReturnValue('');
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-sent-back"]')?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroad: 'cash_move', id: ID, to: 'given_back' } });
      prompts.mockRestore();
      for (const status of ['paid', 'got'] as const) {
         list([row({ status })]);
         await show(h(PayAbroadCashOuts, { key: status }));
         expect(box.querySelector('[data-testid="cash-give-back"]'), status).toBeNull();
      }
   });

   it('says what is wrong in one of three ways', async () => {
      list([row({ status: 'selling' })]);
      await show(h(PayAbroadCashOuts));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="cash-wrong"]')?.click());
      expect([...box.querySelectorAll('[data-testid="cash-wrong-kinds"] button')].map((b) => b.textContent)).toEqual([
         'The buyer has not paid',
         'The amount is not right',
         'Something else'
      ]);
      await act(async () => (box.querySelector('[data-testid="cash-wrong-kinds"] button') as HTMLButtonElement).click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', {
         body: { payAbroad: 'cash_move', id: ID, to: 'problem', problem: 'buyer_waits' }
      });
   });
});

describe('the owner’s own test of the change', () => {
   it('does nothing until he presses it, then says in words what came of it', async () => {
      io.invoke.mockResolvedValue({ data: { ok: true, usdc: 0.1, usdt: 0.0999 }, error: null });
      await show(h(PayAbroadTryChange));
      expect(io.invoke).not.toHaveBeenCalled();
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="try-change-go"]')?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroad: 'try_change' } });
      expect(text('[data-testid="try-change"]')).toContain('$0.1 USDC became 0.0999 USDT');
      io.invoke.mockResolvedValue({ data: { ok: false, why: 'no_deposit' }, error: null });
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="try-change-go"]')?.click());
      expect(text('[data-testid="try-change"]')).toContain('Send 10 cents of USDC on Base');
   });
});

describe('the rules that keep a cash-out safe', () => {
   const sql = readFileSync('supabase/migrations/20270103130000_pay_abroad_cash_out.sql', 'utf8');
   const run = readFileSync('supabase/functions/_shared/payAbroadCashOutRun.ts', 'utf8');
   const handler = readFileSync('supabase/functions/stableyard-deposit-address/payAbroad.ts', 'utf8');

   it('one cash-out a person at a time, and the amount is between $5 and $100 whatever the code believes', () => {
      expect(sql).toMatch(
         /create unique index if not exists pay_abroad_cash_outs_one_live_per_user[\s\S]*where status in \('asked', 'locked', 'selling', 'paid', 'got', 'problem'\)/
      );
      expect(sql).toContain('check (usd >= 5 and usd <= 100)');
   });

   it('a cash-out is locked only by the one database function, on one payment, once', () => {
      expect(sql).toContain("if r.status <> 'asked' then return jsonb_build_object('error', 'not_asked'");
      expect(sql).toContain('tx_hash text unique');
      // A payment that already locked another cash-out, or was already counted as a repayment, is refused. Then it is spent.
      expect(sql).toMatch(
         /c\.tx_hash = any \(v_spend\) and c\.id <> p_id\)\s+or exists \(select 1 from public\.used_payment_hashes u where u\.hash = any \(v_spend\)\)/
      );
      expect(sql).toContain('insert into public.used_payment_hashes (hash, loan_id)');
      // No other place sets "locked" from an ask.
      expect(run.match(/rpc\('pay_abroad_cash_out_lock'/g)?.length).toBe(1);
      // And the team cannot move an ask to "locked" by hand: an ask can only be stopped.
      expect(readFileSync('supabase/functions/_shared/payAbroadCashOut.ts', 'utf8')).toContain("asked: ['cancelled'],");
   });

   it('the payment is read on Base: the exact amount, from HER wallet, to the wallet on the ask', () => {
      expect(run).toMatch(
         /paid === 'bad' \|\| paid\.unproven \|\| paid\.from !== row\.from_wallet \|\| paid\.to !== row\.float_wallet \|\| paid\.micros !== want\)\s+return 'bad_payment';/
      );
      // Both wallets are the ones saved when she asked: hers from her own users row, ours from Binance itself or from
      // settings. Never from the app.
      expect(run).toContain('from_wallet: place.wallet,');
      expect(run).toContain('float_wallet: toBinance ?? float,');
      expect(run).toContain("coin_state: toBinance ? 'coming' : null");
      // Into Binance: the team is not told to sell before it is USDT.
      expect(run).toMatch(/if \(!coinsReady\(row\.coin_state\)\) return 'ok';\s+await readyToSell\(/);
   });

   it('no browser can read the table or call the lock; her account is wiped when a cash-out closes', () => {
      expect(sql).toContain('revoke all on public.pay_abroad_cash_outs from public, anon, authenticated;');
      expect(sql).toContain('revoke all on function public.pay_abroad_cash_out_lock(uuid, text, text[]) from public, anon, authenticated;');
      expect(run.match(/\.\.\.CASH_WIPED/g)?.length).toBeGreaterThanOrEqual(5);
   });

   it('the borrower’s actions need a sign-in and only ever touch their own cash-out; the team’s need an admin', () => {
      for (const action of ['cash_card', 'cash_ask', 'cash_sent', 'cash_got'])
         expect(handler).toMatch(new RegExp(`MINE = new Set\\(\\[[^\\]]*'${action}'`));
      for (const action of ['cash_orders', 'cash_move']) expect(handler).toMatch(new RegExp(`ACTIONS = new Set\\(\\[[^\\]]*'${action}'`));
      expect(run.match(/row\.user_id !== userId\) return \{ ok: false, why: 'no_order' \}/g)?.length).toBe(2);
   });

   it('Binance is only read, and the one-minute look also wakes up for a cash-out that is being sold', () => {
      // No new address at Binance: the sale's steps come from the same history GET, asked with tradeType SELL.
      expect(run).toContain("readHistory(s, n, 'SELL')");
      expect(run).not.toMatch(/sapi\//);
      expect(sql).toMatch(/pay_abroad_cash_outs c\s+where c\.status in \('locked', 'selling', 'paid', 'got'\) and c\.adv_no is not null/);
      expect(sql).toContain(
         '^(💵 Wants to cash out abroad · |🔒 Cash-out ready to sell · |🧾 Cash-out received · |🚨 Cash-out released before they confirmed · )'
      );
   });
});
