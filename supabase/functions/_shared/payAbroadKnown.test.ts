// Repay from abroad, sellers on file: when a card may open by itself. Sellers, names and numbers are made up.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { choose, type Offer } from './payAbroad.ts';
import { sellerForAsk } from './payAbroadAsk.ts';
import { watchFast } from './payAbroadBinanceRun.ts';
import {
   appOf,
   binanceFresh,
   endOf,
   FILE_DAYS,
   fileFresh,
   fileMinutes,
   movingNow,
   openedPost,
   pickSeller,
   sameAccount,
   type SellerFile,
   SKIP_DAYS,
   skipFresh
} from './payAbroadKnown.ts';
import { readySeconds } from './payAbroadOrders.ts';

const NOW = Date.parse('2027-01-10T04:00:00Z');
const DAY = 24 * 3600_000;
const file = (over: Partial<SellerFile> = {}): SellerFile => ({
   seller: 'wallet-two',
   fiat: 'MOP',
   app: 'M Pay',
   pay_to_name: 'Test Seller',
   pay_to_number: '6612 3456',
   pay_to_note: null,
   proven_at: new Date(NOW - 3 * DAY).toISOString(),
   ...over
});
const offer = (advNo: string, name: string, price: number, apps: string[], terms = ''): Offer => ({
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

Deno.test('which app an order is about: the one asked for, or the only one the seller takes', () => {
   assertEquals(appOf({ app: 'M Pay', pay_apps: ['M Pay', 'Bank Transfer'] }), 'M Pay');
   assertEquals(appOf({ app: null, pay_apps: ['M Pay'] }), 'M Pay');
   // Two apps and nobody said which: which account it was is not known.
   assertEquals(appOf({ app: null, pay_apps: ['M Pay', 'Bank Transfer'] }), null);
   // The seller was changed to one who does not take the app they asked for.
   assertEquals(appOf({ app: 'Alipay', pay_apps: ['M Pay'] }), null);
   assertEquals(appOf({ app: null, pay_apps: null }), null);
});

Deno.test('a file counts for 60 days after the seller last released, and never without a name and a number', () => {
   assert(fileFresh(file(), NOW));
   assert(fileFresh(file({ proven_at: new Date(NOW - (FILE_DAYS - 1) * DAY).toISOString() }), NOW));
   assert(!fileFresh(file({ proven_at: new Date(NOW - (FILE_DAYS + 1) * DAY).toISOString() }), NOW));
   assert(!fileFresh(file({ pay_to_number: '' }), NOW));
   assert(!fileFresh(file({ pay_to_name: '' }), NOW));
   assert(!fileFresh(file({ proven_at: 'not a date' }), NOW));
   assert(!fileFresh(file({ proven_at: new Date(NOW + DAY).toISOString() }), NOW));
   assert(!fileFresh(null, NOW));
});

Deno.test('the clock of a card that opens by itself: the seller limit, less what passed on Binance, less the spare', () => {
   // Bought 1 minute ago, the seller gives 15: 15 - 1 - 2 spare = 12.
   assertEquals(fileMinutes(NOW - 60_000, 15, NOW), 12);
   assertEquals(fileMinutes(NOW - 30_000, 15, NOW), 12);
   assertEquals(fileMinutes(NOW, null, NOW), 13);
   // Nine minutes gone: 4 left is the least that opens by itself.
   assertEquals(fileMinutes(NOW - 9 * 60_000, 15, NOW), 4);
   // Ten gone: too little, a person looks.
   assertEquals(fileMinutes(NOW - 10 * 60_000, 15, NOW), 0);
   assertEquals(fileMinutes(Number.NaN, 15, NOW), 0);
   assertEquals(fileMinutes(0, 15, NOW), 0);
});

Deno.test('only an order nobody paid into yet opens a card', () => {
   assert(binanceFresh('TRADING'));
   assert(binanceFresh('PENDING'));
   for (const s of ['BUYER_PAYED', 'DISTRIBUTING', 'COMPLETED', 'IN_APPEAL', 'CANCELLED', 'CANCELLED_BY_SYSTEM', 'completed'])
      assert(!binanceFresh(s), s);
});

Deno.test('a seller on file is taken while they cost at most half a percent more', () => {
   const list = choose(
      [
         offer('11111111111111111111', 'cheapest', 8.46, ['M Pay']),
         offer('22222222222222222222', 'near', 8.5, ['M Pay']),
         offer('33333333333333333333', 'far', 8.6, ['M Pay']),
         offer('44444444444444444444', 'other-app', 8.4, ['Bank Transfer'])
      ],
      33.3,
      8.078
   );
   assertEquals(pickSeller(list, 'M Pay', new Set())?.seller, 'cheapest');
   // 8.50 is 0.47% over 8.46: the team's one tap is worth it.
   assertEquals(pickSeller(list, 'M Pay', new Set(['near']))?.seller, 'near');
   // 8.60 is 1.7% over: the borrower's money comes first.
   assertEquals(pickSeller(list, 'M Pay', new Set(['far']))?.seller, 'cheapest');
   assertEquals(pickSeller(list, 'M Pay', new Set(['near', 'far', 'cheapest']))?.seller, 'cheapest');
   // On file for another app of theirs says nothing about this one: the caller gives the sellers for THIS app.
   assertEquals(pickSeller(list, 'Alipay', new Set(['near'])), null);
});

Deno.test('nobody in a hurry: a seller who gives 30 minutes wins over one who gives 15, at next to the same price', () => {
   const quick = { ...offer('11111111111111111111', 'quick', 8.46, ['M Pay']), payMinutes: 15 };
   const roomy = { ...offer('22222222222222222222', 'roomy', 8.5, ['M Pay']), payMinutes: 30 };
   const dear = { ...offer('33333333333333333333', 'dear-roomy', 8.6, ['M Pay']), payMinutes: 60 };
   const list = choose([quick, roomy, dear], 33.3, 8.078);
   assertEquals(pickSeller(list, 'M Pay', new Set())?.seller, 'roomy');
   // More time never costs the borrower more than half a percent.
   assertEquals(pickSeller(choose([quick, dear], 33.3, 8.078), 'M Pay', new Set())?.seller, 'quick');
   // An account on file beats more time: with it the team has nothing to do inside the clock.
   assertEquals(pickSeller(list, 'M Pay', new Set(['quick']))?.seller, 'quick');
   // The cheapest already gives the time: nothing to trade.
   const calm = { ...quick, payMinutes: 45 };
   assertEquals(pickSeller(choose([calm, roomy], 33.3, 8.078), 'M Pay', new Set())?.seller, 'quick');
});

Deno.test('a seller on file never gets past the usual rules: one who refuses a friend stays out', () => {
   const list = choose(
      [
         offer('11111111111111111111', 'refuser', 8.46, ['M Pay'], 'No third-party payments'),
         offer('22222222222222222222', 'fine', 8.47, ['M Pay'])
      ],
      33.3,
      8.078
   );
   assertEquals(sellerForAsk(list, 'M Pay', new Set(['refuser']))?.seller, 'fine');
   assertEquals(sellerForAsk(list, 'M Pay')?.seller, 'fine');
});

Deno.test('the team sees the end of the account, never the whole number', () => {
   assertEquals(endOf('6612 3456'), '3456');
   assertEquals(endOf('0917-555-0142'), '0142');
   assertEquals(endOf('12'), '12');
   const post = openedPost({ seller: 'wallet-two', fiat: 'MOP', local_amount: 281.72 }, 'Maria Santos', file(), 12);
   assert(post.startsWith('🟢 Card opened by itself · Maria Santos\n'));
   assert(post.includes('end in 3456'));
   assert(post.includes('12 minutes'));
   assert(post.includes('M Pay'));
   assert(!post.includes('6612'), 'the whole number is not for a chat');
   assert(!post.includes('Test Seller'), 'the name is not for a chat');
});

Deno.test('the same account, however it is typed', () => {
   assert(sameAccount('6612 3456', '66123456'));
   assert(sameAccount('ab-12 34c', 'AB1234C'));
   assert(!sameAccount('66123456', '66123457'));
   assert(!sameAccount('', ''));
   assert(!sameAccount(null, '66123456'));
});

Deno.test('a seller who cancelled is left out for a week, not for ever', () => {
   assert(skipFresh(new Date(NOW - DAY).toISOString(), NOW));
   assert(skipFresh(new Date(NOW - (SKIP_DAYS - 1) * DAY).toISOString(), NOW));
   assert(!skipFresh(new Date(NOW - (SKIP_DAYS + 1) * DAY).toISOString(), NOW));
   assert(!skipFresh('never', NOW));
});

const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();

Deno.test('money is moving: ready to buy, or a receipt in / the seller told in the last half hour', () => {
   const moving = (o: { status: string; ready_at?: string | null; updated_at?: string }) =>
      movingNow([{ status: o.status as 'picked', ready_at: o.ready_at ?? null, updated_at: o.updated_at ?? at(0) }], NOW, readySeconds);
   assert(moving({ status: 'picked', ready_at: at(5 * 60_000) }));
   // Said ready an hour ago: that ran out.
   assert(!moving({ status: 'picked', ready_at: at(60 * 60_000) }));
   assert(!moving({ status: 'picked' }));
   assert(moving({ status: 'sent', updated_at: at(10 * 60_000) }));
   assert(moving({ status: 'told_seller', updated_at: at(29 * 60_000) }));
   // A receipt nobody acted on for hours is not read every few seconds all night.
   assert(!moving({ status: 'sent', updated_at: at(3 * 3600_000) }));
   assert(!moving({ status: 'open' }));
   assert(!moving({ status: 'arrived' }));
   assert(!movingNow([], NOW, readySeconds));
});

Deno.test('the fast watch looks again only while money is moving, and stops by itself', async () => {
   const now = new Date().toISOString();
   let reads = 0;
   let rows: Array<Record<string, unknown>> = [{ status: 'sent', updated_at: now, created_at: now }];
   const chain: Record<string, unknown> = {};
   for (const m of ['select', 'in', 'order']) chain[m] = () => chain;
   chain.limit = () => Promise.resolve({ data: rows });
   const svc = { from: () => chain };
   const watch = () => {
      reads += 1;
      // The seller released at the second look: nothing is moving any more.
      if (reads === 2) rows = [];
      return Promise.resolve({ asked: true, moved: 0 });
   };
   const sleeps: number[] = [];
   const looks = await watchFast(svc, { watch, sleep: (ms) => (sleeps.push(ms), Promise.resolve()) });
   assertEquals(looks, 2);
   assertEquals(sleeps, [14_000, 14_000]);

   rows = [];
   assertEquals(await watchFast(svc, { watch, sleep: () => Promise.resolve() }), 0);
   assertEquals(reads, 2);
});
