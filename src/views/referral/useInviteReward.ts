import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';

import { EMPTY_INTEREST_REFUNDS, getMyInterestRefunds, type MyInterestRefunds } from '@/lib/friendReferrals';
import { isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import type { RootState } from '@/store/store';

/**
 * The borrower's invite reward numbers (get_my_interest_refunds), shared with the stamp strip and the paid-screen
 * card (same query key). While it loads, fails or is off: today's cash numbers (EMPTY_INTEREST_REFUNDS), so no
 * screen ever says Pandesal on a guess.
 */
export const useInviteReward = (enabled = true): MyInterestRefunds => {
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   const query = useQuery({
      queryKey: ['friend-referrals', 'interest-refunds', userId],
      queryFn: getMyInterestRefunds,
      enabled: enabled && Boolean(userId) && isSupabaseBrowserConfigured(),
      staleTime: 60_000
   });
   return query.data ?? EMPTY_INTEREST_REFUNDS;
};
