import { useCallback, useEffect, useRef, useState } from 'react';

import { loadLateBook } from '@/app/admin/collect/collectData';
import { type BookRow, type CollectCounts, collectCounts, rowsInBand } from '@/app/admin/collect/lateBook';
import { useNewDay } from '@/app/admin/collect/useNewDay';
import { tryTwice } from '@/app/admin/home/tryTwice';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';

export interface LateNow extends CollectCounts {
   /** Everyone late, the longest wait first. Without names: the page knows those already. */
   lateRows: BookRow[];
}

export interface LateCounts {
   /** Null until the first good read. After that the last good numbers, also when a later read fails. */
   late: LateNow | null;
   /** 'failed' = the last try did not work, so `late` may be old. With no numbers yet it does not mean "nobody is late". */
   state: 'loading' | 'ready' | 'failed';
   reload: () => void;
}

/** Throws when the loans or the team's "not counted" marks cannot be read: without the marks the number is too high. */
async function readLate(): Promise<LateNow> {
   const book = await loadLateBook({ people: false });
   if (book.labelsMissing) throw new Error('The "not counted" marks could not be read');
   return { ...collectCounts(book), lateRows: rowsInBand(book, 'late') };
}

/**
 * Who is late, for the sidebar, the chips on top and Home's list: the same list and rule as Collect (lateBook.ts), so the
 * numbers always agree. `enabled` = false (not known to be an admin yet) reads nothing.
 */
export function useLateCounts(enabled: boolean): LateCounts {
   const [late, setLate] = useState<LateNow | null>(null);
   const [state, setState] = useState<LateCounts['state']>('loading');
   const alive = useRef(false);
   const newest = useRef(0);
   const load = useCallback(async () => {
      if (!enabled) return;
      newest.current += 1;
      const mine = newest.current;
      const next = await tryTwice(readLate).catch(() => null);
      // A slow read from before a mark was set must not put the old number back.
      if (!alive.current || mine !== newest.current) return;
      if (next) setLate(next);
      setState(next ? 'ready' : 'failed');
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
   const reload = useCallback(() => {
      setState((now) => (now === 'failed' ? 'loading' : now));
      void load();
   }, [load]);
   return { late, state, reload };
}
