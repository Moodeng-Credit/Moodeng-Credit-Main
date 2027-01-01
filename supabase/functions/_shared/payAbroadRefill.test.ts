// The float refills itself: swap the order's USDT to USDC in Binance, withdraw it to the float wallet. These tests drive
// the steps with a made-up database and a made-up Binance that can go silent at any step. All ids and wallets are made up.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   type Answer,
   baseNetwork,
   type Bridge,
   bridgeFeeUsd,
   bridgeStatus,
   bscNetwork,
   clientId,
   coverFor,
   directPaidPost,
   directWaitingPost,
   queryOf,
   type Refill,
   refilledPost,
   refillOrder,
   refillWaitingPost,
   refillWhy,
   refused,
   testRefill,
   withdrawAmount
} from './payAbroadRefill.ts';

const ORDER = '33333333-3333-4333-8333-333333333333';
const FLOAT = '0x00000000000000000000000000000000000000f1';
const T = Date.parse('2027-02-10T10:00:00Z');
const BASE = {
   network: 'BASE',
   name: 'Base',
   withdrawEnable: true,
   withdrawMin: '5',
   withdrawFee: '0.2',
   withdrawIntegerMultiple: '0.000001'
};

type Sent = { method: string; path: string; params: Record<string, string | number> };

const world = (
   over: Partial<Refill> = {},
   answers: Record<string, (p: Record<string, string | number>) => Answer> = {},
   bridge: Bridge | null = null,
   refundTo = '0x00000000000000000000000000000000000000c1'
) => {
   const row: Refill = {
      id: 'r1',
      order_id: ORDER,
      usdt: 33.3,
      state: 'new',
      quote_id: null,
      quote_valid_until: null,
      convert_order_id: null,
      usdc: null,
      withdraw_client_id: null,
      withdraw_amount: null,
      withdraw_wallet: null,
      withdraw_id: null,
      withdraw_tx: null,
      withdraw_asked_at: null,
      attempts: 0,
      last_error: null,
      alerted_at: null,
      needs_person_at: null,
      updated_at: new Date(T).toISOString(),
      ...over
   };
   const sent: Sent[] = [];
   const posts: string[] = [];
   let clock = T;
   const from = (table: string) => {
      let set: Record<string, unknown> | null = null;
      const eq: Record<string, unknown> = {};
      const done = () => {
         if (table === 'pay_abroad_refills') {
            if (!set) return Promise.resolve({ data: { ...row } });
            // compare-and-set, as the real table: only when the state is still the one the caller read
            if (eq.state !== undefined && eq.state !== row.state) return Promise.resolve({ data: null });
            Object.assign(row, set);
            return Promise.resolve({ data: { id: row.id } });
         }
         if (table === 'telegram_bot_settings') return Promise.resolve({ data: { value: FLOAT } });
         if (table === 'pay_abroad_orders') return Promise.resolve({ data: { user_id: 'u1' } });
         return Promise.resolve({ data: { display_name: 'Maria Santos' } });
      };
      // deno-lint-ignore no-explicit-any
      const api: any = {
         select: () => api,
         eq: (k: string, v: unknown) => ((eq[k] = v), api),
         update: (v: Record<string, unknown>) => ((set = v), api),
         maybeSingle: done,
         then: (resolve: (v: unknown) => unknown) => done().then(resolve)
      };
      return api;
   };
   // deno-lint-ignore no-explicit-any
   const svc = { from, rpc: () => Promise.resolve({ data: { ok: true }, error: null }) } as any;
   const binance: Record<string, (p: Record<string, string | number>) => Answer> = {
      '/sapi/v1/convert/getQuote': () => ({
         status: 200,
         body: { quoteId: 'q1', toAmount: '33.29', fromAmount: '33.3', validTimestamp: clock + 30_000 }
      }),
      '/sapi/v1/convert/acceptQuote': () => ({ status: 200, body: { orderId: '9001', orderStatus: 'PROCESS' } }),
      '/sapi/v1/convert/orderStatus': () => ({ status: 200, body: { orderId: 9001, orderStatus: 'SUCCESS', toAmount: '33.29' } }),
      '/sapi/v1/localentity/questionnaire-requirements': () => ({ status: 200, body: { questionnaireCountryCode: 'NIL' } }),
      // The list of networks is for the coin that is asked for (the database relay trims it): USDT has BNB Chain, USDC has Base.
      '/sapi/v1/capital/config/getall': (p) =>
         p.coin === 'USDT'
            ? {
                 status: 200,
                 body: [{ network: 'BSC', name: 'BNB Smart Chain (BEP20)', withdrawEnable: true, withdrawMin: '3', withdrawFee: '0.01' }]
              }
            : {
                 status: 200,
                 body: [{ network: 'ETH', name: 'Ethereum (ERC20)', withdrawEnable: true, withdrawMin: '10', withdrawFee: '3' }, BASE]
              },
      '/sapi/v1/asset/get-funding-asset': (p) => ({
         status: 200,
         body: [{ asset: String(p.asset), free: p.asset === 'USDT' ? '50' : '33.29' }]
      }),
      '/sapi/v3/asset/getUserAsset': () => ({ status: 200, body: [] }),
      '/sapi/v1/capital/withdraw/apply': () => ({ status: 200, body: { id: 'w-1' } }),
      '/sapi/v1/capital/withdraw/history': () => ({ status: 200, body: [] }),
      ...answers
   };
   const run = (now = clock) => {
      clock = now;
      return refillOrder(svc, ORDER, {
         deps: {
            now: () => clock,
            bridge,
            refundTo,
            post: (text) => (posts.push(text.split('\n')[0]), Promise.resolve()),
            call: (method, path, params) => (sent.push({ method, path, params }), Promise.resolve(binance[path](params)))
         }
      });
   };
   const asked = (path: string) => sent.filter((s) => s.path === path);
   return { row, sent, posts, run, asked, binance };
};
const SILENT: Answer = { status: 0, error: 'no_answer' };

Deno.test('a refill swaps exactly the order’s USDT and withdraws the USDC on Base to the float wallet, each once', async () => {
   const w = world();
   assertEquals((await w.run()).state, 'withdrawing');
   // The swap is for her USDT plus the owner's top-up: Binance's Base fee (0.20 here) and a cent, so she gets all she bought.
   assertEquals(w.asked('/sapi/v1/convert/getQuote')[0].params, {
      fromAsset: 'USDT',
      toAsset: 'USDC',
      fromAmount: 33.51,
      walletType: 'FUNDING',
      validTime: '30s'
   });
   assertEquals(w.asked('/sapi/v1/convert/acceptQuote')[0].params, { quoteId: 'q1' });
   const withdraw = w.asked('/sapi/v1/capital/withdraw/apply');
   assertEquals(withdraw.length, 1);
   // The network is the one Binance itself lists for Base, the wallet is the one the USDC is in, the id is ours.
   assertEquals(withdraw[0].params, {
      coin: 'USDC',
      network: 'BASE',
      address: FLOAT,
      amount: '33.29',
      withdrawOrderId: clientId(ORDER, 0),
      walletType: 1
   });
   assertEquals([w.row.withdraw_id, w.row.usdc], ['w-1', 33.29]);
   // Later Binance shows it completed: done, and the team is told once.
   w.binance['/sapi/v1/capital/withdraw/history'] = () => ({
      status: 200,
      body: [{ withdrawOrderId: clientId(ORDER, 0), status: 6, txId: `0x${'a'.repeat(64)}` }]
   });
   assertEquals((await w.run(T + 300_000)).state, 'withdrawn');
   assertEquals((await w.run(T + 600_000)).state, 'withdrawn');
   assertEquals(w.posts, ['🔁 Float refilled · Maria Santos']);
   assertEquals(w.asked('/sapi/v1/convert/acceptQuote').length, 1);
   assertEquals(w.asked('/sapi/v1/capital/withdraw/apply').length, 1);
});

Deno.test('the answer to "accept" never came: the quote is looked up, and a swap that did happen is never done twice', async () => {
   const w = world({}, { '/sapi/v1/convert/acceptQuote': () => SILENT, '/sapi/v1/capital/withdraw/apply': () => SILENT });
   assertEquals((await w.run()).state, 'quoted');
   // While the quote could still be taken, nothing is asked.
   await w.run(T + 20_000);
   assertEquals(w.asked('/sapi/v1/convert/orderStatus').length, 0);
   // Once it has run out, Binance is asked by the quote's id. It says the swap happened.
   await w.run(T + 90_000);
   assertEquals(w.asked('/sapi/v1/convert/orderStatus')[0].params, { quoteId: 'q1' });
   assertEquals(w.asked('/sapi/v1/convert/getQuote').length, 1);
   assertEquals(w.asked('/sapi/v1/convert/acceptQuote').length, 1);
   assertEquals(w.row.usdc, 33.29);
});

Deno.test('the answer to "accept" never came and Binance knows no such swap: only then is a new quote asked', async () => {
   const w = world(
      {},
      {
         '/sapi/v1/convert/acceptQuote': () => SILENT,
         '/sapi/v1/convert/orderStatus': () => ({ status: 400, body: { code: -1102, msg: 'no such order' } })
      }
   );
   await w.run();
   await w.run(T + 90_000);
   assertEquals(w.asked('/sapi/v1/convert/getQuote').length, 2);
   assertEquals(w.row.attempts, 1);
});

Deno.test('the answer to "withdraw" never came: the history decides, and nothing is asked twice while it may exist', async () => {
   const w = world({ state: 'converted', usdc: 33.29 }, { '/sapi/v1/capital/withdraw/apply': () => SILENT });
   assertEquals((await w.run()).state, 'withdrawing');
   // Binance shows it is being processed: wait.
   w.binance['/sapi/v1/capital/withdraw/history'] = () => ({ status: 200, body: [{ withdrawOrderId: clientId(ORDER, 0), status: 4 }] });
   await w.run(T + 15 * 60_000);
   assertEquals([w.row.state, w.asked('/sapi/v1/capital/withdraw/apply').length], ['withdrawing', 1]);
   // Binance itself is silent about the history: still nothing is asked again.
   w.binance['/sapi/v1/capital/withdraw/history'] = () => SILENT;
   await w.run(T + 30 * 60_000);
   assertEquals(w.asked('/sapi/v1/capital/withdraw/apply').length, 1);
});

Deno.test('Binance knows no withdrawal by our id after ten minutes: it was never made, and the next try has a new id', async () => {
   const w = world({ state: 'converted', usdc: 33.29 }, { '/sapi/v1/capital/withdraw/apply': () => SILENT });
   await w.run();
   await w.run(T + 5 * 60_000);
   assertEquals(w.asked('/sapi/v1/capital/withdraw/apply').length, 1);
   await w.run(T + 11 * 60_000);
   const tries = w.asked('/sapi/v1/capital/withdraw/apply');
   assertEquals(tries.length, 2);
   assertEquals([tries[0].params.withdrawOrderId, tries[1].params.withdrawOrderId], [clientId(ORDER, 0), clientId(ORDER, 1)]);
});

Deno.test('Binance wants its travel-rule questions answered: the USDC waits in Binance and nothing is withdrawn', async () => {
   const w = world(
      { state: 'converted', usdc: 33.29 },
      { '/sapi/v1/localentity/questionnaire-requirements': () => ({ status: 200, body: { questionnaireCountryCode: 'AE' } }) }
   );
   await w.run();
   await w.run(T + 300_000);
   assertEquals(w.asked('/sapi/v1/capital/withdraw/apply').length, 0);
   assertEquals([w.row.state, w.row.last_error], ['converted', 'travel_rule']);
   // Said once, not every five minutes.
   assertEquals(w.posts, ['⚠️ Float refill waiting · Maria Santos']);
});

Deno.test('no Base network we can be sure of, or Base paused, or the USDC not there yet: nothing is withdrawn', async () => {
   for (const list of [
      [{ network: 'ETH', name: 'Ethereum (ERC20)' }],
      [BASE, { ...BASE, network: 'BASE2' }],
      [{ ...BASE, withdrawEnable: false }]
   ]) {
      const w = world({ state: 'converted', usdc: 33.29 }, { '/sapi/v1/capital/config/getall': () => ({ status: 200, body: list }) });
      await w.run();
      assertEquals(w.asked('/sapi/v1/capital/withdraw/apply').length, 0);
   }
   const w = world({ state: 'converted', usdc: 33.29 }, { '/sapi/v1/asset/get-funding-asset': () => ({ status: 200, body: [] }) });
   await w.run();
   assertEquals([w.asked('/sapi/v1/capital/withdraw/apply').length, w.row.last_error], [0, 'no_usdc']);
});

Deno.test('the USDC landed in the Spot wallet: it is withdrawn from there', async () => {
   const w = world(
      { state: 'converted', usdc: 33.29 },
      {
         '/sapi/v1/asset/get-funding-asset': () => ({ status: 200, body: [] }),
         '/sapi/v3/asset/getUserAsset': () => ({ status: 200, body: [{ asset: 'USDC', free: '40' }] })
      }
   );
   await w.run();
   assertEquals(w.asked('/sapi/v1/capital/withdraw/apply')[0].params.walletType, 0);
});

Deno.test('Binance refuses the key: nothing moves, the team is told why once, and after three tries a person is called', async () => {
   const no = () => ({ status: 401, body: { code: -2015, msg: 'Invalid API-key, IP, or permissions for action.' } });
   const w = world({}, { '/sapi/v1/convert/getQuote': no });
   for (let i = 0; i < 5; i += 1) await w.run(T + i * 300_000);
   assertEquals(w.asked('/sapi/v1/convert/acceptQuote').length, 0);
   assertEquals(w.row.attempts, 3);
   assertEquals(w.posts, ['⚠️ Float refill waiting · Maria Santos', '🧑‍🔧 Float refill needs a person · Maria Santos']);
   // Once a person is called, Binance is not asked any more.
   const before = w.sent.length;
   await w.run(T + 3600_000);
   assertEquals(w.sent.length, before);
});

Deno.test('a withdrawal Binance cancelled or rejected stops for a person', async () => {
   const w = world(
      { state: 'withdrawing', usdc: 33.29, withdraw_client_id: clientId(ORDER, 0), withdraw_asked_at: new Date(T).toISOString() },
      {
         '/sapi/v1/capital/withdraw/history': () => ({
            status: 200,
            body: [{ withdrawOrderId: clientId(ORDER, 0), status: 3, info: 'address not whitelisted' }]
         })
      }
   );
   await w.run(T + 60_000);
   assertEquals(w.posts, ['🧑‍🔧 Float refill needs a person · Maria Santos']);
   assertEquals(w.asked('/sapi/v1/capital/withdraw/apply').length, 0);
});

Deno.test('the small rules: Base is read from Binance, the amount is cut to cents, our id is stable, and "no" is not "no answer"', () => {
   assertEquals(baseNetwork([BASE])?.network, 'BASE');
   assertEquals(baseNetwork([{ ...BASE, network: 'BASEEVM', name: 'Base Mainnet' }])?.network, 'BASEEVM');
   assertEquals(baseNetwork([{ network: 'BSC', name: 'BNB Smart Chain (BEP20)' }]), null);
   assertEquals(baseNetwork('nothing'), null);
   assertEquals(withdrawAmount(33.296, { min: 5, fee: 0.2, step: 0.000001 }), '33.29');
   assertEquals(withdrawAmount(4.9, { min: 5, fee: 0.2, step: 0.000001 }), null);
   assertEquals(clientId(ORDER, 0), clientId(ORDER, 0));
   assertEquals(clientId(ORDER, 0).length <= 32 && /^[a-z0-9]+$/.test(clientId(ORDER, 0)), true);
   assertEquals(queryOf({ coin: 'USDC', amount: '33.29' }, T), `coin=USDC&amount=33.29&recvWindow=10000&timestamp=${T}`);
   assertEquals(refused({ status: 0, error: 'no_answer' }), null);
   assertEquals(
      refused({ status: 400, body: { code: -5002, msg: 'You have insufficient balance.' } }),
      '-5002 You have insufficient balance.'
   );
   assertEquals(refused({ status: 200, body: { id: 'w-1' } }), null);
   assertEquals(refillWhy('-2015 Invalid API-key, IP, or permissions for action.').includes('our server’s address'), true);
   assertEquals(refilledPost('Maria Santos', 33.29, null).split('\n')[0], '🔁 Float refilled · Maria Santos');
   assertEquals(refillWaitingPost('Maria Santos', 33.3, 'no_float', false).includes('no float wallet is set'), true);
});

Deno.test('the test of the refill only reads, and says what would stop a withdrawal before a real payment does', async () => {
   const asked: string[] = [];
   const call = (answers: Record<string, Answer>) => (method: string, path: string) => (
      asked.push(`${method} ${path}`),
      Promise.resolve(answers[path])
   );
   const ok = {
      '/sapi/v1/capital/withdraw/history': { status: 200, body: [] },
      '/sapi/v1/localentity/questionnaire-requirements': { status: 200, body: { questionnaireCountryCode: 'NIL' } },
      '/sapi/v1/capital/config/getall': { status: 200, body: [BASE] }
   };
   const got = await testRefill({} as never, { linked: true, bridge: null, refundTo: '', call: call(ok) });
   assertEquals([got.key, got.withdrawByCode, got.base?.network], [{ ok: true, why: null }, true, 'BASE']);
   // Three reads. Nothing is swapped, nothing is withdrawn.
   assertEquals(asked, [
      'GET /sapi/v1/capital/withdraw/history',
      'GET /sapi/v1/localentity/questionnaire-requirements',
      'GET /sapi/v1/capital/config/getall',
      'GET /sapi/v1/capital/config/getall'
   ]);
   // Binance does not take the key from our address: said in words, and nothing more is asked.
   asked.length = 0;
   const no = await testRefill({} as never, {
      linked: true,
      bridge: null,
      refundTo: '',
      call: call({
         ...ok,
         '/sapi/v1/capital/withdraw/history': { status: 401, body: { code: -2015, msg: 'Invalid API-key, IP, or permissions for action.' } }
      })
   });
   assertEquals([no.key?.ok, no.key?.why?.includes('our server’s address'), asked.length], [false, true, 1]);
   // Binance wants its travel-rule questions: the key works, a withdrawal by code does not.
   const rule = await testRefill({} as never, {
      linked: true,
      bridge: null,
      refundTo: '',
      call: call({ ...ok, '/sapi/v1/localentity/questionnaire-requirements': { status: 200, body: { questionnaireCountryCode: 'AE' } } })
   });
   assertEquals([rule.key?.ok, rule.withdrawByCode], [true, false]);
   assertEquals(await testRefill({} as never, { linked: false }), { linked: false, key: null, withdrawByCode: null, base: null });
});

Deno.test(
   'straight from Binance: the USDC is withdrawn to the wallet on the borrower’s loan, and the team is told she is paid',
   async () => {
      const HER = '0x00000000000000000000000000000000000000a1';
      const w = world({ dest: 'borrower', to_wallet: HER });
      assertEquals((await w.run()).state, 'withdrawing');
      // The same swap, and the withdrawal goes to HER wallet, on Base, never to the float.
      assertEquals(w.asked('/sapi/v1/capital/withdraw/apply')[0].params, {
         coin: 'USDC',
         network: 'BASE',
         address: HER,
         amount: '33.29',
         withdrawOrderId: clientId(ORDER, 0),
         walletType: 1
      });
      w.binance['/sapi/v1/capital/withdraw/history'] = () => ({
         status: 200,
         body: [{ withdrawOrderId: clientId(ORDER, 0), status: 6, txId: `0x${'b'.repeat(64)}` }]
      });
      assertEquals((await w.run(T + 300_000)).state, 'withdrawn');
      assertEquals(w.posts, ['💸 Paid from Binance · Maria Santos']);
      assertEquals(w.asked('/sapi/v1/capital/withdraw/apply').length, 1);
   }
);

Deno.test('straight from Binance with no wallet on the refill: nothing is withdrawn anywhere', async () => {
   const w = world({ state: 'converted', usdc: 33.29, dest: 'borrower', to_wallet: null });
   await w.run();
   assertEquals([w.asked('/sapi/v1/capital/withdraw/apply').length, w.row.last_error], [0, 'no_wallet']);
   // The team hears that she is NOT paid yet, in those words.
   assertEquals(w.posts, ['⚠️ Payment from Binance waiting · Maria Santos']);
});

Deno.test('the posts for a payment straight from Binance never read as if she were paid when she is not', () => {
   assertEquals(directPaidPost('Maria Santos', 33.29, null).includes('straight to their Moodeng wallet'), true);
   const waiting = directWaitingPost('Maria Santos', 33.3, 'no_usdc', false);
   assertEquals(waiting.includes('is not paid yet') && waiting.includes('every 5 minutes'), true);
   const person = directWaitingPost('Maria Santos', 33.3, 'the withdrawal was refused', true);
   assertEquals(person.split('\n')[0], '🧑‍🔧 Payment from Binance needs a person · Maria Santos');
   assertEquals(person.includes('is NOT paid unless Binance shows the withdrawal'), true);
});

// --- the BNB Chain way ---------------------------------------------------------------------------------------------------
const HER = '0x00000000000000000000000000000000000000a1';
const BRIDGE_AT = '0x00000000000000000000000000000000000000b9';
const bridgeOf = (over: Partial<{ feeUsd: number; none: boolean; status: ReturnType<typeof bridgeStatus> }> = {}) => {
   const opened: Array<{ target: string; usdt: number; externalId: string; refundTo: string }> = [];
   const state = { status: (over.status ?? 'processing') as ReturnType<typeof bridgeStatus> };
   const bridge: Bridge = {
      open: (args) => (
         opened.push(args),
         Promise.resolve(over.none ? null : { session: 'fnd_1', secret: 'cs_1', address: BRIDGE_AT, feeUsd: over.feeUsd ?? 0.063 })
      ),
      status: () => Promise.resolve(state.status)
   };
   return { bridge, opened, state };
};

Deno.test(
   'the BNB Chain way: her USDT plus the owner’s top-up leaves on BNB Chain to the bridge, with no swap, and she is paid only when the bridge delivered',
   async () => {
      const b = bridgeOf();
      const w = world({ dest: 'borrower', to_wallet: HER }, {}, b.bridge);
      assertEquals((await w.run()).state, 'withdrawing');
      // The bridge was asked for an address that delivers to HER wallet, and to send money back to a plain wallet of ours.
      assertEquals(b.opened, [
         { target: HER, usdt: 33.3, externalId: `mdg-${ORDER}-0`, refundTo: '0x00000000000000000000000000000000000000c1' }
      ]);
      // No swap in Binance. One withdrawal: USDT, on BNB Chain, to the bridge, for her 33.30 plus 10 cents that are the owner's
      // (bridge 6.3 cents + Binance 1 cent + 2 cents of room, rounded up).
      assertEquals(w.asked('/sapi/v1/convert/getQuote').length, 0);
      assertEquals(w.asked('/sapi/v1/capital/withdraw/apply')[0].params, {
         coin: 'USDT',
         network: 'BSC',
         address: BRIDGE_AT,
         amount: '33.40',
         withdrawOrderId: clientId(ORDER, 0),
         walletType: 1
      });
      assertEquals([w.row.via, w.row.cover_usd, w.row.via_session], ['bsc', 0.1, 'fnd_1']);
      // It left Binance: still not paid, the bridge has it.
      w.binance['/sapi/v1/capital/withdraw/history'] = () => ({ status: 200, body: [{ withdrawOrderId: clientId(ORDER, 0), status: 6 }] });
      assertEquals((await w.run(T + 200_000)).state, 'bridging');
      assertEquals(w.posts, []);
      // The bridge delivered on Base: paid, said once.
      b.state.status = 'succeeded';
      assertEquals((await w.run(T + 260_000)).state, 'withdrawn');
      assertEquals((await w.run(T + 600_000)).state, 'withdrawn');
      assertEquals(w.posts, ['💸 Paid from Binance · Maria Santos']);
      assertEquals(w.asked('/sapi/v1/capital/withdraw/apply').length, 1);
   }
);

Deno.test(
   'the bridge has no route, or its fee is out of range, or there is no plain wallet for refunds: the Base way is taken instead',
   async () => {
      for (const [b, refundTo] of [
         [bridgeOf({ none: true }), undefined],
         [bridgeOf({ feeUsd: 0.9 }), undefined],
         [bridgeOf(), 'not a wallet']
      ] as const) {
         const w = world({ dest: 'borrower', to_wallet: HER }, {}, b.bridge, refundTo);
         await w.run();
         // The swap in Binance, then USDC on Base straight to her wallet.
         assertEquals(w.asked('/sapi/v1/convert/getQuote').length, 1);
         assertEquals(w.asked('/sapi/v1/capital/withdraw/apply')[0].params.network, 'BASE');
         assertEquals(w.asked('/sapi/v1/capital/withdraw/apply')[0].params.address, HER);
         assertEquals(w.row.via, 'base');
      }
   }
);

Deno.test('the bridge could not deliver: nothing is sent again, and a person is told where the money went back to', async () => {
   const b = bridgeOf({ status: 'bounced' });
   const w = world(
      {
         state: 'bridging',
         dest: 'borrower',
         to_wallet: HER,
         via: 'bsc',
         via_address: BRIDGE_AT,
         via_session: 'fnd_1',
         via_secret: 'cs_1',
         withdraw_amount: 33.4
      },
      {},
      b.bridge
   );
   await w.run();
   await w.run(T + 300_000);
   assertEquals(w.posts, ['🧑‍🔧 Payment from Binance needs a person · Maria Santos']);
   assertEquals(w.row.last_error?.includes('0x00000000000000000000000000000000000000c1'), true);
   assertEquals(w.sent.length, 0);
});

Deno.test('Binance refuses the BNB Chain withdrawal twice: the Base way is taken on the third try', async () => {
   const b = bridgeOf();
   const no = () => ({ status: 400, body: { code: -4026, msg: 'address not in whitelist' } });
   const w = world({ dest: 'borrower', to_wallet: HER }, { '/sapi/v1/capital/withdraw/apply': no }, b.bridge);
   await w.run();
   await w.run(T + 300_000);
   assertEquals([w.row.attempts, w.row.state, b.opened.length], [2, 'new', 2]);
   // Each try asked the bridge under its own id, so no address is used twice.
   assertEquals(
      b.opened.map((o) => o.externalId),
      [`mdg-${ORDER}-0`, `mdg-${ORDER}-1`]
   );
   w.binance['/sapi/v1/capital/withdraw/apply'] = () => ({ status: 200, body: { id: 'w-9' } });
   await w.run(T + 600_000);
   assertEquals(w.asked('/sapi/v1/convert/getQuote').length, 1);
   assertEquals(w.row.via, 'base');
});

Deno.test(
   'not enough USDT in Binance for her payment and the fees: nothing is sent, and the team hears that she is not paid yet',
   async () => {
      const b = bridgeOf();
      const w = world(
         { dest: 'borrower', to_wallet: HER },
         { '/sapi/v1/asset/get-funding-asset': () => ({ status: 200, body: [] }) },
         b.bridge
      );
      await w.run();
      assertEquals([w.asked('/sapi/v1/capital/withdraw/apply').length, w.row.last_error], [0, 'no_usdt']);
      assertEquals(w.posts, ['⚠️ Payment from Binance waiting · Maria Santos']);
   }
);

Deno.test('the small rules of the BNB Chain way', () => {
   // The owner's top-up: every fee on the way, two cents of room, rounded up to a cent.
   assertEquals(coverFor(0.063, 0.01), 0.1);
   assertEquals(coverFor(0.2), 0.22);
   assertEquals(coverFor(Number.NaN, -1), 0.02);
   assertEquals(bscNetwork([{ network: 'BSC', withdrawEnable: true, withdrawMin: '3', withdrawFee: '0.01' }])?.fee, 0.01);
   assertEquals(bscNetwork([{ network: 'ETH' }]), null);
   // The bridge's fees as it really answered for $33.30 (amounts in 18 decimals): 6.3 cents. Gas in BNB is left out.
   const fees = [
      { kind: 'gas', amount: '1100000000000', currency: 'BNB' },
      { kind: 'relayerGas', amount: '6281482047706288', currency: 'USDT' },
      { kind: 'relayerService', amount: '56650729057993984', currency: 'USDT' }
   ];
   assertEquals(Math.round(bridgeFeeUsd(fees) * 10000) / 10000, 0.0629);
   assertEquals(bridgeFeeUsd('nothing'), 0);
   assertEquals(
      [bridgeStatus('waiting_payment'), bridgeStatus('succeeded'), bridgeStatus('bounced'), bridgeStatus('something new')],
      ['waiting', 'succeeded', 'bounced', null]
   );
});
