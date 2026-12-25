import { useEffect, useMemo, useRef, useState } from 'react';

import { useDispatch, useSelector } from 'react-redux';

import { usePace } from '@/hooks/usePace';

import { formatDate } from '@/utils/dateFormatters';
import { toNumber } from '@/utils/decimalHelpers';
import { calculateLenderDiversity } from '@/utils/diversityScore';
import { isOpenFundedLoan, isOpenOverdueLoan } from '@/utils/loanOverdue';

import { getNextCreditTier, getPastNextCreditTier, isLegacyJoiner, visibleCreditTiers } from '@/config/creditTiers';
import * as stagingTiers from '@/config/creditTiersStaging';
import { CREDIT_TIERS, getEffectiveCreditLimit, getFullLimitLoans, MAX_CREDIT_LIMIT } from '@/lib/creditLeveling';
import { isUserVerified } from '@/lib/isUserVerified';
import { useLadderLive } from '@/lib/ladderGate';
import { capUsableLimit, isPaceCapping } from '@/lib/pace';
import { fetchUser, isProfileLoaded } from '@/store/slices/authSlice';
import { getUserLoans } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import type { User } from '@/types/authTypes';
import type { Loan } from '@/types/loanTypes';
import type { CreditLevel, RoleType, StatsData } from '@/views/profile/components/tabs/types';

type CreditLevelInput = {
   user: User;
   loans: Loan[];
};

const DASHBOARD_REFRESH_INTERVAL_MS = 30_000;

const buildUnlockDate = (date?: string | null): string | undefined => {
   if (!date) return undefined;
   return formatDate(date);
};

/**
 * `ladderLive` = the ladder gate is open (src/lib/ladderGate.ts). Closed (the default) = today's website: the
 * level cards follow staging's tracks (joined before October 2026 = the old ladder) and staging's next step
 * (creditTiersStaging), which is what the server applies while the gate is closed.
 */
export const buildCreditLevels = ({ user, loans }: CreditLevelInput, ladderLive = false): CreditLevel[] => {
   const isVerified = isUserVerified(user);
   const currentLimit = getEffectiveCreditLimit(user.cs, isVerified);
   // Date each tier by the full-limit loan that unlocked it (same rule and recorded limits as leveling).
   // Tiers raised any other way (referral, admin) fall back to a generic date.
   const unlockedByTier = new Map<number, Loan>();
   getFullLimitLoans(loans).forEach((limitBefore, loan) => {
      if (limitBefore < MAX_CREDIT_LIMIT)
         unlockedByTier.set(getPastNextCreditTier(limitBefore, loan.repaidAt ?? loan.updatedAt, user.createdAt), loan);
   });

   const fallbackDate = buildUnlockDate(user.updatedAt || user.createdAt || new Date().toISOString());

   // The levels they have plus the next two: the whole ladder is a long row of locked cards (and would
   // show where it ends). A limit between levels ($20, $40 from before Nov 2026) gets its own card.
   // The steps shown are the steps they will really take: the old ladder only for legacy borrowers (joined
   // before 2026-09-01); everyone else, September 2026 joiners included, sees plain +$10.
   const tiers = visibleCreditTiers(
      isVerified ? currentLimit : CREDIT_TIERS[0],
      2,
      ladderLive ? (isLegacyJoiner(user.createdAt) ? 'A' : 'B') : stagingTiers.getCreditTrack(user.createdAt)
   );
   if (isVerified && !tiers.includes(currentLimit))
      tiers.splice(
         tiers.findIndex((t) => t > currentLimit),
         0,
         currentLimit
      );
   // The next step on their track (Track A, joined before October 2026, keeps the old ladder: $20 → $40); an
   // open full-limit loan funded before the Nov 14 switch keeps its promised old step.
   const openFullLimitLoan = loans.find(
      (loan) =>
         loan.loanStatus === 'Lent' && loan.repaymentStatus !== 'Paid' && !loan.refundedAt && toNumber(loan.loanAmount) >= currentLimit
   );
   const nextTier = (ladderLive ? getNextCreditTier : stagingTiers.getNextCreditTier)(currentLimit, user.createdAt, openFullLimitLoan?.fundedAt);
   if (isVerified && currentLimit < MAX_CREDIT_LIMIT && !tiers.includes(nextTier)) {
      const at = tiers.findIndex((t) => t > nextTier);
      tiers.splice(at < 0 ? tiers.length : at, 0, nextTier);
   }

   return tiers.map((amount) => {
      const isUnlocked = isVerified && amount <= currentLimit;
      const isCurrentLimit = isVerified && amount === currentLimit;
      const isNextTier = isVerified && amount === nextTier && currentLimit < MAX_CREDIT_LIMIT;
      const isMaxCredit = isUnlocked && amount === MAX_CREDIT_LIMIT;

      let unlockRequirement = '';
      let date: string | undefined = fallbackDate;
      let requestable = false;

      if (!isVerified) {
         unlockRequirement = 'Verify your identity to start borrowing';
         date = undefined;
      } else if (isUnlocked) {
         if (amount === CREDIT_TIERS[0]) {
            date = buildUnlockDate(user.createdAt) ?? fallbackDate;
         } else {
            const triggeringLoan = unlockedByTier.get(amount);
            date = buildUnlockDate(triggeringLoan?.repaidAt ?? triggeringLoan?.updatedAt) ?? fallbackDate;
         }
         requestable = isCurrentLimit;
      } else if (isNextTier) {
         unlockRequirement = `Borrow & repay the full $${currentLimit} to unlock`;
         date = undefined;
      } else {
         unlockRequirement = 'Locked';
         date = undefined;
      }

      return {
         id: `tier-${amount}`,
         amount,
         unlocked: isUnlocked,
         date,
         unlockRequirement,
         isMaxCredit,
         requestable
      };
   });
};

/**
 * Spec 6f: while my_pace's usable limit is below the stored one, no level card offers more than the usable
 * limit: "Request Loan" only on a card at or under it, and the next level's "Borrow & repay the full $X"
 * (X = the stored limit, which they can't request now) reads "Locked". Earned levels stay earned (the
 * milestones read them). No usable limit = the cards exactly as before.
 */
export const withUsableLimit = (levels: CreditLevel[], storedLimit: number, usableLimit: number | null | undefined): CreditLevel[] => {
   if (!isPaceCapping(storedLimit, usableLimit)) return levels;
   const usable = capUsableLimit(storedLimit, usableLimit);
   return levels.map((level) => ({
      ...level,
      requestable: Boolean(level.requestable) && level.amount <= usable,
      unlockRequirement: !level.unlocked && level.unlockRequirement?.startsWith('Borrow & repay the full') ? 'Locked' : level.unlockRequirement
   }));
};

export const useDashboardData = (activeRole: RoleType) => {
   const dispatch = useDispatch<AppDispatch>();
   const userId = useSelector((state: RootState) => state.auth.user.id);
   const user = useSelector((state: RootState) => state.auth.user);
   const gloanRequests = useSelector((state: RootState) => state.loans.loans.gloans || []);
   const userLoansFetchedFor = useSelector((state: RootState) => state.loans.userLoansFetchedFor);
   const userLoansFetchedAt = useSelector((state: RootState) => state.loans.userLoansFetchedAt);

   const userLoans = useMemo(() => {
      return gloanRequests.filter((loan) => (activeRole === 'borrower' ? loan.borrowerUser === userId : loan.lenderUser === userId));
   }, [gloanRequests, activeRole, userId]);

   const borrowerLoans = useMemo(() => {
      return gloanRequests.filter((loan) => loan.borrowerUser === userId);
   }, [gloanRequests, userId]);

   const hasCachedDashboardData = userLoansFetchedFor === userId || userLoans.length > 0;
   const hasFreshDashboardData =
      userLoansFetchedFor === userId && userLoansFetchedAt !== null && Date.now() - userLoansFetchedAt < DASHBOARD_REFRESH_INTERVAL_MS;
   const [isReady, setIsReady] = useState(() => Boolean(userId && hasCachedDashboardData));

   // While the app is still opening, the start-up check (AuthInitializer) is already reading this same
   // profile, so this screen does not ask for it as well. If that check ends without it, this screen asks.
   const isOpening = useSelector((state: RootState) => state.auth?.isAuthChecked === false);
   const isOpeningRef = useRef(isOpening);
   isOpeningRef.current = isOpening;
   const leftProfileToOpeningRef = useRef(false);
   useEffect(() => {
      if (isOpening || !leftProfileToOpeningRef.current) return;
      leftProfileToOpeningRef.current = false;
      if (userId && !isProfileLoaded(userId)) void dispatch(fetchUser());
   }, [dispatch, isOpening, userId]);

   useEffect(() => {
      if (!userId) {
         setIsReady(false);
         return;
      }

      if (hasCachedDashboardData) {
         setIsReady(true);
      } else {
         setIsReady(false);
      }

      if (hasFreshDashboardData) {
         return;
      }

      let cancelled = false;

      const stopWaiting = () => {
         window.removeEventListener('online', refreshAgain);
         document.removeEventListener('visibilitychange', refreshAgain);
      };

      const refreshData = async () => {
         leftProfileToOpeningRef.current = isOpeningRef.current;
         const [loansRead] = await Promise.allSettled([
            dispatch(getUserLoans({ userId })).unwrap(),
            isOpeningRef.current ? null : dispatch(fetchUser()).unwrap()
         ]);
         if (cancelled) return;
         setIsReady(true);
         // No signal: read again when it is back, or the screen keeps saying they have no loan to pay.
         if (loansRead.status === 'rejected') {
            window.addEventListener('online', refreshAgain);
            document.addEventListener('visibilitychange', refreshAgain);
         }
      };

      function refreshAgain() {
         if (document.visibilityState === 'hidden') return;
         stopWaiting();
         void refreshData();
      }

      void refreshData();

      return () => {
         cancelled = true;
         stopWaiting();
      };
   }, [dispatch, hasCachedDashboardData, hasFreshDashboardData, userId]);

   const loanArrays = useMemo(() => {
      const repayments = userLoans.filter((loan) => loan.repaymentStatus === 'Paid' && !loan.refundedAt);
      // Partly repaid loans are still active (and can still be overdue).
      const activeLoans = userLoans.filter((loan) => isOpenFundedLoan(loan));
      // Only a funded loan can be overdue: a request nobody funded has nothing to repay. Past due at
      // the same moment as everywhere else (src/utils/loanOverdue.ts), not at midnight UTC.
      const defaultedLoans = activeLoans.filter((loan) => isOpenOverdueLoan(loan));
      const pendingLoans = userLoans.filter((loan) => loan.loanStatus === 'Requested');

      return { repayments, activeLoans, defaultedLoans, pendingLoans };
   }, [userLoans]);

   const stats: StatsData = useMemo(() => {
      return {
         repayments: {
            count: loanArrays.repayments.length,
            total: loanArrays.repayments.reduce((sum, loan) => sum + toNumber(loan.repaidAmount), 0)
         },
         active: {
            count: loanArrays.activeLoans.length,
            total: loanArrays.activeLoans.reduce((sum, loan) => sum + toNumber(loan.loanAmount), 0)
         },
         defaulted: {
            count: loanArrays.defaultedLoans.length,
            total: loanArrays.defaultedLoans.reduce((sum, loan) => sum + toNumber(loan.loanAmount), 0)
         },
         pending: {
            count: loanArrays.pendingLoans.length,
            total: loanArrays.pendingLoans.reduce((sum, loan) => sum + toNumber(loan.loanAmount), 0)
         }
      };
   }, [loanArrays]);

   const lenderDiversityScore = useMemo(() => {
      if (activeRole === 'lender') return 0;
      const fundedLoans = userLoans.filter((loan) => loan.loanStatus === 'Lent');
      return calculateLenderDiversity(fundedLoans).score;
   }, [userLoans, activeRole]);

   const { pace } = usePace(activeRole === 'borrower' && isUserVerified(user));
   const paceLimit = pace?.limit ?? null;
   const ladderLive = useLadderLive(activeRole === 'borrower' && Boolean(userId));
   const creditLevels: CreditLevel[] = useMemo(
      () =>
         withUsableLimit(
            buildCreditLevels({ user, loans: borrowerLoans }, ladderLive),
            getEffectiveCreditLimit(user.cs, isUserVerified(user)),
            paceLimit
         ),
      [user, borrowerLoans, paceLimit, ladderLive]
   );

   return { stats, lenderDiversityScore, creditLevels, loanArrays, isReady };
};
