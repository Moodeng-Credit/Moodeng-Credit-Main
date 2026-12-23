// Our Base mainnet Alchemy endpoint, shared by every client-side Base read.
// Prod's VITE_ALCHEMY_ID was once the literal placeholder "your_alchemy_id", which built a dead RPC
// URL, so a missing/placeholder key falls back to a known-good public Base Alchemy key
// (client-exposed by design, like every VITE_ key). A real VITE_ALCHEMY_ID still takes precedence.
const DEFAULT_BASE_ALCHEMY_ID = 'E5yDrf19k4QC9THtY7xec';
const rawAlchemyId = import.meta.env.VITE_ALCHEMY_ID?.trim();
export const BASE_ALCHEMY_ID = rawAlchemyId && rawAlchemyId !== 'your_alchemy_id' ? rawAlchemyId : DEFAULT_BASE_ALCHEMY_ID;
export const BASE_ALCHEMY_RPC_URL = `https://base-mainnet.g.alchemy.com/v2/${BASE_ALCHEMY_ID}`;

// Backups (2026-12-23): the Alchemy key hit its monthly limit (429 on every call) and each Instant Wallet
// repay and cash-out failed with "could not detect network", because that key was the wallet's only way to
// reach Base. Public, no key, and all of them answer a browser. No Coinbase wallet hosts here: some PH
// carriers block those, which is why Instant Wallets exist.
export const PUBLIC_BASE_RPC_URLS = ['https://base-rpc.publicnode.com', 'https://base.drpc.org', 'https://mainnet.base.org'];
export const BASE_RPC_URLS = [BASE_ALCHEMY_RPC_URL, ...PUBLIC_BASE_RPC_URLS];

const PROBE_TIMEOUT_MS = 4_000;
const BASE_CHAIN_ID_HEX = '0x2105';

const answersForBase = async (url: string): Promise<boolean> => {
   const controller = new AbortController();
   const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
   try {
      const res = await fetch(url, {
         method: 'POST',
         headers: { 'content-type': 'application/json' },
         body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
         signal: controller.signal
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { result?: string } | null;
      return body?.result === BASE_CHAIN_ID_HEX;
   } catch {
      return false;
   } finally {
      clearTimeout(timer);
   }
};

let workingUrl: string | null = null;

/**
 * The first Base connection that answers, for code that can only hold ONE url (the Openfort wallet library).
 * Kept for the tab once found. If none answers, the first url comes back and nothing is kept, so the next try
 * looks again.
 */
export const pickBaseRpcUrl = async (urls: string[] = BASE_RPC_URLS): Promise<string> => {
   if (workingUrl) return workingUrl;
   for (const url of urls) {
      if (await answersForBase(url)) {
         workingUrl = url;
         return url;
      }
   }
   return urls[0];
};
