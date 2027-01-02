// Cash out abroad: the rules, and the doing against a made-up database, a made-up Base and a made-up Binance.
// All people, wallets, accounts and numbers are made up.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import type { Choice } from './payAbroad.ts';
import type { BinanceOrder } from './payAbroadBinance.ts';
import {
   buyerFor,
   cashAskedPost,
   cashCard,
   cashNumberProblem,
   cashGotPost,
   cashLockedPost,
   cashOffer,
   cashPaidText,
   cashReleasedEarlyPost,
   type CashRow,
   cashStepFor,
   matchSell,
   mayCashMove,
   readCashAsk,
   sendMinutesLeft
} from './payAbroadCashOut.ts';
import { cashGot, cashSent, type Chain, moveCashOut, watchCashOuts } from './payAbroadCashOutRun.ts';

const T = Date.parse('2027-02-10T10:00:00Z');
const HER = '0x00000000000000000000000000000000000000a1';
const FLOAT = '0x00000000000000000000000000000000000000f1';
const ID = '44444444-4444-4444-8444-444444444444';
const TX = `0x${'c'.repeat(64)}`;

const choice = (over: Partial<Choice> = {}): Choice => ({
   advNo: '77777777777777777777',
   seller: 'buyer-one',
   price: 8.0,
   min: 50,
   max: 5000,
   available: 500,
   payMinutes: 15,
   apps: ['M Pay'],
   monthOrders: 300,
   finishRate: 0.98,
   terms: '',
   local: 160,
   extraUsd: 0.2,
   extraShare: 0.01,
   rule: 'silent',
   link: 'https://c2c.binance.com/en/adv?code=77777777777777777777',
   ...over
});

const row = (over: Partial<CashRow> = {}): CashRow => ({
   id: ID,
   user_id: 'u1',
   status: 'asked',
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
   from_wallet: HER,
   float_wallet: FLOAT,
   tx_hash: null,
   locked_at: null,
   proof_path: null,
   binance_order_no: null,
   binance_status: null,
   created_at: new Date(T).toISOString(),
   updated_at: new Date(T).toISOString(),
   ...over
});

Deno.test('an ask is dollars between 5 and 100, never more than the wallet holds, with an app and THEIR account', () => {
   const ok = { usd: '20', app: 'M Pay', name: ' Maria   Santos ', number: '6600 1234' };
   assertEquals(readCashAsk(ok, 35), { ok: true, ask: { usd: 20, app: 'M Pay', name: 'Maria Santos', number: '6600 1234' } });
   assertEquals(readCashAsk({ ...ok, usd: 20.5 }, 35), {
      ok: true,
      ask: { usd: 20.5, app: 'M Pay', name: 'Maria Santos', number: '6600 1234' }
   });
   for (const usd of ['4.99', '100.01', '20.123', '-5', 'ten', ''])
      assertEquals(readCashAsk({ ...ok, usd }, 500), { ok: false, why: 'bad_amount' });
   assertEquals(readCashAsk(ok, 19.99), { ok: false, why: 'over_balance' });
   assertEquals(readCashAsk({ ...ok, app: ' ' }, 35), { ok: false, why: 'no_app' });
   assertEquals(readCashAsk({ ...ok, name: 'M' }, 35), { ok: false, why: 'no_name' });
   for (const number of ['12', 'no digits here', '66<script>00', ''])
      assertEquals(readCashAsk({ ...ok, number }, 35), { ok: false, why: 'no_number' });
});

Deno.test('they are offered the apps a buyer would really pay into, with the MOST they would get', () => {
   const offers = [
      choice({ local: 158 }),
      choice({ advNo: '2', seller: 'buyer-two', local: 161 }),
      // Refuses to pay another person's account, or pays far under the market: never offered.
      choice({ advNo: '3', seller: 'buyer-three', local: 170, rule: 'refuses' }),
      choice({ advNo: '4', seller: 'buyer-four', local: 120, extraShare: 0.2 }),
      choice({ advNo: '5', seller: 'bank-desk', local: 159, apps: ['Bank Transfer'] })
   ];
   assertEquals(cashOffer(offers), [
      { app: 'M Pay', local: 161, extraUsd: 0.2 },
      { app: 'Bank Transfer', local: 159, extraUsd: 0.2 }
   ]);
   assertEquals(buyerFor(offers, 'M Pay')?.seller, 'buyer-two');
   assertEquals(buyerFor(offers, 'Alipay'), null);
   assertEquals(cashOffer([choice({ rule: 'refuses' })]), null);
});

Deno.test('their card says what to do at each step, and never shows who buys or anything from Binance', () => {
   assertEquals(cashCard(row(), T + 5 * 60_000), {
      state: 'send',
      id: ID,
      usd: 20,
      fiat: 'MOP',
      local: 160,
      app: 'M Pay',
      floatWallet: FLOAT,
      minutes: 25
   });
   // The ask ran out before they sent anything: nothing to show, nothing moved.
   assertEquals(cashCard(row(), T + 31 * 60_000), { state: 'none' });
   assertEquals(sendMinutesLeft(row(), T + 31 * 60_000), 0);
   assertEquals(cashCard(row({ status: 'locked' }), T).state, 'waiting');
   assertEquals(cashCard(row({ status: 'selling' }), T), {
      state: 'paying',
      id: ID,
      usd: 20,
      fiat: 'MOP',
      local: 160,
      app: 'M Pay',
      paid: false
   });
   assertEquals(
      cashCard(row({ status: 'paid' }), T).state === 'paying' && (cashCard(row({ status: 'paid' }), T) as { paid: boolean }).paid,
      true
   );
   assertEquals(cashCard(row({ status: 'got' }), T).state, 'checking');
   assertEquals(cashCard(row({ status: 'done' }), T), { state: 'done', id: ID, fiat: 'MOP', local: 160 });
   assertEquals(cashCard(row({ status: 'given_back' }), T), { state: 'given_back', id: ID, usd: 20 });
   // Released before they said so: the one thing left is their own "I got it".
   assertEquals(cashCard(row({ status: 'problem', problem: 'released_early' }), T), {
      state: 'problem',
      id: ID,
      kind: 'released_early',
      canConfirm: true
   });
   assertEquals(cashCard(row({ status: 'problem', problem: 'buyer_waits' }), T), {
      state: 'problem',
      id: ID,
      kind: 'buyer_waits',
      canConfirm: false
   });
   for (const status of ['asked', 'locked', 'selling', 'paid', 'got', 'done', 'problem'] as const)
      assertEquals(/buyer-one|7777777|Binance|USDT/.test(JSON.stringify(cashCard(row({ status, problem: 'other' }), T))), false);
});

Deno.test('the team may only take the step that comes next, and the release only after they said "I got it"', () => {
   assertEquals(mayCashMove('asked', 'selling'), false);
   assertEquals(mayCashMove('asked', 'cancelled'), true);
   assertEquals(
      [mayCashMove('locked', 'selling'), mayCashMove('selling', 'paid'), mayCashMove('paid', 'got'), mayCashMove('got', 'done')],
      [true, true, true, true]
   );
   for (const from of ['locked', 'selling', 'paid'] as const) assertEquals(mayCashMove(from, 'done'), false);
   // Their USDC is with us: it can be given back, never just dropped.
   for (const from of ['locked', 'selling', 'paid', 'got', 'problem'] as const) assertEquals(mayCashMove(from, 'cancelled'), false);
   assertEquals(
      [mayCashMove('locked', 'given_back'), mayCashMove('selling', 'given_back'), mayCashMove('problem', 'given_back')],
      [true, true, true]
   );
   // Once the buyer has paid them, giving the USDC back would pay them twice.
   assertEquals([mayCashMove('paid', 'given_back'), mayCashMove('got', 'given_back')], [false, false]);
});

Deno.test('the posts say which step it is, and their account is never in a post', () => {
   const r = row({ status: 'locked' });
   const all = [
      cashAskedPost('Maria Santos', r),
      cashLockedPost('Maria Santos', r),
      cashGotPost('Maria Santos', r),
      cashReleasedEarlyPost('Maria Santos', r)
   ];
   assertEquals(
      all.map((p) => p.split('\n')[0]),
      [
         '💵 Wants to cash out abroad · Maria Santos',
         '🔒 Cash-out ready to sell · Maria Santos',
         '🧾 Cash-out received · Maria Santos',
         '🚨 Cash-out released before they confirmed · Maria Santos'
      ]
   );
   for (const p of all) assertEquals(p.includes('6600 1234'), false);
   assertEquals(all[1].includes('Sell 20 USDT to buyer-one') && all[1].includes('MOP$ 160.00'), true);
   assertEquals(cashLockedPost('Maria Santos', { ...r, buyer: null }).includes('No buyer is free'), true);
   const text = cashPaidText('Maria Santos', 'MOP', 160, 'M Pay');
   assertEquals(text.startsWith('Maria, MOP$ 160.00 should be in your M Pay now.') && text.includes('"I got it"'), true);
   assertEquals(/https?:|6600|Binance/.test(text), false);
});

// --- Binance's own history of sales ----------------------------------------------------------------------------------
const sale = (over: Partial<BinanceOrder> = {}): BinanceOrder => ({
   orderNumber: '30000000000000000001',
   advNo: '77777777777777777777',
   tradeType: 'SELL',
   asset: 'USDT',
   fiat: 'MOP',
   amount: 20,
   totalPrice: 160,
   orderStatus: 'TRADING',
   createTime: T + 10 * 60_000,
   seller: 'buyer-one',
   ...over
});
const locked = (over: Partial<CashRow> = {}) =>
   row({ status: 'locked', tx_hash: TX, locked_at: new Date(T + 60_000).toISOString(), ...over });

Deno.test('our sale is the SELL to the same ad, in the same money, for the amount, made after their USDC was in the float', () => {
   assertEquals(matchSell(locked(), [sale()], new Set())?.orderNumber, '30000000000000000001');
   for (const other of [
      sale({ tradeType: 'BUY' }),
      sale({ advNo: '8' }),
      sale({ fiat: 'HKD' }),
      sale({ amount: 25 }),
      sale({ createTime: T - 3600_000 }),
      sale({ orderStatus: 'CANCELLED' })
   ])
      assertEquals(matchSell(locked(), [other], new Set()), null);
   assertEquals(matchSell(locked(), [sale()], new Set(['30000000000000000001'])), null);
   // Not locked yet = nothing of ours can be on Binance.
   assertEquals(matchSell(row(), [sale()], new Set()), null);
   assertEquals(
      matchSell(locked({ binance_order_no: '30000000000000000001' }), [sale({ orderStatus: 'CANCELLED' })], new Set())?.orderStatus,
      'CANCELLED'
   );
});

Deno.test('released on Binance finishes a cash-out only after they said "I got it"; before that a person is called', () => {
   assertEquals(cashStepFor({ status: 'got' }, sale({ orderStatus: 'COMPLETED' })), { to: 'done' });
   for (const status of ['locked', 'selling', 'paid'] as const)
      assertEquals(cashStepFor({ status }, sale({ orderStatus: 'COMPLETED' })), { to: 'problem', problem: 'released_early' });
   assertEquals(cashStepFor({ status: 'locked' }, sale()), { to: 'selling' });
   assertEquals(cashStepFor({ status: 'selling' }, sale({ orderStatus: 'BUYER_PAYED' })), { to: 'paid' });
   assertEquals(cashStepFor({ status: 'paid' }, sale({ orderStatus: 'BUYER_PAYED' })), null);
   // The buyer would not pay a friend's account and the sale was dropped: another buyer can be tried.
   assertEquals(cashStepFor({ status: 'selling' }, sale({ orderStatus: 'CANCELLED' })), { to: 'locked' });
   assertEquals(cashStepFor({ status: 'got' }, sale({ orderStatus: 'CANCELLED_BY_SYSTEM' })), { to: 'problem', problem: 'other' });
   assertEquals(cashStepFor({ status: 'paid' }, sale({ orderStatus: 'IN_APPEAL' })), { to: 'problem', problem: 'buyer_waits' });
   for (const status of ['asked', 'done', 'cancelled', 'given_back', 'problem'] as const)
      assertEquals(cashStepFor({ status }, sale({ orderStatus: 'COMPLETED' })), null);
});

// --- the doing: a made-up database, a made-up Base -------------------------------------------------------------------
const world = (start: CashRow) => {
   const r = { ...start } as CashRow & Record<string, unknown>;
   const calls: string[] = [];
   const from = (table: string) => {
      let set: Record<string, unknown> | null = null;
      const eq: Record<string, unknown> = {};
      const done = () => {
         if (table === 'pay_abroad_cash_outs') {
            if (!set) return Promise.resolve({ data: { ...r } });
            if (eq.status !== undefined && eq.status !== r.status) return Promise.resolve({ data: null });
            Object.assign(r, set);
            return Promise.resolve({ data: { id: r.id }, error: null });
         }
         if (table === 'users') return Promise.resolve({ data: { display_name: 'Maria Santos' } });
         return Promise.resolve({ data: null });
      };
      // deno-lint-ignore no-explicit-any
      const api: any = {
         select: () => api,
         in: () => api,
         order: () => api,
         limit: () => Promise.resolve({ data: table === 'pay_abroad_cash_outs' ? [{ ...r }] : [] }),
         eq: (k: string, v: unknown) => ((eq[k] = v), api),
         update: (v: Record<string, unknown>) => ((set = v), api),
         maybeSingle: done,
         then: (resolve: (v: unknown) => unknown) => done().then(resolve)
      };
      return api;
   };
   const svc = {
      from,
      rpc: (name: string, args: Record<string, unknown>) => {
         calls.push(name);
         if (name !== 'pay_abroad_cash_out_lock') return Promise.resolve({ data: null, error: null });
         // The database's rule: only an ask is locked, once, on one payment.
         if (r.status !== 'asked') return Promise.resolve({ data: { error: 'not_asked' }, error: null });
         Object.assign(r, { status: 'locked', tx_hash: args.p_tx, locked_at: new Date(T).toISOString() });
         return Promise.resolve({ data: { ok: true }, error: null });
      },
      storage: {
         from: () => ({
            download: (path: string) =>
               Promise.resolve(
                  path.endsWith('ok.jpg')
                     ? { data: new Blob(['x'], { type: 'image/jpeg' }), error: null }
                     : { data: null, error: { message: 'missing' } }
               )
         })
      }
      // deno-lint-ignore no-explicit-any
   } as any;
   return { svc, r, calls };
};
const chain = (paid: Partial<{ from: string; to: string; micros: bigint; unproven: boolean }> | 'not_yet' | 'bad' = {}): Chain => ({
   balanceUsd: () => Promise.resolve(35),
   verify: () =>
      Promise.resolve(
         typeof paid === 'string' ? paid : { from: HER, to: FLOAT, micros: 20_000_000n, txHash: TX, spendHashes: [TX], ...paid }
      ),
   find: () => Promise.resolve(null)
});

Deno.test('a cash-out is locked only on a payment Base shows: the exact amount, from THEIR wallet, to the float', async () => {
   for (const wrong of [{ micros: 19_990_000n }, { from: '0x00000000000000000000000000000000000000b2' }, { to: HER }, { unproven: true }]) {
      const w = world(row());
      assertEquals(await cashSent(w.svc, 'u1', ID, TX, chain(wrong)), { ok: false, why: 'bad_payment' });
      assertEquals([w.r.status, w.calls.includes('pay_abroad_cash_out_lock')], ['asked', false]);
   }
   // Not on Base yet: the app asks again, nothing is decided.
   const early = world(row());
   assertEquals(await cashSent(early.svc, 'u1', ID, TX, chain('not_yet')), { ok: false, why: 'not_yet' });
   assertEquals(early.r.status, 'asked');
   // Somebody else's cash-out, or something that is not a transaction: refused before Base is even asked.
   assertEquals(await cashSent(world(row()).svc, 'u2', ID, TX, chain()), { ok: false, why: 'no_order' });
   assertEquals(await cashSent(world(row()).svc, 'u1', ID, 'not a hash', chain()), { ok: false, why: 'bad_payment' });
});

Deno.test('"I got it" needs their own screenshot, and only then may the team release', async () => {
   const w = world(row({ status: 'paid', tx_hash: TX }));
   assertEquals(await cashGot(w.svc, 'u1', ID, 'u2/pay-abroad/ok.jpg'), { ok: false, why: 'bad_proof' });
   assertEquals(await cashGot(w.svc, 'u1', ID, 'u1/pay-abroad/missing.jpg'), { ok: false, why: 'bad_proof' });
   assertEquals(w.r.status, 'paid');
   assertEquals(await cashGot(w.svc, 'u1', ID, 'u1/pay-abroad/ok.jpg'), { ok: true });
   assertEquals([w.r.status, w.r.proof_path], ['got', 'u1/pay-abroad/ok.jpg']);
   // Their account is still there for the release, and gone once it is done.
   assertEquals(w.r.pay_to_number, '6600 1234');
   assertEquals(await moveCashOut(w.svc, ID, 'done'), { ok: true });
   assertEquals([w.r.status, w.r.pay_to_name, w.r.pay_to_number], ['done', null, null]);
   // Before they sent anything there is nothing to confirm.
   assertEquals(await cashGot(world(row()).svc, 'u1', ID, 'u1/pay-abroad/ok.jpg'), { ok: false, why: 'not_now' });
});

Deno.test('released early and then confirmed by them is a finished cash-out', async () => {
   const w = world(row({ status: 'problem', problem: 'released_early', tx_hash: TX }));
   assertEquals(await cashGot(w.svc, 'u1', ID, 'u1/pay-abroad/ok.jpg'), { ok: true });
   assertEquals([w.r.status, w.r.pay_to_number], ['done', null]);
});

Deno.test(
   'the team cannot release before "I got it", cannot drop a cash-out that holds their USDC, and must say what is wrong',
   async () => {
      const w = world(row({ status: 'paid', tx_hash: TX }));
      assertEquals(await moveCashOut(w.svc, ID, 'done'), { ok: false, why: 'not_allowed' });
      assertEquals(await moveCashOut(w.svc, ID, 'cancelled'), { ok: false, why: 'not_allowed' });
      assertEquals(await moveCashOut(w.svc, ID, 'problem'), { ok: false, why: 'no_problem' });
      assertEquals(await moveCashOut(w.svc, ID, 'problem', { problem: 'buyer_waits' }), { ok: true });
      assertEquals([w.r.status, w.r.problem], ['problem', 'buyer_waits']);
      // Given back: closed, their account wiped, the transaction kept when the team gives one.
      const back = world(row({ status: 'locked', tx_hash: TX }));
      assertEquals(await moveCashOut(back.svc, ID, 'given_back', { backTx: `0x${'d'.repeat(64)}` }), { ok: true });
      assertEquals([back.r.status, back.r.back_tx, back.r.pay_to_name], ['given_back', `0x${'d'.repeat(64)}`, null]);
   }
);

Deno.test('Binance shows the sale by itself: open, paid, and released only after "I got it"', async () => {
   const w = world(locked());
   assertEquals(await watchCashOuts(w.svc, { now: T + 700_000, read: () => Promise.resolve([sale()]) }), { asked: true, moved: 1 });
   assertEquals([w.r.status, w.r.binance_order_no], ['selling', '30000000000000000001']);
   await watchCashOuts(w.svc, { now: T + 800_000, read: () => Promise.resolve([sale({ orderStatus: 'BUYER_PAYED' })]) });
   assertEquals(w.r.status, 'paid');
   // Released while they have not confirmed: a problem, never "done".
   await watchCashOuts(w.svc, { now: T + 900_000, read: () => Promise.resolve([sale({ orderStatus: 'COMPLETED' })]) });
   assertEquals([w.r.status, w.r.problem], ['problem', 'released_early']);
   // The same release after "I got it": done, and their account is wiped.
   const ok = world(locked({ status: 'got', binance_order_no: '30000000000000000001' }));
   await watchCashOuts(ok.svc, { now: T + 900_000, read: () => Promise.resolve([sale({ orderStatus: 'COMPLETED' })]) });
   assertEquals([ok.r.status, ok.r.pay_to_number], ['done', null]);
   // A dropped sale: back to "ready to sell", and that Binance order is let go of.
   const dropped = world(locked({ status: 'selling', binance_order_no: '30000000000000000001' }));
   await watchCashOuts(dropped.svc, { now: T + 900_000, read: () => Promise.resolve([sale({ orderStatus: 'CANCELLED' })]) });
   assertEquals([dropped.r.status, dropped.r.binance_order_no], ['locked', null]);
});

Deno.test('at home in the Philippines: from $8, a real GCash number, and a bank account that is not a phone or a card', () => {
   const ok = { usd: '20', app: 'Gcash', name: 'Maria Santos', number: '0917 123 4567' };
   assertEquals(readCashAsk(ok, 35, 'PHP').ok, true);
   assertEquals(readCashAsk({ ...ok, usd: '7.99' }, 35, 'PHP'), { ok: false, why: 'bad_amount' });
   assertEquals(readCashAsk({ ...ok, usd: '8' }, 35, 'PHP').ok, true);
   assertEquals(readCashAsk({ ...ok, number: '0917 123 456' }, 35, 'PHP'), { ok: false, why: 'bad_mobile' });
   for (const number of ['+63 917 123 4567', '9171234567']) assertEquals(cashNumberProblem('PHP', 'Gcash', number), null);
   const bdo = { ...ok, app: 'Banco De Oro (BDO)' };
   assertEquals(readCashAsk(bdo, 35, 'PHP'), { ok: false, why: 'bad_account' });
   assertEquals(readCashAsk({ ...bdo, number: '4111 1111 1111 1111' }, 35, 'PHP'), { ok: false, why: 'bad_account' });
   assertEquals(readCashAsk({ ...bdo, number: '0012 3456 7890' }, 35, 'PHP').ok, true);
   // "Bank Transfer" names no bank: never offered and never taken there. Abroad nothing changes.
   assertEquals(readCashAsk({ ...bdo, app: 'Bank Transfer', number: '001234567890' }, 35, 'PHP'), { ok: false, why: 'no_app' });
   assertEquals(cashOffer([choice({ apps: ['Bank Transfer'] })], 'PHP'), null);
   assertEquals(cashOffer([choice({ apps: ['Bank Transfer'] })], 'MOP')?.length, 1);
   assertEquals(cashNumberProblem('MOP', 'M Pay', '6600 1234'), null);
});
