import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { connectedText, CONTINUE_URL, continueLinkText, notYetReplyText, verificationFollowUpText } from './messengerStatusFollowUp.ts';

Deno.test('a borrower already approved (Didit or World ID) hears their ID is already verified', () => {
   assertEquals(verificationFollowUpText({ is_didit: 'ACTIVE' })?.startsWith('✅'), true);
   assertEquals(verificationFollowUpText({ is_world_id: 'ACTIVE', is_didit: 'INACTIVE' })?.startsWith('✅'), true);
});

Deno.test('a borrower in manual review hears we will message them here', () => {
   assertEquals(verificationFollowUpText({ is_didit: 'INACTIVE', didit_id_status: 'In Review' })?.startsWith('🕐'), true);
});

Deno.test('nothing is added when there is no status to share', () => {
   assertEquals(verificationFollowUpText({}), null);
   assertEquals(verificationFollowUpText({ is_didit: 'INACTIVE', didit_id_status: 'Declined' }), null);
   assertEquals(verificationFollowUpText({ is_didit: 'INACTIVE', didit_id_status: null }), null);
});

Deno.test('borrowers who signed up in Facebook or Messenger get the continue link', () => {
   assertEquals(continueLinkText('Facebook app')?.includes(CONTINUE_URL), true);
   assertEquals(continueLinkText('Messenger app')?.includes(CONTINUE_URL), true);
});

Deno.test('everyone else gets no link', () => {
   assertEquals(continueLinkText('Chrome'), null);
   assertEquals(continueLinkText('Safari'), null);
   assertEquals(continueLinkText(null), null);
});

Deno.test('every "not yet" reply links back to Moodeng', () => {
   for (const reason of ['no_code', 'no_match', 'expired'] as const) {
      assertEquals(notYetReplyText(reason).includes(CONTINUE_URL), true);
   }
});

Deno.test('no code: tells them to paste it, not that it failed', () => {
   const text = notYetReplyText('no_code');
   assertEquals(text.includes('Paste'), true);
   assertEquals(/didn't work|expired/i.test(text), false);
});

Deno.test('connected: the link says how they sign in, and stays plain when unknown', () => {
   assertEquals(connectedText('google').endsWith('https://moodeng.app/continue?via=bot&how=google'), true);
   assertEquals(connectedText('phone').endsWith('?via=bot&how=phone'), true);
   for (const how of [undefined, null, '', 'telegram', 'x&y=1']) assertEquals(connectedText(how).endsWith('https://moodeng.app/continue?via=bot'), true);
});
