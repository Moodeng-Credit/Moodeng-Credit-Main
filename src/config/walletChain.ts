// The chain the app lives on, for code that only needs to know which one it is. wagmiConfig.tsx has the rest (connectors, RPC, icons) and pulls in the
// whole wallet stack, about a third of what a phone once downloaded before the first screen. This file imports nothing, on purpose.
// src/test/firstLoad.test.ts keeps the two the same.
export const BASE_USDC_ADDRESS = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
/** Base. The only chain the app allows (wagmiConfig.tsx chainConfig). */
export const ALLOWED_CHAIN_ID = 8453;
export const getAllowedChainTokenConfig = () => ({
   id: ALLOWED_CHAIN_ID,
   USDC: (import.meta.env.VITE_BASE_USDC_ADDRESS || BASE_USDC_ADDRESS) as string
});
