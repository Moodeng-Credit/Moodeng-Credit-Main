import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { PAPERS_RULE, sendMessage } from './proofRequests.ts';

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
