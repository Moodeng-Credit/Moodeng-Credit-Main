import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { guestGivesUpMessenger, messengerTakenAlert, messengerTakenBy, messengerTakenText, recordMessengerTaken, takeMessengerNotice } from './messengerOneAccount.ts';

const owner = { user_id: 'owner-1234-5678', username: 'firstacct', display_name: 'First', status: 'approved' };

Deno.test('alert names both accounts and the Facebook', () => {
   const text = messengerTakenAlert({ username: 'secondacct' }, 'user-abcd-efgh', owner, 'Some Name');
   assert(text.includes('@secondacct'));
   assert(text.includes('(Facebook: Some Name)'));
   assert(text.includes('@firstacct (approved)'));
   assert(text.includes('/admin/user/user-abcd-efgh'));
   // The link the second post used to bring.
   assert(text.endsWith('The first account: https://moodeng.app/admin/user/owner-1234-5678'));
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

Deno.test('reply names how the other account signs in and links that sign-in, not the stuck account', () => {
   const phone = messengerTakenText('en', { method: 'phone', phone_last4: '1234' });
   assert(phone.includes('with your phone number ••••1234'));
   assert(phone.includes('https://moodeng.app/sign-in?with=phone'));
   assert(!phone.includes('/continue'));
   assert(messengerTakenText('fil', { method: 'phone', phone_last4: '1234' }).includes('gamit ang phone number mo ••••1234'));
   const google = messengerTakenText('en', { method: 'google', phone_last4: null });
   assert(google.includes('with Google'));
   assert(google.endsWith('https://moodeng.app/sign-in'));
});

Deno.test('unknown method or a guest account → the general reply', () => {
   assertEquals(messengerTakenText('en', { method: null, phone_last4: null }), messengerTakenText('en'));
   assertEquals(messengerTakenText('en', { method: 'carrier-pigeon', phone_last4: null }), messengerTakenText('en'));
   assert(!messengerTakenText('en', { method: 'phone', phone_last4: '12' }).includes('••••'));
});

Deno.test('refusal is recorded for the pair; an error gives the general reply', async () => {
   const calls: unknown[] = [];
   const svc = { rpc: (name: string, args: unknown) => (calls.push([name, args]), Promise.resolve({ data: { method: 'phone', phone_last4: '1234' }, error: null })) };
   assertEquals(await recordMessengerTaken(svc, 'me', 'owner'), { method: 'phone', phone_last4: '1234' });
   assertEquals(calls, [['messenger_taken_record', { p_user: 'me', p_other: 'owner' }]]);
   assertEquals(await recordMessengerTaken({ rpc: () => Promise.resolve({ data: null, error: { message: 'x' } }) }, 'a', 'b'), null);
});

Deno.test('a guest gives its Messenger up only on a clear yes from the database', async () => {
   const calls: unknown[] = [];
   const say = (data: unknown, error: unknown = null) => ({ rpc: (name: string, args: unknown) => (calls.push([name, args]), Promise.resolve({ data, error })) });
   assertEquals(await guestGivesUpMessenger(say(true), 'me', 'guest'), true);
   assertEquals(calls, [['messenger_guest_yield', { p_user: 'me', p_guest: 'guest' }]]);
   assertEquals(await guestGivesUpMessenger(say(false), 'me', 'guest'), false);
   assertEquals(await guestGivesUpMessenger(say(null), 'me', 'guest'), false);
   assertEquals(await guestGivesUpMessenger(say(null, { message: 'x' }), 'me', 'guest'), false);
});

Deno.test('a guest that can be signed in to is named as the one with their email', () => {
   const text = messengerTakenText('en', { method: 'email', phone_last4: null });
   assert(text.includes('with your email'));
   assert(text.endsWith('https://moodeng.app/sign-in'));
});
