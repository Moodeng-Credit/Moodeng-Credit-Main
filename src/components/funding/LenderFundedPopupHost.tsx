import { Suspense, useCallback, useEffect, useState } from 'react';

import type { LenderFundedPopupProps } from '@/components/funding/LenderFundedPopup';

import { lazyPage } from '@/lib/lazyPage';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The host is on every page; the popup itself is only for a lender who just funded, so it loads then.
const LenderFundedPopup = lazyPage(() => import('@/components/funding/LenderFundedPopup'));

type LenderFundedDetail = Omit<LenderFundedPopupProps, 'onClose' | 'isRepeatLender'>;

const LENDER_FUNDED_EVENT = 'moodeng:lender-funded';

// The popup opens after the funding is saved, so the count already includes this loan: more than one
// means they've lent before. If the count fails, thank them rather than call a veteran "new".
const fetchIsRepeatLender = async (userId: string | null | undefined): Promise<boolean> => {
   if (!userId) return false;
   const { count, error } = await getSupabaseBrowserClient()
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('lender_user_id', userId);
   return error ? true : (count ?? 0) > 1;
};

/**
 * Opens the funded popup from anywhere. It used to live inside the request card, but funding
 * re-pulls the board, which drops the funded card and took the popup with it, leaving only a
 * corner toast. The host below is mounted once at the app root, so the popup stays up.
 */
export const openLenderFundedPopup = (detail: LenderFundedDetail) => {
   window.dispatchEvent(new CustomEvent<LenderFundedDetail>(LENDER_FUNDED_EVENT, { detail }));
};

export function LenderFundedPopupHost() {
   const [detail, setDetail] = useState<(LenderFundedDetail & { isRepeatLender: boolean }) | null>(null);

   const close = useCallback(() => setDetail(null), []);

   useEffect(() => {
      // Decide the wording before showing, so the title never swaps while the lender is reading it.
      const handleFunded = (event: Event) => {
         const funded = (event as CustomEvent<LenderFundedDetail>).detail;
         void fetchIsRepeatLender(funded.userId)
            .catch(() => true)
            .then((isRepeatLender) => setDetail({ ...funded, isRepeatLender }));
      };

      window.addEventListener(LENDER_FUNDED_EVENT, handleFunded);

      return () => {
         window.removeEventListener(LENDER_FUNDED_EVENT, handleFunded);
      };
   }, []);

   return detail ? (
      <Suspense fallback={null}>
         <LenderFundedPopup {...detail} onClose={close} />
      </Suspense>
   ) : null;
}
