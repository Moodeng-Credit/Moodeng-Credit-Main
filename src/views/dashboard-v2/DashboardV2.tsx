import { useMemo, useState } from 'react';

import { useDispatch, useSelector } from 'react-redux';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';

import { AddEmailCard } from '@/components/account/AddEmailCard';
import { ConfirmEmailReminder } from '@/components/account/ConfirmEmailReminder';
import { ConnectFacebookLoginCard } from '@/components/account/ConnectFacebookLoginCard';
import { useCardsV2Enabled } from '@/components/cards2/flag';
import ContactLinesCard from '@/components/ContactLinesCard';
import GuidedTourPreview from '@/components/GuidedTourPreview';
import InfoNeededCard from '@/components/InfoNeeded';
import PaperQuestionsCard from '@/components/PaperQuestionsCard';
import OtherAccountCashout, { useOtherAccountCashout } from '@/components/OtherAccountCashout';
import VerifyYourselfModal from '@/components/verification/VerifyYourselfModal';

import { useIsBorrower } from '@/hooks/useIsBorrower';
import { useLimitCeilingState } from '@/hooks/useLimitCeiling';
import { useLimitGrowth } from '@/hooks/useLimitGrowth';
import { usePace } from '@/hooks/usePace';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { useVerificationJourney } from '@/hooks/useVerificationJourney';

import * as stagingTiers from '@/config/creditTiersStaging';
import { getIncomeNextLimit, getNextCreditTier, LADDER5_FROM } from '@/config/creditTiers';
import { countsFromAt } from '@/lib/creditLeveling';
import { myAgencySample } from '@/lib/agency/workerSample';
import { myRecordSample } from '@/lib/creditRecordSample';
import { loanRewardDueDate } from '@/lib/rewardDueDate';
import type { ClaimableVoucher } from '@/lib/friendReferrals';
import { recordGuidedTourEvent } from '@/lib/guidedTourEvents';
import { BORROWER_GUIDED_TOUR_ID, markGuidedTourCompleted, shouldShowGuidedTour } from '@/lib/guidedTourStorage';
import { useLadderLive } from '@/lib/ladderGate';
import { previewMonthGrowth } from '@/lib/limitGrowthPreview';
import { previewLimitWhy } from '@/lib/limitWhy';
import { isPreviewHost } from '@/lib/previewHost';
import { needsHomeScreenForPush } from '@/lib/push/webPushClient';
import { getVerificationUiState } from '@/lib/verificationUiState';
import { getUserLoans } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import WalletBalanceCard from '@/views/account/WalletBalanceCard';
import AddIncomeCard from '@/views/dashboard-v2/components/AddIncomeCard';
import AtTopCardV2 from '@/views/dashboard-v2/components/AtTopCardV2';
import {
   ConnectFacebookBanner,
   ConnectWalletBanner,
   TurnOnRemindersBanner,
   VerifyIdentityBanner,
   WithdrawBanner
} from '@/views/dashboard-v2/components/DashboardV2Banners';
import DashboardV2Hero from '@/views/dashboard-v2/components/DashboardV2Hero';
import { MilestonePopup, MilestoneStreakPopup } from '@/views/dashboard-v2/components/DashboardV2Popups';
import {
   LoanSummarySection,
   MilestonesSection,
   RewardsWaitingCard,
   UpcomingDuesSection
} from '@/views/dashboard-v2/components/DashboardV2Sections';
import ExtensionWarningCard from '@/views/dashboard-v2/components/ExtensionWarningCard';
import { buildFastRepayPreviewLoan, FastRepayCarousel, useFastRepayNotice } from '@/views/dashboard-v2/components/FastRepayNotice';
import HelpMoodengSayYes from '@/views/dashboard-v2/components/HelpMoodengSayYes';
import LimitSpinPrompt from '@/views/dashboard-v2/components/LimitSpinPrompt';
import LimitStaysCard from '@/views/dashboard-v2/components/LimitStaysCard';
import LimitWhyCard from '@/views/dashboard-v2/components/LimitWhyCard';
import MoneyNowHomeCard from '@/views/dashboard-v2/components/MoneyNowHomeCard';
import MyRecordCard from '@/views/dashboard-v2/components/MyRecordCard';
import PayFromPayCard from '@/views/dashboard-v2/components/PayFromPayCard';
import RatesAnnouncement from '@/views/dashboard-v2/components/RatesAnnouncement';
import ShowIncomeCard from '@/views/dashboard-v2/components/ShowIncomeCard';
import WhoIsThisCard from '@/views/dashboard-v2/components/WhoIsThisCard';
import WrongNetworkCard from '@/views/dashboard-v2/components/WrongNetworkCard';
import { findOpenFullLimitLoan } from '@/views/dashboard-v2/dashboardV2Model';
import { getVoucherState, OWN_VOUCHER } from '@/views/dashboard-v2/dashboardV2Model';
import DashboardV2PreviewBar from '@/views/dashboard-v2/DashboardV2Preview';
import { VoucherClaimPopup } from '@/views/dashboard-v2/DashboardV2Rewards';
import {
   capOldRuleNext,
   getTierOffer,
   type LadderRuleView,
   oldRuleRaiseCap,
   previewLadder,
   ruleForLoan,
   tierNextLimit
} from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Milestone } from '@/views/dashboard-v2/types';
import HomeRequestCard from '@/views/dashboard-v2/HomeRequestCard';
import { useDashboardV2Preview } from '@/views/dashboard-v2/useDashboardV2Preview';
import { STREAK_MIN_MILESTONES, type StreakMilestone, useWeeklyMilestoneStreak } from '@/views/dashboard-v2/useWeeklyMilestoneStreak';
import { PaceQuestCard } from '@/views/pace/PaceCards';
// Pandesal bakery hook: the basket chip (renders nothing unless the bakery is on).
// Play entry: the steady way into the fiesta games (renders nothing unless games or the hub are on).
import { PandesalBasketChip, useHeroEarnedLabel, useWornOutfit } from '@/views/pandesal/entry';
import TodayCard from '@/views/pandesal/TodayCard';
import DashboardStampStrip from '@/views/referral/sharkFighter/DashboardStampStrip';

// Mirrors the live dashboard's tour (the request board hands off with ?tour=1&requestBoardTourSteps=N).
const REQUEST_BOARD_TOUR_STEP_COUNT = 5;
const DASHBOARD_TOUR_STEPS = [
   {
      target: '[data-tour-target="dashboard-trust-score-heading"]',
      title: 'Trust & Pandesal',
      body: 'Feed Moodeng Pandesal to grow your trust: verifying, repaying on time and milestones earn it, and Moodeng grows from Rookie to Apex.',
      durationMs: 6500
   },
   {
      target: '[data-tour-target="dashboard-credit-level"]',
      title: 'Credit Level',
      body: 'Credit Level is your borrowing tier. Trust is what you build; Credit Level is what that trust unlocks.',
      durationMs: 7200
   },
   {
      target: '[data-tour-target="dashboard-milestones-heading"]',
      title: 'Milestones',
      body: 'Milestones are extra ways to earn Pandesal. Complete them to strengthen your profile and make moo-lenders more confident in your requests.',
      durationMs: 7600
   }
];

// Preview-only sample for ?streak=1 on dev / Vercel previews.
const SAMPLE_STREAK: StreakMilestone[] = [
   {
      id: 'first-loan-request',
      title: 'Post your first loan request',
      points: 10,
      completedAt: new Date(Date.now() - 3 * 864e5).toISOString()
   },
   { id: 'first-funded-loan', title: 'Get funded by a moo-lender', points: 15, completedAt: new Date(Date.now() - 864e5).toISOString() }
];

const streakSeenKey = (userId: string) => `moodeng:milestone-streak-seen:${userId}`;

const readSeenStreak = (userId: string): string | null => {
   try {
      return window.localStorage.getItem(streakSeenKey(userId));
   } catch {
      return null;
   }
};

const SKELETON_BLOCKS = [
   { id: 'banner', height: 64 },
   { id: 'milestones', height: 300 },
   { id: 'voucher', height: 81 },
   { id: 'summary', height: 123 },
   { id: 'dues', height: 113 }
];

/** Loading state: the sections keep their shape so the page doesn't jump when data lands. */
function DashboardV2Skeleton() {
   return (
      <div className="mt-[30px] flex flex-col gap-[30px] px-5" aria-busy="true" aria-label="Loading your dashboard">
         {SKELETON_BLOCKS.map(({ id, height }) => (
            <div key={id} className="animate-pulse rounded-[20px] bg-[#ece9f1] dark:bg-dv2-card" style={{ height }} />
         ))}
      </div>
   );
}

/**
 * The borrower dashboard (Figma "New Dashboard for Borrowers"): the live /dashboard, and the sample-data
 * previews (?state=…). With real data it also writes a little: a watched Limit Spin, the income answer, a
 * voucher "got it".
 */
export default function DashboardV2() {
   const navigate = useNavigate();
   const cardsV2 = useCardsV2Enabled();
   const { model, previewState, isReal, isSignedIn, isReady, language, previewSearch, previewParams } = useDashboardV2Preview();
   const [openMilestone, setOpenMilestone] = useState<DashboardV2Milestone | null>(null);
   const [isVerifyOpen, setIsVerifyOpen] = useState(false);
   // An ID already with Didit (in review, processing, unfinished, declined) goes to its status page:
   // the chooser starts a new paid Didit session, which also wipes the "in review" status.
   const verifyJourney = useVerificationJourney();
   const handleVerify = () => {
      if (verifyJourney.stage === 'id_with_didit') verifyJourney.go();
      else setIsVerifyOpen(true);
   };
   // Snapshot of the voucher being claimed: the rewards refetch after submitting removes it from `claimable`,
   // and the popup must stay open to show its thank-you screen.
   const [claimingVoucher, setClaimingVoucher] = useState<ClaimableVoucher | null>(null);
   const isLoading = isReal && !isReady;
   // Pandesal hook (contract CHANGES 32): the hero's number reads "N earned" while spending is on.
   const pandesalEarned = useHeroEarnedLabel();
   const heroEarnedLabel = isReal ? pandesalEarned : null;
   const wornOutfit = useWornOutfit();
   const heroOutfit = isReal ? wornOutfit : null;
   const isBorrower = useIsBorrower();
   const userId = useSelector((state: RootState) => state.auth.user?.id) ?? '';
   const authUser = useSelector((state: RootState) => state.auth.user);
   const dispatch = useDispatch<AppDispatch>();
   // Phone sign-ups are asked for an email only after their first loan request, so nothing slows
   // them down on the way there (they often do the whole thing inside Facebook's browser).
   const hasRequestedLoan = useSelector((state: RootState) =>
      (state.loans.loans.gloans || []).some((loan) => loan.borrowerUser === userId)
   );
   const allLoans = useSelector((state: RootState) => state.loans.loans.gloans);
   // Nothing to cash out here, but the same person's other account has money waiting (switch duplicate_account_help).
   const otherCashout = useOtherAccountCashout(
      isReal &&
         Boolean(userId) &&
         !(allLoans || []).some((loan) => loan.borrowerUser === userId && loan.loanStatus === 'Lent' && loan.repaymentStatus !== 'Paid')
   );
   const myLoans = useMemo(() => (allLoans || []).filter((loan) => loan.borrowerUser === userId), [allLoans, userId]);
   // In manual review — or declined — without a confirmed Facebook/WhatsApp line: point them to the
   // Facebook step, so the team can tell them the result (review) or talk them through it (declined).
   const verificationState = getVerificationUiState(authUser);
   const showConnectFacebook =
      isReal && (verificationState === 'review' || verificationState === 'declined') && !authUser?.hasVerifiedContact;
   const push = usePushNotifications(isReal ? userId : null);
   // Borrowers with something to repay who haven't allowed push. Only permission is checked (not the
   // subscription, which resolves asynchronously) so the card never flashes for someone who has it on.
   const remindersVariant = push.isSupported
      ? push.permission === 'denied'
         ? 'blocked'
         : push.permission === 'granted'
           ? null
           : 'enable'
      : needsHomeScreenForPush()
        ? 'home-screen'
        : null;
   const showRemindersBanner = isReal && model.dues.length > 0 && remindersVariant !== null;
   const [searchParams] = useSearchParams();
   const tourStepsParam = Number(searchParams.get('requestBoardTourSteps'));
   const requestBoardTourStepCount =
      Number.isInteger(tourStepsParam) && tourStepsParam > 0 ? tourStepsParam : REQUEST_BOARD_TOUR_STEP_COUNT;
   // The "Pay on time" card's limit line: repay a full-limit loan → this next limit.
   const payOnTimeLimit = model.creditLimit > 0 ? model.creditLimit : 0;
   // Income ceiling (2026-11-27): the next limit never goes past it; at it, the card says why and invites
   // proof of income. Preview: ?ceiling=35.
   // `ceilingKnown` is false while it loads (or after a failed read): until then we don't know which pay rule
   // is theirs, so the card shows facts only and the "before you repay" lesson stays closed.
   const { ceiling: liveCeiling, known: ceilingKnown } = useLimitCeilingState(isReal);
   const previewCeiling = previewParams && !isReal && searchParams.get('ceiling') ? Number(searchParams.get('ceiling')) : null;
   const ceiling = previewCeiling && Number.isFinite(previewCeiling) ? previewCeiling : (liveCeiling?.ceiling ?? null);
   // Their own growth rule, as the server told it (never worked out from the ceiling number). Preview:
   // ?mode=budget&budget=5&left=3&step=5&prizes=1,2 (their rule since the switch) or ?prior=spin (the first spin ladder).
   const ladder: LadderRuleView | null = previewParams && !isReal ? previewLadder(searchParams) : liveCeiling ? { ...liveCeiling } : null;
   const openFullLimitLoan = findOpenFullLimitLoan(myLoans, payOnTimeLimit);
   const openFullLimitFundedAt = openFullLimitLoan?.fundedAt ?? null;
   const rule = ruleForLoan(ladder, openFullLimitFundedAt);
   // A loan from before the switch keeps its rule, but a raise written after the switch is cut to their month
   // and their step (oldRuleRaiseCap). A +$10 loan counts from its 2nd half; a first-spin-ladder one now; with
   // no full-limit loan out, a loan taken today would be repaid after the switch (the safe side: cut already).
   const oldRuleWrittenAt = !openFullLimitLoan
      ? LADDER5_FROM
      : rule === 'step'
        ? Math.max(
             Date.now(),
             countsFromAt(openFullLimitLoan.fundedAt, loanRewardDueDate(openFullLimitLoan), openFullLimitLoan.dueTimezone)?.getTime() ?? 0
          )
        : Date.now();
   const oldRuleCap = rule === 'budget' ? null : oldRuleRaiseCap(ladder, oldRuleWrittenAt);
   // The ladder gate (src/lib/ladderGate.ts). CLOSED (or not known yet) = the server grows limits with
   // staging's code, so this card shows staging's numbers, rule line and card (creditTiersStaging,
   // NextLoanCardStaging), exactly as today's website. The sample previews keep the new card.
   const ladderLive = useLadderLive(isReal);
   const gateClosed = isReal && !ladderLive;
   // "+$1 per on-time repayment" (spec design-plus-one §3): the one gate. Null (off, not read, failed, gate closed) =
   // the dashboard as before. Preview: ?month=0|1|3 (with ?mode=budget… for "Your next loan").
   const nextDueForGrowth =
      [...model.dues].filter((due) => !due.isOverdue).sort((a, b) => a.daysRemaining - b.daysRemaining)[0] ?? model.dues[0];
   const limitGrowth = useLimitGrowth({
      enabled: isReal && ladderLive,
      preview:
         previewParams && !isReal
            ? previewMonthGrowth(searchParams.get('month'), nextDueForGrowth?.id ?? null, {
                 fullFrom: nextDueForGrowth?.rewardFrom,
                 dueDate: nextDueForGrowth?.deadline
              })
            : undefined
   });
   const stagingRawNextLimit = payOnTimeLimit
      ? stagingTiers.getNextCreditTier(payOnTimeLimit, authUser?.createdAt, openFullLimitFundedAt)
      : 0;
   const stagingNextLimit = payOnTimeLimit
      ? stagingTiers.getIncomeNextLimit(payOnTimeLimit, ceiling, authUser?.createdAt, openFullLimitFundedAt)
      : 0;
   const stagingLowIncome = stagingTiers.isLowIncomeLadder(ceiling, authUser?.createdAt);
   const rawNextLimit = gateClosed
      ? stagingRawNextLimit
      : payOnTimeLimit
        ? getNextCreditTier(payOnTimeLimit, authUser?.createdAt, openFullLimitFundedAt)
        : 0;
   // On their rule since the switch the next number (what a loan held into its 2nd half and paid on time
   // leads to) is only known when their step and what is left of the month are known; otherwise (and when
   // nothing is left) the card shows the limit they have.
   const tierNow =
      rule === 'budget'
         ? getTierOffer({
              limit: payOnTimeLimit,
              ceiling,
              budget: ladder?.budget,
              budgetLeft: ladder?.budgetLeft,
              step: ladder?.step,
              phase: 'full'
           })
         : null;
   // The quest (spec 6f): "Do one thing, earn a higher limit". Same my_pace read as the model's limit.
   const { pace } = usePace(isReal && model.isVerified);
   const payOnTimeNextLimit = !payOnTimeLimit
      ? 0
      : gateClosed
        ? stagingNextLimit
        : model.paceCapped
          ? // Below the stored limit right now: a loan at this limit does not grow it, so no next number.
            payOnTimeLimit
          : tierNow
            ? // A full-limit loan that is already late adds nothing on this rule: no next number while it is out.
              model.dues.some((due) => due.isOverdue && (due.principal ?? 0) >= payOnTimeLimit - 0.01)
               ? payOnTimeLimit
               : (tierNextLimit(payOnTimeLimit, tierNow) ?? payOnTimeLimit)
            : capOldRuleNext(
                 payOnTimeLimit,
                 getIncomeNextLimit(payOnTimeLimit, ceiling, authUser?.createdAt, openFullLimitFundedAt, rule),
                 oldRuleCap
              );
   // Header = the card: a loan out that's below their limit can't grow it, so show their limit, not a next one.
   // Same while their ceiling isn't known yet: the next number depends on it.
   const heroNextLimit = gateClosed
      ? // Staging's header, word for word.
        model.dues.length && !model.dues.some((due) => (due.principal ?? 0) >= payOnTimeLimit - 0.01)
         ? payOnTimeLimit
         : payOnTimeNextLimit
      : !ceilingKnown || (model.dues.length && !model.dues.some((due) => (due.principal ?? 0) >= payOnTimeLimit - 0.01))
        ? payOnTimeLimit
        : payOnTimeNextLimit;
   const atCeiling =
      Boolean(ceiling) &&
      liveCeiling?.source !== 'team' &&
      payOnTimeLimit > 0 &&
      payOnTimeLimit >= (ceiling ?? 0) &&
      rawNextLimit > payOnTimeLimit;
   const isRatesPreview = previewParams && searchParams.get('rates') === '1';
   const showTour = searchParams.has('tour') && shouldShowGuidedTour(BORROWER_GUIDED_TOUR_ID, userId, false);
   // "Before you repay" carousel for a loan funded under 48 hours ago. Preview: ?fast=1.
   const isFastPreview = previewParams && !isReal && searchParams.get('fast') === '1';
   const fastRepayLoans = useMemo(
      () => (isFastPreview ? [buildFastRepayPreviewLoan()] : isReal ? myLoans : []),
      [isFastPreview, isReal, myLoans]
   );
   const fastRepay = useFastRepayNotice({ loans: fastRepayLoans, isPreview: isFastPreview, growth: limitGrowth });
   const showFastRepay = fastRepay.isOpen && Boolean(fastRepay.notice) && !showTour && !openMilestone && !isVerifyOpen && !claimingVoucher;
   const ownVoucher = getVoucherState(model.rewards, OWN_VOUCHER, model.referralLoading);
   const waitingRewards = model.rewards.claimable;

   // Milestone streak: 2+ milestones in the last 7 days. Shown once per new set of milestones (so the
   // next milestone inside the week celebrates again), remembered per device.
   const weeklyStreak = useWeeklyMilestoneStreak(isReal);
   const isStreakPreview = isPreviewHost() && searchParams.get('streak') === '1';
   const streakMilestones = isStreakPreview ? SAMPLE_STREAK : weeklyStreak.milestones;
   const streakSignature = streakMilestones.map((milestone) => milestone.id).join(',');
   // Read at render time: the user id arrives after the first render, so a lazy initial state would miss it.
   const [dismissedStreak, setDismissedStreak] = useState<string | null>(null);
   const isStreakSeen = dismissedStreak === streakSignature || (Boolean(userId) && readSeenStreak(userId) === streakSignature);
   const showStreak =
      streakMilestones.length >= STREAK_MIN_MILESTONES &&
      (isStreakPreview || (Boolean(userId) && !isStreakSeen)) &&
      !showTour &&
      !openMilestone &&
      !isVerifyOpen &&
      !claimingVoucher &&
      !showFastRepay;
   const dismissStreak = () => {
      setDismissedStreak(streakSignature);
      try {
         window.localStorage.setItem(streakSeenKey(userId), streakSignature);
      } catch {
         // Storage blocked: it just shows again next visit.
      }
   };

   // Same as /dashboard: lenders have their own dashboard. Sample states stay viewable for the team.
   if (isReal && !isBorrower) {
      return <Navigate to="/lender/dashboard" replace />;
   }

   const milestonesAndVoucher = (
      <div className="flex flex-col" data-tour-target="dashboard-milestones-heading">
         <MilestonesSection
            model={model}
            allMilestonesHref={`/dashboard/milestones${previewSearch}`}
            onGet={setOpenMilestone}
            onClaim={() => setClaimingVoucher(ownVoucher.voucher)}
            rewardModeEnabled={isReal}
         />
         <div className="mt-3">
            <DashboardStampStrip preview={!isReal} onOpen={() => navigate('/affiliate')} />
         </div>
      </div>
   );

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto max-w-[440px] pb-28">
            {isPreviewHost() ? <DashboardV2PreviewBar previewState={previewState} isSignedIn={isSignedIn} language={language} /> : null}

            {/* The hero shows the usable limit (my_pace): on a cold load it waits with the sections, so the
                stored limit never flashes first. */}
            {isLoading ? (
               <div
                  className="h-[408px] w-full animate-pulse bg-[#ece9f1] dark:bg-dv2-card"
                  aria-busy="true"
                  aria-label="Loading your limit"
               />
            ) : (
               <DashboardV2Hero
                  key={`${previewState}-${model.tier}-${model.isVerified}-${model.creditLevel}`}
                  model={model}
                  showRealAvatar={isReal}
                  nextLimit={heroNextLimit}
                  // Pandesal hook: "N earned" while spending is on (null = unchanged).
                  pandesalEarnedLabel={heroEarnedLabel}
                  // Moodeng's wardrobe: the outfit she wears (null = unchanged).
                  outfit={heroOutfit}
                  // The ladder gate: closed = today's "your first $15 loan". Sample previews show the new copy.
                  ladderLive={!gateClosed}
                  // Sample states have no account to send anywhere, so they open the verify chooser instead.
                  onVerify={
                     isReal
                        ? () => {
                             if (!verifyJourney.isLoading) verifyJourney.go();
                          }
                        : () => setIsVerifyOpen(true)
                  }
               />
            )}

            {isLoading ? (
               <DashboardV2Skeleton />
            ) : (
               <div className="dv2-stack mt-[30px] flex flex-col gap-[30px]">
                  {/* USDC they sent on the wrong network (e.g. Ethereum): one tap brings it home (renders nothing otherwise). */}
                  {isReal ? <WrongNetworkCard language={language} /> : null}
                  {/* Their loan request: where it is and what is missing. Papers or a PDF password we still wait for, each with
                      its own button, when that card is off or doesn't already say it, then what our AI asks about a paper they sent
                      (renders nothing otherwise). */}
                  {isReal && userId ? (
                     <HomeRequestCard
                        key={userId}
                        language={language}
                        otherwise={<InfoNeededCard language={language} />}
                        questions={<PaperQuestionsCard language={language} />}
                        userId={userId}
                     />
                  ) : null}
                  {/* Nothing to cash out here, but money waits on the same person's other account (null when off). */}
                  {otherCashout ? <OtherAccountCashout info={otherCashout} lang={language} where="dashboard" className="mx-5" /> : null}
                  {/* A Limit Spin they haven't watched yet, one still waiting to open, or a raise waiting to be claimed. */}
                  {isReal ? <PandesalBasketChip className="mx-5 -mb-[18px]" /> : null}
                  {isReal ? <LimitSpinPrompt className="mx-5" /> : null}
                  {/* Why their limit didn't go up: paid late / a little late, or repaid too early = "Repaid early 🎉, play
                      to grow" with ONE gold Play now (2026-12-02: moved up here, it is the news right after a repayment). */}
                  {isReal || (previewParams && searchParams.has('limit')) ? (
                     <LimitStaysCard
                        language={language}
                        preview={!isReal}
                        previewLate={!isReal && searchParams.get('limit') === 'late'}
                        hideStays={Boolean(limitGrowth)}
                     />
                  ) : null}
                  {/* "Why didn't my limit go up?": one card with the reason for their last repayment and the next step (renders
                      nothing when it grew, or while the card above already explains it). Preview: ?why=top|small|…(&play=1) */}
                  {isReal ? (
                     <LimitWhyCard className="mx-5" language={language} />
                  ) : previewParams && searchParams.has('why') ? (
                     <LimitWhyCard
                        className="mx-5"
                        language={language}
                        preview={previewLimitWhy(searchParams.get('why'))}
                        previewCanPlay={searchParams.get('play') === '1'}
                     />
                  ) : null}
                  {/* "My record": how they repay, as the page they can share shows it (switch 'credit_record', off by default:
                      renders nothing until it is on for them). Preview: ?record=1|shared|new|late|overdue|rough|noid */}
                  {isReal ? (
                     <MyRecordCard className="mx-5" />
                  ) : previewParams && searchParams.has('record') ? (
                     <MyRecordCard className="mx-5" preview={myRecordSample(searchParams.get('record'))} />
                  ) : null}
                  {/* "Pay from your pay": her company takes each repayment from her pay (switch 'agency_flow', off by default:
                      renders nothing until it is on for her). Preview: ?agency=none|asked|on|empty|moved|nottaken|self|declined */}
                  {isReal ? (
                     <PayFromPayCard className="mx-5" />
                  ) : previewParams && searchParams.has('agency') ? (
                     <PayFromPayCard className="mx-5" preview={myAgencySample(searchParams.get('agency'))} />
                  ) : null}
                  {/* The daily Pandesal loop: renders nothing unless spending is on for them. */}
                  {isReal ? <TodayCard className="mx-5" growth={limitGrowth} /> : null}
                  {isReal ? <PaceQuestCard className="mx-5" quest={pace?.quest ?? null} language={language} /> : null}
                  {/* Instant-wallet borrowers' balance + Cash out (renders nothing otherwise), as on /dashboard. */}
                  {isReal ? (
                     <div className="px-5 empty:hidden">
                        <WalletBalanceCard />
                     </div>
                  ) : null}
                  {/* Phone sign-ups: add an email after the first loan request, then confirm it with a code. */}
                  {isReal && hasRequestedLoan ? <AddEmailCard /> : null}
                  {isReal ? <ConfirmEmailReminder placement="dashboard" /> : null}
                  {model.showWithdraw ? <WithdrawBanner onWithdraw={() => navigate('/withdraw')} /> : null}
                  {isReal && !showConnectFacebook ? <ContactLinesCard className="mx-5" /> : null}
                  {/* Existing accounts: attach Facebook so "Continue with Facebook" opens this account next time. */}
                  {isReal ? <ConnectFacebookLoginCard language={language} /> : null}
                  {showConnectFacebook ? (
                     <ConnectFacebookBanner
                        declined={verificationState === 'declined'}
                        language={language}
                        onConnect={() => navigate('/verify')}
                     />
                  ) : null}
                  {waitingRewards.length ? (
                     <RewardsWaitingCard claimable={waitingRewards} onClaim={() => setClaimingVoucher(waitingRewards[0])} />
                  ) : null}
                  {!model.isVerified ? <VerifyIdentityBanner onVerify={handleVerify} /> : null}
                  {model.showConnectWallet ? <ConnectWalletBanner onConnect={() => navigate('/onboarding/wallet')} /> : null}
                  {showRemindersBanner ? (
                     <TurnOnRemindersBanner
                        language={language}
                        variant={remindersVariant ?? 'enable'}
                        isBusy={push.isBusy}
                        onEnable={() => void push.enable()}
                     />
                  ) : null}
                  {/* Team added days to a loan as a one-time warning (loan_extensions.borrower_warning). Preview: ?extwarn=1 */}
                  {isReal || (previewParams && searchParams.has('extwarn')) ? (
                     <ExtensionWarningCard language={language} preview={!isReal} />
                  ) : null}
                  {/* Never answered the income question: one tap sets a limit that fits them (2026-11-27). The
                      Track A/B card is gone: borrowers only see their own next number. */}
                  {isReal && userId && model.isVerified && liveCeiling?.source === 'sign_up' && !liveCeiling.answered ? (
                     <AddIncomeCard userId={userId} language={language} />
                  ) : null}
                  {/* (At their top with cards v2, the at-the-top card below carries "Show my income": not both.) */}
                  {isReal && userId && !(cardsV2 && atCeiling) ? (
                     <ShowIncomeCard
                        userId={userId}
                        language={language}
                        verified={model.isVerified}
                        joinedAt={authUser?.createdAt}
                        hasOpenOverdueLoan={model.dues.some((due) => due.isOverdue)}
                     />
                  ) : null}
                  {/* cards v2 hook (switch cards_v2): at their own top, card A2/B4 replaces the note inside "Your next loan". */}
                  {cardsV2 && atCeiling ? (
                     <AtTopCardV2 limit={payOnTimeLimit} variant={ladder?.mode === 'budget' ? 'flag' : 'steps'} locale={language} />
                  ) : null}
                  {/* "Help Moodeng say yes" (switch evidence_dashboard, off by default): renders nothing and asks nothing while off. */}
                  {isReal && userId && model.isVerified ? <HelpMoodengSayYes userId={userId} language={language} /> : null}
                  {/* "Who is this?" (switch money_goes_ask, off by default): the server answers "off" and nothing renders. */}
                  {isReal && userId && model.isVerified ? <WhoIsThisCard userId={userId} language={language} /> : null}
                  {/* Anything to repay sits near the top, with the streak and what paying on time earns. */}
                  {model.dues.length ? (
                     <UpcomingDuesSection
                        model={model}
                        limit={payOnTimeLimit}
                        nextLimit={payOnTimeNextLimit}
                        atCeiling={atCeiling}
                        ladder={ladder}
                        ceiling={ceiling}
                        rulesKnown={ceilingKnown}
                        proofUntil={liveCeiling?.proofUntil ?? null}
                        staging={gateClosed ? { lowIncome: stagingLowIncome } : null}
                        growth={limitGrowth}
                        testAccount={authUser?.isTest === true}
                        onMoved={() => {
                           if (authUser?.id) void dispatch(getUserLoans({ userId: authUser.id }));
                        }}
                     />
                  ) : null}
                  {/* "A few questions about your money" (switch returning_card_home, off by default): under anything about a
                      due or late loan, never while locked to /repay. DEV preview: ?money=1 */}
                  {isReal && userId ? (
                     <MoneyNowHomeCard userId={userId} language={language} locked={model.dues.some((due) => due.isOverdue)} />
                  ) : import.meta.env.DEV && previewParams && searchParams.get('money') === '1' ? (
                     <MoneyNowHomeCard
                        userId="preview"
                        language={language}
                        locked={model.dues.some((due) => due.isOverdue)}
                        preview={{ known: { work: 'job', jobstart: 'gt12', rent: { mode: 'pay', amount: 3500 } } }}
                     />
                  ) : null}
                  {milestonesAndVoucher}
                  <LoanSummarySection model={model} />
                  {!model.dues.length ? (
                     <UpcomingDuesSection
                        model={model}
                        limit={payOnTimeLimit}
                        nextLimit={payOnTimeNextLimit}
                        atCeiling={atCeiling}
                        ladder={ladder}
                        ceiling={ceiling}
                        rulesKnown={ceilingKnown}
                        proofUntil={liveCeiling?.proofUntil ?? null}
                        staging={gateClosed ? { lowIncome: stagingLowIncome } : null}
                        growth={limitGrowth}
                        testAccount={authUser?.isTest === true}
                     />
                  ) : null}
                  {/* Play entry: last, below the limit/spin cards and every loan section (null when games + hub are off). */}
                  {/* The Today card (top) carries Play when Pandesal is on; no second Play card here. */}
               </div>
            )}
         </div>

         {openMilestone ? (
            <MilestonePopup
               milestone={openMilestone}
               isVerified={model.isVerified}
               onClose={() => setOpenMilestone(null)}
               onVerify={handleVerify}
               rewardModeEnabled={isReal}
               language={language}
            />
         ) : null}
         {/* Same "Verify Yourself" chooser as onboarding, Milestones, the loan form and Repay. */}
         <VerifyYourselfModal isOpen={isVerifyOpen} onClose={() => setIsVerifyOpen(false)} returnTo={`/dashboard${previewSearch}`} />
         {showTour ? (
            <GuidedTourPreview
               startImmediately={searchParams.get('tour') === '1' || searchParams.get('startTour') === '1'}
               onStepBack={() => {
                  const back = new URLSearchParams({
                     startTour: '1',
                     tour: '1',
                     tourStep: String(Math.max(requestBoardTourStepCount - 1, 0))
                  });
                  navigate(`/request-board?${back.toString()}`);
                  return true;
               }}
               onFinish={(reason) => {
                  markGuidedTourCompleted(BORROWER_GUIDED_TOUR_ID, userId);
                  void recordGuidedTourEvent({
                     eventType: reason === 'skip' ? 'skipped' : 'completed',
                     metadata: { path: '/dashboard', role: 'borrower' },
                     tourId: BORROWER_GUIDED_TOUR_ID,
                     userId
                  });
                  navigate('/request-board');
               }}
               stepOffset={requestBoardTourStepCount}
               totalSteps={requestBoardTourStepCount + DASHBOARD_TOUR_STEPS.length}
               steps={DASHBOARD_TOUR_STEPS}
            />
         ) : null}
         {showStreak ? (
            <MilestoneStreakPopup
               milestones={streakMilestones}
               language={language}
               onClose={dismissStreak}
               onSeeNext={() => {
                  dismissStreak();
                  navigate(`/dashboard/milestones${previewSearch}`);
               }}
            />
         ) : null}
         {/* Monthly "rates go down when we all repay" card: once a month, swipe or tap to close. */}
         {isReal || isRatesPreview ? (
            <RatesAnnouncement
               language={language}
               userId={userId}
               preview={!isReal || isRatesPreview}
               blocked={showTour || showStreak || showFastRepay || Boolean(openMilestone) || isVerifyOpen || Boolean(claimingVoucher)}
            />
         ) : null}
         {showFastRepay && fastRepay.notice ? (
            <FastRepayCarousel locale={fastRepay.locale} notice={fastRepay.notice} onClose={fastRepay.close} where="dashboard" />
         ) : null}
         {claimingVoucher ? (
            <VoucherClaimPopup voucher={claimingVoucher} isPreview={!isReal} onClose={() => setClaimingVoucher(null)} />
         ) : null}
      </div>
   );
}
