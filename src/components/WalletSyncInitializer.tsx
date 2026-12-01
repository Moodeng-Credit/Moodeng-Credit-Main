

import { useAutoRepaySetup } from '@/hooks/useAutoRepaySetup';
import { useWalletSync } from '@/hooks/useWalletSync';

/**
 * Component to initialize wallet synchronization
 * Must be inside WagmiProvider and Redux Provider
 */
export function WalletSyncInitializer() {
   useWalletSync();
   // Auto-pay setup for open vault loans (silent; only when the auto_repay switch is on for them).
   useAutoRepaySetup();
   return null;
}
