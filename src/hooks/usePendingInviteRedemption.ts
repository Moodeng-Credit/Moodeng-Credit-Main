import { useEffect, useRef } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import { useSelector } from 'react-redux';

import { clearPendingInvite, isAccountNewerThanInvite, readPendingInvite, redeemFriendInvite } from '@/lib/friendReferrals';
import { isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import type { RootState } from '@/store/store';

// Apart from useFriendReferrals: the start of the app runs this on every page, and must not bring the rest of it.

/**
 * Credits a parked invite (from /invite/:code) once the visitor has an account. The code is cleared
 * on any definite answer from the server; network errors leave it for the next page load.
 */
export function usePendingInviteRedemption() {
   const queryClient = useQueryClient();
   const userId = useSelector((state: RootState) => state.auth?.user?.id);
   const createdAt = useSelector((state: RootState) => state.auth?.user?.createdAt);
   const attemptedFor = useRef<string | null>(null);

   useEffect(() => {
      if (!userId || !createdAt || attemptedFor.current === userId || !isSupabaseBrowserConfigured()) return;
      const invite = readPendingInvite();
      if (!invite) return;

      attemptedFor.current = userId;
      if (!isAccountNewerThanInvite(createdAt, invite)) {
         clearPendingInvite();
         return;
      }
      redeemFriendInvite(invite.code)
         .then(() => {
            clearPendingInvite();
            return queryClient.invalidateQueries({ queryKey: ['friend-referrals', 'rewards', userId] });
         })
         .catch(() => {
            attemptedFor.current = null;
         });
   }, [createdAt, queryClient, userId]);
}
