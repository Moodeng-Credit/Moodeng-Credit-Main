import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { claimantOf, plainName } from './claimant.ts';

const of = (user: Record<string, unknown>) => claimantOf({ id: 'u1', ...user });

Deno.test('a guest is a guest, whatever their own details say', () => {
   const user = { is_anonymous: true, user_metadata: { provider: 'tiktok', name: 'Ana' }, app_metadata: { provider: 'anonymous' } };
   assertEquals(of(user), { id: 'u1', provider: 'guest', guest: true, name: 'Ana' });
});

Deno.test('the provider comes from what the server saved', () => {
   const provider = (app_metadata: Record<string, unknown>) => of({ app_metadata, user_metadata: { provider: 'other' } }).provider;
   assertEquals(provider({ provider: 'email', tiktok_open_id: 'x' }), 'tiktok');
   assertEquals(provider({ provider: 'email', line_id: 'x' }), 'line');
   assertEquals(provider({ provider: 'email', telegram_id: '1' }), 'telegram');
   assertEquals(provider({ provider: 'google' }), 'google');
   assertEquals(provider({}), 'email');
   assertEquals(of({}), { id: 'u1', provider: 'email', guest: false, name: '' });
});

Deno.test('a name is posted as plain text', () => {
   assertEquals(plainName('Ana Demo-Cruz Jr.'), 'Ana Demo-Cruz Jr.');
   assertEquals(plainName('[a](https://example.com)'), '\\[a\\]\\(https:\u200b//example.com\\)');
   assertEquals(plainName('**x**\n# y'), '\\*\\*x\\*\\* \\# y');
});
