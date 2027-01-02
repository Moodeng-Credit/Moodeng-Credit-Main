// The owner's test with a few cents: a pretend Binance and a pretend table; made-up numbers.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import type { Answer } from './payAbroadRefill.ts';
import { smallDeposit, tryChange } from './payAbroadTryChange.ts';

const TX = `0x${'ab'.repeat(32)}`;
const T0 = Date.parse('2027-01-02T12:00:00Z');
const dep = (over: Record<string, unknown> = {}) => ({ txId: TX, coin: 'USDC', network: 'BASE', amount: '0.5', status: 1, ...over });
const ok = (body: unknown): Answer => ({ status: 200, body });

const world = (o: { deposits?: unknown[]; running?: unknown[]; answers?: Record<string, Answer> } = {}) => {
   const settings: Record<string, string> = {};
   const asked: string[] = [];
   const bodies: Record<string, unknown>[] = [];
   const posts: string[] = [];
   let clock = T0;
   const answers: Record<string, Answer> = {
      'GET deposit/hisrec': ok(o.deposits ?? [dep()]),
      'POST convert/getQuote': ok({ quoteId: 'q1', toAmount: '0.4999', validTimestamp: T0 + 30_000 }),
      'POST convert/acceptQuote': ok({ orderId: 77 }),
      'GET convert/orderStatus': ok({ orderId: 77, orderStatus: 'SUCCESS', toAmount: '0.4999' }),
      'POST asset/getUserAsset': ok([{ asset: 'USDT', free: '0.4999' }]),
      'POST asset/transfer': ok({ tranId: 900 }),
      ...o.answers
   };
   const svc = {
      from: (table: string) => {
         let key = '';
         // deno-lint-ignore no-explicit-any
         const api: any = {
            select: () => api,
            eq: (k: string, v: string) => ((key = k === 'key' ? v : key), api),
            in: () => api,
            limit: () => Promise.resolve({ data: table === 'pay_abroad_cash_outs' ? (o.running ?? []) : [], error: null }),
            maybeSingle: () => Promise.resolve({ data: settings[key] ? { value: settings[key] } : null }),
            upsert: (r: { key: string; value: string }) => ((settings[r.key] = r.value), Promise.resolve({ error: null }))
         };
         return api;
      }
   };
   const run = () =>
      tryChange(svc, 'owner', {
         call: (method, path, params) => {
            const name = `${method} ${path.split('/').slice(-2).join('/')}`;
            asked.push(name);
            if (method === 'POST') bodies.push(params as Record<string, unknown>);
            return Promise.resolve(answers[name] ?? { status: 0 });
         },
         now: () => clock,
         pause: (ms) => ((clock += ms), Promise.resolve()),
         post: (text) => (posts.push(text), Promise.resolve())
      });
   return { run, asked, bodies, posts };
};

Deno.test('a few cents go the whole way: changed, moved to Funding, and told once', async () => {
   const w = world();
   assertEquals(await w.run(), { ok: true, usdc: 0.5, usdt: 0.4999 });
   assertEquals(w.bodies[0], { fromAsset: 'USDC', toAsset: 'USDT', fromAmount: 0.5, walletType: 'SPOT', validTime: '30s' });
   assertEquals(w.bodies.at(-1), { type: 'MAIN_FUNDING', asset: 'USDT', amount: '0.499900' });
   assertEquals([w.posts.length, w.posts[0].split('\n')[0]], [1, '🔒 Cash-out ready to sell · TEST']);
   // The same deposit is never changed a second time.
   const before = w.asked.filter((a) => a.startsWith('POST')).length;
   assertEquals(await w.run(), { ok: false, why: 'tried' });
   assertEquals(w.asked.filter((a) => a.startsWith('POST')).length, before);
});

Deno.test('nothing is changed without a small deposit, or while a borrower\'s money is being changed', async () => {
   for (const deposits of [[], [dep({ amount: '5' })], [dep({ status: 0 })], [dep({ network: 'ETH' })], [dep({ coin: 'USDT' })], [dep({ amount: '0.001' })]]) {
      const w = world({ deposits });
      assertEquals(await w.run(), { ok: false, why: 'no_deposit' });
      assertEquals(w.asked, ['GET deposit/hisrec']);
   }
   const busy = world({ running: [{ id: 'c1' }] });
   assertEquals(await busy.run(), { ok: false, why: 'busy' });
   assertEquals(busy.asked, []);
   assertEquals(smallDeposit([dep({ amount: '20' }), dep({ amount: '0.1' })])?.amount, 0.1);
});

Deno.test('a clear no from Binance is said in words, and no post is made', async () => {
   const w = world({ answers: { 'POST convert/getQuote': { status: 400, body: { code: -2015, msg: 'Invalid API-key' } } } });
   const got = await w.run();
   assertEquals([got.ok, (got as { why: string }).why, w.posts.length], [false, 'stuck', 0]);
   assertEquals((got as { says?: string }).says?.includes('Check its boxes'), true);
});

Deno.test('no answer to "accept" is asked about, never repeated', async () => {
   const w = world({ answers: { 'POST convert/acceptQuote': { status: 0 } } });
   assertEquals(await w.run(), { ok: true, usdc: 0.5, usdt: 0.4999 });
   assertEquals(w.asked.filter((a) => a === 'POST convert/acceptQuote').length, 1);
});
