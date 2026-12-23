import DirectRepay, { WalletSuspendedGate } from '@/views/repay/DirectRepay';
import Repay from '@/views/repay/Repay';

/** /repay in one file: the wallet-paused check and the page it opens load together, not one after the other. */
export default function RepayRoute() {
   return (
      <WalletSuspendedGate paused={<DirectRepay />}>
         <Repay />
      </WalletSuspendedGate>
   );
}
