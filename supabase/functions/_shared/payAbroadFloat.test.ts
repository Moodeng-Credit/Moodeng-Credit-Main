// The float of Repay from abroad: what this file adds on top of the fee discount's sender (which has its own tests,
// feeDiscountSender.test.ts). All names, wallets and amounts are made up.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import type { Attempt, TopUpDeps, TopUpState, TransferArgs } from './feeDiscountSender.ts';
import { lowPost, payFromFloat, sentPost, waitingPost, waitingReason } from './payAbroadFloat.ts';

const FLOAT = '0x00000000000000000000000000000000000000f1';
const HER = '0x00000000000000000000000000000000000000a1';
const SPENDER = '0x00000000000000000000000000000000000000c1';
const ORDER = 'order-1';

/** A database that answers pay_abroad_payout_begin the way we tell it, and nothing else. */
const svcWith = (begin: Record<string, unknown>) => {
   const calls: string[] = [];
   return {
      calls,
      // deno-lint-ignore no-explicit-any
      svc: { rpc: (name: string) => (calls.push(name), Promise.resolve({ data: begin, error: null })) } as any
   };
};

/** A tiny Base and a tiny store: one payout of 33.10, enough approved, the transfer lands at once. */
const world = (over: { allowance?: bigint } = {}) => {
   const sent: TransferArgs[] = [];
   const posts: string[] = [];
   const db = { state: 'top_up_pending', attempt: null as Attempt | null, txHash: null as string | null };
   const state = (): TopUpState => ({
      state: db.state,
      amount: 33.1,
      destination: HER,
      reserve_wallet: FLOAT,
      tx_hash: db.txHash,
      tracking_id: 'T-1',
      vault: false,
      borrower_user_id: 'u1',
      attempt: db.attempt
   });
   const deps: TopUpDeps = {
      receiptPolls: 1,
      wait: () => Promise.resolve(),
      store: {
         state: () => Promise.resolve(state()),
         claim: (_id, allowance) => {
            if (allowance < 33_100_000n) return Promise.resolve({ error: 'allowance_low', alert: true, amount: 33.1, destination: HER });
            db.state = 'claimed';
            return Promise.resolve({
               claim: { attempt_id: 'a1', attempt_no: 1, from: FLOAT, to: HER, amount_micros: 33_100_000, vault: false, tracking_id: 'T-1' }
            });
         },
         saveSigned: (_a, hash) => ((db.txHash = hash), Promise.resolve(true)),
         result: (_a, outcome) => {
            if (outcome === 'confirmed') db.state = 'sent';
            return Promise.resolve({ ok: true as const });
         },
         markAlerted: () => Promise.resolve(true),
         explained: () => Promise.resolve(false),
         needsPerson: () => Promise.resolve(true)
      },
      chain: {
         spender: () => Promise.resolve(SPENDER),
         allowance: () => Promise.resolve(over.allowance ?? 100_000_000n),
         balance: () => Promise.resolve(500_000_000n),
         preflight: () => Promise.resolve(),
         takeTurn: () => Promise.resolve(() => Promise.resolve()),
         sign: (args) => (sent.push(args), Promise.resolve({ hash: `0x${'1'.repeat(64)}`, raw: '0xraw', nonce: 7, block: 100 })),
         broadcast: () => Promise.resolve(),
         receipt: () => Promise.resolve('success' as const),
         confirmedNonce: () => Promise.resolve(8),
         blockNumber: () => Promise.resolve(101),
         nonceConsumer: () => Promise.resolve(null),
         findTransfers: () => Promise.resolve([])
      },
      alerts: {
         pending: (info) => (posts.push(`waiting:${info.why}`), Promise.resolve()),
         sent: (info) => (posts.push(`sent:${info.amount}:${info.destination}`), Promise.resolve())
      }
   };
   return { deps, sent, posts, db };
};

Deno.test('the float off or not set up: nothing is sent, and the team pays by hand as before', async () => {
   for (const why of ['off', 'no_float']) {
      const { svc, calls } = svcWith({ error: why });
      const w = world();
      assertEquals(await payFromFloat(svc, ORDER, 'auto', undefined, w.deps), { status: 'by_hand', error: why });
      assertEquals(calls, ['pay_abroad_payout_begin']);
      assertEquals(w.sent.length, 0);
   }
});

Deno.test('a payout the database refuses to begin is never sent', async () => {
   for (const why of ['not_arrived', 'bad_amount', 'bad_destination', 'loan_missing']) {
      const { svc } = svcWith({ error: why });
      const w = world();
      assertEquals(await payFromFloat(svc, ORDER, 'auto', undefined, w.deps), { status: 'by_hand', error: why });
      assertEquals(w.sent.length, 0);
   }
});

Deno.test(
   'the moment the USDT is marked arrived, the borrower is paid from the float: once, to their wallet, the amount on file',
   async () => {
      // The low-float look after a payout reads settings; here it finds none and stays quiet.
      const svc = {
         rpc: () => Promise.resolve({ data: { ok: true }, error: null }),
         from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }) }) })
         // deno-lint-ignore no-explicit-any
      } as any;
      const w = world();
      const got = await payFromFloat(svc, ORDER, 'auto', undefined, w.deps);
      assertEquals(got.status, 'sent');
      assertEquals(w.sent, [{ from: FLOAT, to: HER, amount: 33_100_000n }]);
      assertEquals(w.posts, [`sent:33.1:${HER}`]);
      // Asked again (the 5-minute job, a second tap): it is sent already, nothing more goes out.
      assertEquals((await payFromFloat(svc, ORDER, 'retry', undefined, w.deps)).status, 'sent');
      assertEquals((await payFromFloat(svc, ORDER, 'admin', undefined, w.deps)).status, 'sent');
      assertEquals(w.sent.length, 1);
   }
);

Deno.test('too little approved: nothing is signed, and the team is told why once', async () => {
   const { svc } = svcWith({ ok: true });
   const w = world({ allowance: 5_000_000n });
   const got = await payFromFloat(svc, ORDER, 'auto', undefined, w.deps);
   assertEquals([got.status, got.error], ['pending', 'allowance_low']);
   assertEquals(w.sent.length, 0);
   assertEquals(w.posts, ['waiting:allowance_low']);
});

Deno.test('the 5-minute job never begins a payout for an order that has none', async () => {
   const { svc, calls } = svcWith({ error: 'off' });
   const w = world();
   await payFromFloat(svc, ORDER, 'retry', undefined, w.deps);
   assertEquals(calls.includes('pay_abroad_payout_begin'), false);
});

Deno.test('the posts say what happened in plain words, and each starts with its rule line', () => {
   const sent = sentPost('Maria Santos', 33.1, `0x${'1'.repeat(64)}`, true);
   assertEquals(sent.split('\n')[0], '💸 Paid from the float · Maria Santos');
   assertEquals(sent.includes('$33.10 USDC') && sent.includes('closes by itself') && sent.includes('basescan.org/tx/0x1'), true);
   assertEquals(sentPost('Maria Santos', 33.1, '0xabc', false).includes('still has to tap Repay'), true);
   const waiting = waitingPost('Maria Santos', 33.1, 'balance_low');
   assertEquals(waiting.split('\n')[0], '⚠️ Float payout waiting · Maria Santos');
   assertEquals(waiting.includes('the float wallet has too little USDC') && waiting.includes('every 5 minutes'), true);
   const person = waitingPost('Maria Santos', 33.1, 'needs a person: the receipt cannot be read');
   assertEquals(person.split('\n')[0], '🧑‍🔧 Float payout needs a person · Maria Santos');
   assertEquals(person.includes('Nothing more is sent for this order'), true);
   assertEquals(lowPost(12, 40).split('\n')[0], '🪙 The float is low');
   assertEquals(waitingReason('daily_cap'), 'the cap for 24 hours was reached');
   // A reason we have no words for is shown as it is, never swallowed.
   assertEquals(waitingReason('rpc: timeout'), 'rpc: timeout');
});
