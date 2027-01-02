// Admin → Repay from abroad: the country list is the one the database uses, and the page puts a seller the team may use
// at the top, not the cheapest one that refuses another person's payment. People, sellers and prices are made up.
import { act, createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ADMIN_ICONS, navGroups } from '@/app/admin/adminNav';
import PayAbroadSection from '@/app/admin/PayAbroadSection';
import { messageFor } from '@/lib/payAbroad';

import { choose, type Offer, usdtToBuy } from '../../supabase/functions/_shared/payAbroad';
import { CURRENCY_OF_COUNTRY } from '../../supabase/functions/_shared/payAbroadRun';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const io = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke: io.invoke } }) }));
// The float panel on this page reads the connected wallet; these tests are about the rest of the page.
vi.mock('wagmi', () => ({ useAccount: () => ({ address: undefined }) }));
vi.mock('@rainbow-me/rainbowkit', () => ({ useConnectModal: () => ({ openConnectModal: vi.fn() }) }));
vi.mock('@wagmi/core', () => ({ readContract: vi.fn(), waitForTransactionReceipt: vi.fn(), writeContract: vi.fn() }));
vi.mock('@/config/wagmiConfig', () => ({ config: {}, ALLOWED_CHAIN_ID: 8453 }));
vi.mock('@/config/loanFundingConfig', () => ({ USDC_ADDRESS: '0x00000000000000000000000000000000000000dc' }));
vi.mock('@/lib/web3/loanManager/abi', () => ({ ERC20_ABI: [] }));

const BANK = 8.078;
const offer = (advNo: string, seller: string, price: number, apps: string[], terms: string, more: Partial<Offer> = {}): Offer => ({
   advNo,
   seller,
   price,
   min: 100,
   max: 20000,
   available: 5000,
   payMinutes: 15,
   apps,
   monthOrders: 300,
   finishRate: 0.99,
   terms,
   ...more
});
const OFFERS = [
   offer('22222222222222222222', 'scan-pay', 8.28, ['Alipay', 'WeChat'], 'No third-party payments, real name only'),
   offer('33333333333333333333', 'wallet-one', 8.46, ['M Pay'], ''),
   offer('44444444444444444444', 'wallet-two', 8.5, ['M Pay'], 'Fast release', { payMinutes: 30 })
];
const MARIA = {
   userId: '11111111-1111-4111-8111-111111111111',
   name: 'Maria Santos',
   facebookName: 'Mari San',
   country: 'MO',
   currency: 'MOP',
   loanId: '22222222-2222-4222-8222-222222222222',
   loanUsd: 30,
   owedUsd: 33,
   dueDate: '2027-02-10T00:00:00+00:00',
   wallet: '0x00000000000000000000000000000000000000aa'
};

describe('the country list', () => {
   it('is the one app_private.pay_currency_here uses', () => {
      const sql = readFileSync('supabase/migrations/20261224000000_pay_currency_by_country.sql', 'utf8');
      const fromSql = Object.fromEntries([...sql.matchAll(/when '([A-Z]{2})' then '([A-Z]{3})'/g)].map((m) => [m[1], m[2]]));
      expect(Object.keys(fromSql).length).toBeGreaterThan(20);
      expect(CURRENCY_OF_COUNTRY).toEqual(fromSql);
   });
});

describe('the page in the menu', () => {
   it('is on All tools under Money, with its own picture: the sidebar is full', () => {
      const tools = navGroups.find((g) => g.id === 'other');
      expect(tools?.items.find((i) => i.id === 'pay-abroad')).toEqual({
         id: 'pay-abroad',
         label: 'Repay and cash out',
         section: 'Money',
         hidden: true
      });
      expect(ADMIN_ICONS['pay-abroad']).toBe('rates');
   });
});

describe('the message for the borrower', () => {
   it('says the amount, the app and the time, and no seller details', () => {
      const text = messageFor(MARIA, { local: 281.72, apps: ['M Pay'], payMinutes: 15 }, 'MOP');
      expect(text).toContain('Hi Maria!');
      expect(text).toContain('MOP$ 281.72 ready in M Pay');
      expect(text).toContain('15 minutes');
      expect(text).not.toMatch(/wallet-one|USDT/);
      expect(messageFor(null, { local: 100, apps: ['Alipay', 'WeChat'], payMinutes: null }, 'HKD')).toContain(
         'HK$ 100.00 ready in Alipay or WeChat'
      );
   });

   it('names every cost and whose it is', () => {
      const cost = { lenderFeeUsd: 3, sellerUsd: 1.57, sendFeeUsd: 0.2, keptUsd: 0.1, totalUsd: 4.77, share: 0.159, lenderShare: 0.1 };
      const text = messageFor(MARIA, { local: 281.72, apps: ['M Pay'], payMinutes: 15 }, 'MOP', cost);
      expect(text).toContain('on top of the $30.00 you borrowed');
      expect(text).toContain("The lender's fee: $3.00");
      expect(text).toContain("As always, Moodeng's fees are 0.");
      // The only thing said about a fee of ours is that it is 0: the loan's fee is never called ours.
      expect(text).not.toMatch(/Moodeng's fee(?!s are 0)|our fee/i);
      expect(text).toContain("The money changer's rate: $1.57");
      expect(text).toContain("Binance's sending fee: $0.20");
      // With no sending fee for the borrower (the owner carries it now), the line is not there at all.
      expect(
         messageFor(MARIA, { local: 281.72, apps: ['M Pay'], payMinutes: 15 }, 'MOP', { ...cost, sendFeeUsd: 0, totalUsd: 4.57 })
      ).not.toContain('sending fee');
      expect(text).toContain('$0.10 extra so nothing arrives short. It stays in your Moodeng wallet.');
   });
});

describe('the page', () => {
   let box: HTMLDivElement;
   let root: Root;
   const text = (sel: string) => box.querySelector(sel)?.textContent ?? '';
   const settle = async () => {
      for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
   };

   beforeEach(async () => {
      io.invoke.mockReset();
      io.invoke.mockImplementation(async (_name: string, { body }: { body: Record<string, unknown> }) => {
         if (body.payAbroad === 'people') return { data: { people: [MARIA] }, error: null };
         if (body.payAbroad === 'orders') return { data: { orders: [] }, error: null };
         const usdt = usdtToBuy(Number(body.owedUsd));
         return {
            data: { ok: true, fiat: body.fiat, side: body.side, usdt, bankRate: BANK, choices: choose(OFFERS, usdt, BANK), listed: 31 },
            error: null
         };
      });
      box = document.createElement('div');
      document.body.appendChild(box);
      root = createRoot(box);
      await act(async () => root.render(h(MemoryRouter, null, h(PayAbroadSection))));
      await settle();
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });

   it('shows only people who asked; everyone else abroad is in a closed fold, for when they asked in a chat', () => {
      // Maria did not ask in the app: the page says nobody is waiting, and she is one tap away in the fold.
      expect(text('[data-testid="abroad-nobody"]')).toContain('Nobody is waiting.');
      expect(box.querySelector('[data-testid="abroad-people"] h2')?.textContent).toContain('Asked to pay this way');
      const fold = box.querySelector<HTMLDetailsElement>('[data-testid="abroad-others"]');
      expect(fold?.open).toBe(false);
      expect(fold?.querySelector('summary')?.textContent).toContain('Start it for them (1)');
      expect(fold?.querySelector('[data-person]')).not.toBeNull();
      expect(box.querySelectorAll('[data-testid="abroad-people"] > ul [data-person]').length).toBe(0);
   });

   it('lists who is abroad with what they owe', () => {
      const row = text('[data-person]');
      expect(row).toContain('Maria Santos');
      expect(row).toContain('Macau, has patacas.');
      expect(row).toContain('patacas');
      expect(row).toContain('Facebook: Mari San');
      expect(row).toContain('$33.00');
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', { body: { payAbroad: 'people' } });
   });

   it('puts a seller the team may use at the top, with the exact amount and the real cost', async () => {
      const button = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Find a seller for Maria');
      await act(async () => button?.click());
      await settle();
      expect(io.invoke).toHaveBeenLastCalledWith('stableyard-deposit-address', {
         body: { payAbroad: 'sellers', fiat: 'MOP', owedUsd: 33, side: 'pay_in' }
      });
      // scan-pay is cheaper (8.28) but writes "no third-party payments": it is not the one to use.
      expect(text('[data-testid="abroad-best"]')).toContain('wallet-one');
      // What they owe and ten cents of room: no sending fee is bought any more, the fees on the way are the owner's.
      expect(text('[data-testid="abroad-local"]')).toBe('MOP$ 280.03');
      expect(text('[data-testid="abroad-usdt"]')).toBe('33.1 USDT');
      expect(box.querySelector('[data-testid="abroad-open"]')?.getAttribute('href')).toBe(
         'https://c2c.binance.com/en/adv?code=33333333333333333333'
      );
      // The lender's fee $3.00 + the seller's rate $1.57 = $4.57 on a $30 loan; the $0.10 of room stays theirs.
      expect(text('[data-testid="abroad-real"]')).toBe('$4.57 (15.2%)');
      expect(box.textContent).not.toContain('Binance’s sending fee');
      expect(text('[data-testid="abroad-best"]')).toContain('Spare, stays in their wallet$0.10');
      expect(text('[data-testid="abroad-wallet"]')).toBe(MARIA.wallet);
      expect(text('[data-testid="abroad-more"]')).toContain('wallet-two');
      // The refusing seller is behind a fold, named as left out, and not on the page until it is opened.
      expect(box.textContent).toContain('1 sellers left out');
      expect(box.querySelector('[data-testid="abroad-refuse"]')).toBeNull();
      expect(box.querySelector('a[href*="22222222222222222222"]')).toBeNull();
   });

   it('says who asked with which app, and puts the sellers that take that app first', async () => {
      io.invoke.mockImplementation(async (_name: string, { body }: { body: Record<string, unknown> }) => {
         if (body.payAbroad === 'people')
            return { data: { people: [{ ...MARIA, asked: { app: 'Bank Transfer', at: '2027-02-09T10:00:00Z' } }] }, error: null };
         if (body.payAbroad === 'orders') return { data: { orders: [] }, error: null };
         const usdt = usdtToBuy(Number(body.owedUsd));
         const sellers = [...OFFERS, offer('55555555555555555555', 'bank-desk', 8.6, ['Bank Transfer'], '')];
         return {
            data: { ok: true, fiat: body.fiat, side: body.side, usdt, bankRate: BANK, choices: choose(sellers, usdt, BANK), listed: 31 },
            error: null
         };
      });
      await act(async () => root.render(h(MemoryRouter, { key: 'asked' }, h(PayAbroadSection))));
      await settle();
      expect(text('[data-person]')).toContain('Asked to pay with Bank Transfer');
      // She asked: she is in the list itself, not in the fold, and nothing says "nobody is waiting".
      expect(box.querySelectorAll('[data-testid="abroad-people"] > ul [data-person]').length).toBe(1);
      expect(box.querySelector('[data-testid="abroad-others"]')).toBeNull();
      expect(box.querySelector('[data-testid="abroad-nobody"]')).toBeNull();
      const button = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Find a seller for Maria');
      await act(async () => button?.click());
      await settle();
      // wallet-one is cheaper, but she asked to pay by bank transfer.
      expect(text('[data-testid="abroad-best"]')).toContain('bank-desk');
   });

   it('says so when every seller that fits refuses, and offers none', async () => {
      io.invoke.mockImplementation(async (_name: string, { body }: { body: Record<string, unknown> }) => {
         if (body.payAbroad === 'people') return { data: { people: [MARIA] }, error: null };
         if (body.payAbroad === 'orders') return { data: { orders: [] }, error: null };
         return {
            data: {
               ok: true,
               fiat: 'MOP',
               side: 'pay_in',
               usdt: 33.3,
               bankRate: BANK,
               choices: choose([OFFERS[0]], 33.3, BANK),
               listed: 31
            },
            error: null
         };
      });
      const button = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Find a seller for Maria');
      await act(async () => button?.click());
      await settle();
      expect(text('[data-testid="abroad-none"]')).toContain('the payer must be the buyer');
      expect(box.querySelector('[data-testid="abroad-open"]')).toBeNull();
   });

   it('shows the reason in words when Binance does not answer', async () => {
      io.invoke.mockImplementation(async (_name: string, { body }: { body: Record<string, unknown> }) =>
         body.payAbroad === 'people'
            ? { data: { people: [MARIA] }, error: null }
            : { data: { ok: false, why: 'binance_down' }, error: null }
      );
      const button = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Find a seller for Maria');
      await act(async () => button?.click());
      await settle();
      expect(box.textContent).toContain('Binance did not answer. Try again in a minute.');
   });
});
