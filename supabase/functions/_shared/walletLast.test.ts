import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeBotDb } from './testBotDb.ts';
import { loadWalletLast, readWalletLast } from './walletLast.ts';

Deno.test('only "on" is on, as in get_wallet_last()', () => {
   assertEquals(['on', ' ON ', 'off', '', null, undefined, 'true', '"on"'].map(readWalletLast), [true, true, false, false, false, false, false, false]);
});

Deno.test('one read; off on an error, on no row, and when the read throws', async () => {
   const on = fakeBotDb({ settings: { wallet_last: 'on' } });
   assertEquals(await loadWalletLast(on.svc), true);
   assertEquals(on.reads, ['telegram_bot_settings:wallet_last']);
   assertEquals(await loadWalletLast(fakeBotDb({}).svc), false);
   assertEquals(await loadWalletLast(fakeBotDb({ settings: { wallet_last: 'on' }, settingsDown: true }).svc), false);
   assertEquals(await loadWalletLast({ from: () => { throw new Error('down'); } }), false);
});
