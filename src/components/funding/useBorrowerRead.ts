import { useCallback, useEffect, useState } from 'react';

import { askAiReview, getTierPanel, type TierPanel } from '@/lib/borrowerTier/api';

/**
 * Their tier, their loans with us and the AI's read of them, for the Fund window. A read older than their newest document,
 * loan, repayment or tier change is made again by itself, so nobody acts on "no proof" from before the proof (2026-12-03).
 * If it can't load, funding still works.
 */
export function useBorrowerRead(userId: string | null) {
   const [panel, setPanel] = useState<TierPanel | 'loading' | 'error'>(userId ? 'loading' : 'error');
   const [asking, setAsking] = useState(false);
   const [askError, setAskError] = useState<string | null>(null);

   const ask = useCallback(async () => {
      if (!userId) return;
      setAsking(true);
      setAskError(null);
      try {
         const review = await askAiReview(userId);
         setPanel((now) => (typeof now === 'string' ? now : { ...now, review }));
      } catch (err) {
         setAskError(err instanceof Error ? err.message : 'The AI could not read this borrower');
      } finally {
         setAsking(false);
      }
   }, [userId]);

   const load = useCallback(() => {
      if (!userId) return;
      getTierPanel(userId)
         .then((loaded) => {
            setPanel(loaded);
            if (loaded.review?.stale) void ask();
         })
         .catch(() => setPanel('error'));
   }, [userId, ask]);
   useEffect(load, [load]);

   return { panel, asking, askError, ask, reload: load };
}
