import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { decidePay, freshDeposit, nudgeText, ownMoney, paidText, screenSaysFunded, toMicros, waitText, whatsAppLine } from './autoRepay.ts';

const VAULT = '0x1a59968e6b5e1c458b2df429d2c111ed21e01443';
const FUNDED = '2026-11-25T09:05:52Z';

Deno.test('freshDeposit: skips the loan money, ours, old and handled; picks the newest', () => {
   const inbound = [
      { hash: '0xa', from: VAULT, amount: 15, at: '2026-11-25T09:06:00Z' }, // the loan itself
      { hash: '0xb', from: '0xexchange', amount: 5, at: '2026-11-20T00:00:00Z' }, // before funding
      { hash: '0xc', from: '0xexchange', amount: 17, at: '2026-12-01T11:05:00Z' },
      { hash: '0xd', from: '0xexchange', amount: 3, at: '2026-11-30T00:00:00Z' }
   ];
   assertEquals(freshDeposit(inbound, { fundedAt: FUNDED, ours: [VAULT], handled: new Set() })?.hash, '0xc');
   assertEquals(freshDeposit(inbound, { fundedAt: FUNDED, ours: [VAULT], handled: new Set(['0xc']) })?.hash, '0xd');
   assertEquals(freshDeposit(inbound.slice(0, 2), { fundedAt: FUNDED, ours: [VAULT], handled: new Set() }), null);
   // Address case doesn't matter.
   assertEquals(
      freshDeposit([{ ...inbound[0], from: VAULT.toUpperCase().replace('0X', '0x') }], {
         fundedAt: FUNDED,
         ours: [VAULT],
         handled: new Set()
      }),
      null
   );
});

Deno.test('ownMoney: only what they sent in, minus repaid; never the loan money', () => {
   const inbound = [
      { hash: '0xa', from: VAULT, amount: 115, at: '2026-11-25T09:06:00Z' }, // the loan itself
      { hash: '0xb', from: '0xexchange', amount: 0.01, at: '2026-11-30T00:00:00Z' },
      { hash: '0xc', from: '0xexchange', amount: 5, at: '2026-11-20T00:00:00Z' } // before funding
   ];
   assertEquals(ownMoney(inbound, { fundedAt: FUNDED, ours: [VAULT], repaid: 0 }), toMicros(0.01));
   // A cent arriving next to $115 of un-cashed loan money pays nothing.
   const own = ownMoney(inbound, { fundedAt: FUNDED, ours: [VAULT], repaid: 0 });
   assertEquals(decidePay({ balance: own, owed: toMicros(115), partLeft: toMicros(57.5), early: false }), { kind: 'short' });
   // Sent 60, part 1 (57.5) already repaid → 2.5 of their own left.
   const two = [{ hash: '0xd', from: '0xexchange', amount: 60, at: '2026-12-01T00:00:00Z' }];
   assertEquals(ownMoney(two, { fundedAt: FUNDED, ours: [VAULT], repaid: 57.5 }), toMicros(2.5));
   assertEquals(ownMoney(two, { fundedAt: FUNDED, ours: [VAULT], repaid: 80 }), 0n);
});

Deno.test('decidePay', () => {
   const m = toMicros;
   // A typical case: $17 in, owes $16.50, her window is open → pay it all (never the whole balance).
   assertEquals(decidePay({ balance: m(16.97), owed: m(16.5), partLeft: null, early: false }), {
      kind: 'pay',
      micros: m(16.5),
      full: true
   });
   // Too early for the limit → wait.
   assertEquals(decidePay({ balance: m(20), owed: m(16.5), partLeft: null, early: true }), { kind: 'wait', micros: m(16.5) });
   // Not enough.
   assertEquals(decidePay({ balance: m(10), owed: m(16.5), partLeft: null, early: false }), { kind: 'short' });
   // Two payments: covers the part only → pay the part, even early.
   assertEquals(decidePay({ balance: m(60), owed: m(115), partLeft: m(57.5), early: true }), { kind: 'pay', micros: m(57.5), full: false });
   // Covers it all but early → pay the current part now, the rest waits for a later deposit/run.
   assertEquals(decidePay({ balance: m(120), owed: m(115), partLeft: m(57.5), early: true }), {
      kind: 'pay',
      micros: m(57.5),
      full: false
   });
   assertEquals(decidePay({ balance: m(120), owed: m(115), partLeft: m(57.5), early: false }), { kind: 'pay', micros: m(115), full: true });
   assertEquals(decidePay({ balance: m(5), owed: 0n, partLeft: null, early: false }), { kind: 'settled' });
});

Deno.test('words', () => {
   assertStringIncludes(paidText('Ana', 16.5, 0, 'en'), 'fully paid');
   assertStringIncludes(paidText('Ana', 8, 8.5, 'en'), 'Left to pay: $8.50');
   // Extra money left in the wallet: tell them it's theirs.
   assertStringIncludes(paidText('Ana', 16.5, 0, 'en', 0.47), 'You still have $0.47 left in your Moodeng wallet');
   assertEquals(paidText('Ana', 16.5, 0, 'en', 0.05).includes('still have'), false);
   assertStringIncludes(nudgeText('Ana', 17, 'en'), 'tap Repay to pay your loan');
   assertStringIncludes(nudgeText('Ana', 17, 'en', '2026-12-10T00:00:00Z', 'Asia/Manila'), 'from Thu, Dec 10');
   assertStringIncludes(waitText('Ana', 17, '2026-12-10T00:00:00Z', 'Asia/Manila', 'en'), 'Dec 10');
   assertEquals(whatsAppLine(paidText('Ana', 16.5, 0, 'en')).startsWith('Your money arrived'), true);
   assertEquals(whatsAppLine(nudgeText('Ana', 17, 'en')).includes('\n'), false);
});

Deno.test('screenSaysFunded: the whole wallet (what the Repay screen shows)', () => {
   // Cash-out leftover 0.49 + their 16.02: the screen says funded, their own money is short.
   assertEquals(screenSaysFunded(toMicros(16.51), toMicros(16.5)), true);
   assertEquals(decidePay({ balance: toMicros(16.02), owed: toMicros(16.5), partLeft: null, early: false }), { kind: 'short' });
   assertEquals(screenSaysFunded(toMicros(16.5), toMicros(16.5)), true);
   assertEquals(screenSaysFunded(toMicros(16.498413), toMicros(16.5)), false);
   assertEquals(screenSaysFunded(toMicros(5), 0n), false);
});
