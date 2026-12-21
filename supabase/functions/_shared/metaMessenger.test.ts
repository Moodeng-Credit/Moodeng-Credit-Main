import { assertEquals } from 'jsr:@std/assert@1';

import { cleanTemplateParam, utilityTemplateBody } from './metaMessenger.ts';

Deno.test('template params: no $, #, % or emoji (Meta rejects them)', () => {
   assertEquals(cleanTemplateParam('$20'), '20 USDC');
   assertEquals(cleanTemplateParam('$22.5 (part 1 of 2)'), '22.5 USDC (part 1 of 2)');
   assertEquals(cleanTemplateParam('Jo 🌸 Ann'), 'Jo Ann');
   assertEquals(cleanTemplateParam('Tue 24 Nov'), 'Tue 24 Nov');
});

Deno.test('utility body: UTILITY type, named template, cleaned body params', () => {
   const b = utilityTemplateBody('123456', { name: 'moodeng_repay_reminder', language: 'en', params: ['Ana', '$20', 'Mon 1 Dec'] });
   assertEquals(b.messaging_type, 'UTILITY');
   assertEquals(b.recipient.id, '123456');
   assertEquals(b.message.template.name, 'moodeng_repay_reminder');
   assertEquals(b.message.template.components[0].parameters.map((p) => p.text), ['Ana', '20 USDC', 'Mon 1 Dec']);
});

Deno.test('textMessageBody: RESPONSE text, capped at 2000 chars', async () => {
   const { textMessageBody } = await import('./metaMessenger.ts');
   const b = textMessageBody('123456', 'x'.repeat(2500));
   assertEquals(b.messaging_type, 'RESPONSE');
   assertEquals(b.recipient.id, '123456');
   assertEquals(b.message.text.length, 2000);
});

Deno.test('summarizeMetaWebhook: lane, kind, ref prefix, echo app; never message text', async () => {
   const { summarizeMetaWebhook } = await import('./metaMessenger.ts');
   const lines = summarizeMetaWebhook({
      object: 'page',
      entry: [
         {
            id: '1148756028310286',
            time: 1,
            standby: [
               { sender: { id: '36467993596124868' }, message: { mid: 'm1', text: 'secret words' } },
               { sender: { id: '1148756028310286' }, message: { mid: 'm2', text: 'hi', is_echo: true, app_id: 995342600637408 } }
            ]
         },
         { id: '1', time: 2, messaging: [{ sender: { id: '2843972347' }, referral: { ref: '3598d58c-7ade__mdng_code=ABC123' } }] },
         { id: '1', time: 3, changes: [{}] }
      ]
   });
   assertEquals(lines, [
      'standby message from=3646…',
      'standby message from=1148… echo app=995342600637408',
      'messaging referral from=2843… ref=3598d58c-7ade',
      'other fields=changes'
   ]);
   assertEquals(lines.join(' ').includes('secret'), false);
   assertEquals(lines.join(' ').includes('ABC123'), false);
});

Deno.test("a person's name from Meta's profile answer: name, else first + last, else nothing", async () => {
   const { pageProfileName } = await import('./metaMessenger.ts');
   assertEquals(pageProfileName({ name: ' Ana Reyes ', first_name: 'Ana' }), 'Ana Reyes');
   assertEquals(pageProfileName({ first_name: 'Ana', last_name: 'Reyes' }), 'Ana Reyes');
   assertEquals(pageProfileName({ first_name: 'Ana' }), 'Ana');
   assertEquals([pageProfileName({}), pageProfileName(null), pageProfileName({ name: 42 })], [null, null, null]);
});
