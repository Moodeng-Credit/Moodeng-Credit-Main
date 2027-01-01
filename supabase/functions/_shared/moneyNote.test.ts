// deno test --no-check -A supabase/functions/_shared/moneyNote.test.ts   Made-up people only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { RERUN_HINT } from './creditProgression.ts';
import { limitNote, moneyNoteText, sendMoneyNote } from './moneyNote.ts';

const TX = `0x${'a'.repeat(64)}`;

Deno.test('a held payment: who, how much, what happened, what to do, two links', () => {
   assertEquals(
      moneyNoteText({ kind: 'payment', loan: 'T-12', userId: 'u1', amount: 23, what: 'repayment HELD, not recorded: x.', todo: 'Check on Basescan.', tx: TX }, '@maria'),
      `🛑 Payment to check · $23.00 · @maria · T-12\nRepayment HELD, not recorded: x.\n👉 Check on Basescan.\nhttps://moodeng.app/admin?user=u1\nhttps://basescan.org/tx/${TX}`
   );
   // Nobody known, no amount, and a payment id that is not one: left out, never "undefined".
   assertEquals(moneyNoteText({ kind: 'payment', loan: 'T-12', amount: null, what: 'x', todo: 'y', tx: 'abc' }, null), '🛑 Payment to check · T-12\nX\n👉 y');
});

Deno.test('a limit that did not grow: the sentence of the growth step, taken apart', () => {
   const loan = { id: 'l1', tracking_id: 'T-12', borrower_user_id: 'u1' };
   const text = (said: string) => moneyNoteText(limitNote(said, loan), '@maria').split('\n').slice(0, 3);
   assertEquals(text(`⚠️ T-12: a full-limit loan was repaid but the level-up was HELD (income not read). ${RERUN_HINT}`), [
      '🛑 Limit did not grow · @maria · T-12',
      'A full-limit loan was repaid but the level-up was HELD (income not read).',
      `👉 ${RERUN_HINT}`
   ]);
   assertEquals(text(`⏸️ T-12: Growth is paused for this borrower. It would have grown $20 to $30. Unpause growth on their user page in admin, then: ${RERUN_HINT}`)[2], `👉 Unpause growth on their user page in admin, then: ${RERUN_HINT}`);
   // Words nobody foresaw: said whole, with something to do.
   assertEquals([limitNote('x', loan).waits, limitNote('x', loan).loanId], ['limit', 'l1']);
   assertEquals(text('something else'), ['🛑 Limit did not grow · @maria · T-12', 'Something else', '👉 Open their page in Admin and look at Limit growth.']);
});

Deno.test('it goes to the team group, and a fault never reaches the payment', async () => {
   const real = globalThis.fetch;
   const had = Deno.env.get('TELEGRAM_API_TOKEN');
   Deno.env.set('TELEGRAM_API_TOKEN', 'test');
   const sent: Array<{ chat_id: string; text: string }> = [];
   const svc = (chat: string | null) => ({
      from: (table: string) => ({
         select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: table === 'users' ? { username: 'maria' } : chat ? { value: chat } : null }) }) })
      })
   });
   const note = { kind: 'payment' as const, loan: 'T-1', userId: 'u1', amount: 5, what: 'x', todo: 'y' };
   globalThis.fetch = ((_u: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}')))) as typeof fetch;
   try {
      assertEquals(await sendMoneyNote(svc('-5'), note), true);
      assertEquals([sent[0].chat_id, sent[0].text.split('\n')[0]], ['-5', '🛑 Payment to check · $5.00 · @maria · T-1']);
      assertEquals(await sendMoneyNote(svc(null), note), false);
      globalThis.fetch = (() => Promise.reject(new Error('no net'))) as typeof fetch;
      assertEquals(await sendMoneyNote(svc('-5'), note), false);
   } finally {
      globalThis.fetch = real;
      had === undefined ? Deno.env.delete('TELEGRAM_API_TOKEN') : Deno.env.set('TELEGRAM_API_TOKEN', had);
   }
});
