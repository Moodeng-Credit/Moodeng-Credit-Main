import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { messengerTakenAlert, messengerTakenBy, messengerTakenText, takeMessengerNotice } from './messengerOneAccount.ts';

const owner = { user_id: 'owner-1234-5678', username: 'firstacct', display_name: 'First', status: 'approved' };

Deno.test('alert names both accounts and the Facebook', () => {
   const text = messengerTakenAlert({ username: 'secondacct' }, 'user-abcd-efgh', owner, 'Some Name');
   assert(text.includes('@secondacct'));
   assert(text.includes('(Facebook: Some Name)'));
   assert(text.includes('@firstacct (approved)'));
   assert(text.includes('/admin/user/user-abcd-efgh'));
});

Deno.test('reply in Filipino when they chose it, English otherwise', () => {
   assert(messengerTakenText('fil').includes('ibang Moodeng account'));
   assert(messengerTakenText(null).includes('another Moodeng account'));
   assert(messengerTakenText('en').includes('Back to Moodeng'));
});

Deno.test('no psid → never taken, no lookup', async () => {
   let called = false;
   const svc = { rpc: () => ((called = true), Promise.resolve({ data: owner, error: null })) };
   assertEquals(await messengerTakenBy(svc, 'u', null), null);
   assertEquals(called, false);
});

Deno.test('lookup error never blocks', async () => {
   const svc = { rpc: () => Promise.resolve({ data: null, error: { message: 'boom' } }) };
   assertEquals(await messengerTakenBy(svc, 'u', 'psid'), null);
});

Deno.test('returns the owner from the RPC', async () => {
   const svc = { rpc: () => Promise.resolve({ data: owner, error: null }) };
   assertEquals(await messengerTakenBy(svc, 'u', 'psid'), owner);
});

Deno.test('notice limit: false = skip; on error reply still goes, alert waits', async () => {
   assertEquals(await takeMessengerNotice({ rpc: () => Promise.resolve({ data: false, error: null }) }, 'u', 'reply'), false);
   assertEquals(await takeMessengerNotice({ rpc: () => Promise.resolve({ data: true, error: null }) }, 'u', 'alert'), true);
   const broken = { rpc: () => Promise.resolve({ data: null, error: { message: 'x' } }) };
   assertEquals(await takeMessengerNotice(broken, 'u', 'reply'), true);
   assertEquals(await takeMessengerNotice(broken, 'u', 'alert'), false);
});
