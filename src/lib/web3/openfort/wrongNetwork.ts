// "Get my money back": USDC a borrower sent to their Instant Wallet address on the wrong network
// (Ethereum, Polygon, …) comes home to Base with one tap.
//
// The server finds it and quotes the operation (openfort-shield-session `wrongnet_status`). The app rebuilds
// that operation with the shared code (supabase/functions/_shared/wrongNetworkOp.ts), checks it only moves THEIR
// money from THEIR address to THEIR address on Base, and signs it with their key. The server re-checks it, pays
// the gas and sends it (`wrongnet_submit`). The borrower pays nothing.
import { loadWithRetry } from '@/lib/lazyPage';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { OPENFORT_SHIELD_SESSION_URL } from '@/lib/web3/openfort/config';

import type { GasQuote, Hex } from '../../../../supabase/functions/_shared/wrongNetworkOp';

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

export const callWrongNetwork = async <T>(body: Record<string, unknown>): Promise<T> => {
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
      const r = await callWrongNetwork<{ enabled?: boolean; items?: WrongNetworkItem[] }>({ action: 'wrongnet_status' });
      return r.enabled ? (r.items ?? []) : [];
   } catch (err) {
      console.warn('[wrongNetwork] status failed', err);
      return [];
   }
};

/** USDC units (6 decimals) → "16.65". */
export const usdcUnitsText = (units: string) => (Number(units) / 1e6).toFixed(2);

/** Sign + send the operation that brings one find home. What signs it is loaded on the tap: home opens without it, and hardly anybody needs it. */
export const bringBackWrongNetworkFunds = async (item: WrongNetworkItem): Promise<void> => {
   const kit = await loadWithRetry(() => import('@/lib/web3/openfort/wrongNetworkSign')).catch(() => null);
   if (!kit) throw new Error('Please tap again.');
   await kit.signAndBringBack(item);
};
