import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { whatsappTakenAlert, whatsappTakenBy, WHATSAPP_TAKEN_TEXT } from './whatsappOneAccount.ts';

const owner = { user_id: 'owner-1234-5678', username: 'firstacct', display_name: 'First', status: 'approved' };

Deno.test('alert names both accounts and the number', () => {
   const text = whatsappTakenAlert({ username: 'secondacct' }, 'user-abcd-efgh', owner, '639000000000');
   assert(text.includes('@secondacct'));
   assert(text.includes('+639000000000'));
   assert(text.includes('@firstacct (approved)'));
   assert(text.includes('/admin/user/user-abcd-efgh'));
});

Deno.test('alert falls back to display name, then id', () => {
   const text = whatsappTakenAlert(null, 'user-abcd-efgh', { ...owner, username: null, status: null }, '639000000000');
   assert(text.startsWith('🚫 user-abc'));
   assert(text.includes('already on First.'));
});

Deno.test('no phone → never taken, no lookup', async () => {
   let called = false;
   const svc = { rpc: () => ((called = true), Promise.resolve({ data: owner, error: null })) };
   assertEquals(await whatsappTakenBy(svc, 'u', null), null);
   assertEquals(called, false);
});

Deno.test('lookup error never blocks', async () => {
   const svc = { rpc: () => Promise.resolve({ data: null, error: { message: 'boom' } }) };
   assertEquals(await whatsappTakenBy(svc, 'u', '639000000000'), null);
});

Deno.test('returns the owner from the RPC', async () => {
   const svc = { rpc: (_n: string, args: Record<string, string>) => Promise.resolve({ data: args.p_phone ? owner : null, error: null }) };
   assertEquals(await whatsappTakenBy(svc, 'u', '639000000000'), owner);
});

Deno.test('both languages say it', () => {
   assert(WHATSAPP_TAKEN_TEXT.en.includes('another Moodeng account'));
   assert(WHATSAPP_TAKEN_TEXT.id.includes('akun Moodeng lain'));
});
