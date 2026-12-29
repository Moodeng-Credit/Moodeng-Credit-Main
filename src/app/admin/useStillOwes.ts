import { useEffect, useState } from 'react';

import { loadStillOwes, type StillOwes } from '@/app/admin/stillOwes';

/** undefined = still looking, null = owes nothing, 'unknown' = their loans could not be read. One read, no polling. */
export type OwesState = StillOwes | null | undefined | 'unknown';

export function useStillOwes(userId: string): OwesState {
   const [owes, setOwes] = useState<{ of: string; is: OwesState }>({ of: userId, is: undefined });
   useEffect(() => {
      let live = true;
      loadStillOwes(userId)
         .then((is) => live && setOwes({ of: userId, is }))
         .catch(() => live && setOwes({ of: userId, is: 'unknown' }));
      return () => {
         live = false;
      };
   }, [userId]);
   return owes.of === userId ? owes.is : undefined;
}

export const owesMoney = (owes: OwesState): owes is StillOwes => !!owes && owes !== 'unknown';
