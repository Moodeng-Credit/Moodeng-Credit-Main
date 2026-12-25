import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { callInboxFor, isCallInbox, isPlaceholderEmail } from './placeholderEmail.ts';

Deno.test('placeholder sign-up addresses, including phone/guest and TikTok', () => {
   for (const e of ['phone_27843de7@moodeng.app', 'guest_abc123@moodeng.app', 'telegram_1@moodeng.credit', 'line_x@moodeng.app', 'tiktok_9@moodeng.app']) {
      assert(isPlaceholderEmail(e), e);
   }
   for (const e of ['maria@gmail.com', 'support@moodeng.app', 'support+guesttest1@moodeng.app', null]) assert(!isPlaceholderEmail(e), String(e));
});

Deno.test('call inbox: a real +tag on support@, recognised by email-inbound', () => {
   const inbox = callInboxFor('27843de7-4161-4c46-8fcf-60c8372c728d');
   assertEquals(inbox, 'support+call-27843de74161@moodeng.app');
   assert(isCallInbox(inbox));
   assert(isCallInbox('SUPPORT+call-27843de74161@moodeng.app'));
   assert(!isCallInbox('support@moodeng.app'));
   assert(!isPlaceholderEmail(inbox));
});
