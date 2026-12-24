import { useEffect, useState } from 'react';

import { loadOldLoanPlans, type OldLoanPlanRow } from '@/app/admin/oldLoanPlans';

export type PlansByUser = ReadonlyMap<string, OldLoanPlanRow>;

/** Who is in the Mahjid program, for the Users list. Read again when the list is. A failed read keeps what was there. */
export function useOldLoanPlans(active: boolean, list: unknown): PlansByUser {
   const [plans, setPlans] = useState<PlansByUser>(() => new Map());
   useEffect(() => {
      if (!active) return;
      let live = true;
      loadOldLoanPlans().then(
         // Newest first from the server: with two plans, the newest one is theirs.
         (rows) => live && setPlans(new Map([...rows].reverse().map((row) => [row.user_id, row]))),
         () => undefined
      );
      return () => {
         live = false;
      };
   }, [active, list]);
   return plans;
}
