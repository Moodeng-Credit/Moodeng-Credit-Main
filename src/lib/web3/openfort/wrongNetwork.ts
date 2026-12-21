// "Get my money back": USDC a borrower sent to their Instant Wallet address on the wrong network
// (Ethereum, Polygon, …) comes home to Base with one tap.
//
// The server finds it and quotes the operation (openfort-shield-session `wrongnet_status`). The app rebuilds
// that operation with the shared code (supabase/functions/_shared/wrongNetworkOp.ts), checks it only moves THEIR
// money from THEIR address to THEIR address on Base, and signs it with their key. The server re-checks it, pays
// the gas and sends it (`wrongnet_submit`). The borrower pays nothing.
import { encodeAbiParameters, encodeFunctionData, keccak256, recoverMessageAddress } from 'viem';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getOpenfortClient } from '@/lib/web3/openfort/client';
import { OPENFORT_SHIELD_SESSION_URL } from '@/lib/web3/openfort/config';
import { ensureEmbeddedWalletReady } from '@/lib/web3/openfort/embeddedWallet';

import {
   buildRecoveryOp,
   type GasQuote,
   type Hex,
   isRecoveryChain,
   RECOVERY_CHAINS,
   sameAddress,
   userOpHashV06,
   type UserOpV06,
   type ViemOps
} from '../../../../supabase/functions/_shared/wrongNetworkOp';

export type WrongNetworkQuote = { amount: string; nonce: string; deployed: boolean; owner: Hex; salt: Hex; gas: GasQuote };

export type WrongNetworkItem = {
   id: string;
   chain: string;
   chain_name: string;
   wallet: string;
   amount_units: string;
   status: 'found' | 'quoted' | 'sending' | 'burned' | 'done' | string;
   quote?: WrongNetworkQuote;
};

const viemOps: ViemOps = { encodeFunctionData, encodeAbiParameters, keccak256 } as unknown as ViemOps;

const call = async <T>(body: Record<string, unknown>): Promise<T> => {
   if (!OPENFORT_SHIELD_SESSION_URL) throw new Error('Wallet service is not configured.');
   const {
      data: { session }
   } = await getSupabaseBrowserClient().auth.getSession();
   if (!session?.access_token) throw new Error('Please sign in again.');
   const res = await fetch(OPENFORT_SHIELD_SESSION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body)
   });
   if (!res.ok) throw new Error(`Wallet service error (${res.status})`);
   return (await res.json()) as T;
};

/** Their finds, with a fresh quote on each one they can bring back now. Never throws: no card on error. */
export const getWrongNetworkFunds = async (): Promise<WrongNetworkItem[]> => {
   try {
      const r = await call<{ enabled?: boolean; items?: WrongNetworkItem[] }>({ action: 'wrongnet_status' });
      return r.enabled ? (r.items ?? []) : [];
   } catch (err) {
      console.warn('[wrongNetwork] status failed', err);
      return [];
   }
};

/** USDC units (6 decimals) → "16.65". */
export const usdcUnitsText = (units: string) => (Number(units) / 1e6).toFixed(2);

/** Sign + send the operation that brings one find home. Resolves when the server has sent it. */
export const bringBackWrongNetworkFunds = async (item: WrongNetworkItem): Promise<void> => {
   const q = item.quote;
   if (!q || !isRecoveryChain(item.chain)) throw new Error('Please try again in a minute.');
   const chain = RECOVERY_CHAINS[item.chain];

   const account = await ensureEmbeddedWalletReady();
   // Only ever their own address, owned by their own key.
   if (!sameAddress(account.address, item.wallet)) throw new Error('This money is on a different wallet. Our team will help you.');
   if (account.ownerAddress && !q.deployed && !sameAddress(account.ownerAddress, q.owner)) {
      throw new Error('Wallet check failed. Our team will help you.');
   }

   const unsigned: UserOpV06 = buildRecoveryOp(viemOps, {
      chain,
      account: item.wallet as Hex,
      amount: BigInt(q.amount),
      nonce: q.nonce,
      deployed: q.deployed,
      owner: q.owner,
      salt: q.salt,
      gas: q.gas
   });
   const hash = userOpHashV06(viemOps, unsigned, chain.id);
   const signature = (await getOpenfortClient().embeddedWallet.signMessage(hash, { arrayifyMessage: true })) as Hex;
   const signer = await recoverMessageAddress({ message: { raw: hash }, signature });
   if (!sameAddress(signer, q.owner)) throw new Error('Wallet check failed. Our team will help you.');

   const r = await call<{ ok?: boolean; error?: string }>({ action: 'wrongnet_submit', id: item.id, op: { ...unsigned, signature } });
   if (!r.ok) {
      if (r.error === 'quote_expired' || r.error === 'not_ready') throw new Error('Please tap again.');
      throw new Error('We could not send it yet. Our team has been told and will help you.');
   }
};
