// The any-network pay-in address on Repay (owner 2026-12-06). A borrower's Stableyard deposit address is ONE 0x
// address shared by Base, Ethereum, Polygon, Arbitrum and BNB; whatever lands there arrives in their Moodeng
// wallet as USDC on Base. Server side + switch: supabase/functions/_shared/anyNetworkSwitch.ts.
//
// Repay only ever shows it when that one address also takes Base: the guides still say Base, so the address
// they copy must work for the people who follow them as well as the ones who pick another network.
export type DepositAddressRow = { chain_id: number; chain_family?: string | null; address: string };

export type AnyNetworkAddress = { address: string; networks: string[] };

const BASE_CHAIN_ID = 8453;
const EVM_ADDRESS = /^0x[a-fA-F0-9]{40}$/;

// Shown in this order. A chain we have no plain name for is left off the list (it still works).
const NETWORK_NAMES: Array<[number, string]> = [
   [BASE_CHAIN_ID, 'Base'],
   [1, 'Ethereum'],
   [137, 'Polygon'],
   [42161, 'Arbitrum'],
   [56, 'BNB']
];

/** The address that takes Base plus at least one other network, or null (then Repay stays as it was). */
export const pickAnyNetworkAddress = (rows: DepositAddressRow[] | null | undefined): AnyNetworkAddress | null => {
   const list = Array.isArray(rows) ? rows : [];
   const base = list.find((row) => row.chain_id === BASE_CHAIN_ID && EVM_ADDRESS.test(row.address ?? ''));
   if (!base) return null;
   const same = new Set(list.filter((row) => (row.address ?? '').toLowerCase() === base.address.toLowerCase()).map((row) => row.chain_id));
   const networks = NETWORK_NAMES.filter(([chainId]) => same.has(chainId)).map(([, name]) => name);
   return networks.length >= 2 ? { address: base.address, networks } : null;
};

/**
 * What Repay does with the server's answer. `wallet` is the address Repay would otherwise show: the any-network
 * address is only used when it settles into that same wallet, so money can't arrive somewhere Repay isn't watching.
 */
export const anyNetworkFromResponse = (
   body: { enabled?: boolean; anyNetwork?: boolean; settlementWallet?: string | null; addresses?: DepositAddressRow[] | null } | null | undefined,
   wallet: string | null | undefined
): AnyNetworkAddress | null => {
   if (!body || body.enabled !== true || body.anyNetwork !== true) return null;
   const settles = (body.settlementWallet ?? '').toLowerCase();
   if (!wallet || !settles || settles !== wallet.toLowerCase()) return null;
   const picked = pickAnyNetworkAddress(body.addresses);
   // Never offer the wallet's own address as "any network": only Base works there.
   return picked && picked.address.toLowerCase() !== wallet.toLowerCase() ? picked : null;
};
