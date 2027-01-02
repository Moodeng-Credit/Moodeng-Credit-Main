// Repay from abroad, the order: the moves it may make, what the borrower is shown and when, and the reading of an order
// screenshot. Every name, number and amount here is made up.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   cardFor,
   checkReceipt,
   isLive,
   mayMove,
   type OrderRow,
   payBy,
   problemOf,
   readPayTo,
   readReceipt,
   readShot,
   READY_MINUTES,
   readySeconds,
   receiptFits,
   shotFits,
   STATES
} from './payAbroadOrders.ts';
import {
   callText,
   nudgePost,
   nudgeTurn,
   openText,
   orderButton,
   problemText,
   readyAskText,
   readyButtons,
   readyPost,
   receiptLines,
   receiptPost,
   sellerNudgeText,
   sellerPaidText,
   tellHeaders
} from './payAbroadOrdersRun.ts';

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
   // 10:00 UTC is 18:00 in Macau: daytime there.
   assertEquals(cardFor(picked, NOW), {
      state: 'ready_check',
      id: 'o1',
      fiat: 'MOP',
      local: 281.72,
      apps: ['M Pay'],
      minutes: 15,
      hours: { open: true, from: 9, to: 21, time: 'Macau' }
   });
   // 18:00 UTC is 02:00 in Macau: the card says so, and the ready tap is not offered.
   const night = cardFor(picked, NOW + 8 * 3600_000);
   assertEquals(night.state === 'ready_check' && night.hours?.open, false);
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

Deno.test('the post says when they tapped, until when it counts, and what a wasted Buy costs', () => {
   const o = order({ status: 'picked', ready_at: '2027-01-02T12:04:08Z' });
   const post = readyPost(o, 'Maria Santos', false, null, { tries: 2, dropped: 1 });
   assertEquals(post.includes('Tapped at 19:04. Good until 19:24, Bangkok time.'), true);
   assertEquals(post.includes('their 2nd try today') && post.includes('No hi = do not buy'), true);
   assertEquals(post.includes('dropped in the last 24 hours: 1. Binance allows 3 cancels a day.'), true);
   const first = readyPost(o, 'Maria Santos', false, null, { tries: 1, dropped: 0 });
   assertEquals(first.includes('try today') || first.includes('dropped'), false);
});

Deno.test('a seller whose account is on file: the team is told that Buy is all', () => {
   const plain = readyPost(order({ status: 'picked' }), 'Maria Santos');
   const known = readyPost(order({ status: 'picked' }), 'Maria Santos', true);
   assertEquals(plain.includes("add the order's screenshot"), true);
   assertEquals(known.includes("add the order's screenshot"), false);
   assertEquals(known.includes('That is all: their account is on file'), true);
   assertEquals(known.split('\n')[0], plain.split('\n')[0]);
});

// --- The borrower's receipt, read for the team ---------------------------------------------------------------------------

const receipt = (over: Record<string, unknown> = {}) =>
   readReceipt({ is_receipt: true, amount: 281.72, currency: 'MOP', to_name: 'LEI W K', to_number: '****0001', outcome: 'done', ...over });

Deno.test('a receipt is only what is printed on a receipt', () => {
   assertEquals(readReceipt({ is_receipt: false, amount: 281.72 }), null);
   assertEquals(readReceipt('nonsense'), null);
   assertEquals(readReceipt({ is_receipt: true, amount: null, to_name: '', to_number: '' }), null);
   assertEquals(receipt(), { amount: 281.72, currency: 'MOP', toName: 'LEI W K', toNumber: '****0001', outcome: 'done' });
   assertEquals(receipt({ outcome: 'great', currency: 'patacas' })?.outcome, '');
   assertEquals(receipt({ outcome: 'great', currency: 'patacas' })?.currency, '');
});

Deno.test('the receipt next to the order: the amount to the cent, the account by the part that is printed', () => {
   const o = order();
   assertEquals(checkReceipt(receipt()!, o), { amount: 'same', account: 'same', outcome: 'done' });
   assertEquals(receiptFits(checkReceipt(receipt()!, o)), true);
   // A cent off is another amount; another currency is another amount.
   assertEquals(checkReceipt(receipt({ amount: 281.7 })!, o).amount, 'other');
   assertEquals(checkReceipt(receipt({ currency: 'HKD' })!, o).amount, 'other');
   assertEquals(checkReceipt(receipt({ currency: '' })!, o).amount, 'same');
   assertEquals(checkReceipt(receipt({ amount: null })!, o).amount, 'unread');
   // The hidden part does not count; the printed end must be the end of the order's number.
   assertEquals(checkReceipt(receipt({ to_number: '66** **01' })!, o).account, 'unread');
   assertEquals(checkReceipt(receipt({ to_number: '****0002' })!, o).account, 'other');
   assertEquals(checkReceipt(receipt({ to_number: 'XXXX 0001' })!, o).account, 'same');
   assertEquals(checkReceipt(receipt({ to_number: '6600-0001' })!, o).account, 'same');
   assertEquals(checkReceipt(receipt({ to_number: '+853 6600 0001' })!, o).account, 'same');
   assertEquals(checkReceipt(receipt({ to_number: '6600 0002' })!, o).account, 'other');
   assertEquals(checkReceipt(receipt({ to_number: '' })!, o).account, 'unread');
   // Still waiting or failed never fits, whatever the numbers say.
   assertEquals(receiptFits(checkReceipt(receipt({ outcome: 'waiting' })!, o)), false);
   assertEquals(receiptFits(checkReceipt(receipt({ outcome: 'failed' })!, o)), false);
   assertEquals(receiptFits(checkReceipt(receipt({ outcome: '' })!, o)), true);
   assertEquals(receiptFits(checkReceipt(receipt({ to_number: '' })!, o)), false);
});

Deno.test('the team is told what the receipt shows, each fact once, and never the whole account number', () => {
   const o = order({ status: 'sent' });
   assertEquals(receiptLines(o, receipt()), [
      'The receipt reads: MOP$ 281.72, to the account ending 0001, marked successful.',
      'Same amount and same account as the order.'
   ]);
   assertEquals(receiptLines(o, receipt({ amount: 200, to_number: '****0002', outcome: 'waiting' })), [
      'The receipt reads: MOP$ 200.00, to the account ending 0002.',
      'The order is MOP$ 281.72: the receipt shows another amount.',
      "The order's account ends in 0001: the receipt shows another one.",
      'The receipt says the transfer is still waiting.'
   ]);
   assertEquals(receiptLines(o, null), ['The receipt could not be read by itself.']);

   const fits = receiptPost(o, 'Maria Santos', false, receipt());
   assertEquals(fits.split('\n')[0], '🧾 Paid from abroad · Maria Santos');
   assertEquals(fits.includes('Same amount and same account as the order.'), true);
   assertEquals(fits.split('\n').at(-1)?.startsWith('Tap "Transferred, notify seller" in the Binance order'), true);
   assertEquals(fits.includes('6600 0001') || fits.includes('66000001'), false);
   const off = receiptPost(o, 'Maria Santos', false, receipt({ amount: 200 }));
   assertEquals(off.split('\n').at(-1)?.startsWith('Look at the receipt below.'), true);
   // Not read, or no reading at all (the old post): the team looks, as before.
   assertEquals(receiptPost(o, 'Maria Santos', false, null).includes('could not be read by itself'), true);
   assertEquals(receiptPost(o, 'Maria Santos').includes('The receipt'), false);
   assertEquals(receiptPost(o, 'Maria Santos').split('\n').at(-1)?.startsWith('Look at the receipt below.'), true);
});

Deno.test('the buttons under "ready": numbered in the order they are used, the amount first', () => {
   const o = order({ status: 'picked' });
   const plain = readyButtons(o, false);
   assertEquals(plain[0][0], { text: 'Step 1: Copy the amount: 281.72', copy_text: { text: '281.72' } });
   assertEquals(plain[1][0], {
      text: 'Step 2: Buy from wallet-one in Binance',
      url: 'https://c2c.binance.com/en/adv?code=33333333333333333333'
   });
   assertEquals((plain[2][0] as { text: string }).text, 'Step 3: Copy the question for the seller');
   assertEquals((plain[3][0] as { text: string }).text, 'Step 4: Add the seller’s details on our page');
   assertEquals(plain.length, 4);
   // A seller whose account is on file: two steps, and the page is only a place to look.
   const known = readyButtons(o, true);
   assertEquals(
      known.map((row) => (row[0] as { text: string }).text),
      ['Step 1: Copy the amount: 281.72', 'Step 2: Buy from wallet-one in Binance', 'Open Repay from abroad']
   );
});

Deno.test('our own functions reach the Messenger door with the gateway bearer and the server token', () => {
   assertEquals(tellHeaders('team-token', 'service-key'), {
      'Content-Type': 'application/json',
      Authorization: 'Bearer service-key',
      apikey: 'service-key',
      'X-Admin-Token': 'team-token'
   });
});

Deno.test('the button to the order in Binance is there once Binance showed which order it is', () => {
   assertEquals(orderButton(order()), []);
   assertEquals(orderButton(order({ binance_order_no: '20700000000000000001' })), [
      [{ text: 'Open the order in Binance', url: 'https://c2c.binance.com/en/fiatOrderDetail?orderNo=20700000000000000001' }]
   ]);
});

Deno.test('asked to come: the borrower never gets a name or a number in the chat', () => {
   const msg = callText('Maria Santos', 15);
   assertEquals(msg.startsWith('Hi Maria!'), true);
   assertEquals(msg.includes('right now') && msg.includes('in the next 15 minutes') && msg.includes('"I\'m ready now"'), true);
   assertEquals(msg.includes('show only in the app'), true);
});

Deno.test('a cancelled seller: the post names who is next', () => {
   const post = readyPost(order({ status: 'picked', seller: 'wallet-two' }), 'Maria Santos', false, 'wallet-one');
   assertEquals(post.split('\n')[0], '✋ Ready to pay from abroad · Maria Santos');
   assertEquals(
      post.includes('The order with wallet-one was cancelled on Binance before anybody paid. The next seller is picked: wallet-two.'),
      true
   );
});

Deno.test('a seller who does not release: two calls, and words that fit Telegram and are honest', () => {
   const t = Date.parse('2027-01-02T12:32:30Z');
   assertEquals(
      [1, 5, 11, 12, 40].map((m) => nudgeTurn(t, t + m * 60_000)),
      [0, 1, 1, 2, 2]
   );
   const big = { fiat: 'PHP', local_amount: 12345.67 };
   for (const text of [sellerPaidText(big), sellerNudgeText(big, 1), sellerNudgeText(big, 2)]) {
      assertEquals(text.length <= 256, true, text);
      assertEquals(text.includes('PHP 12,345.67'), true, text);
   }
   assertEquals(sellerPaidText(big).includes('A friend paid it for me'), true);
   const o = order({ status: 'told_seller' });
   assertEquals(nudgePost(o, 'Maria Santos', 1, t).split('\n')[0], '🐢 Seller has not released yet · Maria Santos');
   assertEquals(nudgePost(o, 'Maria Santos', 2, t).includes('Do not cancel'), true);
});
