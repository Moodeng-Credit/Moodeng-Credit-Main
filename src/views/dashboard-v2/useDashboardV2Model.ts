import { useEffect, useMemo } from 'react';

import { useDispatch, useSelector } from 'react-redux';

import { useFriendReferrals } from '@/hooks/useFriendReferrals';
import { usePace } from '@/hooks/usePace';
import { useRecordedMilestones } from '@/hooks/useRecordedMilestones';
import { useVerificationStatusSync } from '@/hooks/useVerificationStatusSync';
import { useWalletLast } from '@/hooks/useWalletLast';

import { calculateDaysBetween, parseDateSafely } from '@/utils/dateFormatters';
import { toNumber } from '@/utils/decimalHelpers';

import { getBorrowerUsedCreditAmount } from '@/lib/borrowerCreditUsage';
import { isPaidToScammer } from '@/lib/paidScammerHold';
import { getEffectiveCreditLimit } from '@/lib/creditLeveling';
import { isUserVerified } from '@/lib/isUserVerified';
import { useLadderLive } from '@/lib/ladderGate';
import { capUsableLimit } from '@/lib/pace';
import { getDaysUntilDueDay, getDueDayEnd, getLoanTimezone, getRewardFromAt } from '@/lib/loanDeadline';
import { loanRewardDueDate } from '@/lib/rewardDueDate';
import { borrowerRemaining } from '@/lib/feeDiscount';
import { currentDueDate, currentMilestone } from '@/lib/repaymentSchedule';
import { getBaseWalletLockStatus } from '@/lib/walletProvider';
import { fetchUserProfiles } from '@/store/slices/authSlice';
import type { AppDispatch, RootState } from '@/store/store';
import {
   getCreditLevelProgress,
   getMoodengMood,
   getMoodengTier,
   getNextTierGoal,
   toDashboardV2MilestoneList,
   toDashboardV2Milestones
} from '@/views/dashboard-v2/dashboardV2Model';
import type { DashboardV2Due, DashboardV2Model } from '@/views/dashboard-v2/types';
import { buildReputationMilestones, getBorrowerLoans } from '@/views/dashboard/dashboardHelpers';
import { useMilestonePointAwards } from '@/views/dashboard/useMilestonePointAwards';
import { useTrustPointTotal } from '@/views/dashboard/useTrustPointTotal';
import { useDashboardData } from '@/views/profile/components/tabs/useDashboardData';

/** Read-only: builds the new dashboard's view model from the same sources as `/dashboard`. */
export function useDashboardV2Model(): { model: DashboardV2Model; isSignedIn: boolean; isReady: boolean } {
   const dispatch = useDispatch<AppDispatch>();
   useVerificationStatusSync();
   const user = useSelector((state: RootState) => state.auth.user);
   const userProfiles = useSelector((state: RootState) => state.auth.userProfiles);
   const gloanRequests = useSelector((state: RootState) => state.loans.loans.gloans || []);
   const { stats, creditLevels, loanArrays, isReady } = useDashboardData('borrower');
   const isSignedIn = Boolean(user?.id);
   const isVerified = isUserVerified(user);
   const { inviteCode, rewards, error: referralError, isLoading: referralLoading } = useFriendReferrals(isSignedIn);
   const { pointsTotal } = useTrustPointTotal({ userId: user.id, fallbackPoints: 0, enabled: isSignedIn && isVerified });
   // The usable limit (spec 6f): my_pace on every dashboard load. No answer = the stored limit, as before.
   // Until that read answers (known), the dashboard stays in its loading state and promises no next limit.
   const { pace, known: paceKnown } = usePace(isSignedIn && isVerified);
   const paceLimit = pace?.limit ?? null;
   // The ladder gate (src/lib/ladderGate.ts): closed = the level hint reads as on today's website.
   const ladderLive = useLadderLive(isSignedIn);

   const borrowerLoans = useMemo(() => getBorrowerLoans(gloanRequests, user.id), [gloanRequests, user.id]);
   // Same rule as the live dashboard's "Withdraw your USDC" button.
   const hasFundedLoan = gloanRequests.some((loan) => loan.borrowerUser === user.id && loan.loanStatus === 'Lent');
   // Wallet last: no "connect a wallet" nudge before their first request — the loan form makes it.
   const { walletLast } = useWalletLast();

   const dueLoans = useMemo(() => {
      const overdueIds = new Set(loanArrays.defaultedLoans.map((loan) => loan.id));
      return [...loanArrays.activeLoans, ...loanArrays.defaultedLoans]
         .filter((loan, index, all) => all.findIndex((candidate) => candidate.id === loan.id) === index)
         .filter((loan) => !isPaidToScammer(loan))
         .map((loan) => ({ loan, isOverdue: overdueIds.has(loan.id) }))
         .sort((a, b) => {
            if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
            return parseDateSafely(currentDueDate(a.loan)).getTime() - parseDateSafely(currentDueDate(b.loan)).getTime();
         });
   }, [loanArrays.activeLoans, loanArrays.defaultedLoans]);

   const missingLenderIds = useMemo(
      () =>
         [...new Set(dueLoans.map(({ loan }) => loan.lenderUser).filter(Boolean))].filter(
            (lenderId): lenderId is string => typeof lenderId === 'string' && !userProfiles[lenderId]
         ),
      [dueLoans, userProfiles]
   );

   useEffect(() => {
      if (missingLenderIds.length === 0) return;
      dispatch(fetchUserProfiles(missingLenderIds)).catch(() => undefined);
   }, [dispatch, missingLenderIds]);

   const recordedMilestones = useRecordedMilestones(user.id, isSignedIn);
   const sharedMilestones = useMemo(
      () => buildReputationMilestones({ creditLevels, borrowerLoans, isVerified, recordedCompletionIds: recordedMilestones }),
      [borrowerLoans, creditLevels, isVerified, recordedMilestones]
   );
   // Same as the live dashboard: unlocked milestones are recorded server-side (the RPC re-checks
   // each rule), which is what actually awards their Pandesal.
   useMilestonePointAwards({ userId: user.id, milestones: sharedMilestones, enabled: isSignedIn && isReady });

   const model = useMemo<DashboardV2Model>(() => {
      const pandesal = isVerified ? pointsTotal : 0;
      const storedLimit = getEffectiveCreditLimit(user.cs, isVerified);
      const creditLimit = capUsableLimit(storedLimit, paceLimit);
      // Same expiry-aware helper and loan set as the Request Board, which enforces the limit: unpaid funded
      // loans plus open (unexpired) requests.
      const creditInUse = Math.min(getBorrowerUsedCreditAmount(borrowerLoans), creditLimit);
      // Progress stays on the stored limit (it only feeds the level number and the unverified hint).
      const credit = getCreditLevelProgress({
         creditLimit: storedLimit,
         isVerified,
         loans: borrowerLoans,
         joinedAt: user.createdAt,
         ladderLive
      });
      const dues: DashboardV2Due[] = dueLoans.map(({ loan, isOverdue }) => {
         const lender = loan.lenderUser ? userProfiles[loan.lenderUser] : undefined;
         // Split loan (2 payments): the row is the next payment — its amount and its day.
         const nextPayment = currentMilestone(loan);
         const dueDay = currentDueDate(loan);
         return {
            id: loan.id,
            // What's still owed (principal + interest − already repaid), not the amount borrowed.
            // (less an attached fee discount: src/lib/feeDiscount.ts)
            amount: nextPayment ? Math.min(nextPayment.amountLeft, borrowerRemaining(loan)) : borrowerRemaining(loan),
            // Calendar days in the borrower's zone: 0 = due today, negative = overdue.
            daysRemaining: getDaysUntilDueDay(dueDay, getLoanTimezone(loan)),
            deadline: getDueDayEnd(dueDay, getLoanTimezone(loan)).toISOString(),
            rewardFrom: loan.fundedAt ? (getRewardFromAt(loan.fundedAt, loanRewardDueDate(loan), getLoanTimezone(loan))?.toISOString() ?? null) : null,
            finalDeadline: getDueDayEnd(loan.dueDate, getLoanTimezone(loan)).toISOString(),
            zone: getLoanTimezone(loan),
            // For the "Your next loan" card: the 48-hour floor and whether it's a full-limit loan.
            fundedAt: loan.fundedAt ?? null,
            principal: toNumber(loan.loanAmount),
            lenderName: lender?.displayName || lender?.username || 'a moo-lender',
            isOverdue
         };
      });

      return {
         firstName: user.displayName?.split(' ')[0] || user.username?.split(' ')[0] || 'there',
         daysLive: user.createdAt ? calculateDaysBetween(parseDateSafely(user.createdAt), new Date()) : 0,
         isVerified,
         pandesal,
         tier: getMoodengTier(pandesal),
         mood: getMoodengMood({
            isVerified,
            hasUnpaidFundedLoan: loanArrays.activeLoans.length > 0,
            hasRepaidLoan: loanArrays.repayments.length > 0,
            hasOverdueLoan: loanArrays.defaultedLoans.length > 0
         }),
         creditLevel: credit.level,
         creditLimit,
         paceCapped: creditLimit < storedLimit || !paceKnown,
         creditInUse,
         creditHint: credit.hint,
         showConnectWallet: !getBaseWalletLockStatus(user).isConfirmedBorrowerWallet && !(walletLast && borrowerLoans.length === 0),
         showWithdraw: hasFundedLoan && !getBaseWalletLockStatus(user).isConfirmedOpenfort,
         milestones: toDashboardV2Milestones(sharedMilestones),
         allMilestones: toDashboardV2MilestoneList(sharedMilestones),
         pandesalGoal: getNextTierGoal(pandesal),
         referralCode: inviteCode,
         referralUnavailable: Boolean(referralError),
         referralLoading,
         rewards,
         summary: {
            repaymentsTotal: stats.repayments.total,
            active: stats.active.total,
            pending: stats.pending.total,
            defaulted: stats.defaulted.total
         },
         dues,
         paidToScammer: borrowerLoans.some(isPaidToScammer),
         hasOverdue: dues.some((due) => due.isOverdue),
         insightsHref: user.username ? `/user/${encodeURIComponent(user.username)}#loan-summary` : '/dashboard'
      };
   }, [
      borrowerLoans,
      dueLoans,
      hasFundedLoan,
      inviteCode,
      isVerified,
      ladderLive,
      loanArrays,
      paceKnown,
      paceLimit,
      pointsTotal,
      referralError,
      referralLoading,
      rewards,
      sharedMilestones,
      stats,
      user,
      userProfiles,
      walletLast
   ]);

   return { model, isSignedIn, isReady: isReady && paceKnown };
}
