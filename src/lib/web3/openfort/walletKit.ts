// The Instant Wallet, without its download. The wallet's own code (embeddedWallet.ts with Openfort's library, about a
// tenth of what every page used to fetch first) comes only when someone uses their wallet, or a moment before:
// people who have one get it right after their page opens, and the screens that create or pay from one ask for it
// as they open (preloadWalletKit). Nothing here opens a popup, so waiting for the file after a tap is safe.
//
// Import wallet functions from here (or the index), never from embeddedWallet.ts directly: a direct import puts the
// whole library back in the first download. src/test/walletKit.test.ts checks it.
import type * as EmbeddedWallet from '@/lib/web3/openfort/embeddedWallet';
import { loadWithRetry } from '@/lib/lazyPage';
import { reloadIfNewBuild } from '@/lib/staleChunkReload';
import { WalletKitLoadError } from '@/lib/web3/openfort/sendErrors';

/** The real stages of creating a wallet, reported so the screen can show what's happening. */
export type WalletSetupPhase = 'securing' | 'creating' | 'saving' | 'done';

const fetchKit = () => loadWithRetry(() => import('@/lib/web3/openfort/embeddedWallet'));

// Asked for by a tap and it still won't come after a second try: when that is because the site was updated, the page
// moves to the new version. Otherwise the caller says what went wrong. Nothing has been signed or sent at this point.
const loadKit = async () => {
   try {
      return await fetchKit();
   } catch (err) {
      await reloadIfNewBuild();
      throw new WalletKitLoadError(err);
   }
};

/** Fetch the wallet code ahead of its first use. Never throws: a file that won't load is asked for again on use. */
export const preloadWalletKit = (): void => {
   void fetchKit().catch(() => undefined);
};

export const provisionEmbeddedWallet: typeof EmbeddedWallet.provisionEmbeddedWallet = async (onPhase) =>
   (await loadKit()).provisionEmbeddedWallet(onPhase);

export const ensureEmbeddedWalletReady: typeof EmbeddedWallet.ensureEmbeddedWalletReady = async () =>
   (await loadKit()).ensureEmbeddedWalletReady();

export const signHashWithEmbeddedWallet: typeof EmbeddedWallet.signHashWithEmbeddedWallet = async (hash) =>
   (await loadKit()).signHashWithEmbeddedWallet(hash);

export const readReadyWalletAddress: typeof EmbeddedWallet.readReadyWalletAddress = async () => (await loadKit()).readReadyWalletAddress();

export const vaultOwesAtLeast: typeof EmbeddedWallet.vaultOwesAtLeast = async (args) => (await loadKit()).vaultOwesAtLeast(args);

export const repayVaultFromEmbeddedWallet: typeof EmbeddedWallet.repayVaultFromEmbeddedWallet = async (args) =>
   (await loadKit()).repayVaultFromEmbeddedWallet(args);

export const sendUsdcFromEmbeddedWallet: typeof EmbeddedWallet.sendUsdcFromEmbeddedWallet = async (args) =>
   (await loadKit()).sendUsdcFromEmbeddedWallet(args);

export const exportEmbeddedPrivateKey: typeof EmbeddedWallet.exportEmbeddedPrivateKey = async () =>
   (await loadKit()).exportEmbeddedPrivateKey();

export const logoutEmbeddedWallet: typeof EmbeddedWallet.logoutEmbeddedWallet = async () => (await loadKit()).logoutEmbeddedWallet();
