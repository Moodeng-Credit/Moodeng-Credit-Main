import { useEffect, useState } from 'react';

import type { RepaySource } from '@/lib/quickQuestions';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Server side of the "Where did the money come from?" card (see repaySourceCopy.ts). Both calls are quiet:
// a failure means no card / an answer not saved, never an error on the paid screen.

/** repay_source_card_state(): asked once when the repay page opens. Undefined while loading (= no card). */
export function useRepaySourceCardOn(enabled: boolean): boolean | undefined {
   const [on, setOn] = useState<boolean | undefined>(undefined);
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void Promise.resolve(getSupabaseBrowserClient().rpc('repay_source_card_state' as never))
         .then(({ data, error }) => live && setOn(!error && data === true))
         .catch(() => live && setOn(false));
      return () => {
         live = false;
      };
   }, [enabled]);
   return enabled ? on : false;
}

/** Saves the answer for this loan (one per loan; the server checks it is theirs and early). Never throws. */
export const saveRepaySource = async (loanId: string, source: RepaySource): Promise<boolean> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('save_repay_source' as never, { p_loan_id: loanId, p_source: source } as never);
      return !error && data === true;
   } catch {
      return false;
   }
};
