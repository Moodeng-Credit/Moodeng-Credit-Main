// The prices of the day for repaying from abroad: one row a currency, and the lines for the team's note. Sellers made up.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { choose, type Offer } from './payAbroad.ts';
import { p2pNote, p2pRow } from './payAbroadDaily.ts';
import type { Found } from './payAbroadRun.ts';

const seller = (advNo: string, price: number, apps: string[], terms: string): Offer => ({
   advNo,
   seller: `s${advNo[0]}`,
   price,
   min: 10,
   max: 200000,
   available: 5000,
   payMinutes: 15,
   apps,
   monthOrders: 300,
   finishRate: 0.99,
   terms
});
const found = (fiat: string, rate: number, sellers: Offer[], side: 'pay_in' | 'cash_out' = 'pay_in'): Found => ({
   ok: true,
   fiat,
   side,
   usdt: 20.3,
   bankRate: rate,
   choices: choose(sellers, 20.3, rate, side),
   listed: sellers.length
});

Deno.test('a row keeps the price we can really use apart from the cheapest one of all', () => {
   const buy = found('PHP', 64.3, [
      seller('11111111111111111111', 64.2, ['Gcash'], 'No third-party payments'),
      seller('22222222222222222222', 64.5, ['Gcash', 'GoTyme Bank'], '')
   ]);
   const sell = found('PHP', 64.3, [seller('33333333333333333333', 63.8, ['Gcash'], '')], 'cash_out');
   assertEquals(p2pRow(buy, sell), {
      fiat: 'PHP',
      venue: 'binance_p2p',
      market_rate: 64.3,
      buy_price: 64.5,
      buy_any: 64.2,
      sell_price: 63.8,
      usable: 1,
      fitting: 2,
      apps: ['Gcash', 'GoTyme Bank']
   });
});

Deno.test('no usable seller is a row too, and no answer is no row', () => {
   const none = p2pRow(found('SAR', 3.75, [seller('44444444444444444444', 3.8, ['Bank Transfer'], 'Real name only')]));
   assertEquals([none?.buy_price, none?.buy_any, none?.usable, none?.fitting], [null, 3.8, 0, 1]);
   assertEquals(p2pRow(null), null);
   assertEquals(p2pRow({ ok: false, why: 'binance_down' }), null);
});

Deno.test('the note says each currency in one line, against the market rate', () => {
   const rows = [
      p2pRow(
         found('PHP', 64.3, [seller('22222222222222222222', 64.5, ['Gcash'], '')]),
         found('PHP', 64.3, [seller('33333333333333333333', 63.8, ['Gcash'], '')], 'cash_out')
      )!,
      p2pRow(found('MOP', 8.078, [seller('55555555555555555555', 8.46, ['M Pay'], '')]))!,
      p2pRow(found('SAR', 3.75, [seller('44444444444444444444', 3.8, ['Bank Transfer'], 'Real name only')]))!
   ];
   assertEquals(p2pNote(rows), [
      '',
      'Binance P2P, a $20 payment (against the market rate):',
      'PHP: buy at 64.50 (+0.3%), sell at 63.80 (−0.8%) · 1 usable',
      'MOP: buy at 8.460 (+4.7%) · 1 usable',
      "SAR: no seller we can use today (1 refuse another person's payment)"
   ]);
   assertEquals(p2pNote([]), []);
});
