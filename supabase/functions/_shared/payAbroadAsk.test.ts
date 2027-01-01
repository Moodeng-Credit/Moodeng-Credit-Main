// Repay from abroad, the borrower's own choice: what may be offered and what may be asked. Sellers and prices are made up.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { choose, type Offer as SellerOffer } from './payAbroad.ts';
import { ASK_HOURS, askedApp, askWaits, offerFrom, sellerForAsk } from './payAbroadAsk.ts';

const BANK = 8.078;
const seller = (advNo: string, name: string, price: number, apps: string[], terms: string): SellerOffer => ({
   advNo,
   seller: name,
   price,
   min: 100,
   max: 20000,
   available: 5000,
   payMinutes: 15,
   apps,
   monthOrders: 300,
   finishRate: 0.99,
   terms
});
const SELLERS = [
   seller('11111111111111111111', 'scan-pay', 8.28, ['Alipay', 'WeChat'], 'No third-party payments'),
   seller('22222222222222222222', 'wallet-one', 8.46, ['M Pay'], ''),
   seller('33333333333333333333', 'wallet-two', 8.5, ['M Pay', 'Bank Transfer'], 'Fast release'),
   seller('44444444444444444444', 'greedy', 9.6, ['Cash Deposit'], '')
];
const choices = () => choose(SELLERS, 33.3, BANK);

Deno.test('only what the team can really use is offered: each app with its cheapest seller', () => {
   const offer = offerFrom('MOP', choices());
   // Alipay and WeChat are cheaper, but that seller refuses another person's payment; "greedy" takes 19% over the rate.
   assertEquals(offer, {
      fiat: 'MOP',
      apps: [
         { app: 'M Pay', local: 281.72, extraUsd: 1.57 },
         { app: 'Bank Transfer', local: 283.05, extraUsd: 1.74 }
      ]
   });
});

Deno.test('a currency nobody would take from them is not offered at all', () => {
   assertEquals(offerFrom('MOP', choose([SELLERS[0], SELLERS[3]], 33.3, BANK)), null);
   assertEquals(offerFrom('MYR', []), null);
});

Deno.test('a borrower can only ask for an app that is offered', () => {
   const offer = offerFrom('MOP', choices());
   assertEquals(askedApp(offer, 'M Pay'), 'M Pay');
   assertEquals(askedApp(offer, 'Alipay'), null);
   assertEquals(askedApp(offer, 7), null);
   assertEquals(askedApp(null, 'M Pay'), null);
});

Deno.test('the seller for an ask is the cheapest usable one with that app', () => {
   assertEquals(sellerForAsk(choices(), 'M Pay')?.seller, 'wallet-one');
   assertEquals(sellerForAsk(choices(), 'Bank Transfer')?.seller, 'wallet-two');
   assertEquals(sellerForAsk(choices(), 'Alipay'), null);
});

Deno.test('an ask waits for a day, then the borrower may ask again', () => {
   const now = Date.parse('2027-02-10T10:00:00Z');
   const at = (hoursAgo: number) => new Date(now - hoursAgo * 3600_000).toISOString();
   assertEquals(askWaits({ created_at: at(1), handled_at: null }, now), true);
   assertEquals(askWaits({ created_at: at(ASK_HOURS + 1), handled_at: null }, now), false);
   assertEquals(askWaits({ created_at: at(1), handled_at: at(0.5) }, now), false);
   assertEquals(askWaits(null, now), false);
});
