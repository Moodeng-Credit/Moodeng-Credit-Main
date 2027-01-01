// Repay from abroad, the order: the moves it may make, what the borrower is shown and when, and the reading of an order
// screenshot. Every name, number and amount here is made up.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   cardFor,
   isLive,
   mayMove,
   type OrderRow,
   payBy,
   problemOf,
   readPayTo,
   readShot,
   READY_MINUTES,
   readySeconds,
   shotFits,
   STATES
} from './payAbroadOrders.ts';
import { openText, problemText, readyAskText, readyPost } from './payAbroadOrdersRun.ts';

const NOW = Date.parse('2027-02-10T10:00:00Z');
const order = (over: Partial<OrderRow> = {}): OrderRow => ({
   id: 'o1',
   user_id: 'u1',
   loan_id: 'l1',
   status: 'open',
   fiat: 'MOP',
   local_amount: '281.72',
   usdt: '33.3',
   owed_usd: '33',
   loan_usd: '30',
   cost: { lenderFeeUsd: 3, sellerUsd: 1.57, sendFeeUsd: 0.2, keptUsd: 0.1, totalUsd: 4.77 },
   seller: 'wallet-one',
   adv_no: '33333333333333333333',
   pay_apps: ['M Pay'],
   pay_minutes: 15,
   seller_said_yes: true,
   pay_to_name: 'Lei Wai Keong',
   pay_to_number: '6600 0001',
   pay_to_note: '',
   pay_by: new Date(NOW + 10 * 60_000).toISOString(),
   receipt_path: null,
   created_at: new Date(NOW - 60_000).toISOString(),
   updated_at: new Date(NOW - 60_000).toISOString(),
   ...over
});

Deno.test('an order only moves forward, or stops', () => {
   assertEquals(mayMove('picked', 'open'), true);
   assertEquals(mayMove('open', 'sent'), true);
   assertEquals(mayMove('sent', 'told_seller'), true);
   assertEquals(mayMove('told_seller', 'arrived'), true);
   assertEquals(mayMove('arrived', 'done'), true);
   // The borrower cannot be shown a seller before the team has bought, and a closed order stays closed.
   assertEquals(mayMove('picked', 'sent'), false);
   assertEquals(mayMove('open', 'arrived'), false);
   for (const to of STATES) assertEquals([mayMove('done', to), mayMove('cancelled', to)], [false, false]);
   // A wrong receipt, or time that ran out: the team can open the card again.
   assertEquals([mayMove('sent', 'open'), mayMove('expired', 'open')], [true, true]);
   // The money can be with the seller when the clock ends: a late receipt is still taken.
   assertEquals(mayMove('expired', 'sent'), true);
   assertEquals(['picked', 'open', 'sent', 'told_seller', 'arrived', 'problem', 'done', 'cancelled', 'expired'].map(isLive), [
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      false
   ]);
});

Deno.test('the seller must have said yes, and a name and a number must be there', () => {
   assertEquals(readPayTo({ name: 'Lei Wai Keong', number: '6600 0001' }, 15), { ok: false, why: 'no_yes' });
   assertEquals(readPayTo({ sellerSaidYes: 'yes', name: 'Lei Wai Keong', number: '6600 0001' }, 15), { ok: false, why: 'no_yes' });
   assertEquals(readPayTo({ sellerSaidYes: true, name: ' ', number: '6600 0001' }, 15), { ok: false, why: 'no_name' });
   assertEquals(readPayTo({ sellerSaidYes: true, name: 'Lei Wai Keong', number: '12-3' }, 15), { ok: false, why: 'no_number' });
   // The borrower's clock ends two minutes before the seller's.
   assertEquals(readPayTo({ sellerSaidYes: true, name: '  Lei   Wai Keong\n', number: '6600 0001', note: 'BNU' }, 15), {
      ok: true,
      payTo: { name: 'Lei Wai Keong', number: '6600 0001', note: 'BNU', minutesLeft: 13 }
   });
   assertEquals(
      (
         readPayTo({ sellerSaidYes: true, name: 'Lei Wai Keong', number: '6600 0001', minutesLeft: 9 }, 15) as {
            payTo: { minutesLeft: number };
         }
      ).payTo.minutesLeft,
      7
   );
   // Never longer than the seller gives, never under a minute.
   assertEquals(
      (
         readPayTo({ sellerSaidYes: true, name: 'Lei Wai Keong', number: '6600 0001', minutesLeft: 90 }, 30) as {
            payTo: { minutesLeft: number };
         }
      ).payTo.minutesLeft,
      28
   );
   assertEquals(
      (
         readPayTo({ sellerSaidYes: true, name: 'Lei Wai Keong', number: '6600 0001', minutesLeft: 1 }, 15) as {
            payTo: { minutesLeft: number };
         }
      ).payTo.minutesLeft,
      1
   );
   assertEquals(payBy(NOW, 13), '2027-02-10T10:13:00.000Z');
});

Deno.test('the card shows the seller only while the order is open, the seller said yes and the clock runs', () => {
   assertEquals(cardFor(null, NOW), { state: 'none' });
   // Picked, and they have not said they are at their phone: the card asks. Nothing is bought before that.
   const picked = order({ status: 'picked', pay_to_name: null, pay_to_number: null, pay_by: null });
   assertEquals(cardFor(picked, NOW), { state: 'ready_check', id: 'o1', fiat: 'MOP', local: 281.72, apps: ['M Pay'], minutes: 15 });
   // They said so: now the team buys, and the card says to keep the page open.
   assertEquals(cardFor({ ...picked, ready_at: new Date(NOW - 60_000).toISOString() }, NOW), {
      state: 'getting_ready',
      id: 'o1',
      fiat: 'MOP',
      local: 281.72,
      apps: ['M Pay']
   });
   // Said it long ago: it no longer counts, the card asks again.
   assertEquals(cardFor({ ...picked, ready_at: new Date(NOW - (READY_MINUTES + 1) * 60_000).toISOString() }, NOW).state, 'ready_check');
   const pay = cardFor(order(), NOW);
   assertEquals(pay.state, 'pay');
   if (pay.state !== 'pay') throw new Error('unreachable');
   assertEquals([pay.local, pay.name, pay.number, pay.secondsLeft], [281.72, 'Lei Wai Keong', '6600 0001', 600]);
   // Every part, and what they add up to: $30 borrowed + $3 + $1.57 + $0.20 + $0.10 that stays theirs.
   assertEquals(pay.cost, { loanUsd: 30, lenderFeeUsd: 3, sellerUsd: 1.57, sendFeeUsd: 0.2, keptUsd: 0.1, paysUsd: 34.87 });
   // Nothing of the team's side is in it.
   assertEquals(JSON.stringify(pay).includes('wallet-one') || JSON.stringify(pay).includes('33333333333333333333'), false);

   assertEquals(cardFor(order({ pay_by: new Date(NOW - 1000).toISOString() }), NOW), { state: 'time_up', id: 'o1' });
   assertEquals(cardFor(order({ seller_said_yes: false }), NOW), { state: 'time_up', id: 'o1' });
   assertEquals(cardFor(order({ pay_to_number: null }), NOW), { state: 'time_up', id: 'o1' });
   assertEquals(cardFor(order({ status: 'expired' }), NOW), { state: 'time_up', id: 'o1' });
   for (const status of ['sent', 'told_seller', 'arrived'] as const) {
      const card = cardFor(order({ status }), NOW);
      assertEquals(card, { state: 'checking', id: 'o1', fiat: 'MOP', local: 281.72, needsTap: false });
      // A loan auto-pay will not close: one tap on Repay is still theirs, and the card has to say so.
      assertEquals(cardFor(order({ status }), NOW, false), { state: 'checking', id: 'o1', fiat: 'MOP', local: 281.72, needsTap: true });
   }
   assertEquals(cardFor(order({ status: 'done' }), NOW), { state: 'done', id: 'o1' });
   assertEquals(cardFor(order({ status: 'cancelled' }), NOW), { state: 'none' });
});

Deno.test('a screenshot of the order is read into what the team checks, and a picture of something else is not', () => {
   assertEquals(
      readShot({
         is_order: true,
         name: ' Lei Wai Keong ',
         number: '6600 0001',
         bank: 'M Pay',
         amount: 281.72,
         currency: 'mop',
         minutes_left: 12.8
      }),
      {
         name: 'Lei Wai Keong',
         number: '6600 0001',
         bank: 'M Pay',
         amount: 281.72,
         currency: 'MOP',
         minutesLeft: 12
      }
   );
   assertEquals(readShot({ is_order: false, name: 'Lei Wai Keong', number: '6600 0001' }), null);
   assertEquals(readShot({ is_order: true, name: '', number: '' }), null);
   assertEquals(readShot('no'), null);
   assertEquals(readShot({ is_order: true, name: 'Lei Wai Keong', number: '', amount: 'a lot', currency: 'patacas', minutes_left: 900 }), {
      name: 'Lei Wai Keong',
      number: '',
      bank: '',
      amount: null,
      currency: '',
      minutesLeft: null
   });
});

Deno.test('a screenshot of another order is told apart by its amount and currency', () => {
   const shot = (amount: number | null, currency: string) => ({
      name: 'Lei Wai Keong',
      number: '6600 0001',
      bank: '',
      amount,
      currency,
      minutesLeft: null
   });
   assertEquals(shotFits(shot(281.72, 'MOP'), order()), 'fits');
   assertEquals(shotFits(shot(281.7, 'MOP'), order()), 'other_amount');
   assertEquals(shotFits(shot(281.72, 'HKD'), order()), 'other_currency');
   assertEquals(shotFits(shot(null, ''), order()), 'not_checked');
});

Deno.test('the ready check counts for twenty minutes from the tap', () => {
   assertEquals(readySeconds({ ready_at: null }, NOW), 0);
   assertEquals(readySeconds({ ready_at: new Date(NOW).toISOString() }, NOW), READY_MINUTES * 60);
   assertEquals(readySeconds({ ready_at: new Date(NOW - 19 * 60_000).toISOString() }, NOW), 60);
   assertEquals(readySeconds({ ready_at: new Date(NOW - 21 * 60_000).toISOString() }, NOW), 0);
   assertEquals(readySeconds({ ready_at: 'not a time' }, NOW), 0);
});

Deno.test('a problem is a state of its own, never a dead end, and the borrower is told which one', () => {
   // Only after "I sent it": before that there is nothing to be wrong.
   assertEquals([mayMove('picked', 'problem'), mayMove('open', 'problem')], [false, false]);
   assertEquals([mayMove('sent', 'problem'), mayMove('told_seller', 'problem')], [true, true]);
   // Out of it: a new receipt, the seller told, the USDT arrived, the card again, or stop.
   assertEquals(
      ['sent', 'told_seller', 'arrived', 'open', 'cancelled'].map((to) => mayMove('problem', to as 'sent')),
      [true, true, true, true, true]
   );
   assertEquals(mayMove('problem', 'done'), false);
   for (const kind of ['seller_waits', 'amount', 'receipt'] as const)
      assertEquals(cardFor(order({ status: 'problem', problem: kind }), NOW), { state: 'problem', id: 'o1', kind });
   // A problem with no kind is said as the least alarming one.
   assertEquals(cardFor(order({ status: 'problem', problem: null }), NOW), { state: 'problem', id: 'o1', kind: 'seller_waits' });
   assertEquals([problemOf('amount'), problemOf('refund'), problemOf(null)], ['amount', null, null]);
   // The seller's details are never in it.
   assertEquals(JSON.stringify(cardFor(order({ status: 'problem', problem: 'amount' }), NOW)).includes('6600'), false);
});

Deno.test('what the borrower is told in Messenger never carries a name or a number to pay, and says so', () => {
   const ask = readyAskText('Maria Santos', 15);
   const open = openText('Maria Santos', 13);
   for (const text of [ask, open]) {
      assertEquals(text.includes('Maria'), true);
      assertEquals(/only in the app/.test(text), true);
      assertEquals(/Lei Wai Keong|6600|wallet-one|Binance|USDT/.test(text), false);
      // No link: a link in Messenger opens its own browser, where they are not signed in.
      assertEquals(/https?:|moodeng\.app/.test(text), false);
   }
   assertEquals(ask.includes("I'm ready now") && ask.includes('15 minutes'), true);
   assertEquals(open.includes('13 minutes'), true);
   // Two of the three problems need them; "the seller waits" needs nothing, so nothing is sent.
   assertEquals(problemText('Maria Santos', 'seller_waits'), null);
   for (const kind of ['amount', 'receipt'] as const) assertEquals(problemText('Maria Santos', kind)?.includes('Do not pay again.'), true);
});

Deno.test('the team is told who is at their phone, what they send and what to buy', () => {
   const post = readyPost(order({ status: 'picked' }), 'Maria Santos');
   assertEquals(post.split('\n')[0], '✋ Ready to pay from abroad · Maria Santos');
   assertEquals(
      post.includes('next 20 minutes') &&
         post.includes('MOP$ 281.72') &&
         post.includes('M Pay') &&
         post.includes('Buy 33.3 USDT from wallet-one'),
      true
   );
});
