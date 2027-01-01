import { useLayoutEffect } from 'react';

import { erc20Abi } from 'viem';
import { useReadContract } from 'wagmi';

import { ALLOWED_CHAIN_ID, BASE_USDC_ADDRESS } from '@/config/wagmiConfig';

/** Reads the USDC in one wallet and says what it found. Shows nothing. Loaded by useWalletUsdc.tsx, with the wallet stack. */
export default function WalletUsdcReader({
   address,
   onRead
}: {
   address: string;
   onRead: (balance: number | null, isLoading: boolean) => void;
}) {
   const { data, isLoading } = useReadContract({
      abi: erc20Abi,
      address: BASE_USDC_ADDRESS,
      functionName: 'balanceOf',
      args: [address as `0x${string}`],
      chainId: ALLOWED_CHAIN_ID,
      query: { refetchInterval: 30000 }
   });
   const balance = typeof data === 'bigint' ? Number(data) / 1e6 : null;
   // Before the screen is painted: a balance we already have shows at once, with no "—" first.
   useLayoutEffect(() => onRead(balance, isLoading), [balance, isLoading, onRead]);
   return null;
}
