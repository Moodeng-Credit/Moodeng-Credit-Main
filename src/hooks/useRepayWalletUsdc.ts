import { useSelector } from 'react-redux';
import { erc20Abi } from 'viem';
import { useAccount, useReadContract } from 'wagmi';

import { ALLOWED_CHAIN_ID, BASE_USDC_ADDRESS } from '@/config/wagmiConfig';
import { getBaseWalletLockStatus } from '@/lib/walletProvider';
import type { RootState } from '@/store/store';

/**
 * USDC in the wallet /repay pays from: the borrower's locked Moodeng wallet, else the connected one
 * (the same order as Repay.tsx's `repayWalletAddress`). Reads a public on-chain balance.
 * `null` until it is known, so callers show no number instead of a guess.
 */
export function useRepayWalletUsdc(enabled: boolean): number | null {
   const user = useSelector((state: RootState) => state.auth.user);
   const account = useAccount();
   const address = getBaseWalletLockStatus(user).address ?? account.address ?? '';

   const { data } = useReadContract({
      abi: erc20Abi,
      address: BASE_USDC_ADDRESS,
      functionName: 'balanceOf',
      args: address ? [address as `0x${string}`] : undefined,
      chainId: ALLOWED_CHAIN_ID,
      query: {
         enabled: enabled && Boolean(address),
         refetchInterval: 30000
      }
   });

   // USDC has 6 decimals.
   return enabled && address && typeof data === 'bigint' ? Number(data) / 1e6 : null;
}
