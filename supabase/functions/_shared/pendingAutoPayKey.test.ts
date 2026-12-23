import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { findPendingAutoPayKey, type OpenfortKeyRow, pickPendingKey } from './pendingAutoPayKey.ts';
import { VAULT_ADDRESS } from './vaultWatch.ts';

const KEY = '0x' + '11'.repeat(20);
const WALLET = '0x' + '22'.repeat(20);
const OWNER = '0x' + '33'.repeat(20);
const HASH = '0x' + 'ab'.repeat(32);
const want = { accountId: 'acc_1', key: KEY, vault: VAULT_ADDRESS };
const row = (over: Partial<OpenfortKeyRow> = {}): OpenfortKeyRow => ({
   id: 'ses_1',
   isActive: false,
   address: KEY.toUpperCase().replace('0X', '0x'),
   account: { id: 'acc_1' },
   whitelist: [VAULT_ADDRESS.toLowerCase()],
   nextAction: { payload: { signableHash: HASH, userOp: { sender: WALLET } } },
   ...over
});

Deno.test('finds our unsigned vault-only key', () => {
   assertEquals(pickPendingKey([row()], want)?.id, 'ses_1');
});

Deno.test('never offers any other key to sign', () => {
   const others: OpenfortKeyRow[] = [
      row({ isActive: true }),
      row({ address: '0x' + '44'.repeat(20) }),
      row({ account: { id: 'acc_other' } }),
      row({ whitelist: [] }),
      row({ whitelist: ['0x' + '55'.repeat(20)] }),
      row({ whitelist: [VAULT_ADDRESS, '0x' + '55'.repeat(20)] }),
      row({ nextAction: undefined }),
      row({ nextAction: { payload: { signableHash: '0x12', userOp: {} } } })
   ];
   for (const o of others) assertEquals(pickPendingKey([o], want), null);
});

const fakeSvc = (user: Record<string, unknown> | null) => ({
   from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: table === 'users' ? user : { value: KEY } }) }) })
   }),
   rpc: () => Promise.resolve({ data: JSON.stringify({ secretKey: 'sk_fake' }) })
});
const fakeFetch = (seen: string[]) =>
   ((url: string) => {
      seen.push(url);
      const data = url.includes('/v1/accounts')
         ? [{ id: 'acc_1', address: WALLET, ownerAddress: OWNER, player: { id: 'pla_1' } }]
         : [row({ id: 'ses_done', isActive: true }), row()];
      return Promise.resolve(new Response(JSON.stringify({ data })));
   }) as unknown as typeof fetch;

Deno.test("looks only at the caller's own Instant Wallet", async () => {
   const seen: string[] = [];
   const r = await findPendingAutoPayKey(fakeSvc({ wallet_address: WALLET, wallet_provider: 'openfort' }), 'u1', fakeFetch(seen));
   assertEquals(r.pending, { id: 'ses_1', owner: OWNER, signableHash: HASH, userOp: { sender: WALLET } });
   assertEquals(seen.length, 2);
   assertEquals(seen[0].includes(WALLET), true);
   assertEquals(seen[1].includes('player=pla_1'), true);
});

Deno.test('another kind of wallet: asks Openfort nothing', async () => {
   const seen: string[] = [];
   const r = await findPendingAutoPayKey(fakeSvc({ wallet_address: WALLET, wallet_provider: 'base' }), 'u1', fakeFetch(seen));
   assertEquals(r, { pending: null, reason: 'no_instant_wallet' });
   assertEquals(seen.length, 0);
});
