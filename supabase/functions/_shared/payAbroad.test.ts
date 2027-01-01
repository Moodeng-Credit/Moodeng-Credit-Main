// Repay from abroad: which seller, how much local money, what it really costs. Sellers, prices and terms here are made up,
// in the shape Binance answers with.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { bestByApp, buyLink, choose, nameRule, type Offer, readOffers, readTerms, realCost, usdtToBuy } from './payAbroad.ts';

const row = (
   advNo: string,
   seller: string,
   price: string,
   min: string,
   max: string,
   apps: string[],
   more: Record<string, unknown> = {},
   who: Record<string, unknown> = {}
) => ({
   adv: {
      advNo,
      price,
      minSingleTransAmount: min,
      maxSingleTransAmount: max,
      tradableQuantity: '5000',
      payTimeLimit: 15,
      tradeMethods: apps.map((a) => ({ identifier: a.toUpperCase(), tradeMethodName: a })),
      ...more
   },
   advertiser: { nickName: seller, monthOrderCount: 300, monthFinishRate: 0.99, ...who }
});
const list = {
   code: '000000',
   data: [
      row('11111111111111111111', 'big-bank', '8.15', '5000', '1000000', ['Bank Transfer']),
      row('22222222222222222222', 'scan-pay', '8.28', '100', '50000', ['Alipay', 'WeChat']),
      row('33333333333333333333', 'wallet-one', '8.46', '100', '20000', ['M Pay'], { payTimeLimit: 30 }),
      row('44444444444444444444', 'wallet-two', '8.46', '100', '20000', ['M Pay'], {}, { monthOrderCount: 900 }),
      row('55555555555555555555', 'new-face', '8.20', '100', '110', ['Instant Transfer'], {}, { monthOrderCount: 0, monthFinishRate: 0 }),
      row('66666666666666666666', 'almost-empty', '8.21', '100', '50000', ['M Pay'], { tradableQuantity: '12' }),
      { adv: { advNo: 'x', price: '8' }, advertiser: { nickName: 'broken' } },
      { adv: null }
   ]
};
const offers = (): Offer[] => readOffers(list);
const BANK = 8.078;

Deno.test('the list is read as offers, and a row that is not one is dropped', () => {
   const all = offers();
   assertEquals(
      all.map((o) => o.seller),
      ['big-bank', 'scan-pay', 'wallet-one', 'wallet-two', 'new-face', 'almost-empty']
   );
   assertEquals(
      [all[2].price, all[2].min, all[2].max, all[2].payMinutes, all[2].apps, all[2].terms],
      [8.46, 100, 20000, 30, ['M Pay'], null]
   );
   assertEquals(readOffers(null), []);
   assertEquals(readOffers({ data: 'no' }), []);
});

Deno.test('they buy what they owe and ten cents of room, rounded up: no sending fee, the fees on the way are the owner’s', () => {
   assertEquals(usdtToBuy(33), 33.1);
   assertEquals(usdtToBuy(22), 22.1);
   assertEquals(usdtToBuy(12.7), 12.8);
   assertEquals(usdtToBuy(0), 0);
   assertEquals(usdtToBuy(-3), 0);
});

Deno.test('only sellers that can take this order, cheapest for the borrower first', () => {
   const got = choose(offers(), 33.3, BANK);
   // big-bank starts at 5,000; new-face has no record and ends at 110; almost-empty has 12 USDT left.
   assertEquals(
      got.map((c) => c.seller),
      ['scan-pay', 'wallet-two', 'wallet-one']
   );
   assertEquals(got[0].local, 275.72);
   assertEquals(got[1].local, 281.72);
   // 275.72 against 269.00 at the bank: 6.72 patacas = $0.83.
   assertEquals(got[0].extraUsd, 0.83);
   assertEquals(Math.round(got[0].extraShare * 1000), 25);
   assertEquals(got[0].link, buyLink('22222222222222222222'));
   assertEquals(choose(offers(), 0, BANK), []);
   assertEquals(choose(offers(), 33.3, 0), []);
});

Deno.test('cashing out, the seller who pays most comes first and the extra is what they pay less', () => {
   const got = choose(offers(), 33.3, BANK, 'cash_out');
   assertEquals(
      got.map((c) => c.price),
      [8.46, 8.46, 8.28]
   );
   assertEquals([got[0].extraUsd, got[2].extraUsd], [0, 0]);
   const low = choose(
      readOffers({ data: [row('77777777777777777777', 'pays-less', '7.90', '100', '50000', ['M Pay'])] }),
      33.3,
      BANK,
      'cash_out'
   );
   assertEquals(low[0].extraUsd, 0.73);
});

Deno.test('a seller who writes that the payer must be the buyer is told apart from one who writes nothing about it', () => {
   for (const terms of [
      'We do not accept third-party payments.',
      'Third party transfers will be refunded and reported',
      'Real name payment only',
      'The name on the paying account must match your verified name',
      'only accept your own fps payment',
      '不接受第三方付款',
      '必須實名付款，否則不放幣',
      '必须实名付款',
      '只接受同名轉帳',
      '不接受任何非你本人銀行的轉帳',
      '請使用本人帳戶付款',
      '禁止代付'
   ])
      assertEquals(nameRule(terms), 'refuses', terms);
   for (const terms of [
      '',
      'Fast release, online all day',
      '正规交易',
      '買家如何處理都與本人無關，歡迎合作',
      'Please send a screenshot after paying',
      'I own this shop since 2020'
   ])
      assertEquals(nameRule(terms), 'silent', terms);
   // Not read is not "nothing written": the borrower's money is what is at risk.
   assertEquals(nameRule(null), 'refuses');
   assertEquals(nameRule(undefined), 'refuses');
   assertEquals(choose(offers(), 33.3, BANK)[0].rule, 'refuses');
});

Deno.test('the terms of one offer are read from its own answer', () => {
   assertEquals(readTerms({ code: '000000', data: { adv: { advNo: '33333333333333333333', remarks: ' 正规交易 \n' } } }), '正规交易');
   assertEquals(readTerms({ code: '000000', data: { adv: { advNo: '33333333333333333333', remarks: null } } }), '');
   assertEquals(readTerms({ code: '000002', data: null }), null);
   assertEquals(readTerms('<html>'), null);
});

Deno.test('the cheapest seller for each payment app, among the ones the team may use', () => {
   const may = choose(
      offers().map((o) => ({ ...o, terms: o.seller === 'scan-pay' ? 'No third-party payments' : '' })),
      33.3,
      BANK
   ).filter((c) => c.rule === 'silent');
   assertEquals(
      bestByApp(may).map((b) => [b.app, b.choice.seller]),
      [['M Pay', 'wallet-two']]
   );
});

Deno.test('the real cost, in its parts: the fee of the lender, the seller, Binance, and the spare that stays theirs', () => {
   const usdt = usdtToBuy(33);
   const wallet = choose(offers(), usdt, BANK)[1];
   const cost = realCost(30, 33, usdt, wallet);
   // No sending fee for the borrower any more: the fees on the way are the owner's.
   assertEquals([cost.lenderFeeUsd, cost.sellerUsd, cost.sendFeeUsd, cost.keptUsd, cost.totalUsd], [3, 1.57, 0, 0.1, 4.57]);
   assertEquals([Math.round(cost.lenderShare * 100), Math.round(cost.share * 1000) / 10], [10, 15.2]);
   assertEquals(realCost(0, 0, 0, wallet).share, 0);
});
