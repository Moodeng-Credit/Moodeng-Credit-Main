import { useEffect, useState } from 'react';

import { askCashOut } from '@/lib/pesoCashOut';

/**
 * Is the cash-out to a bank open for this person right now? The server decides: the one switch (peso_cashout), the
 * Philippines, and whether Stableyard can pay out at this moment. False on any doubt, and while it is being asked.
 */
export function useBankPayoutAvailable(isPreview: boolean): boolean {
   const [open, setOpen] = useState(isPreview);
   useEffect(() => {
      if (isPreview) return;
      let gone = false;
      void askCashOut({ cashOut: 'status' }).then((reply) => {
         if (!gone) setOpen(reply.enabled === true);
      });
      return () => {
         gone = true;
      };
   }, [isPreview]);
   return open;
}
