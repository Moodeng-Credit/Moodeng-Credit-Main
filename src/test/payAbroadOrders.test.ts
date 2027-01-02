// Repay from abroad, the order: the borrower's card in each state, and the team's box for a running order. Every name,
// number and amount is made up.
import { act, createElement as h } from 'react';

import { existsSync, readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PayAbroadOrders from '@/app/admin/PayAbroadOrders';
import { filRepay } from '@/i18n/coverage/byScreen/fil/repay';
import type { TeamOrder } from '@/lib/payAbroad';
import type { Card } from '@/lib/payAbroadCard';
import { payAppLogo, payAppName } from '@/lib/payAppNames';
import PayAbroadCard from '@/views/repay/PayAbroadCard';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const io = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke: io.invoke } }) }));

const PAY: Card = {
   state: 'pay',
   id: 'o1',
   fiat: 'MOP',
   local: 281.72,
   apps: ['M Pay'],
   name: 'Lei Wai Keong',
   number: '6600 0001',
   note: '',
   payBy: new Date(Date.now() + 10 * 60_000).toISOString(),
   secondsLeft: 600,
   cost: { loanUsd: 30, lenderFeeUsd: 3, sellerUsd: 1.57, sendFeeUsd: 0.2, keptUsd: 0.1, paysUsd: 34.87 }
};
const order = (over: Partial<TeamOrder> = {}): TeamOrder => ({
   id: '33333333-3333-4333-8333-333333333333',
   user_id: '11111111-1111-4111-8111-111111111111',
   loan_id: '22222222-2222-4222-8222-222222222222',
   status: 'picked',
   fiat: 'MOP',
   local_amount: '281.72',
   usdt: '33.3',
   owed_usd: '33',
   seller: 'wallet-one',
   adv_no: '33333333333333333333',
   pay_apps: ['M Pay'],
   pay_minutes: 15,
   pay_to_name: null,
   pay_to_number: null,
   pay_to_note: null,
   name: 'Maria Santos',
   wallet: '0x00000000000000000000000000000000000000aa',
   receiptUrl: null,
   secondsLeft: null,
   ...over
});

let box: HTMLDivElement;
let root: Root;
const show = async (node: ReturnType<typeof h>) => {
   await act(async () => root.render(h(MemoryRouter, null, node)));
   for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
};
const text = (sel: string) => box.querySelector(sel)?.textContent ?? '';
beforeEach(() => {
   io.invoke.mockReset();
   box = document.createElement('div');
   document.body.appendChild(box);
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
});

describe('the borrower’s card', () => {
   it('shows nothing when there is no order', async () => {
      await show(h(PayAbroadCard, { preview: { state: 'none' } }));
      expect(box.querySelector('[data-testid="pay-abroad-card"]')).toBeNull();
   });

   it('shows the amount, who to send it to, the clock and one button', async () => {
      await show(h(PayAbroadCard, { preview: PAY }));
      expect(text('[data-testid="pay-abroad-amount"]')).toBe('MOP$ 281.72');
      expect(text('[data-testid="pay-abroad-name"]')).toBe('Lei Wai Keong');
      expect(text('[data-testid="pay-abroad-number"]')).toBe('6600 0001');
      expect(text('[data-testid="pay-abroad-clock"]')).toMatch(/^(9:5\d|10:00)$/);
      expect([...box.querySelectorAll('button')].filter((b) => !b.getAttribute('aria-label')).map((b) => b.textContent)).toEqual([
         'I sent it. Add my receipt',
         'Talk to us on Messenger'
      ]);
   });

   it('names every cost with whose it is: the fee is the lender’s, and Moodeng takes none', async () => {
      await show(h(PayAbroadCard, { preview: PAY }));
      const cost = text('[data-testid="pay-abroad-cost"]');
      expect(cost).toContain('You borrowed$30.00');
      expect(cost).toContain('Lender’s fee$3.00');
      expect(cost).toContain('Money changer’s rate (theirs)$1.57');
      expect(cost).toContain('Sending fee (Binance’s)$0.20');
      expect(cost).toContain('Stays in your wallet$0.10');
      expect(cost).toContain('You send$34.87 = MOP$ 281.72');
      expect(text('[data-testid="pay-abroad-zero"]')).toBe('As always, Moodeng’s fees are 0.');
      // The only thing said about a fee of ours is that it is 0: the loan's fee is never called ours, and the lender is not named.
      expect(box.textContent).not.toMatch(/Moodeng[’']s fee(?!s are 0)|our fee|BitRepo/i);
   });

   it('says plainly what to do in every other state, and never shows the seller then', async () => {
      const says: Array<[Card, string]> = [
         [{ state: 'getting_ready', id: 'o1', fiat: 'MOP', local: 281.72, apps: ['M Pay'] }, 'Do not send anything yet.'],
         [{ state: 'time_up', id: 'o1' }, 'Do not send money now.'],
         [
            { state: 'ready_check', id: 'o1', fiat: 'MOP', local: 281.72, apps: ['M Pay'], minutes: 15, hours: null },
            'Tap only when you are at your phone'
         ],
         [{ state: 'checking', id: 'o1', fiat: 'MOP', local: 281.72, needsTap: false }, 'Do not pay again.'],
         [{ state: 'problem', id: 'o1', kind: 'seller_waits' }, 'Do not pay again.'],
         [{ state: 'problem', id: 'o1', kind: 'amount' }, 'Do not pay again.'],
         [{ state: 'problem', id: 'o1', kind: 'receipt' }, 'Do not pay again.'],
         [{ state: 'done', id: 'o1' }, 'Your loan is paid']
      ];
      for (const [card, words] of says) {
         await show(h(PayAbroadCard, { preview: card, key: card.state }));
         expect(box.textContent, card.state).toContain(words);
         expect(box.querySelector('[data-testid="pay-abroad-number"]'), card.state).toBeNull();
         expect(box.querySelector('[data-testid="pay-abroad-sent"]'), card.state).toBeNull();
         // Only when the time ran out: the money may already be with the money changer, so a receipt is still taken.
         expect(Boolean(box.querySelector('[data-testid="pay-abroad-late"]')), card.state).toBe(card.state === 'time_up');
      }
   });

   it('shows its picture only while the money is being sent or is on its way', async () => {
      const picture = () => box.querySelector('[data-testid="pay-abroad-scene"] img');
      await show(h(PayAbroadCard, { preview: PAY, key: 'pay' }));
      expect(picture()?.getAttribute('src')).toBe('/pay-abroad/sending.webp');
      // It says nothing the words do not say: a screen reader skips it.
      expect(picture()?.getAttribute('alt')).toBe('');
      await show(
         h(PayAbroadCard, { preview: { state: 'checking', id: 'o1', fiat: 'MOP', local: 281.72, needsTap: false }, key: 'checking' })
      );
      expect(picture()).not.toBeNull();
      // Not before the money is handed over, and not when nothing moves.
      const still: Card[] = [
         { state: 'getting_ready', id: 'o1', fiat: 'MOP', local: 281.72, apps: [] },
         { state: 'time_up', id: 'o1' },
         { state: 'done', id: 'o1' }
      ];
      for (const card of still) {
         await show(h(PayAbroadCard, { preview: card, key: card.state }));
         expect(picture(), card.state).toBeNull();
      }
      expect(existsSync('public/pay-abroad/sending.webp')).toBe(true);
   });

   it('has a Filipino line for every sentence it shows', () => {
      const source = readFileSync('src/views/repay/PayAbroadCard.tsx', 'utf8');
      // The words between tags, the labels of the cost lines and the messages: everything a borrower reads that is not a number or a name.
      const sentences = new Set<string>();
      for (const m of source.matchAll(/>\s*([A-Z][^<>{}\n]{2,})\s*</g)) sentences.add(m[1].trim());
      for (const m of source.matchAll(/(?:label|whose)="([^"]+)"/g)) sentences.add(m[1]);
      for (const m of source.matchAll(/: '([A-Z][^'\n]{8,})'/g)) sentences.add(m[1]);
      expect(sentences.size).toBeGreaterThan(25);
      const missing = [...sentences].filter((s) => !(s in filRepay));
      expect(missing).toEqual([]);
   });
});

describe('the ready check, the scam guard and a payment that needs a look', () => {
   const READY: Card = { state: 'ready_check', id: 'o1', fiat: 'MOP', local: 281.72, apps: ['M Pay'], minutes: 15, hours: null };

   it('asks if they are at their phone before anything is bought, and tells the team on the tap', async () => {
      io.invoke.mockResolvedValue({ data: { ok: true }, error: null });
      await show(h(PayAbroadCard, { preview: READY }));
      expect(box.textContent).toContain('Ready to send your payment?');
      expect(box.textContent).toContain('MOP$ 281.72');
      expect(box.textContent).toContain('15');
      const ready = box.querySelector<HTMLButtonElement>('[data-testid="pay-abroad-ready"]');
      expect(ready?.textContent).toBe('I’m ready now');
      // Not the gold button: nothing is paid by this tap.
      expect(ready?.className).not.toContain('#ffd23f');
      // First hi on our Facebook page, so somebody is there when the team buys.
      expect(ready?.disabled).toBe(true);
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="pay-abroad-hi"]')?.click());
      open.mockRestore();
      expect(ready?.disabled).toBe(false);
      await act(async () => ready?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroadMine: 'ready', orderId: 'o1' } });
   });

   it('says on every step with a name and number that they show only in the app, never in a chat', async () => {
      for (const card of [READY, { state: 'getting_ready', id: 'o1', fiat: 'MOP', local: 281.72, apps: ['M Pay'] } as Card, PAY]) {
         await show(h(PayAbroadCard, { preview: card, key: card.state }));
         expect(text('[data-testid="pay-abroad-only-here"]'), card.state).toContain('We never send them in a chat.');
      }
   });

   it('says that one tap on Repay is still theirs, only when their loan does not close by itself', async () => {
      await show(h(PayAbroadCard, { preview: { state: 'checking', id: 'o1', fiat: 'MOP', local: 281.72, needsTap: true } }));
      expect(text('[data-testid="pay-abroad-needs-tap"]')).toContain('tap Repay to close your loan');
      await show(h(PayAbroadCard, { preview: { state: 'checking', id: 'o1', fiat: 'MOP', local: 281.72, needsTap: false }, key: 'auto' }));
      expect(box.querySelector('[data-testid="pay-abroad-needs-tap"]')).toBeNull();
   });

   it('names what is wrong in plain words, and takes a clearer receipt only when that is what is wrong', async () => {
      const says = {
         seller_waits: 'has not confirmed your payment yet',
         amount: 'is not the amount of your payment',
         receipt: 'could not read your receipt'
      };
      for (const kind of ['seller_waits', 'amount', 'receipt'] as const) {
         await show(h(PayAbroadCard, { preview: { state: 'problem', id: 'o1', kind }, key: kind }));
         expect(box.textContent, kind).toContain(says[kind]);
         expect(Boolean(box.querySelector('[data-testid="pay-abroad-clearer"]')), kind).toBe(kind === 'receipt');
         // Never a word that the payment failed or is lost: a person is looking.
         expect(box.textContent, kind).not.toMatch(/failed|lost|scam|cancel/i);
      }
   });
});

describe('the team’s box for an order', () => {
   const list = (orders: TeamOrder[]) =>
      io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'orders' ? { data: { orders }, error: null } : { data: { ok: true }, error: null }
      );

   it('shows nothing when no order is running', async () => {
      list([]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(box.querySelector('[data-testid="abroad-orders"]')).toBeNull();
   });

   it('after a seller is picked, waits for the borrower to say they are ready, and says not to buy yet', async () => {
      list([order()]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-waits-ready"]')).toContain('Do not buy yet');
      // No Binance link and no form while they are not at their phone: the seller's clock starts when you buy.
      expect(box.querySelector('a[href^="https://c2c.binance.com"]')).toBeNull();
      expect([...box.querySelectorAll('button')].some((b) => b.textContent === 'The seller said yes: show Maria where to pay')).toBe(false);
      expect(box.querySelector('[data-testid="order-not-told"]')).toBeNull();
      // Told another way (a call, a chat): one tap goes on without the ready tap.
      const anyway = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Maria told me they are ready');
      await act(async () => anyway?.click());
      expect(box.querySelector('a[href^="https://c2c.binance.com"]')).not.toBeNull();
   });

   it('the team picks the moment: "I’m at Binance now" asks the borrower to come', async () => {
      io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'orders'
            ? { data: { orders: [order()] }, error: null }
            : { data: { ok: true, told: body.payAbroad === 'order_call' }, error: null }
      );
      await show(h(PayAbroadOrders, { version: 0 }));
      const ask = [...box.querySelectorAll('button')].find((b) => b.textContent === 'I’m at Binance now: ask Maria to come');
      await act(async () => ask?.click());
      expect(io.invoke.mock.calls.some(([, { body }]) => body.payAbroad === 'order_call' && body.orderId === order().id)).toBe(true);
      expect(text('[data-testid="order-called"]')).toContain('You get a Telegram post the moment Maria taps');
   });

   it('says when the message did not reach them, so the team tells them by hand', async () => {
      list([order({ toldReady: false })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-not-told"]')).toContain('Tell them yourself');
   });

   it('once they are ready, says so with the time left, and one button gives the seller’s details with the seller’s yes in its own words', async () => {
      list([order({ readySeconds: 1130 })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(box.textContent).toContain('Maria Santos');
      expect(box.textContent).toContain('MOP$ 281.72');
      expect(box.querySelector('a[href="https://c2c.binance.com/en/adv?code=33333333333333333333"]')).not.toBeNull();
      expect(text('[data-testid="order-ready"]')).toContain('Maria is at their phone now (18:50 left)');
      expect(box.querySelector('[data-order]')?.getAttribute('data-tone')).toBe('butter');
      // No tick box any more: the button says what the tap means, and it stays shut until there is a name and a number.
      expect(box.querySelector('input[type="checkbox"]')).toBeNull();
      const open = [...box.querySelectorAll('button')].find((b) => b.textContent === 'The seller said yes: show Maria where to pay');
      expect(open?.disabled).toBe(true);
   });

   it('a seller whose account is on file: Buy is the whole step, and the form is one tap away', async () => {
      list([order({ readySeconds: 1130, onFile: true })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-ready"]')).toContain('Maria is at their phone now (18:50 left). Tap Buy in Binance. That is all.');
      expect(text('[data-testid="order-on-file"]')).toContain('opens by itself within a minute');
      expect(box.querySelector('a[href="https://c2c.binance.com/en/adv?code=33333333333333333333"]')).not.toBeNull();
      // No form to fill: nothing to paste, nothing to ask the seller.
      expect([...box.querySelectorAll('button')].some((b) => b.textContent === 'The seller said yes: show Maria where to pay')).toBe(false);
      const byHand = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Add the details by hand instead');
      await act(async () => byHand?.click());
      expect([...box.querySelectorAll('button')].some((b) => b.textContent === 'The seller said yes: show Maria where to pay')).toBe(true);
      expect(box.querySelector('[data-testid="order-on-file"]')).toBeNull();
   });

   it('a card that opened by itself says which account was shown, and one tap gives another one', async () => {
      list([order({ status: 'open', from_file: true, pay_to_name: 'Test Seller', pay_to_number: '6600 0001', secondsLeft: 600 })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-from-file"]')).toContain('ending 0001');
      expect(box.textContent).not.toContain('6600 0001');
      const other = [...box.querySelectorAll('button')].find((b) => b.textContent === 'The Binance order shows another account');
      await act(async () => other?.click());
      expect([...box.querySelectorAll('button')].some((b) => b.textContent === 'The seller said yes: show Maria where to pay')).toBe(true);
   });

   it('reads a screenshot that is pasted, and leaves pasted text alone', async () => {
      list([order({ readySeconds: 900 })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      const form = box.querySelector('[data-testid="abroad-payto"]') as HTMLElement;
      const paste = (files: File[]) => {
         const event = new Event('paste', { bubbles: true, cancelable: true });
         Object.defineProperty(event, 'clipboardData', { value: { files } });
         return event;
      };
      // Text on the clipboard (a name typed over): nothing is sent anywhere.
      await act(async () => void form.dispatchEvent(paste([])));
      expect(io.invoke.mock.calls.filter(([, a]) => a.body.payAbroad === 'order_shot')).toHaveLength(0);
      const shot = paste([new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' })]);
      await act(async () => void form.dispatchEvent(shot));
      for (let i = 0; i < 20; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
      expect(shot.defaultPrevented).toBe(true);
      const sent = io.invoke.mock.calls.find(([, a]) => a.body.payAbroad === 'order_shot')?.[1].body;
      expect(sent).toMatchObject({
         payAbroad: 'order_shot',
         orderId: '33333333-3333-4333-8333-333333333333',
         mime: 'image/png',
         image: 'AQID'
      });
   });

   it('when the receipt is in, shows it and the one tap that is the team’s', async () => {
      list([
         order({ status: 'sent', pay_to_name: 'Lei Wai Keong', pay_to_number: '6600 0001', receiptUrl: 'https://example.test/receipt.jpg' })
      ]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-sent"]')).toContain('tap “Transferred, notify seller” in Binance');
      expect(box.querySelector('img')?.getAttribute('src')).toBe('https://example.test/receipt.jpg');
      const tapped = [...box.querySelectorAll('button')].find((b) => b.textContent === 'I tapped it in Binance');
      await act(async () => tapped?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', {
         body: { payAbroad: 'order_move', orderId: '33333333-3333-4333-8333-333333333333', to: 'told_seller' }
      });
   });
});

describe('the borrower’s own choice to pay in local money', () => {
   const OFFER: Card = {
      state: 'offer',
      fiat: 'MOP',
      money: 'Macau patacas (MOP$)',
      hours: { open: true, from: 9, to: 21, time: 'Macau' },
      apps: [
         { app: 'M Pay', local: 281.72 },
         { app: 'Bank Transfer', local: 283.05 }
      ]
   };

   it('offers the apps somebody would take the money by today, each with its amount, and one plain button', async () => {
      await show(h(PayAbroadCard, { preview: OFFER }));
      expect(box.textContent).toContain('Pay with the money you have here');
      const apps = [...box.querySelectorAll('[role="radio"]')];
      expect(apps.map((b) => b.textContent)).toEqual(['MPayMOP$ 281.72', 'Bank TransferMOP$ 283.05']);
      expect(apps.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false']);
      // Nothing is paid by this tap: it is not the gold money button.
      expect(box.querySelector('[data-testid="pay-abroad-ask"]')?.className).not.toContain('#ffd23f');
      expect(box.querySelector('[data-testid="pay-abroad-sent"]')).toBeNull();
   });

   it('names each app the way people know it, with its real logo where the app has one, and asks with Binance’s own name', async () => {
      io.invoke.mockResolvedValue({ data: { ok: true }, error: null });
      const peso: Card = {
         state: 'offer',
         fiat: 'PHP',
         money: 'Philippine pesos (₱)',
         hours: { open: true, from: 9, to: 21, time: 'Philippine' },
         apps: [
            { app: 'Gcash', local: 1304.3 },
            { app: 'Banco De Oro (BDO)', local: 1310 },
            { app: 'Some New Bank', local: 1312 }
         ]
      };
      await show(h(PayAbroadCard, { preview: peso, key: 'peso' }));
      const rows = [...box.querySelectorAll('[role="radio"]')];
      expect(rows.map((b) => b.textContent)).toEqual(['GCash₱ 1,304.30', 'BDO₱ 1,310.00', 'Some New Bank₱ 1,312.00']);
      // A logo only where we have the real one: never a drawn guess.
      expect(rows.map((b) => b.querySelectorAll('svg').length)).toEqual([1, 0, 0]);
      await act(async () => (box.querySelector('[data-testid="pay-abroad-ask"]') as HTMLButtonElement).click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroadMine: 'ask', app: 'Gcash' } });
      expect(payAppName('M Pay')).toBe('MPay');
      expect(payAppLogo('Banco De Oro (BDO)')).toBeNull();
   });

   it('says which money it is by its full name, and when this way works', async () => {
      await show(h(PayAbroadCard, { preview: OFFER }));
      expect(text('[data-testid="pay-abroad-money"]')).toContain('You pay in');
      expect(text('[data-testid="pay-abroad-money"]')).toContain('Macau patacas (MOP$)');
      expect(text('[data-testid="pay-abroad-hours"]')).toContain('Open every day from 9 in the morning to 9 at night.');
      expect(text('[data-testid="pay-abroad-hours"]')).toContain('(Macau time)');
      expect(box.querySelector('[data-testid="pay-abroad-closed"]')).toBeNull();
   });

   it('at night where that money is used there is no button, only when to come back', async () => {
      const night: Card = { ...OFFER, hours: { open: false, from: 9, to: 21, time: 'Macau' } } as Card;
      await show(h(PayAbroadCard, { preview: night, key: 'night' }));
      expect(box.querySelector('[data-testid="pay-abroad-ask"]')).toBeNull();
      expect(text('[data-testid="pay-abroad-closed"]')).toBe('It is night there now. Come back after 9 in the morning.');
      // The amounts still show: they can see what it will be.
      expect(box.querySelectorAll('[role="radio"]').length).toBe(2);
      // The same for the ready step of an order that is waiting.
      await show(
         h(PayAbroadCard, {
            key: 'ready-night',
            preview: {
               state: 'ready_check',
               id: 'o1',
               fiat: 'MOP',
               local: 281.72,
               apps: ['M Pay'],
               minutes: 15,
               hours: { open: false, from: 9, to: 21, time: 'Macau' }
            }
         })
      );
      expect(box.querySelector('[data-testid="pay-abroad-ready"]')).toBeNull();
      expect(text('[data-testid="pay-abroad-closed"]')).toContain('Come back after 9 in the morning.');
   });

   it('a currency with no hours kept, or an older answer of the server, shows no hours and keeps the button', async () => {
      const plain = { state: 'offer', fiat: 'USD', apps: [{ app: 'Zelle', local: 38.6 }] } as unknown as Card;
      await show(h(PayAbroadCard, { preview: plain, key: 'plain' }));
      expect(box.querySelector('[data-testid="pay-abroad-hours"]')).toBeNull();
      expect(box.querySelector('[data-testid="pay-abroad-money"]')).toBeNull();
      expect(box.querySelector('[data-testid="pay-abroad-ask"]')).not.toBeNull();
   });

   it('asks the team with the app they picked', async () => {
      io.invoke.mockResolvedValue({ data: { ok: true }, error: null });
      await show(h(PayAbroadCard, { preview: OFFER }));
      const bank = [...box.querySelectorAll('[role="radio"]')].find(
         (b) => b.getAttribute('data-app') === 'Bank Transfer'
      ) as HTMLButtonElement;
      await act(async () => bank.click());
      expect(bank.getAttribute('aria-checked')).toBe('true');
      await act(async () => (box.querySelector('[data-testid="pay-abroad-ask"]') as HTMLButtonElement).click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroadMine: 'ask', app: 'Bank Transfer' } });
   });

   it('after the ask says what they asked for, and not to send anything yet', async () => {
      await show(h(PayAbroadCard, { preview: { state: 'asked', fiat: 'MOP', app: 'M Pay', local: 281.72 } }));
      expect(text('[data-testid="pay-abroad-asked"]')).toBe('MPay · MOP$ 281.72');
      expect(box.textContent).toContain('Do not send anything yet.');
      expect(box.querySelector('[data-testid="pay-abroad-number"]')).toBeNull();
   });
});

describe('a payment on its way does not make the loan late', () => {
   const sql = readFileSync('supabase/migrations/20270102230000_pay_abroad_on_time.sql', 'utf8');
   const run = readFileSync('supabase/functions/_shared/payAbroadOrdersRun.ts', 'utf8');

   it('is asked for at "I sent it", and every hour while an order runs', () => {
      expect(run).toContain("svc.rpc('pay_abroad_keep_on_time', { p_order: order.id })");
      expect(sql).toContain("cron.schedule('pay-abroad-on-time-hourly', '40 * * * *', 'select app_private.pay_abroad_keep_on_time()')");
   });

   it('moves the due day the way every other move does, so no late check has to know about orders', () => {
      expect(sql).toContain(
         'insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason)'
      );
      expect(sql).toContain('update public.loans set due_date = v_new, due_moved_days = due_moved_days + 1 where id = l.id;');
   });

   it('only for a receipt that came before the deadline, while the deadline is ahead and near, and 3 days at most', () => {
      expect(sql).toContain(
         'continue when v_deadline is null or o.sent_at >= v_deadline or now() >= v_deadline or v_deadline - now() > p_near;'
      );
      expect(sql).toContain("p_near interval default interval '26 hours'");
      expect(sql).toContain('and x.due_moved_days < 3');
      expect(sql).toContain('check (due_moved_days between 0 and 3)');
      // A loan paid in parts is left alone: its next part's own day counts.
      expect(sql).toContain('jsonb_array_length(l.repayment_schedule) = 0');
      // One loan that cannot be moved never stops the borrower's "I sent it".
      expect(sql).toContain('exception when others then');
   });

   it('cannot be called from a browser', () => {
      expect(sql).toContain('revoke all on function public.pay_abroad_keep_on_time(uuid) from public, anon, authenticated;');
      expect(sql).toContain('grant execute on function public.pay_abroad_keep_on_time(uuid) to service_role;');
   });
});

describe('the team says what is wrong, and sees which loans close by themselves', () => {
   const list = (orders: TeamOrder[]) =>
      io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'orders' ? { data: { orders }, error: null } : { data: { ok: true }, error: null }
      );

   it('"Something is wrong" asks which of the three it is and saves that one', async () => {
      list([order({ status: 'told_seller' })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="order-wrong"]')?.click());
      const kinds = [...box.querySelectorAll('[data-testid="order-wrong-kinds"] button')].map((b) => b.textContent);
      expect(kinds).toEqual(['The seller has not released', 'The amount is not right', 'I can’t read the receipt']);
      await act(async () => (box.querySelectorAll('[data-testid="order-wrong-kinds"] button')[1] as HTMLButtonElement).click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', {
         body: { payAbroad: 'order_move', orderId: '33333333-3333-4333-8333-333333333333', to: 'problem', problem: 'amount' }
      });
   });

   it('a problem stands out, says what their card says, and has a way on', async () => {
      list([order({ status: 'problem', problem: 'receipt' })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-problem"]')).toContain('Their card asks for a clearer picture');
      expect(box.querySelector('[data-order]')?.getAttribute('data-tone')).toBe('butter');
      const way = [...box.querySelectorAll('button')].map((b) => b.textContent);
      for (const label of ['Solved: the USDT arrived', 'Solved: I told the seller', 'Open their card again', 'Stop this order'])
         expect(way).toContain(label);
   });

   it('says when a loan will NOT close by itself, so nobody waits for it', async () => {
      list([order({ status: 'arrived', closes: false })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-no-auto"]')).toContain('Maria has to tap Repay');
      list([order({ status: 'arrived', closes: true })]);
      await show(h(PayAbroadOrders, { version: 1, key: 'auto' }));
      expect(text('[data-testid="order-auto"]')).toContain('closes by itself');
      expect(box.querySelector('[data-testid="order-no-auto"]')).toBeNull();
   });
});

describe('the rules behind the ready check and the problem state', () => {
   const sql = readFileSync('supabase/migrations/20270103040000_pay_abroad_ready_and_problems.sql', 'utf8');

   it('a problem keeps the order alive: one live order a loan, and the loan is still kept on time', () => {
      expect(sql).toMatch(/pay_abroad_orders_one_live_per_loan[\s\S]*'problem'/);
      expect(sql).toMatch(/status in \('sent', ?'told_seller', ?'arrived', ?'problem'\)/);
      expect(sql).toMatch(/check \(problem is null or problem in \('seller_waits', ?'amount', ?'receipt'\)\)/);
   });

   it('the team post for "ready" has its rule, so it is not held back as an unknown post', () => {
      expect(sql).toContain('^✋ Ready to pay from abroad · ');
   });

   it('the message the team copies never promises the name and number by chat', () => {
      const lib = readFileSync('src/lib/payAbroad.ts', 'utf8');
      expect(lib).not.toContain('In my next message I send you the name and number');
      expect(lib).toContain('We never send them in a chat.');
      expect(readFileSync('src/app/admin/PayAbroadSection.tsx', 'utf8')).not.toContain('the seller’s name and number from the order');
   });
});

describe('fewer taps: what runs by itself', () => {
   const withLink = (orders: TeamOrder[], binance: Record<string, unknown> | null) =>
      io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'orders'
            ? { data: { orders, ...(binance ? { binance } : {}) }, error: null }
            : { data: { ok: true }, error: null }
      );

   it('says how to link Binance when it is not, and that a reading key cannot buy or withdraw', async () => {
      withLink([], { linked: false, ok: null, at: null, why: null });
      await show(h(PayAbroadOrders, { version: 0 }));
      const line = text('[data-testid="abroad-binance"]');
      expect(line).toContain('Binance is not linked.');
      expect(line).toContain('Enable Reading');
      expect(line).toContain('BINANCE_READ_KEY');
      expect(line).toContain('A reading key cannot buy, sell, confirm or withdraw.');
   });

   it('with Binance linked, the two taps on this page become a small way out, and the box says it moves by itself', async () => {
      withLink([order({ status: 'sent', pay_to_name: 'Lei Wai Keong', pay_to_number: '6600 0001' })], {
         linked: true,
         ok: true,
         at: null,
         why: null
      });
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-sent"]')).toContain('This box moves on by itself when Binance shows it.');
      const tapped = box.querySelector<HTMLButtonElement>('[data-testid="order-tapped"]');
      expect(tapped?.className).toBe('bento-link');
      expect(tapped?.textContent).toBe('Binance does not show it? I tapped it');
      expect(text('[data-testid="abroad-binance"]')).toContain('Binance is linked');
   });

   it('when Binance cannot be read, says why and gives the buttons back', async () => {
      withLink([order({ status: 'told_seller' })], { linked: true, ok: false, at: null, why: 'Binance refused the key.' });
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="abroad-binance"]')).toContain('Binance refused the key.');
      const arrived = box.querySelector<HTMLButtonElement>('[data-testid="order-arrived"]');
      expect(arrived?.className).toBe('bento-btn');
      expect(arrived?.textContent).toBe('The USDT arrived');
   });

   it('an order starts by itself when a borrower asks, with the seller the page would put on top, and no message while they are in the app', () => {
      const run = readFileSync('supabase/functions/_shared/payAbroadOrdersRun.ts', 'utf8');
      const handler = readFileSync('supabase/functions/stableyard-deposit-address/payAbroad.ts', 'utf8');
      expect(handler).toMatch(/if \(asked\.ok\) \{[\s\S]*startFromAsk\(svc, userId\)/);
      expect(run).toContain('return startWith(svc, null, ask.loan_id, ask.fiat, pick, true, ask.app);');
      // A seller on file is preferred, and one who cancelled before is left out.
      expect(run).toContain('choices.filter((c) => !skip.has(c.seller)),');
      expect(run).toContain('if (inApp) return { ok: true, order: made as OrderRow };');
      // The same checks as the team's own pick: a seller who refuses another person's payment is never given to a borrower.
      expect(run.match(/if \(choice\.rule !== 'silent'\) return \{ ok: false, why: 'seller_refuses' \};/g)?.length).toBe(1);
   });

   it('the seller is read again when they tap "I’m ready now", and the post goes straight to that seller in Binance', () => {
      const run = readFileSync('supabase/functions/_shared/payAbroadOrdersRun.ts', 'utf8');
      expect(run).toContain('const fresh = wasReady ? {} : await freshSeller(svc, order);');
      expect(run).toContain('[{ text: `Step 2: Buy from ${o.seller} in Binance`, url: buyLink(o.adv_no) }],');
      expect(run).toContain('inlineKeyboard: readyButtons(current, onFile),');
   });

   it('Binance is only read, with a key that is the owner’s to set, and never asked to buy, confirm or cancel', () => {
      const reader = readFileSync('supabase/functions/_shared/payAbroadBinanceRun.ts', 'utf8');
      // One address at Binance, a GET of the history. Nothing else is ever called.
      expect(reader.match(/\/sapi\/[a-zA-Z0-9/]+/g)).toEqual(['/sapi/v1/c2c/orderMatch/listUserOrderHistory']);
      expect(reader).not.toMatch(/method: 'POST'|method: 'DELETE'|method: 'PUT'/);
      expect(reader).toContain("Deno.env.get('BINANCE_READ_KEY')");
      const sql = readFileSync('supabase/migrations/20270103090000_pay_abroad_by_itself.sql', 'utf8');
      expect(sql).toContain('create unique index if not exists pay_abroad_orders_binance_order_no');
      expect(sql).toContain("cron.schedule('pay-abroad-binance-watch', '* * * * *'");
   });
});

describe('the float refills itself', () => {
   const withLink = (orders: TeamOrder[], move: { linked: boolean; address: string | null }) =>
      io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'orders'
            ? { data: { orders, binance: { linked: true, ok: true, at: null, why: null, move } }, error: null }
            : { data: { ok: true }, error: null }
      );

   it('says how to switch it on, with our server’s own address to give Binance, and the three ticks', async () => {
      withLink([], { linked: false, address: '203.0.113.7' });
      await show(h(PayAbroadOrders, { version: 0 }));
      const how = text('[data-testid="abroad-refill-key"]');
      expect(text('[data-testid="abroad-server-address"]')).toBe('203.0.113.7');
      for (const words of [
         'Withdrawal Whitelist',
         'Enable Spot & Margin Trading',
         'Enable Withdrawals',
         'BINANCE_MOVE_KEY',
         'at most $120'
      ])
         expect(how).toContain(words);
   });

   it('says so when it is on, and each order says how its refill stands', async () => {
      withLink(
         [order({ status: 'done', refill: { state: 'withdrawn', usdc: 33.29, why: null, needsPerson: false, tx: `0x${'a'.repeat(64)}` } })],
         { linked: true, address: null }
      );
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="abroad-refill-key"]')).toContain('The float refills itself');
      expect(text('[data-testid="order-refill"]')).toContain('The float is refilled: $33.29 USDC came back from Binance.');
      expect(box.querySelector('[data-testid="order-refill"] a')?.getAttribute('href')).toContain(`0x${'a'.repeat(64)}`);
   });

   it('says plainly when a refill stopped for a person, and when Binance’s own rule keeps the withdrawal a person’s', async () => {
      withLink(
         [
            order({ id: 'a1', status: 'done', refill: { state: 'withdrawing', usdc: 33.29, why: 'x', needsPerson: true, tx: null } }),
            order({
               id: 'a2',
               loan_id: 'l2',
               status: 'arrived',
               refill: { state: 'converted', usdc: 20, why: 'travel_rule', needsPerson: false, tx: null }
            })
         ],
         { linked: true, address: null }
      );
      await show(h(PayAbroadOrders, { version: 0 }));
      const lines = [...box.querySelectorAll('[data-testid="order-refill"]')].map((n) => n.textContent);
      expect(lines[0]).toContain('stopped for a person');
      expect(lines[1]).toContain('withdraw it to the float by hand');
   });

   it('the rules that keep it safe are in the database and in the one file that talks to Binance', () => {
      const sql = readFileSync('supabase/migrations/20270103110000_pay_abroad_refill.sql', 'utf8');
      const code = readFileSync('supabase/functions/_shared/payAbroadRefill.ts', 'utf8');
      // One refill an order, only for an order that arrived, a max and a cap, a switch.
      expect(sql).toMatch(/order_id uuid not null unique references public\.pay_abroad_orders/);
      expect(sql).toContain("if o.status not in ('arrived', 'done') then return jsonb_build_object('error', 'not_arrived')");
      for (const check of ["'over_max'", "'daily_cap'", "'off'"]) expect(sql).toContain(check);
      // The relay sends to Binance only, and only to the addresses listed; no browser can call it.
      expect(sql).toContain("'https://api.binance.com' || p_path");
      expect(sql.match(/\('(?:GET|POST)',\s+'\/sapi\/[^']+'\)/g)?.length).toBe(9);
      expect(sql).toContain("execute format('revoke all on function %s from public, anon, authenticated', f);");
      // The withdrawal: always USDC, always the network Binance itself lists for Base, always to the float wallet, our id on file first.
      expect(code).toContain("coin: 'USDC',\n         network: net.network,\n         address: wallet,");
      expect(code).toMatch(/state: 'withdrawing',\s*withdraw_client_id: id[\s\S]*\/sapi\/v1\/capital\/withdraw\/apply/);
      expect(code).toMatch(/state: 'quoted',[\s\S]{0,120}quote_id: quoteId[\s\S]*\/sapi\/v1\/convert\/acceptQuote/);
      // It starts from "arrived" and nowhere else.
      const run = readFileSync('supabase/functions/_shared/payAbroadOrdersRun.ts', 'utf8');
      expect(run.match(/refillOrder\(svc, orderId, \{ begin: true \}\)/g)?.length).toBe(1);
   });
});

describe('straight from Binance to the borrower', () => {
   const withOrder = (o: TeamOrder) =>
      io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'orders'
            ? {
                 data: { orders: [o], binance: { linked: true, ok: true, at: null, why: null, move: { linked: true, address: null } } },
                 error: null
              }
            : { data: { ok: true }, error: null }
      );
   const direct = (refill: Record<string, unknown>) =>
      order({
         status: 'arrived',
         payout: { state: 'direct', amount: 33.1, txHash: null, why: null, needsPerson: false },
         refill: { usdc: null, why: null, needsPerson: false, tx: null, direct: true, ...refill } as TeamOrder['refill']
      });

   it('says Binance pays them straight, and that it takes a few minutes', async () => {
      withOrder(direct({ state: 'withdrawing', usdc: 33.29 }));
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-payout"]')).toContain('Binance pays Maria straight');
      expect(text('[data-testid="order-refill"]')).toContain('Binance is sending the USDC to their wallet.');
      // Nothing to tap: no float button, no by-hand steps while it is going well.
      expect(box.querySelector('[data-testid="order-payout-again"]')).toBeNull();
      expect(box.querySelector('[data-testid="order-by-hand"]')).toBeNull();
   });

   it('never reads as paid before Binance has sent it, and gives the by-hand steps when it is stuck', async () => {
      withOrder(direct({ state: 'converted', usdc: 33.29, why: 'no_usdc' }));
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-refill"]')).toContain('They are not paid yet.');
      expect(text('[data-testid="order-by-hand"]')).toContain('send all of it on Base to their Moodeng wallet');
   });

   it('says paid once Binance shows the withdrawal completed', async () => {
      withOrder(direct({ state: 'withdrawn', usdc: 33.29, tx: `0x${'b'.repeat(64)}` }));
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-refill"]')).toContain('Paid: $33.29 USDC went from Binance straight to their wallet.');
   });

   it('an order is paid by Binance OR by the float, decided once in the database', () => {
      const sql = readFileSync('supabase/migrations/20270103140000_pay_abroad_straight_from_binance.sql', 'utf8');
      // Straight: only when nobody has paid or is paying, and it makes the order's one payout row itself.
      expect(sql).toContain("if v_paid then return jsonb_build_object('error', 'float_has_it'); end if;");
      expect(sql).toMatch(/values \(o\.id, o\.loan_id, o\.user_id, v_amount, v_dest, 'direct', 'paid straight from Binance'\);/);
      // Back into the float: only for an order the float took.
      expect(sql).toContain("if not v_paid then return jsonb_build_object('error', 'float_did_not_pay'); end if;");
      // The same amount and wallet rules as the float's.
      expect(sql).toContain('v_amount := round(o.usdt - 0.20, 2);');
      expect(sql).toContain('v_amount < o.owed_usd or v_amount > o.owed_usd + 0.50');
      expect(sql).toContain("v_dest := lower(coalesce(v_loan.borrower_wallet, ''));");
      const run = readFileSync('supabase/functions/_shared/payAbroadOrdersRun.ts', 'utf8');
      expect(run).toMatch(
         /payFrom\(svc\)\) === 'binance' && refillLinked\(\)[\s\S]*refillOrder\(svc, orderId, \{ begin: true, direct: true \}\)[\s\S]*if \(direct\.state !== 'none'\) return;/
      );
   });
});

describe('the owner carries every fee, and the cheap way out of Binance', () => {
   const sql = readFileSync('supabase/migrations/20270103150000_pay_abroad_bnb_route.sql', 'utf8');
   const code = readFileSync('supabase/functions/_shared/payAbroadRefill.ts', 'utf8');

   it('the borrower buys no sending fee, and what is paid to them is everything they bought', () => {
      expect(readFileSync('supabase/functions/_shared/payAbroad.ts', 'utf8')).toContain('export const SEND_FEE_USD = 0;');
      expect(sql.match(/v_amount := round\(o\.usdt, 2\);/g)?.length).toBe(2);
      expect(sql).not.toMatch(/v_amount := round\(o\.usdt - 0\.20/);
   });

   it('the owner’s top-up is the fees and two cents, and never more than 50 cents a payment', () => {
      expect(code).toContain('export const COVER_MAX_USD = 0.5;');
      expect(code).toContain('cover <= COVER_MAX_USD');
      expect(sql).toContain('cover_usd is null or (cover_usd >= 0 and cover_usd <= 0.5)');
   });

   it('the bridge address and our id are on file before Binance is asked, and the bridge is only ever asked to deliver to our wallet on Base', () => {
      expect(code).toMatch(/state: 'withdrawing',\s*via: 'bsc',[\s\S]{0,1500}coin: 'USDT',\s*network: 'BSC',/);
      expect(code).toContain("to?.chain !== 'eip155:8453'");
      expect(code).toContain('String(to?.address).toLowerCase() !== target.toLowerCase()');
      // Refunds on BNB Chain never go to a smart wallet: a plain wallet we hold the key of.
      expect(code).toContain("setting(svc, 'pay_abroad_refund_to')");
      expect(code).toContain("setting(svc, 'fee_discount_spender_wallet')");
   });

   it('says on the team page that the money is between Binance and their wallet, not that they are paid', async () => {
      io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'orders'
            ? {
                 data: {
                    orders: [
                       order({
                          status: 'arrived',
                          payout: { state: 'direct', amount: 33.1, txHash: null, why: null, needsPerson: false },
                          refill: { state: 'bridging', usdc: null, why: null, needsPerson: false, tx: null, direct: true, via: 'bsc' }
                       })
                    ],
                    binance: { linked: true, ok: true, at: null, why: null, move: { linked: true, address: null } }
                 },
                 error: null
              }
            : { data: { ok: true }, error: null }
      );
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-refill"]')).toContain('It left Binance on BNB Chain and is being moved to their wallet on Base.');
      expect(text('[data-testid="order-refill"]')).not.toContain('Paid');
   });
});
