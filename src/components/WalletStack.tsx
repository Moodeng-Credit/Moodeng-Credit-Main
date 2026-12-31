import type { ReactNode } from 'react';

import '@rainbow-me/rainbowkit/styles.css';
import { cssStringFromTheme, darkTheme, RainbowKitProvider } from '@rainbow-me/rainbowkit';
import { WagmiContext } from 'wagmi';

import { useWalletSync } from '@/hooks/useWalletSync';

import { ALLOWED_CHAIN_ID, config } from '@/config/wagmiConfig';

// Everything a wallet needs (wagmi, RainbowKit, viem), in a file of its own: loaded with the first page that uses a wallet (src/lib/walletPage.tsx),
// never before the first screen of a page that does not.

// RainbowKit's own wrapper would be one more <div> around every page, which can break a page that fills its parent. So it gets no theme, and its colours
// come from here, as its docs say for that case.
const COLOURS = `[data-rk]{${cssStringFromTheme(darkTheme())}}`;

/**
 * Around each page that uses a wallet. All of them share one `config`, and what is connected is kept there, so it does not matter how many there are.
 * WagmiContext and not WagmiProvider: every WagmiProvider that mounts drops the connected wallet (reconnectOnMount={false}). That is done once, in wagmiConfig.tsx.
 */
export function WalletStack({ children }: { children?: ReactNode }) {
   return (
      <WagmiContext.Provider value={config}>
         <RainbowKitProvider initialChain={ALLOWED_CHAIN_ID} theme={null}>
            <style>{COLOURS}</style>
            {children}
         </RainbowKitProvider>
      </WagmiContext.Provider>
   );
}

/** Saves a wallet they connect, and drops a wrong one. Once, for as long as the app is open (providers.tsx). */
export function WalletSync() {
   useWalletSync();
   return null;
}
