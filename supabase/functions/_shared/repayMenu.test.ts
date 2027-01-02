import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { afterRepayContent, menuActionFor, menuContent, quickReplyAction } from './metaMenu.ts';
import type { BeforeCard } from './payAbroadAsk.ts';
import { repayReply, runningFrom } from './repayMenu.ts';

const loan = { owed: 20, due: '2027-01-15T00:00:00Z', timeZone: null };
const now = Date.parse('2027-01-14T11:40:00Z');
const hours = { open: true, from: 9, to: 21, time: 'Philippine' };
const pesos: BeforeCard = { state: 'offer', fiat: 'PHP', money: 'Philippine pesos (₱)', hours, apps: [{ app: 'Maya', local: 1290 }, { app: 'Gcash', local: 1300 }] };
const none: BeforeCard = { state: 'none' };

Deno.test('due tomorrow, pesos on offer: what they owe, GCash steps with the hours, then USDC, and three buttons', () => {
   const r = repayReply({ loan, choice: pesos, running: null }, 'en', 'Ana', now);
   for (const part of ['Hi Ana! You have $20 to pay back by Jan 15.', 'Philippine pesos (₱) with GCash', 'Pay with the money you have here', 'Ask to pay this way', '9 AM to 9 PM (Philippine time)', 'GCrypto or PDAX', 'never send them in a chat']) assertStringIncludes(r.text, part);
   assertEquals(r.buttons.map((b) => [b.title, b.url.split('?')[0]]), [
      ['Repay now', 'https://moodeng.app/repay'],
      ['GCrypto guide', 'https://moodeng.app/gcrypto/20'],
      ['PDAX guide', 'https://moodeng.app/pdax/20']
   ]);
});

Deno.test('at night the card is shut: it says when it opens, and never that it is open', () => {
   const r = repayReply({ loan, choice: { ...pesos, hours: { ...hours, open: false } } as BeforeCard, running: null }, 'en', null, now);
   assertStringIncludes(r.text, 'Closed for the night. Open again at 9 AM');
   assertEquals(r.text.includes('Open every day'), false);
});

Deno.test('the new way is not named when their Repay page does not offer it now', () => {
   const r = repayReply({ loan, choice: none, running: null }, 'en', null, now);
   assertEquals([r.text.includes('money you have here'), r.text.includes('1️⃣'), r.text.startsWith('💸 You have $20')], [false, false, true]);
   assertEquals(r.buttons.length, 3);
});

Deno.test('a payment on its way is never asked for again; one being set up says to send nothing yet', () => {
   assertEquals([[], ['picked'], ['open'], ['picked', 'sent'], ['problem'], ['done']].map((all) => runningFrom(all.map((status) => ({ status })), now)), [null, 'setting_up', 'setting_up', 'sent', 'sent', null]);
   const sent = repayReply({ loan, choice: pesos, running: 'sent' }, 'en', null, now);
   assertStringIncludes(sent.text, 'do not pay again');
   assertEquals([sent.text.includes('$20'), sent.buttons.length], [false, 1]);
   assertStringIncludes(repayReply({ loan, choice: none, running: 'setting_up' }, 'en', null, now).text, 'Do not send anything');
   assertStringIncludes(repayReply({ loan, choice: { state: 'asked', fiat: 'PHP', app: 'Gcash', local: 1 }, running: null }, 'en', null, now).text, 'setting up your payment');
});

Deno.test('out of time: do not send there now, and the card that is not on their page is not named', () => {
   const at = (ms: number) => new Date(now + ms).toISOString();
   assertEquals(
      [
         runningFrom([{ status: 'open', pay_by: at(60_000) }], now),
         runningFrom([{ status: 'open', pay_by: at(-1000) }], now),
         runningFrom([{ status: 'expired', updated_at: at(-3600_000) }], now),
         runningFrom([{ status: 'expired', updated_at: at(-25 * 3600_000) }], now),
         runningFrom([{ status: 'expired', updated_at: at(-3600_000) }, { status: 'picked' }], now)
      ],
      ['setting_up', 'time_up', 'time_up', null, 'setting_up']
   );
   const r = repayReply({ loan, choice: pesos, running: 'time_up' }, 'en', null, now);
   assertStringIncludes(r.text, 'Do not send money there now');
   assertEquals([r.text.includes('money you have here'), r.text.includes('GCrypto or PDAX')], [false, true]);
});

Deno.test('"was due" only from the day after', () => {
   const at = (t: string) => repayReply({ loan, choice: none, running: null }, 'en', null, Date.parse(t)).text;
   assertStringIncludes(at('2027-01-15T05:00:00Z'), 'by Jan 15');
   assertStringIncludes(at('2027-01-16T05:00:00Z'), 'It was due Jan 15');
});

Deno.test('Indonesia: only the Repay page, no pesos, GCrypto or PDAX', () => {
   const r = repayReply({ loan, choice: none, running: null, indonesia: true }, 'en', null, now);
   assertEquals([/GCrypto|PDAX/.test(r.text), r.buttons.length], [false, 1]);
});

Deno.test('Messenger limits: text under 2000, buttons at most 3 of 20 characters, in both languages', () => {
   for (const locale of ['en', 'fil'] as const)
      for (const choice of [pesos, none]) {
         const r = repayReply({ loan: { ...loan, owed: 16.5 }, choice, running: null }, locale, 'Ana', now);
         assertEquals([r.text.length < 2000, r.buttons.length <= 3, r.buttons.every((b) => b.title.length <= 20), r.cardTitle.length <= 80], [true, true, true, true]);
      }
});

Deno.test('the repay quick reply is understood, and stands in the menu of somebody who owes', () => {
   for (const locale of ['en', 'fil'] as const) {
      const owes = menuContent(locale, null, true).quickReplies;
      assertEquals(owes.map(quickReplyAction), ['repay', 'borrow', 'language']);
      assertEquals([owes.every((t) => t.length <= 20), menuActionFor({ title: owes[0] })], [true, 'repay']);
      assertEquals(afterRepayContent(locale).quickReplies.map(quickReplyAction), ['borrow', 'language']);
   }
});

Deno.test('cash only: their own money is the one way named, with no GCrypto or PDAX guide', () => {
   for (const locale of ['en', 'fil'] as const) {
      const r = repayReply({ loan, choice: pesos, running: null, cashOnly: true }, locale, 'Ana', now);
      assertEquals(/gcrypto|pdax|usdc/i.test(JSON.stringify(r)), false);
      assertEquals(r.buttons?.length, 1);
   }
   assertStringIncludes(repayReply({ loan, choice: pesos, running: null, cashOnly: true }, 'en', null, now).text, 'Say hi here');
   // Nobody is left with no way: without an offer for them the guides stay.
   assertStringIncludes(JSON.stringify(repayReply({ loan, choice: none, running: null, cashOnly: true }, 'en', null, now)), 'pdax');
});
