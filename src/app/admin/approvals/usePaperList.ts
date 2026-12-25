import { useCallback } from 'react';

import { useSearchParams } from 'react-router-dom';

import type { PaperToDecide } from '@/app/admin/approvals/papersToDecide';
import { useAdminLiveReload } from '@/app/admin/useAdminLive';

// Small helpers the paper lists (Pre-screenings, Income papers, Proof requests) share.

/** Which view is open, kept as ?show= in the address so "Back to the list" from a person opens the same one. */
export function useShowParam(): [string | null, (show: string | null) => void] {
   const [params, setParams] = useSearchParams();
   const setShow = useCallback(
      (show: string | null) =>
         setParams(
            (prev) => {
               const next = new URLSearchParams(prev);
               if (show) next.set('show', show);
               else next.delete('show');
               return next;
            },
            { replace: true }
         ),
      [setParams]
   );
   return [params.get('show'), setShow];
}

/**
 * Keeps a list's queue fresh. The paper tables are not on the live channel, but the people are, and they change
 * often: so on a change of a person, re-read only the short queue, and load the whole list again only when the
 * queue is different. `queue` = null while the list has not loaded.
 */
export function usePaperQueueLive(
   enabled: boolean,
   queue: PaperToDecide[] | null,
   read: () => Promise<PaperToDecide[]>,
   reload: () => Promise<void>
) {
   useAdminLiveReload(['users', 'loan_access_requests'], async () => {
      if (!enabled) return;
      const ids = (list: PaperToDecide[]) => list.map((p) => `${p.id} ${p.waitingSince}`).join();
      if (queue && ids(await read()) === ids(queue)) return;
      await reload();
   });
}
