import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { addedSince, BETTING_RULE, PAPERS_RULE, sendMessage, sendProofRequest } from './proofRequests.ts';

const items = [
   { id: 'papers_history', kind: 'proof' as const, label: 'One month of GCash or bank history' },
   { id: 'papers_payslips', kind: 'proof' as const, label: 'Payslips for the whole month' }
];

Deno.test('a team ask reads exactly as before, whoever made it', () => {
   const before = {
      title: 'One more step for your loan 📎',
      body: 'Thanks for the call! Please send 2 documents to back up what you told us. It takes about 2 minutes, no sign-in needed.'
   };
   assertEquals(sendMessage(items, null), before);
   assertEquals(sendMessage(items, null, 'Emma'), before);
   assertEquals(sendMessage(items, 'Send the other payslip.', PAPERS_RULE), {
      title: 'We need a bit more from you',
      body: 'Send the other payslip. Tap below to add it — it only takes a minute.'
   });
});

Deno.test('the papers rule: waiting, not rejected, and what to send', () => {
   assertEquals(sendMessage(items, null, PAPERS_RULE), {
      title: 'One more thing for your loan 📎',
      body: 'Your request is waiting, not rejected. Please send: One month of GCash or bank history, Payslips for the whole month. It takes about 2 minutes, no sign-in needed.'
   });
});

Deno.test('a paper added to a link that is already out: only that paper is named, on a team link too', async () => {
   const sentAt = '2026-12-14T02:00:00Z';
   const bill = { id: 'papers_bill', kind: 'proof' as const, label: 'The bill', added_at: '2026-12-15T02:00:00Z' };
   assertEquals(addedSince([...items, bill], sentAt), [bill]);
   assertEquals(addedSince([...items, bill], '2026-12-15T03:00:00Z'), [], 'told about it already');
   assertEquals(addedSince([...items, bill], null), [], 'never sent: the whole link is new');

   const realFetch = globalThis.fetch;
   const bodies: string[] = [];
   globalThis.fetch = ((_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result: {} })));
   }) as typeof fetch;
   const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
   Deno.env.set('TELEGRAM_BOT_TOKEN', 'test');
   try {
      const svc = fakeSvc({
         proof_requests: [
            {
               id: 'p1',
               token: 't',
               user_id: 'u1',
               items: [...items, bill],
               status: 'open',
               review: 'ask_again',
               review_note: 'Old note.',
               created_by: 'Emma',
               sent_at: sentAt
            }
         ],
         users: [{ id: 'u1', chat_id: 5, notif_account_activity: true, messenger_psid: null }]
      });
      await sendProofRequest(svc as never, 'p1');
      const text = bodies.join('\n');
      assert(text.includes('Please send: The bill.'), text);
      assert(!text.includes('Old note') && !text.includes('Thanks for the call') && !text.includes('Payslips'), text);
   } finally {
      globalThis.fetch = realFetch;
      if (token === undefined) Deno.env.delete('TELEGRAM_BOT_TOKEN');
      else Deno.env.set('TELEGRAM_BOT_TOKEN', token);
   }
});

Deno.test('betting we accepted before: the ask says it waits and names what we saw; the promise is its own message', () => {
   const ask = sendMessage([{ id: 'bet_business', kind: 'proof', label: 'Proof that people sent you the money', hint: 'We saw payments to Play Zone in your history.' }], null, BETTING_RULE);
   assert(ask.body.startsWith('Your request is waiting, not rejected. We saw payments to Play Zone in your history. It takes'));
   const sign = sendMessage([{ id: 'bet_promise', kind: 'promise', label: 'Sign your promise' }], null, BETTING_RULE);
   assert(sign.title.includes('we accept your proof') && sign.body.includes('type your full name'));
   assert(!/call/i.test(ask.body + sign.body));
});
