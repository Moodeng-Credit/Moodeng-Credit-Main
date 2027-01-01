import { useEffect, useRef, useState } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDispatch, useSelector } from 'react-redux';

import {
   clearPendingInvite,
   EMPTY_REWARDS,
   getMyInviteCode,
   getMyRewards,
   getVouchersBlockedByOverdue,
   hasAnyLoanRow,
   isAccountNewerThanInvite,
   readPendingInvite,
   redeemFriendInvite,
   submitVoucherClaim,
   type VoucherBrand,
   type VoucherReward
} from '@/lib/friendReferrals';
import { isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch, RootState } from '@/store/store';
import { useIdTrackStatus } from '@/views/indonesia/idFlow';

const rewardsKey = (userId: string) => ['friend-referrals', 'rewards', userId] as const;
const inviteCodeKey = (userId: string) => ['friend-referrals', 'invite-code', userId] as const;

/** The signed-in borrower's invite code (created on first request) and voucher rewards. */
export function useFriendReferrals(enabled = true) {
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   const isEnabled = enabled && Boolean(userId) && isSupabaseBrowserConfigured();

   const inviteCode = useQuery({
      queryKey: inviteCodeKey(userId),
      queryFn: getMyInviteCode,
      enabled: isEnabled,
      staleTime: Infinity
   });

   const rewards = useQuery({
      queryKey: rewardsKey(userId),
      queryFn: getMyRewards,
      enabled: isEnabled,
      staleTime: 60_000
   });

   return {
      inviteCode: inviteCode.data ?? null,
      rewards: rewards.data ?? EMPTY_REWARDS,
      isLoading: isEnabled && (inviteCode.isLoading || rewards.isLoading),
      error: inviteCode.error ?? rewards.error ?? null
   };
}

/**
 * Did somebody invite them already: a team code (users.redeemed_referral_code_id) or a friend's code, both count.
 * `has` undefined = not known (still asked, or the read failed).
 */
function useInviter(hasTeamCode: boolean, enabled: boolean): { has: boolean | undefined; isLoading: boolean } {
   const userId = useSelector((state: RootState) => state.auth?.user?.id) ?? '';
   const rewards = useQuery({
      queryKey: rewardsKey(userId),
      queryFn: getMyRewards,
      enabled: enabled && !hasTeamCode && Boolean(userId) && isSupabaseBrowserConfigured(),
      staleTime: 60_000
   });
   return { has: hasTeamCode || rewards.data?.wasReferred, isLoading: rewards.isLoading };
}

/**
 * The "Invite code" row of Account settings. 'ask' = a code can still be taken: the server's own rule (redeem_friend_invite,
 * redeem_referral_code): nobody invited them yet and they never made a loan request. 'invited' = somebody did. null = no row
 * (a loan, not a borrower here, turned down, or the read failed). 'asking' = not known yet.
 */
export type InviteRow = 'ask' | 'invited' | 'asking' | null;
export function useInviteRow(): InviteRow {
   const user = useSelector((state: RootState) => state.auth?.user);
   const idTrack = useIdTrackStatus();
   const mayHave =
      user?.userRole === 'borrower' && user.loanAccessStatus !== 'rejected' && !idTrack.isLoading && !idTrack.isIndo;
   const inviter = useInviter(Boolean(user?.hasReferral), mayHave);
   const invited = inviter.has;
   const loans = useQuery({
      queryKey: ['friend-referrals', 'loan-rows', user?.id ?? ''] as const,
      queryFn: hasAnyLoanRow,
      enabled: mayHave && invited === false && isSupabaseBrowserConfigured(),
      staleTime: 0
   });
   if (idTrack.isLoading) return 'asking';
   if (!mayHave) return null;
   if (invited) return 'invited';
   if (invited === undefined) return inviter.isLoading ? 'asking' : null;
   if (loans.isLoading) return 'asking';
   return loans.data === false ? 'ask' : null;
}

/** After a code was taken: the row says so, and everything that reads the inviter. */
export function useInviteTaken() {
   const queryClient = useQueryClient();
   const dispatch = useDispatch<AppDispatch>();
   const userId = useSelector((state: RootState) => state.auth?.user?.id) ?? '';
   return () =>
      Promise.allSettled([dispatch(fetchUser()).unwrap(), queryClient.invalidateQueries({ queryKey: rewardsKey(userId) })]);
}

/**
 * The longest run of on-time payments ever (get_my_rewards().streak.best, the dashboard streak's own count and cache).
 * Null while it loads or when the read fails. Never creates an invite code (useFriendReferrals does).
 */
export function useBestOnTimeStreak(): number | null {
   const userId = useSelector((state: RootState) => state.auth?.user?.id) ?? '';
   const rewards = useQuery({
      queryKey: rewardsKey(userId),
      queryFn: getMyRewards,
      enabled: Boolean(userId) && isSupabaseBrowserConfigured(),
      staleTime: 60_000
   });
   return rewards.data ? rewards.data.streak.best : null;
}

/**
 * Rewards right after a repayment: the cached copy predates it, so refetch once and only report
 * ready when the fresh streak is in (the repay success screen must not flash the old streak).
 */
export function useRewardsAfterRepayment(enabled = true) {
   const queryClient = useQueryClient();
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   const isEnabled = enabled && Boolean(userId) && isSupabaseBrowserConfigured();
   const [isRefreshed, setIsRefreshed] = useState(false);

   useEffect(() => {
      if (!isEnabled) return;
      let isCurrent = true;
      void queryClient.invalidateQueries({ queryKey: rewardsKey(userId) }).finally(() => {
         if (isCurrent) setIsRefreshed(true);
      });
      return () => {
         isCurrent = false;
      };
   }, [isEnabled, queryClient, userId]);

   const rewards = useQuery({ queryKey: rewardsKey(userId), queryFn: getMyRewards, enabled: isEnabled, staleTime: 60_000 });
   return { rewards: rewards.data ?? EMPTY_REWARDS, isReady: isEnabled && isRefreshed && rewards.isSuccess };
}

export function useSubmitVoucherClaim() {
   const queryClient = useQueryClient();
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';

   return useMutation({
      mutationFn: (input: {
         reward: VoucherReward;
         friendReferralId: string | null;
         fullName: string;
         mobile: string;
         email?: string;
         brand?: VoucherBrand;
      }) => submitVoucherClaim(input),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: rewardsKey(userId) })
   });
}

/** Whether a past-due loan blocks voucher claims right now (re-checked each time the claim popup opens). */
export function useVouchersBlockedByOverdue(enabled = true) {
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   const query = useQuery({
      queryKey: ['friend-referrals', 'blocked-by-overdue', userId] as const,
      queryFn: getVouchersBlockedByOverdue,
      enabled: enabled && Boolean(userId) && isSupabaseBrowserConfigured(),
      staleTime: 0
   });
   return query.data === true;
}

/**
 * Credits a parked invite (from /invite/:code) once the visitor has an account. The code is cleared
 * on any definite answer from the server; network errors leave it for the next page load.
 */
export function usePendingInviteRedemption() {
   const queryClient = useQueryClient();
   const userId = useSelector((state: RootState) => state.auth.user?.id);
   const createdAt = useSelector((state: RootState) => state.auth.user?.createdAt);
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
