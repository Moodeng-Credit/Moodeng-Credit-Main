import { WalletPaused, WalletSuspendedGate } from '@/views/repay/DirectRepay';
import Withdraw from '@/views/withdraw/Withdraw';

/** /withdraw in one file: the wallet-paused check and the page it opens load together, not one after the other. */
export default function WithdrawRoute() {
   return (
      <WalletSuspendedGate paused={<WalletPaused />}>
         <Withdraw />
      </WalletSuspendedGate>
   );
}
