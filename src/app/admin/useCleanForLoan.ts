import { useEffect, useState } from 'react';

import { loadCleanForLoan } from '@/app/admin/adminSupabase';

/** Who of these people is all clean: everything in, nothing odd, so their yes can be for a loan without a call. Quiet on failure: nobody is. */
export function useCleanForLoan(userIds: string[]): ReadonlySet<string> {
   const [clean, setClean] = useState<ReadonlySet<string>>(new Set());
   const key = [...new Set(userIds)].sort().join(',');
   useEffect(() => {
      if (!key) return;
      let cancelled = false;
      void loadCleanForLoan(key.split(',')).then((next) => {
         if (!cancelled) setClean(next);
      });
      return () => {
         cancelled = true;
      };
   }, [key]);
   return clean;
}
