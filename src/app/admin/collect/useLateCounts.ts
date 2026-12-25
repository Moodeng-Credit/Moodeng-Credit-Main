import { useCallback, useEffect, useRef, useState } from 'react';

import { loadLateBook } from '@/app/admin/collect/collectData';
import { type BookRow, type CollectCounts, collectCounts, rowsInBand } from '@/app/admin/collect/lateBook';
import { useNewDay } from '@/app/admin/collect/useNewDay';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';

export interface LateNow extends CollectCounts {
   /** Everyone late, the longest wait first. Without names: the page knows those already. */
   lateRows: BookRow[];
}

/**
 * Who is late, for the sidebar and the chips on top: the same list and rule as Collect (lateBook.ts), so the numbers
 * always agree. Null until the first good read; a failed read keeps the last good numbers. `enabled` = false (not
 * known to be an admin yet) reads nothing.
 */
export function useLateCounts(enabled: boolean): LateNow | null {
   const [counts, setCounts] = useState<LateNow | null>(null);
   const alive = useRef(false);
   const load = useCallback(async () => {
      if (!enabled) return;
      try {
         const book = await loadLateBook({ people: false });
         // Without the team's "not counted" marks the number would be too high: keep the last good one.
         if (alive.current && !book.labelsMissing) setCounts({ ...collectCounts(book), lateRows: rowsInBand(book, 'late') });
      } catch {
         // Collect and Home both say so on their own card; here the last good numbers stay.
      }
   }, [enabled]);
   useEffect(() => {
      alive.current = true;
      void load();
      return () => {
         alive.current = false;
      };
   }, [load]);
   // Marking a loan "not counted" only writes to the log.
   useAdminLiveReload(['loans', 'admin_audit_logs'], load);
   useNewDay(load);
   return counts;
}
