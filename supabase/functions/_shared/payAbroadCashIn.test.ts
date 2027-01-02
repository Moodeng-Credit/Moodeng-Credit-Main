// The borrower's USDC in Binance becomes USDT that can be sold. A pretend Binance and a pretend table; made-up numbers.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   addressIn,
   clearNo,
   type CoinRow,
   coinsReady,
   coinStep,
   coinStuckPost,
   coinTick,
   depositStands,
   moveAmount,
   moveIn,
   testCashIn
} from './payAbroadCashIn.ts';
import { type Answer, queryOf } from './payAbroadRefill.ts';

const TX = `0x${'ab'.repeat(32)}`;
const T0 = Date.parse('2027-01-02T12:00:00Z');
const row = (over: Partial<CoinRow> = {}): CoinRow => ({
   id: 'c1',
   user_id: 'u1',
   status: 'locked',
   usd: 15,
   tx_hash: TX,
   locked_at: new Date(T0).toISOString(),
   float_wallet: `0x${'1'.repeat(40)}`,
   coin_state: 'coming',
   coin_quote_id: null,
   coin_quote_until: null,
   coin_convert_id: null,
   coin_usdt: null,
   coin_asked_at: null,
   coin_move_id: null,
   coin_attempts: 0,
   coin_error: null,
   coin_person_at: null,
   coin_at: null,
   ...over
});

/** One table with one row, and only what the code asks of it. */
const table = (r: CoinRow) => {
   const q = (set?: Record<string, unknown>) => {
      const checks: Array<(x: Record<string, unknown>) => boolean> = [];
      const run = () => {
         const x = r as unknown as Record<string, unknown>;
         if (!checks.every((c) => c(x))) return [];
         if (set) Object.assign(x, set);
         return [{ ...x }];
      };
      const api: Record<string, unknown> = {
         select: () => api,
         order: () => api,
         limit: () => api,
         eq: (k: string, v: unknown) => (checks.push((x) => x[k] === v), api),
         in: (k: string, v: unknown[]) => (checks.push((x) => v.includes(x[k])), api),
         is: (k: string, v: unknown) => (checks.push((x) => x[k] === v), api),
         not: (k: string) => (checks.push((x) => x[k] !== null), api),
         maybeSingle: () => Promise.resolve({ data: run()[0] ?? null }),
         then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: run() }).then(ok)
      };
      return api;
   };
   return { from: () => ({ select: () => q(), update: (set: Record<string, unknown>) => q(set) }) };
};

const DEPOSIT = [{ txId: TX, coin: 'USDC', network: 'BASE', amount: '15', status: 1 }];
const world = (r: CoinRow, answers: Record<string, Answer | (() => Answer)>) => {
   const asked: string[] = [];
   const said = { ready: 0, stuck: [] as string[] };
   let clock = T0 + 60_000;
   const deps = {
      call: (method: string, path: string) => {
         const key = `${method} ${path.split('/').slice(-2).join('/')}`;
         asked.push(key);
         const a = answers[key];
         return Promise.resolve(typeof a === 'function' ? a() : (a ?? { status: 0 }));
      },
      now: () => clock,
      ready: () => (said.ready++, Promise.resolve()),
      stuck: (_: CoinRow, why: string) => (said.stuck.push(why), Promise.resolve())
   };
   return { svc: table(r), deps, asked, said, later: (ms: number) => (clock += ms) };
};
const ok = (body: unknown): Answer => ({ status: 200, body });
const GOOD = {
   'GET deposit/hisrec': ok(DEPOSIT),
   'POST convert/getQuote': ok({ quoteId: 'q1', toAmount: '15.01', validTimestamp: T0 + 90_000 }),
   'POST convert/acceptQuote': ok({ orderId: 77 }),
   'GET convert/orderStatus': ok({ orderId: 77, orderStatus: 'SUCCESS', toAmount: '15.01' }),
   'POST asset/getUserAsset': ok([{ asset: 'USDT', free: '15.02' }]),
   'POST asset/transfer': ok({ tranId: 900 })
};

Deno.test('all goes well: deposit, change, move, and the team is told once', async () => {
   const r = row();
   const w = world(r, GOOD);
   await coinTick(w.svc, w.deps);
   assertEquals([r.coin_state, r.coin_move_id, Number(r.coin_usdt)], ['ready', '900', 15.01]);
   assertEquals(w.said, { ready: 1, stuck: [] });
   assertEquals(w.asked.filter((a) => a === 'POST asset/transfer').length, 1);
   await coinTick(w.svc, w.deps);
   assertEquals(w.said.ready, 1);
});

Deno.test('a deposit still confirming waits; after 30 minutes a person is called, once', async () => {
   const r = row();
   const w = world(r, { ...GOOD, 'GET deposit/hisrec': ok([{ ...DEPOSIT[0], status: 0 }]) });
   await coinTick(w.svc, w.deps);
   assertEquals([r.coin_state, w.asked], ['coming', ['GET deposit/hisrec']]);
   w.later(31 * 60_000);
   await coinTick(w.svc, w.deps);
   await coinTick(w.svc, w.deps);
   assertEquals(w.said, { ready: 0, stuck: ['late'] });
});

Deno.test('no answer to "accept" is never a second change', async () => {
   const r = row();
   const w = world(r, { ...GOOD, 'POST convert/acceptQuote': { status: 0 } });
   await coinTick(w.svc, w.deps);
   assertEquals(r.coin_state, 'quoted');
   await coinTick(w.svc, w.deps);
   assertEquals(w.asked.filter((a) => a === 'POST convert/getQuote').length, 1);
   w.later(5 * 60_000);
   await coinTick(w.svc, w.deps);
   assertEquals(r.coin_state, 'ready');
   assertEquals(w.asked.filter((a) => a === 'POST convert/getQuote').length, 1);
});

Deno.test('no answer to "move", or a Binance error, is looked up and never repeated', async () => {
   for (const unsure of [{ status: 0 }, { status: 504, body: { code: -1007 } }]) {
      const r = row({ coin_state: 'changed', coin_usdt: 15.01 });
      const history = {
         rows: [{ asset: 'USDT', type: 'MAIN_FUNDING', amount: '15.01', status: 'CONFIRMED', tranId: 901, timestamp: T0 + 61_000 }]
      };
      const w = world(r, { ...GOOD, 'POST asset/transfer': unsure, 'GET asset/transfer': ok(history) });
      await coinTick(w.svc, w.deps);
      assertEquals([r.coin_state, w.said.ready], ['moving', 0]);
      w.later(60_000);
      await coinTick(w.svc, w.deps);
      assertEquals([r.coin_state, r.coin_move_id, w.said.ready], ['ready', '901', 1]);
      assertEquals(w.asked.filter((a) => a === 'POST asset/transfer').length, 1);
   }
});

Deno.test('a clear no three times calls a person', async () => {
   const r = row({ coin_state: 'changed', coin_usdt: 15.01 });
   const w = world(r, { ...GOOD, 'POST asset/transfer': { status: 400, body: { code: -1002, msg: 'not authorized' } } });
   for (let i = 0; i < 4; i += 1) await coinTick(w.svc, w.deps);
   assertEquals(w.asked.filter((a) => a === 'POST asset/transfer').length, 3);
   assertEquals(w.said.stuck.length, 1);
   assert(coinStuckPost('Test Person', 15, w.said.stuck[0]).includes('Permits Universal Transfer'));
});

Deno.test('a bad price is not taken', async () => {
   const r = row();
   const w = world(r, { ...GOOD, 'POST convert/getQuote': ok({ quoteId: 'q', toAmount: '14.5' }) });
   await coinTick(w.svc, w.deps);
   assertEquals([r.coin_state, r.coin_attempts], ['coming', 1]);
   assert(!w.asked.includes('POST convert/acceptQuote'));
});

Deno.test('a cash-out that was stopped meanwhile is left alone', async () => {
   const r = row();
   const w = world(r, GOOD);
   const seen = { ...r };
   r.status = 'given_back';
   await coinStep(w.svc, seen, w.deps);
   assert(!w.asked.includes('POST convert/acceptQuote'));
   assertEquals(r.coin_state, 'coming');
});

Deno.test('what the answers mean', () => {
   assertEquals(depositStands(DEPOSIT, { tx_hash: TX.toUpperCase().replace('0X', '0x'), usd: '15.00' }), 'in');
   assertEquals(depositStands([{ ...DEPOSIT[0], amount: '14' }], { tx_hash: TX, usd: 15 }), 'wrong');
   assertEquals(depositStands([{ ...DEPOSIT[0], network: 'ETH' }], { tx_hash: TX, usd: 15 }), 'wrong');
   assertEquals(depositStands([], { tx_hash: TX, usd: 15 }), 'wait');
   assertEquals(depositStands(DEPOSIT, { tx_hash: null, usd: 15 }), 'wait');
   assertEquals(addressIn({ coin: 'USDC', address: `0x${'A'.repeat(40)}` }), `0x${'a'.repeat(40)}`);
   assertEquals(addressIn({ coin: 'USDC', address: 'not-one' }), null);
   assertEquals(moveAmount(15.0099999), '15.009999');
   const rows = { rows: [{ asset: 'USDT', type: 'MAIN_FUNDING', amount: '15', status: 'CONFIRMED', tranId: 5, timestamp: T0 }] };
   assertEquals(moveIn(rows, '15.000000', T0, new Set()), { id: '5', done: true });
   assertEquals(moveIn(rows, '15.000000', T0, new Set(['5'])), null);
   assertEquals(moveIn(rows, '15.000000', T0 + 60_000, new Set()), null);
   assertEquals(
      [clearNo({ status: 400, body: { code: -1002 } }) !== null, clearNo({ status: 502 }), clearNo({ status: 200, body: {} })],
      [true, null, null]
   );
   assertEquals([coinsReady(null), coinsReady('ready'), coinsReady('by_hand'), coinsReady('moving')], [true, true, true, false]);
});

Deno.test('the move is written the one way the database lets through', async () => {
   const sql = await Deno.readTextFile(new URL('../../migrations/20270104024500_pay_abroad_cash_in.sql', import.meta.url));
   const rule = new RegExp(/p_query, ''\) !~ '(\^type=MAIN_FUNDING[^']+)'/.exec(sql)![1]);
   const query = (p: Record<string, string>) => `${queryOf(p, T0)}&signature=${'0a'.repeat(32)}`;
   assert(rule.test(query({ type: 'MAIN_FUNDING', asset: 'USDT', amount: '15.009999' })));
   assert(!rule.test(query({ type: 'FUNDING_MAIN', asset: 'USDT', amount: '15' })));
   assert(!rule.test(query({ type: 'MAIN_FUNDING', asset: 'USDT', amount: '15', type2: 'x' })));
});

Deno.test('the test only reads, and shows no whole address', async () => {
   const asked: string[] = [];
   const got = await testCashIn(null, (method, path) => {
      asked.push(method);
      if (path.endsWith('/address')) return Promise.resolve(ok({ coin: 'USDC', address: `0x${'a'.repeat(36)}bcde` }));
      if (path.endsWith('/hisrec')) return Promise.resolve(ok(DEPOSIT));
      return Promise.resolve({ status: 400, body: { code: -1002, msg: 'no' } });
   });
   assertEquals(asked, ['GET', 'GET', 'GET']);
   assertEquals([got.address, got.deposit?.counts, got.moves?.ok], ['…bcde', 'in', false]);
});

Deno.test('credited but not free (6): changed at once, moved only when it is free, and nothing is asked in between', async () => {
   let status = 6;
   const r = row();
   const w = world(r, { ...GOOD, 'GET deposit/hisrec': () => ok([{ ...DEPOSIT[0], status }]) });
   for (let i = 0; i < 40; i += 1) {
      await coinTick(w.svc, w.deps);
      w.later(60_000);
   }
   assertEquals([r.coin_state, r.coin_attempts, r.coin_person_at], ['changed', 0, null]);
   assertEquals([w.asked.includes('POST asset/transfer'), w.asked.filter((x) => x === 'POST convert/acceptQuote').length], [false, 1]);
   status = 1;
   await coinTick(w.svc, w.deps);
   assertEquals([r.coin_state, w.said.ready], ['ready', 1]);
   // Two hours frozen: a person is called, once.
   const long = row();
   const l = world(long, { ...GOOD, 'GET deposit/hisrec': ok([{ ...DEPOSIT[0], status: 6 }]) });
   await coinTick(l.svc, l.deps);
   l.later(121 * 60_000);
   await coinTick(l.svc, l.deps);
   await coinTick(l.svc, l.deps);
   assertEquals(l.said.stuck, ['frozen']);
});

Deno.test('a no while it is held back costs no try: it goes on by itself, and only after 30 minutes a person is called', async () => {
   let status = 6;
   let quote: Answer = { status: 400, body: { code: -9000, msg: 'not available yet' } };
   const answers = { ...GOOD, 'GET deposit/hisrec': () => ok([{ ...DEPOSIT[0], status }]), 'POST convert/getQuote': () => quote };
   const r = row();
   const w = world(r, answers);
   for (let i = 0; i < 6; i += 1) {
      await coinTick(w.svc, w.deps);
      w.later(60_000);
   }
   assertEquals([r.coin_state, r.coin_attempts, r.coin_person_at, w.said.stuck.length], ['coming', 0, null, 0]);
   status = 1;
   quote = GOOD['POST convert/getQuote'];
   await coinTick(w.svc, w.deps);
   assertEquals([r.coin_state, w.said.ready], ['ready', 1]);
   // Never freed: one call, with what Binance said.
   const stuck = row();
   const s = world(stuck, { ...answers, 'GET deposit/hisrec': ok([{ ...DEPOSIT[0], status: 6 }]), 'POST convert/getQuote': { status: 400, body: { code: -9000, msg: 'no' } } });
   await coinTick(s.svc, s.deps);
   s.later(31 * 60_000);
   await coinTick(s.svc, s.deps);
   await coinTick(s.svc, s.deps);
   assertEquals(s.said.stuck, ['-9000 no']);
});
