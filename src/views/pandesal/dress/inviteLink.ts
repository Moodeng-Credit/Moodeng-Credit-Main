// Her invite code for what she shares from Moodeng's place (the photo booth, the zoo gift).
import { useQuery } from '@tanstack/react-query';

import { getMyInviteCode } from '@/lib/friendReferrals';
import { isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { useUserIdSafe } from '@/views/referral/safeHooks';

/** A picture goes out into the world: its address is always the real one. */
export const SITE = 'https://moodeng.app';

/** Her invite code, under the same key as useFriendReferrals keeps it; null = none (or not known yet). */
export const useInviteCode = (): string | null => {
   const userId = useUserIdSafe();
   const { data } = useQuery({
      queryKey: ['friend-referrals', 'invite-code', userId],
      queryFn: getMyInviteCode,
      enabled: Boolean(userId) && isSupabaseBrowserConfigured(),
      staleTime: Infinity,
      retry: 1
   });
   return data || null;
};
