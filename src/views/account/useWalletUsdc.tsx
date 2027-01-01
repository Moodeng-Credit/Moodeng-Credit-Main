import { type ComponentType, type ReactNode, useCallback, useEffect, useState } from 'react';

import { loadWithRetry } from '@/lib/lazyPage';
import { withWalletStack } from '@/lib/walletPage';

type ReaderPart = ComponentType<{ address: string; onRead: (balance: number | null, isLoading: boolean) => void }>;
let kept: ReaderPart | null = null;

const TRY_AGAIN_MS = 5000;

/**
 * The USDC in a wallet, read after the page is there: what reads it (the wallet stack) is bigger than home itself, so home does not wait for it.
 * Put `reader` anywhere in the page; it shows nothing. Until it has answered: isLoading, no balance. No address: nothing is read.
 */
export function useWalletUsdc(address: string | null): { balance: number | null; isLoading: boolean; reader: ReactNode } {
   const [found, setFound] = useState<ReaderPart | null>(() => kept);
   const [read, setRead] = useState<{ address: string; balance: number | null; isLoading: boolean } | null>(null);
   const isWanted = Boolean(address);

   useEffect(() => {
      if (!isWanted || found) return undefined;
      let gone = false;
      let again: number | undefined;
      const load = () =>
         void loadWithRetry(() => withWalletStack(() => import('@/views/account/WalletUsdcReader'))).then(
            (module) => {
               kept = module.default;
               if (!gone) setFound(() => module.default);
            },
            () => {
               if (!gone) again = window.setTimeout(load, TRY_AGAIN_MS);
            }
         );
      load();
      return () => {
         gone = true;
         window.clearTimeout(again);
      };
   }, [found, isWanted]);

   const onRead = useCallback(
      (balance: number | null, isLoading: boolean) => address && setRead({ address, balance, isLoading }),
      [address]
   );
   // Never the number of the wallet before this one.
   const mine = address && read?.address === address ? read : null;
   const Reader = found;
   return {
      balance: mine?.balance ?? null,
      isLoading: isWanted && (mine?.isLoading ?? true),
      reader: address && Reader ? <Reader address={address} onRead={onRead} /> : null
   };
}
