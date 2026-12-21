import { useSelector } from 'react-redux';

import OtherAccountCard from '@/components/OtherAccountCard';

import { useOtherAccount, useSwitchToOtherAccount } from '@/hooks/useOtherAccount';

import type { OtherAccount, OtherAccountLang } from '@/lib/otherAccount';
import type { RootState } from '@/store/store';

// Dashboard and /withdraw: this account has nothing to cash out, but the same person's other account has money
// waiting ("Your $15 is on your other account"). Null unless the server says so (switch
// duplicate_account_help; see lib/otherAccount), so the pages stay exactly as they were.

/** The other account's answer when it has money waiting and this one has none, else null. */
export function useOtherAccountCashout(ownEmpty: boolean): OtherAccount | null {
   const user = useSelector((state: RootState) => state.auth.user);
   const enabled = ownEmpty && user?.userRole !== 'lender';
   const info = useOtherAccount(user?.id, 'cashout', enabled);
   return enabled && info.hasOther && info.amountUsdc > 0 ? info : null;
}

export default function OtherAccountCashout({
   info,
   lang,
   where,
   className = ''
}: {
   info: OtherAccount;
   lang: OtherAccountLang;
   where: 'dashboard' | 'withdraw';
   className?: string;
}) {
   const { busy, go } = useSwitchToOtherAccount();
   return (
      <OtherAccountCard
         variant="cashout"
         info={info}
         lang={lang}
         busy={busy}
         className={className}
         onSignIn={() => void go(info.method, where)}
      />
   );
}
