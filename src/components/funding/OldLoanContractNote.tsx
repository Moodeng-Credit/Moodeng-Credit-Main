import { useEffect, useState } from 'react';

import { BentoState } from '@/app/admin/bento/Bento';
import { loadOldLoanPlans, mustSign } from '@/app/admin/oldLoanPlans';

/** Fund window: they are in the Mahjid program and have not signed the contract. Nothing for everyone else, or for a lender who isn't on the team. */
export default function OldLoanContractNote({ userId }: { userId: string | null }) {
   const [unsigned, setUnsigned] = useState(false);
   useEffect(() => {
      let live = true;
      setUnsigned(false);
      if (userId)
         loadOldLoanPlans(userId).then(
            (rows) => live && setUnsigned(rows.some(mustSign)),
            () => undefined
         );
      return () => {
         live = false;
      };
   }, [userId]);
   if (!unsigned) return null;
   return (
      <BentoState className="mb-3" tone="bad">
         Mahjid program: contract not signed yet. They sign it on their Home page. Wait for it before you fund.
      </BentoState>
   );
}
