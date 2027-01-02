import { useCallback, useEffect, useState } from 'react';

import { readSlotHeight, writeSlotHeight } from '@/components/ReservedSlot';

/** The list under the wallet card waits this long at most. */
export const FIRST_VISIT_WAIT_MS = 2_000;
/** Kept beside the slot heights: "this phone has shown this person's Account page", for those who have no activity to remember a height of. */
const SEEN = 'account-seen';

/**
 * The first time on this phone nothing says whether "Recent activity" comes, or how tall: 3 of 4 people have none, others up to five rows
 * (it pushed the list down by up to 400 px). No fixed room is right for both, so the list under it is drawn once that is known. Its place in
 * the page is there from the start; it is only not seen yet. Later visits never wait: the height is remembered.
 */
export function useFirstVisitWait(userId: string | null | undefined, hasActivityCard: boolean): { waits: boolean; onAnswered: () => void } {
   const [waits, setWaits] = useState(
      () => Boolean(userId) && hasActivityCard && !readSlotHeight(userId, 'account-1') && !readSlotHeight(userId, SEEN)
   );
   useEffect(() => {
      if (!waits) return undefined;
      const timer = window.setTimeout(() => setWaits(false), FIRST_VISIT_WAIT_MS);
      return () => window.clearTimeout(timer);
   }, [waits]);
   const onAnswered = useCallback(() => {
      writeSlotHeight(userId, SEEN, 1);
      setWaits(false);
   }, [userId]);
   return { waits, onAnswered };
}
