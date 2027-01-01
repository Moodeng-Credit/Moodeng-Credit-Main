

import { useSyncExternalStore } from 'react';

import { useAutoRepaySetup } from '@/hooks/useAutoRepaySetup';

import { walletStack } from '@/lib/walletPage';

/**
 * Keeps a connected wallet and their account the same (WalletStack.tsx). A wallet is only ever connected on a page that brings the wallet stack, so
 * until such a page was opened there is nothing to do, and nothing to download. It stays when they leave that page.
 */
export function WalletSyncInitializer() {
   const wallet = useSyncExternalStore(walletStack.watch, walletStack.get, () => null);
   // Auto-pay setup for open vault loans (silent; only when the auto_repay switch is on for them).
   useAutoRepaySetup();
   return wallet ? (
      <wallet.WalletStack>
         <wallet.WalletSync />
      </wallet.WalletStack>
   ) : null;
}
