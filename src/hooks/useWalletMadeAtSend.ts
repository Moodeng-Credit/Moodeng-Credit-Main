import { useSelector } from 'react-redux';

import { useWalletLast } from '@/hooks/useWalletLast';
import { hasWalletAddressOnAccount } from '@/lib/walletProvider';
import type { RootState } from '@/store/store';
import { useIdTrackStatus } from '@/views/indonesia/idFlow';

/**
 * Wallet last (useWalletLast.ts), for one person: a borrower with no wallet yet, whose wallet is made for her when she
 * sends her loan request. `later` = a wallet is not a step of hers: no screen asks her to set one up or connect one.
 *
 * Never for a lender, an affiliate, someone who has a wallet, or the Indonesia track (their own Walt step).
 * `isLoading`: not known yet, so don't send her to the wallet page on it.
 */
export function useWalletMadeAtSend(): { later: boolean; isLoading: boolean } {
   const user = useSelector((state: RootState) => state.auth?.user);
   const { walletLast, isLoading } = useWalletLast();
   const idTrack = useIdTrackStatus();
   const noWallet = user?.userRole === 'borrower' && !hasWalletAddressOnAccount(user);
   return {
      later: noWallet && walletLast && !idTrack.isLoading && !idTrack.isIndo,
      isLoading: noWallet && (isLoading || (walletLast && idTrack.isLoading))
   };
}
