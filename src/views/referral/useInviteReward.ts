import { useQuery } from '@tanstack/react-query';

import { EMPTY_INTEREST_REFUNDS, getMyInterestRefunds, type MyInterestRefunds } from '@/lib/friendReferrals';
import { isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { useQueryClientSafe, useUserIdSafe } from '@/views/referral/safeHooks';

/**
 * The borrower's invite reward numbers (get_my_interest_refunds), shared with the stamp strip and the paid-screen
 * card (same query key). While it loads, fails or is off: today's cash numbers (EMPTY_INTEREST_REFUNDS), so no
 * screen ever says Pandesal on a guess. Safe without a store or a QueryClient (then: cash).
 */
export const useInviteReward = (enabled = true): MyInterestRefunds => {
   const userId = useUserIdSafe();
   const { client, present } = useQueryClientSafe();
   const query = useQuery(
      {
         queryKey: ['friend-referrals', 'interest-refunds', userId],
         queryFn: getMyInterestRefunds,
         enabled: enabled && present && Boolean(userId) && isSupabaseBrowserConfigured(),
         staleTime: 60_000
      },
      client
   );
   return query.data ?? EMPTY_INTEREST_REFUNDS;
};
