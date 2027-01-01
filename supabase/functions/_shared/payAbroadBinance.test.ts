// What Binance's own trade history means for an order of ours. All numbers, names and order numbers are made up.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { type BinanceOrder, binanceWhy, historyQuery, matchBinance, type Ours, readBinanceOrders, stepFor } from './payAbroadBinance.ts';
import { watchBinance } from './payAbroadBinanceRun.ts';
// --- the look itself: a made-up database and a made-up Binance ---------------------------------------------------------
import type { OrderRow } from './payAbroadOrders.ts';

const T = Date.parse('2027-02-10T10:00:00Z');
const ours = (over: Partial<Ours> = {}): Ours => ({
   status: 'open',
   fiat: 'MOP',
   adv_no: '33333333333333333333',
   local_amount: 281.72,
   usdt: 33.3,
   created_at: new Date(T).toISOString(),
   ...over
});
const b = (over: Partial<BinanceOrder> = {}): BinanceOrder => ({
   orderNumber: '20219644646554779648',
   advNo: '33333333333333333333',
   tradeType: 'BUY',
   asset: 'USDT',
   fiat: 'MOP',
   amount: 33.3,
   totalPrice: 281.72,
   orderStatus: 'TRADING',
   createTime: T + 5 * 60_000,
   seller: 'wallet-one',
   ...over
});

Deno.test('reads Binance’s answer and leaves out anything that is not a whole order', () => {
   const list = readBinanceOrders({
      code: '000000',
      data: [
         {
            orderNumber: '20219644646554779648',
            advNo: '33333333333333333333',
            tradeType: 'BUY',
            asset: 'USDT',
            fiat: 'MOP',
            amount: '33.30000000',
            totalPrice: '281.72000000',
            orderStatus: 'COMPLETED',
            createTime: T,
            counterPartNickName: 'wallet-one'
         },
         { orderNumber: 'not a number', advNo: '1', orderStatus: 'COMPLETED', amount: '1', totalPrice: '1', createTime: T },
         { orderNumber: '20219644646554779649', advNo: '2', orderStatus: 'COMPLETED', amount: 'x', totalPrice: '1', createTime: T },
         null
      ]
   });
   assertEquals(list.length, 1);
   assertEquals([list[0].amount, list[0].totalPrice, list[0].orderStatus, list[0].seller], [33.3, 281.72, 'COMPLETED', 'wallet-one']);
   assertEquals(readBinanceOrders({ code: '-1', msg: 'no' }), []);
   assertEquals(readBinanceOrders(null), []);
});

Deno.test('our order is the BUY from the same ad, in the same money, for the amount typed, made after ours', () => {
   assertEquals(matchBinance(ours(), [b()], new Set())?.orderNumber, '20219644646554779648');
   // Another ad, another money, a SELL, another coin, a different amount, or made before our order: never ours.
   for (const other of [
      b({ advNo: '4' }),
      b({ fiat: 'HKD' }),
      b({ tradeType: 'SELL' }),
      b({ asset: 'USDC' }),
      b({ totalPrice: 300 }),
      b({ createTime: T - 3600_000 })
   ])
      assertEquals(matchBinance(ours(), [other], new Set()), null);
   // Within 1% (Binance rounds the USDT): still ours.
   assertEquals(matchBinance(ours(), [b({ totalPrice: 282.5 })], new Set())?.orderNumber, '20219644646554779648');
   // Already another order's: not ours.
   assertEquals(matchBinance(ours(), [b()], new Set(['20219644646554779648'])), null);
   // Two that fit (a first try was cancelled): the newest.
   const second = b({ orderNumber: '20219644646554779650', createTime: T + 20 * 60_000 });
   assertEquals(matchBinance(ours(), [b({ orderStatus: 'CANCELLED' }), second], new Set())?.orderNumber, '20219644646554779650');
   // Once we know its number, only that one, whatever else is in the list.
   assertEquals(
      matchBinance(ours({ binance_order_no: '20219644646554779648' }), [second, b()], new Set())?.orderNumber,
      '20219644646554779648'
   );
   assertEquals(matchBinance(ours({ binance_order_no: '999999999' }), [b()], new Set()), null);
});

Deno.test('released on Binance means the USDT is ours, whatever step our own taps were at', () => {
   for (const status of ['picked', 'open', 'sent', 'told_seller', 'problem'] as const)
      assertEquals(stepFor(ours({ status }), b({ orderStatus: 'COMPLETED' })), { to: 'arrived' });
   // Already arrived, done or stopped: nothing more.
   for (const status of ['arrived', 'done', 'cancelled', 'expired'] as const)
      assertEquals(stepFor(ours({ status }), b({ orderStatus: 'COMPLETED' })), null);
});

Deno.test('less USDT than the order needs is a problem with the amount, and nothing is paid out', () => {
   assertEquals(stepFor(ours({ status: 'sent' }), b({ orderStatus: 'COMPLETED', amount: 20 })), { to: 'problem', problem: 'amount' });
   // Said once, not every minute.
   assertEquals(stepFor(ours({ status: 'problem', problem: 'amount' }), b({ orderStatus: 'COMPLETED', amount: 20 })), null);
   // A cent of rounding is not a problem.
   assertEquals(stepFor(ours({ status: 'sent' }), b({ orderStatus: 'COMPLETED', amount: 33.29 })), { to: 'arrived' });
});

Deno.test('marked paid on Binance moves our order on only once the borrower’s receipt is in', () => {
   assertEquals(stepFor(ours({ status: 'sent' }), b({ orderStatus: 'BUYER_PAYED' })), { to: 'told_seller' });
   assertEquals(stepFor(ours({ status: 'open' }), b({ orderStatus: 'BUYER_PAYED' })), null);
   assertEquals(stepFor(ours({ status: 'told_seller' }), b({ orderStatus: 'BUYER_PAYED' })), null);
});

Deno.test('a cancelled Binance order closes the card before anybody paid, and is a problem after', () => {
   // The seller said no and the team cancelled: the order waits for the next seller.
   assertEquals(stepFor(ours({ status: 'picked' }), b({ orderStatus: 'CANCELLED' })), { to: 'forget' });
   // Her card was open: it closes, so she does not send money into a dead order.
   assertEquals(stepFor(ours({ status: 'open' }), b({ orderStatus: 'CANCELLED_BY_SYSTEM' })), { to: 'expired' });
   // She said "I sent it" and Binance cancelled: a person must look now.
   assertEquals(stepFor(ours({ status: 'sent' }), b({ orderStatus: 'CANCELLED' })), {
      to: 'problem',
      problem: 'seller_waits',
      paidThenCancelled: true
   });
   assertEquals(stepFor(ours({ status: 'problem', problem: 'seller_waits' }), b({ orderStatus: 'CANCELLED' })), null);
   assertEquals(stepFor(ours({ status: 'told_seller' }), b({ orderStatus: 'IN_APPEAL' })), { to: 'problem', problem: 'seller_waits' });
});

Deno.test('an order that is only open on Binance changes nothing', () => {
   for (const orderStatus of ['PENDING', 'TRADING', 'SOMETHING_NEW'])
      assertEquals(stepFor(ours({ status: 'sent' }), b({ orderStatus })), null);
});

Deno.test('asks Binance for BUY orders only, never further back than it allows, and says in words why it refused', () => {
   const q = historyQuery(T - 3600_000, T);
   assertEquals(q.startsWith(`tradeType=BUY&startTimestamp=${T - 3600_000}&`), true);
   assertEquals(q.endsWith(`&timestamp=${T}`), true);
   assertEquals(historyQuery(0, T).includes(`startTimestamp=${T - 29 * 24 * 3600_000}`), true);
   assertEquals(binanceWhy(400, -2014).includes('refused the key'), true);
   assertEquals(binanceWhy(451, null).includes('from where our server is'), true);
   assertEquals(binanceWhy(500, null), 'Binance answered 500.');
});

const row = (over: Partial<OrderRow> = {}): OrderRow =>
   ({
      id: 'o1',
      user_id: 'u1',
      loan_id: 'l1',
      status: 'sent',
      fiat: 'MOP',
      local_amount: 281.72,
      usdt: 33.3,
      owed_usd: 33,
      loan_usd: 30,
      cost: null,
      seller: 'wallet-one',
      adv_no: '33333333333333333333',
      pay_apps: ['M Pay'],
      pay_minutes: 15,
      seller_said_yes: true,
      pay_to_name: null,
      pay_to_number: null,
      pay_to_note: null,
      pay_by: null,
      receipt_path: null,
      ready_at: new Date(T).toISOString(),
      created_at: new Date(T).toISOString(),
      updated_at: new Date(T).toISOString(),
      ...over
   }) as OrderRow;

/** A database that hands out `rows` as the running orders and writes down every change and every function call. */
const db = (rows: OrderRow[]) => {
   const changes: Array<Record<string, unknown>> = [];
   const calls: string[] = [];
   const from = (table: string) => {
      let set: Record<string, unknown> | null = null;
      const done = () => {
         if (set && table === 'pay_abroad_orders') changes.push(set);
         return Promise.resolve({ data: set ? { id: 'o1' } : null, error: null });
      };
      // deno-lint-ignore no-explicit-any
      const api: any = {
         select: () => api,
         in: () => api,
         eq: () => api,
         order: () => api,
         limit: () => Promise.resolve({ data: table === 'pay_abroad_orders' ? rows : [] }),
         update: (v: Record<string, unknown>) => ((set = v), api),
         upsert: () => Promise.resolve({ error: null }),
         maybeSingle: done,
         then: (resolve: (v: unknown) => unknown) => done().then(resolve)
      };
      return api;
   };
   // The float is "off" here: "arrived" is reached, and what the float then does has its own tests.
   // deno-lint-ignore no-explicit-any
   const svc = { from, rpc: (name: string) => (calls.push(name), Promise.resolve({ data: { error: 'off' }, error: null })) } as any;
   return { svc, changes, calls };
};

Deno.test('marked paid on Binance: our order moves to "told the seller" with no tap, and remembers which Binance order it is', async () => {
   const { svc, changes } = db([row()]);
   const got = await watchBinance(svc, { now: T + 600_000, read: () => Promise.resolve([b({ orderStatus: 'BUYER_PAYED' })]) });
   assertEquals(got, { asked: true, moved: 1 });
   assertEquals(changes[0].binance_order_no, '20219644646554779648');
   assertEquals(changes[1].status, 'told_seller');
});

Deno.test('released on Binance: our order is "arrived" with no tap, and the float is asked to pay the borrower', async () => {
   const { svc, changes, calls } = db([
      row({ status: 'told_seller', binance_order_no: '20219644646554779648', binance_status: 'BUYER_PAYED' })
   ]);
   const got = await watchBinance(svc, { now: T + 900_000, read: () => Promise.resolve([b({ orderStatus: 'COMPLETED' })]) });
   assertEquals(got.moved, 1);
   assertEquals(changes.at(-1)?.status, 'arrived');
   assertEquals(calls.includes('pay_abroad_payout_begin'), true);
});

Deno.test('nothing running, or a seller picked and nobody ready yet: Binance is not asked at all', async () => {
   let asked = 0;
   const read = () => ((asked += 1), Promise.resolve([]));
   assertEquals((await watchBinance(db([]).svc, { now: T, read })).asked, false);
   assertEquals((await watchBinance(db([row({ status: 'picked', ready_at: null })]).svc, { now: T, read })).asked, false);
   assertEquals(asked, 0);
});

Deno.test('Binance does not answer: nothing moves, and the reason is kept for the page', async () => {
   const { svc, changes } = db([row()]);
   const got = await watchBinance(svc, { now: T, read: () => Promise.reject(new Error('Binance refused the key.')) });
   assertEquals(got, { asked: true, moved: 0, why: 'Binance refused the key.' });
   assertEquals(changes.length, 0);
});

Deno.test('an order on Binance that is not ours changes nothing', async () => {
   const { svc, changes } = db([row()]);
   const got = await watchBinance(svc, { now: T, read: () => Promise.resolve([b({ advNo: '4', orderStatus: 'COMPLETED' })]) });
   assertEquals([got.moved, changes.length], [0, 0]);
});
