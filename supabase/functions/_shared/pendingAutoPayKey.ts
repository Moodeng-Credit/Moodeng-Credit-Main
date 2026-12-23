// A half-made auto-pay key (2026-12-23). Setting auto-pay up is two calls to Openfort: "make the key" and "here is
// the owner's signature". When the app closes in between, Openfort keeps the unsigned key and answers every later
// try with "A registration is pending for this session key address", so auto-pay never got set up on that wallet.
// The app can't list its keys (that needs our secret key), so it asks here (openfort-shield-session
// `pending_auto_pay_key`), checks what it gets (src/lib/web3/openfort/pendingAutoPayKey.ts) and signs that one.
//
// Only ever the caller's own Instant Wallet, only Moodeng's auto-pay key, only when it may call the vault and
// nothing else. Reads only: nothing is signed or sent from here.

import { VAULT_ADDRESS } from './vaultWatch.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const OPENFORT_API = 'https://api.openfort.io';
const BASE_CHAIN_ID = 8453;
const TIMEOUT_MS = 15_000;

export type OpenfortKeyRow = {
   id?: string;
   isActive?: boolean;
   address?: string;
   account?: { id?: string };
   whitelist?: string[];
   nextAction?: { payload?: { signableHash?: string; userOp?: Record<string, unknown> } };
};

export type PendingAutoPayKey = { id: string; owner: string; signableHash: string; userOp: Record<string, unknown> };

const same = (a: string | null | undefined, b: string | null | undefined) => Boolean(a) && a?.toLowerCase() === b?.toLowerCase();

/** The unsigned registration of OUR key on THIS account that may call only the vault. Newest first; null = none. */
export const pickPendingKey = (rows: OpenfortKeyRow[], want: { accountId: string; key: string; vault: string }): OpenfortKeyRow | null =>
   rows.find(
      (r) =>
         Boolean(r.id) &&
         r.isActive === false &&
         r.account?.id === want.accountId &&
         same(r.address, want.key) &&
         r.whitelist?.length === 1 &&
         same(r.whitelist[0], want.vault) &&
         /^0x[0-9a-fA-F]{64}$/.test(r.nextAction?.payload?.signableHash ?? '') &&
         Boolean(r.nextAction?.payload?.userOp)
   ) ?? null;

export const findPendingAutoPayKey = async (
   svc: Svc,
   userId: string,
   fetcher: typeof fetch = fetch
): Promise<{ pending: PendingAutoPayKey | null; reason?: string }> => {
   const { data: u } = await svc.from('users').select('wallet_address, wallet_provider').eq('id', userId).maybeSingle();
   const wallet = String(u?.wallet_address ?? '');
   if (u?.wallet_provider !== 'openfort' || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) return { pending: null, reason: 'no_instant_wallet' };
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'auto_repay_session_address').maybeSingle();
   const key = String(setting?.value ?? '').trim();
   if (!/^0x[0-9a-fA-F]{40}$/.test(key)) return { pending: null, reason: 'no_auto_pay_key' };
   const { data: raw } = await svc.rpc('openfort_payout_secret');
   let secret = '';
   try {
      secret = String(JSON.parse(String(raw ?? ''))?.secretKey ?? '');
   } catch {
      // handled below
   }
   if (!secret.startsWith('sk_')) return { pending: null, reason: 'no_openfort_secret' };

   const get = async (path: string) => {
      const res = await fetcher(`${OPENFORT_API}${path}`, {
         headers: { Authorization: `Bearer ${secret}` },
         signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!res.ok) throw new Error(`openfort ${path.split('?')[0]} ${res.status}`);
      return ((await res.json()) as { data?: unknown[] }).data ?? [];
   };
   const accounts = (await get(`/v1/accounts?address=${wallet}&chainId=${BASE_CHAIN_ID}&limit=5`)) as Array<{
      id?: string;
      address?: string;
      ownerAddress?: string;
      player?: { id?: string };
   }>;
   const account = accounts.find((a) => same(a.address, wallet));
   if (!account?.id || !account.player?.id || !account.ownerAddress) return { pending: null, reason: 'no_account' };
   const rows = (await get(`/v1/sessions?player=${account.player.id}&limit=50&order=desc`)) as OpenfortKeyRow[];
   const hit = pickPendingKey(rows, { accountId: account.id, key, vault: VAULT_ADDRESS });
   if (!hit) return { pending: null, reason: 'none_pending' };
   const payload = hit.nextAction!.payload!;
   return { pending: { id: hit.id!, owner: account.ownerAddress, signableHash: payload.signableHash!, userOp: payload.userOp! } };
};
