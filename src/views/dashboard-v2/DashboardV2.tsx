import { type ReactNode, startTransition, useCallback, useMemo, useState } from 'react';

import { useDispatch, useSelector } from 'react-redux';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';

import LoansNotLoaded from '@/components/LoansNotLoaded';
import { AddEmailCard } from '@/components/account/AddEmailCard';
import { ConfirmEmailReminder } from '@/components/account/ConfirmEmailReminder';
import { ConnectFacebookLoginCard } from '@/components/account/ConnectFacebookLoginCard';
import { usePhoneOnlyAccount } from '@/components/account/usePhoneOnlyAccount';
import { useCardsV2Enabled } from '@/components/cards2/flag';
import ContactLinesCard from '@/components/ContactLinesCard';
import GuidedTourPreview from '@/components/GuidedTourPreview';
import InfoNeededCard from '@/components/InfoNeeded';
import NextStepCard from '@/components/NextStepCard';
import ApplicationTrack from '@/components/track/ApplicationTrack';
import OtherAccountCashout, { useOtherAccountCashout } from '@/components/OtherAccountCashout';
import PaperQuestionsCard from '@/components/PaperQuestionsCard';
import ReservedSlot from '@/components/ReservedSlot';
import VerifyYourselfModal from '@/components/verification/VerifyYourselfModal';

import { useBorrowAgain } from '@/hooks/useBorrowAgain';
import { useIncomeDocFacts } from '@/hooks/useIncomeDocRequirement';
import { useIsBorrower } from '@/hooks/useIsBorrower';
import { useLimitCeilingState } from '@/hooks/useLimitCeiling';
import { useLimitGrowth } from '@/hooks/useLimitGrowth';
import { useNextStep } from '@/hooks/useNextStep';
import { useOldLoanPlan } from '@/hooks/useOldLoanPlan';
import { usePace } from '@/hooks/usePace';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { useVerificationJourney } from '@/hooks/useVerificationJourney';

import * as stagingTiers from '@/config/creditTiersStaging';
import { getNextCreditTier } from '@/config/creditTiers';
import { useLocalization } from '@/i18n';
import { shouldShowCashOutTab } from '@/lib/bottomNavCashOut';
import { myAgencySample } from '@/lib/agency/workerSample';
import { myRecordSample } from '@/lib/creditRecordSample';
import type { ClaimableVoucher } from '@/lib/friendReferrals';
import { recordGuidedTourEvent } from '@/lib/guidedTourEvents';
import { BORROWER_GUIDED_TOUR_ID, markGuidedTourCompleted, shouldShowGuidedTour } from '@/lib/guidedTourStorage';
import { incomeDocUnread } from '@/lib/incomeDocSteps';
import { isLikelyPhilippines } from '@/lib/isLikelyPhilippines';
import { useLadderLive } from '@/lib/ladderGate';
import { previewMonthGrowth } from '@/lib/limitGrowthPreview';
import { previewLimitWhy } from '@/lib/limitWhy';
import { type TrackPlace, trackState } from '@/lib/applicationTrack';
import { homeStatusCard, isCallStep, nextStepCard } from '@/lib/nextStepModel';
import { isNextStepSample, NEXT_STEP_SAMPLE_NOW, NEXT_STEP_SAMPLES } from '@/lib/nextStepSamples';
import { oldLoanSample } from '@/lib/oldLoanPlan';
import { isPreviewHost } from '@/lib/previewHost';
import { needsHomeScreenForPush } from '@/lib/push/webPushClient';
import { useUsdcRate } from '@/lib/useUsdcRate';
import { getVerificationUiState } from '@/lib/verificationUiState';
import { getUserLoans } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import WalletBalanceCard from '@/views/account/WalletBalanceCard';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import ClaimCardPreview from '@/views/dashboard-v2/ClaimCardPreview';
import AddIncomeCard from '@/views/dashboard-v2/components/AddIncomeCard';
import AtTopCardV2 from '@/views/dashboard-v2/components/AtTopCardV2';
import {
   ConnectFacebookBanner,
   ConnectWalletBanner,
   TurnOnRemindersBanner,
   WithdrawBanner
} from '@/views/dashboard-v2/components/DashboardV2Banners';
import DashboardV2Hero from '@/views/dashboard-v2/components/DashboardV2Hero';
import { MilestonePopup, MilestoneStreakPopup } from '@/views/dashboard-v2/components/DashboardV2Popups';
import { RewardsWaitingCard } from '@/views/dashboard-v2/components/DashboardV2Sections';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import ExtensionWarningCard from '@/views/dashboard-v2/components/ExtensionWarningCard';
import { buildFastRepayPreviewLoan, FastRepayCarousel, useFastRepayNotice } from '@/views/dashboard-v2/components/FastRepayNotice';
import HelpMoodengSayYes from '@/views/dashboard-v2/components/HelpMoodengSayYes';
import HomeLimitDial from '@/views/dashboard-v2/components/HomeLimitDial';
import LimitSpinPrompt from '@/views/dashboard-v2/components/LimitSpinPrompt';
import LimitStaysCard from '@/views/dashboard-v2/components/LimitStaysCard';
import LimitWhyCard from '@/views/dashboard-v2/components/LimitWhyCard';
import MoneyNowHomeCard from '@/views/dashboard-v2/components/MoneyNowHomeCard';
import MoreCard from '@/views/dashboard-v2/components/MoreCard';
import MyRecordCard from '@/views/dashboard-v2/components/MyRecordCard';
import OldLoanCard from '@/views/dashboard-v2/components/OldLoanCard';
import PayBlock from '@/views/dashboard-v2/components/PayBlock';
import PayFromPayCard from '@/views/dashboard-v2/components/PayFromPayCard';
import RatesAnnouncement from '@/views/dashboard-v2/components/RatesAnnouncement';
import ShowIncomeCard from '@/views/dashboard-v2/components/ShowIncomeCard';
import WhoIsThisCard from '@/views/dashboard-v2/components/WhoIsThisCard';
import WrongNetworkCard from '@/views/dashboard-v2/components/WrongNetworkCard';
import { CurrentLimitProvider } from '@/views/dashboard-v2/currentLimit';
import { findOpenFullLimitLoan } from '@/views/dashboard-v2/dashboardV2Model';
import { getVoucherState, OWN_VOUCHER } from '@/views/dashboard-v2/dashboardV2Model';
import DashboardV2PreviewBar from '@/views/dashboard-v2/DashboardV2Preview';
import { VoucherClaimPopup } from '@/views/dashboard-v2/DashboardV2Rewards';
import { homeCopy, homeLocale } from '@/views/dashboard-v2/homeCopy';
import HomeRequestCard, { useHomeRequest } from '@/views/dashboard-v2/HomeRequestCard';
import { dayWords, getLimitLine, moneyGoesFirst, proofEndsOn, showsConnectWallet } from '@/views/dashboard-v2/homeRules';
import { type LadderRuleView, previewLadder } from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Milestone } from '@/views/dashboard-v2/types';
import { useDashboardV2Preview } from '@/views/dashboard-v2/useDashboardV2Preview';
import { STREAK_MIN_MILESTONES, type StreakMilestone, useWeeklyMilestoneStreak } from '@/views/dashboard-v2/useWeeklyMilestoneStreak';
import { PaceQuestCard } from '@/views/pace/PaceCards';
// Pandesal bakery hook: the basket chip (renders nothing unless the bakery is on).
// Play entry: the steady way into the fiesta games (renders nothing unless games or the hub are on).
import { PandesalBasketChip, useDressedDoll, useHeroEarnedLabel, usePlaceDoor, useWornOutfit } from '@/views/pandesal/entry';
import { pdlLang } from '@/views/pandesal/strings';
import TodayCard from '@/views/pandesal/TodayCard';
import { useZooOnHome } from '@/views/pandesal/zoo/useZooGift';
import { ZooArrival } from '@/views/pandesal/zoo/ZooCardLazy';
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
      title: 'Your limit',
      body: 'This is how much you can borrow right now. The line shows how much of it is free.',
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
   { id: 'pay', height: 236 },
   { id: 'card', height: 81 },
   { id: 'more', height: 300 }
];

/** Loading state: the scene, the dial and the sections keep their shape so the page doesn't jump when data lands. */
function DashboardV2Skeleton() {
   return (
      <div aria-busy="true" aria-label="Loading your dashboard">
         {/* The real scene (it is the same for everyone), so its picture loads while the numbers do. */}
         <div className="relative h-[244px] w-full overflow-hidden bg-[#ece9f1] dark:bg-dv2-card">
            <DesignImage
               src={DASHBOARD_V2_ASSETS.heroBackground}
               width={880}
               height={828}
               fetchPriority="high"
               className="absolute left-0 top-[-40px] h-[414px] w-full object-cover dark:brightness-[0.85]"
            />
         </div>
         <Sheet>
            <div className="mx-auto h-[214px] w-full max-w-[280px] animate-pulse rounded-[28px] bg-white/60 dark:bg-dv2-card" />
         </Sheet>
         <div className="mt-4 flex flex-col gap-4 px-5">
            {SKELETON_BLOCKS.map(({ id, height }) => (
               <div key={id} className="animate-pulse rounded-[20px] bg-[#ece9f1] dark:bg-dv2-card" style={{ height }} />
            ))}
         </div>
      </div>
   );
}

/** The page's sheet: it slides over the bottom of the scene and holds the limit. */
function Sheet({ children }: { children: ReactNode }) {
   return (
      <div className="relative -mt-[22px] rounded-t-[28px] bg-dv2-page bg-[linear-gradient(180deg,var(--dv2-sheet)_0,transparent_150px)] px-5 pt-3.5 [--dv2-sheet:#efeaff] dark:[--dv2-sheet:#2a2042]">
         {children}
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
   const { locale } = useLocalization();
   const { model, previewState, isReal, isSignedIn, isReady, language, previewSearch, previewParams } = useDashboardV2Preview();
   const [openMilestone, setOpenMilestone] = useState<DashboardV2Milestone | null>(null);
   const [isVerifyOpen, setIsVerifyOpen] = useState(false);
   // The four Moodeng stages behind the chip in the scene. The guided tour's Trust stop opens them itself.
   const [tiersOpen, setTiersOpen] = useState(false);
   // The press is drawn first, the big sheet right after it.
   const showTiers = useCallback((open: boolean) => startTransition(() => setTiersOpen(open)), []);
   const openTiersForTour = useCallback((step: number) => setTiersOpen(step === 0), []);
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
   const dressedDoll = useDressedDoll();
   const placeDoor = usePlaceDoor();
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
   const loansError = useSelector((state: RootState) => state.loans?.error);
   const loansReadFor = useSelector((state: RootState) => state.loans?.userLoansFetchedFor);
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
   const pageLocale = homeLocale(language, locale);
   const copy = homeCopy(pageLocale);
   const phpRate = useUsdcRate('php');
   // Their old loan is being closed for them, $1 with each new loan. Null for everyone else. Preview: ?oldloan=offered|active|sign.
   const liveOldLoan = useOldLoanPlan(isReal && Boolean(userId));
   // "Your next step": where they are and the one next thing, for everyone with nothing to pay (one small read, nothing
   // written). Home shows ONE status card: "Your request" when a request is in motion, else this one (homeStatusCard).
   // Preview: ?next=reading (ids: nextStepSamples).
   const homeRequest = useHomeRequest(isReal && userId ? userId : null);
   const nextSample = previewParams && !isReal ? searchParams.get('next') : null;
   const nextRead = useNextStep(
      isReal && userId && (!model.isVerified || !model.dues.length) ? userId : null,
      isNextStepSample(nextSample) ? NEXT_STEP_SAMPLES[nextSample] : undefined
   );
   const oldLoan = previewParams && !isReal && searchParams.has('oldloan') ? oldLoanSample(searchParams.get('oldloan')) : liveOldLoan;
   const inPhilippines = useMemo(() => isLikelyPhilippines(), []);
   const pesos = inPhilippines ? (usd: number) => `₱${Math.round(usd * phpRate.value).toLocaleString()}` : null;
   const payOnTimeLimit = model.creditLimit > 0 ? model.creditLimit : 0;
   // Income ceiling (2026-11-27): at it, the at-the-top card invites proof of income. Preview: ?ceiling=35.
   const { ceiling: liveCeiling } = useLimitCeilingState(isReal);
   const previewCeiling = previewParams && !isReal && searchParams.get('ceiling') ? Number(searchParams.get('ceiling')) : null;
   const ceiling = previewCeiling && Number.isFinite(previewCeiling) ? previewCeiling : (liveCeiling?.ceiling ?? null);
   // Their own growth rule, as the server told it (never worked out from the ceiling number). Preview:
   // ?mode=budget&budget=5&left=3&step=5&prizes=1,2 (their rule since the switch) or ?prior=spin (the first spin ladder).
   const ladder: LadderRuleView | null = previewParams && !isReal ? previewLadder(searchParams) : liveCeiling ? { ...liveCeiling } : null;
   const openFullLimitLoan = findOpenFullLimitLoan(myLoans, payOnTimeLimit);
   const openFullLimitFundedAt = openFullLimitLoan?.fundedAt ?? null;
   // The ladder gate (src/lib/ladderGate.ts). CLOSED (or not known yet) = the server grows limits with
   // staging's code: nothing is said about the limit growing, and "at the top" is read from staging's numbers.
   const ladderLive = useLadderLive(isReal);
   const gateClosed = isReal && !ladderLive;
   // "+$1 per on-time repayment" (spec design-plus-one §3): the one gate. Null (off, not read, failed, gate closed) =
   // the dashboard as before. Preview: ?month=0|1|3 (3 = this month's growth is used up: no limit line).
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
   const rawNextLimit = gateClosed
      ? stagingRawNextLimit
      : payOnTimeLimit
        ? getNextCreditTier(payOnTimeLimit, authUser?.createdAt, openFullLimitFundedAt)
        : 0;
   // The quest (spec 6f): "Do one thing, earn a higher limit". Same my_pace read as the model's limit.
   const { pace } = usePace(isReal && model.isVerified);
   const atCeiling =
      Boolean(ceiling) &&
      liveCeiling?.source !== 'team' &&
      payOnTimeLimit > 0 &&
      payOnTimeLimit >= (ceiling ?? 0) &&
      rawNextLimit > payOnTimeLimit;
   const anyLate = model.dues.some((due) => due.isOverdue);
   // "Request a loan": only while the server says a request would be taken right now (public.my_borrow_again).
   const canRequest =
      useBorrowAgain({
         enabled: model.isVerified && !model.dues.length && !isLoading,
         loanId: 'home',
         preview: isReal ? undefined : model.creditLimit
      }) !== null;
   // Their ID check is in review, unfinished or declined: "Get verified" opens it, and it comes before any request.
   const idWithDidit = isReal && verifyJourney.stage === 'id_with_didit';
   // An unsent request whose paper nobody has read yet: the form would stop it at the end, so the card says it is with us.
   const unsentRead = nextRead.read?.on === true && nextRead.read.step === 'finish_request' ? nextRead.read : null;
   const incomeFacts = useIncomeDocFacts(isReal && unsentRead !== null);
   const papersUnread = isReal && unsentRead !== null && incomeDocUnread(unsentRead.amount ?? 1, incomeFacts);
   // Not asked yet: no card for a moment, so "Reloan now" never turns into "we are checking".
   const askingFacts = isReal && unsentRead !== null && !incomeFacts.known;
   const nextCard = nextStepCard(askingFacts ? null : nextRead.read, {
      again: isReal ? myLoans.some((loan) => loan.loanStatus === 'Lent') : searchParams.get('again') === '1',
      papersUnread,
      verified: model.isVerified,
      // Before they are verified the form itself decides; after, only while a request would be taken right now.
      canRequest: !model.isVerified || canRequest,
      idWithDidit,
      ...(isNextStepSample(nextSample) ? { now: NEXT_STEP_SAMPLE_NOW } : {})
   });
   // The call comes before their request: a request they never sent waits, and nothing here opens the form.
   const callFirst = isCallStep(nextCard) && homeRequest.view.read?.request?.stage !== 'sent';
   const shownRequest = callFirst ? { ...homeRequest, shows: false } : homeRequest;
   const statusCard = homeStatusCard(
      nextCard,
      !isReal ? 'none' : shownRequest.shows ? 'shows' : !homeRequest.known ? undefined : homeRequest.putAway ? 'put_away' : 'none'
   );
   // Late: paying is the one next thing.
   const nextOnHome = statusCard === 'next' && !anyLate ? nextCard : null;
   // The whole way to a first loan, on one line above that card. Preview: ?next=reading&from=1 (the stop seen last).
   const track = trackState(nextOnHome, { verified: model.isVerified });
   const trackFrom = previewParams && !isReal && searchParams.get('from') ? (Number(searchParams.get('from')) as TrackPlace) : null;
   // "Your request" has the one button too, but only this feature takes "Get verified" away: off = home as it was.
   const requestHasTheButton = nextRead.read?.on === true && shownRequest.shows && !idWithDidit;
   // We can't lend to them: nothing on home about a next loan (milestone, wallet for loans, old loan agreement).
   const isClosed = (isReal && authUser?.loanAccessStatus === 'rejected') || (nextRead.read?.on === true && nextRead.read.stage === 'closed');
   const limitLine = gateClosed ? null : getLimitLine(limitGrowth, model.dues, copy.limitLine, pageLocale);
   const proofEnds = inPhilippines && model.isVerified ? proofEndsOn(liveCeiling?.proofUntil) : null;
   const claimPreview = previewParams && !isReal ? searchParams.get('claim') : null;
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
   const popupOpen = showTour || showStreak || showFastRepay || Boolean(openMilestone) || isVerifyOpen || Boolean(claimingVoucher);
   // The parcel (wallet card) and the monthly rates card wait for each other; whichever is first finishes. No deadlock: a busy parcel
   // holds back only a closed rates card, and after 15 s without a start it lets that card open; closing the card frees the parcel.
   const [parcelBusy, setParcelBusy] = useState(false);
   const [ratesOpen, setRatesOpen] = useState(false);
   // A gift to the zoo she has not seen yet (switch zoo_gift): its card waits for every other one, and for the parcel.
   const [zooOpen, setZooOpen] = useState(false);
   const zoo = useZooOnHome(isReal);
   const dismissStreak = () => {
      setDismissedStreak(streakSignature);
      try {
         window.localStorage.setItem(streakSeenKey(userId), streakSignature);
      } catch {
         // Storage blocked: it just shows again next visit.
      }
   };

   const handleVerifyStep = isReal
      ? () => {
           if (!verifyJourney.isLoading) verifyJourney.go();
        }
      : () => setIsVerifyOpen(true);

   // A text code is their only way in: the Facebook card moves to the top and says why (null = not known yet).
   const phoneOnly = usePhoneOnlyAccount(isReal ? userId : null);

   // Same as /dashboard: lenders have their own dashboard. Sample states stay viewable for the team.
   if (isReal && !isBorrower) {
      return <Navigate to="/lender/dashboard" replace />;
   }

   // Their loans could not be read and none are kept from before: then "Nothing to pay" may not be true.
   const loansUnknown = isReal && Boolean(userId) && Boolean(loansError) && loansReadFor !== userId;
   const dial = (
      <HomeLimitDial
         model={model}
         copy={copy}
         pesos={pesos}
         nothingToPay={!model.dues.length && !loansUnknown}
         // A full load: the board opens the loan form with fresh numbers.
         onRequest={canRequest && !callFirst && !askingFacts && nextOnHome?.step !== 'finish_request' && nextOnHome?.step !== 'on_board' && nextOnHome?.step !== 'papers_check' && nextOnHome?.step !== 'request_ended' ? () => window.location.assign('/request-board?applyLoan=1') : null}
         // Sample states have no account to send anywhere, so they open the verify chooser instead.
         // A status card already has the one button for their next step: no second one under the dial.
         onVerify={nextOnHome || requestHasTheButton ? null : handleVerifyStep}
      />
   );
   const paysSoon = model.dues.length > 0 && !moneyGoesFirst(model.dues);
   const payBlock = model.dues.length ? (
      <PayBlock
         dues={model.dues}
         copy={copy}
         locale={pageLocale}
         pesos={pesos}
         limitLine={limitLine}
         testAccount={authUser?.isTest === true}
         language={language}
         onMoved={() => {
            if (authUser?.id) void dispatch(getUserLoans({ userId: authUser.id }));
         }}
         className={anyLate || paysSoon ? 'mb-3.5 mt-1.5' : 'mx-5'}
      />
   ) : loansUnknown ? (
      <div className="mb-3.5 mt-1.5">
         <LoansNotLoaded onRetry={() => void dispatch(getUserLoans({ userId }))} />
      </div>
   ) : null;
   // Something for them to do (say yes, sign): on top. Closed: nothing to do, only what is left.
   const oldLoanFirst = !isClosed && (oldLoan?.status === 'offered' || (oldLoan?.status === 'active' && oldLoan.contract !== null));
   const oldLoanCard = oldLoan ? (
      <OldLoanCard
         plan={oldLoan}
         locale={homeLocale(language, locale)}
         preview={!isReal}
         canBorrow={canRequest}
         closed={isClosed}
         onStarted={() => {
            if (authUser?.id) void dispatch(getUserLoans({ userId: authUser.id }));
         }}
         className={oldLoanFirst ? 'mb-3.5 mt-1.5' : 'mx-5'}
      />
   ) : null;
   // Cards that ask the server before they show keep the room they took last time on this phone (heights only).
   const slotUserId = isReal ? userId : null;
   // Where they are and the one next thing, above the limit (empty when "Your request" says it).
   const nextBlock = (
      <ReservedSlot slot="home-0" userId={slotUserId}>
         {track ? (
            <ApplicationTrack
               className={`-mb-2.5${nextOnHome && nextOnHome.items.length > 1 ? ' long-list' : ''}`}
               locale={locale}
               seen={isReal ? undefined : trackFrom === null ? null : { stop: trackFrom, rest: 'go' }}
               state={track}
               userId={slotUserId}
            />
         ) : null}
         {/* One picture of the way at a time: the track, or the card's own steps. */}
         {nextOnHome ? <NextStepCard card={nextOnHome} checkSteps={!track} className="mb-5" language={language} /> : null}
      </ReservedSlot>
   );
   // Money waiting for them. Above the pay block unless paying is near.
   const money = (
      <>
         {/* USDC they sent on the wrong network (e.g. Ethereum): one tap brings it home (renders nothing otherwise). */}
         <ReservedSlot slot="home-1" userId={slotUserId}>
            {isReal ? <WrongNetworkCard language={language} /> : null}
         </ReservedSlot>
         {/* Nothing to cash out here, but money waits on the same person's other account (null when off). */}
         <ReservedSlot slot="home-2" userId={slotUserId}>
            {otherCashout ? <OtherAccountCashout info={otherCashout} lang={language} where="dashboard" className="mx-5" /> : null}
         </ReservedSlot>
         {/* Instant-wallet borrowers' balance + Cash out (renders nothing otherwise), as on /dashboard. */}
         {isReal ? (
            <ReservedSlot slot="home-3" userId={slotUserId} className="px-5">
               <WalletBalanceCard parcelWaits={popupOpen || ratesOpen || zooOpen || !fastRepay.isSettled} onParcelBusy={setParcelBusy} />
            </ReservedSlot>
         ) : null}
         {model.showWithdraw ? <WithdrawBanner onWithdraw={() => navigate('/withdraw')} /> : null}
      </>
   );
   const moneyFirst = moneyGoesFirst(model.dues);
   // The one thing of the day stands above the limit: their money, the first day it is there; then paying, from 3 days before.
   const cashFirst = !anyLate && moneyFirst && (isReal ? shouldShowCashOutTab(myLoans, userId) : model.showWithdraw);
   const payFirst = !anyLate && (paysSoon || loansUnknown);

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto max-w-[440px] pb-28">
            {isPreviewHost() ? <DashboardV2PreviewBar previewState={previewState} isSignedIn={isSignedIn} language={language} /> : null}

            {/* The dial shows the usable limit (my_pace): on a cold load it waits with the sections, so the
                stored limit never flashes first. */}
            {isLoading ? (
               <DashboardV2Skeleton />
            ) : (
               <CurrentLimitProvider value={model.isVerified && model.creditLimit > 0 ? model.creditLimit : null}>
                  <DashboardV2Hero
                     key={`${previewState}-${model.tier}-${model.isVerified}`}
                     model={model}
                     copy={copy}
                     showRealAvatar={isReal}
                     // Pandesal hook: "N earned" while spending is on (null = unchanged).
                     pandesalEarnedLabel={heroEarnedLabel}
                     // Moodeng's wardrobe: the outfit she wears (null = unchanged).
                     outfit={heroOutfit}
                     // The dressing room: dressed piece by piece, she shows like that instead (null = unchanged).
                     doll={isReal ? dressedDoll : null}
                     // Moodeng's place: she is the door to it (null = unchanged). Never for someone we turned down.
                     door={isReal && !isClosed ? placeDoor : null}
                     onVerify={handleVerifyStep}
                     tiersOpen={tiersOpen}
                     onTiersOpenChange={showTiers}
                  />
                  {/* Late: what to pay stands above the limit. */}
                  <Sheet>
                     {oldLoanFirst ? (
                        <>
                           {oldLoanCard}
                           {anyLate ? payBlock : nextBlock}
                        </>
                     ) : anyLate ? (
                        payBlock
                     ) : (
                        nextBlock
                     )}
                     {/* Their only way in is a text code: "Add Facebook to keep your account", right under the next step. */}
                     {isReal && phoneOnly ? <ConnectFacebookLoginCard language={language} urgent /> : null}
                     {/* Out to the edges: these cards bring their own side room. */}
                     {cashFirst ? <div className="-mx-5 mb-3.5 mt-1.5 flex flex-col gap-4 empty:hidden">{money}</div> : null}
                     {payFirst ? payBlock : null}
                     {/* We can't lend to them: no number to hope for. */}
                     {isClosed ? null : dial}
                  </Sheet>
                  <div className="dv2-stack flex flex-col gap-4 pt-4">
                     {moneyFirst && !cashFirst ? money : null}
                     {anyLate || payFirst ? null : payBlock}
                     {oldLoan?.status === 'active' && !oldLoanFirst ? (
                        <>
                           {moneyFirst ? null : money}
                           {oldLoanCard}
                        </>
                     ) : moneyFirst ? null : (
                        money
                     )}
                     {/* Their income proof stops counting soon: a fresh one keeps their limit. */}
                     <ReservedSlot slot="home-4" userId={slotUserId}>
                        {proofEnds ? (
                           <p className="mx-5 text-center text-[14px] leading-[19px] text-[#70617f] dark:text-[#a99cb8]" data-i18n-skip="">
                              {copy.proofUntil(dayWords(proofEnds, pageLocale))}{' '}
                              <Link
                                 to="/documents"
                                 className="inline-flex min-h-[44px] items-center font-semibold text-[#4f36ef] underline underline-offset-2 dark:text-[#b3a6ff]"
                              >
                                 {copy.proofLink}
                              </Link>
                           </p>
                        ) : null}
                     </ReservedSlot>
                     {claimPreview === '1' || claimPreview === 'done' ? (
                        <ClaimCardPreview className="mx-5" done={claimPreview === 'done'} />
                     ) : null}
                     {/* Their loan request: where it is and what is missing. Papers or a PDF password we still wait for, each with
                      its own button, when that card is off or doesn't already say it, then what our AI asks about a paper they sent
                      (renders nothing otherwise). */}
                     <ReservedSlot slot="home-5" userId={slotUserId}>
                        {isReal && userId ? (
                           <HomeRequestCard
                              key={userId}
                              home={shownRequest}
                              language={language}
                              // The card at the top already names these things and has the button to send them, or says
                              // they can't get them and it is our turn.
                              otherwise={
                                 nextOnHome?.items.length || nextOnHome?.step === 'cannot_get' ? null : <InfoNeededCard language={language} />
                              }
                              questions={<PaperQuestionsCard language={language} />}
                           />
                        ) : null}
                     </ReservedSlot>
                     {/* A Limit Spin they haven't watched yet, one still waiting to open, or a raise waiting to be claimed. */}
                     <ReservedSlot slot="home-6" userId={slotUserId}>
                        {isReal ? <PandesalBasketChip className="mx-5 -mb-1" /> : null}
                     </ReservedSlot>
                     <ReservedSlot slot="home-7" userId={slotUserId}>
                        {isReal ? <LimitSpinPrompt className="mx-5" /> : null}
                     </ReservedSlot>
                     {/* Why their limit didn't go up: paid late / a little late, or repaid too early = "Repaid early 🎉, play
                      to grow" with ONE gold Play now (2026-12-02: moved up here, it is the news right after a repayment). */}
                     <ReservedSlot slot="home-8" userId={slotUserId}>
                        {isReal || (previewParams && searchParams.has('limit')) ? (
                           <LimitStaysCard
                              language={language}
                              preview={!isReal}
                              previewLate={!isReal && searchParams.get('limit') === 'late'}
                              hideStays={Boolean(limitGrowth)}
                           />
                        ) : null}
                     </ReservedSlot>
                     {/* "Why didn't my limit go up?": one card with the reason for their last repayment and the next step (renders
                      nothing when it grew, or while the card above already explains it). Preview: ?why=top|small|…(&play=1) */}
                     <ReservedSlot slot="home-9" userId={slotUserId}>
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
                     </ReservedSlot>
                     {/* "My record": how they repay, as the page they can share shows it (switch 'credit_record', off by default:
                      renders nothing until it is on for them). Preview: ?record=1|shared|new|late|overdue|rough|noid */}
                     <ReservedSlot slot="home-10" userId={slotUserId}>
                        {isReal ? (
                           <MyRecordCard className="mx-5" />
                        ) : previewParams && searchParams.has('record') ? (
                           <MyRecordCard className="mx-5" preview={myRecordSample(searchParams.get('record'))} />
                        ) : null}
                     </ReservedSlot>
                     {/* "Pay from your pay": her company takes each repayment from her pay (switch 'agency_flow', off by default:
                      renders nothing until it is on for her). Preview: ?agency=none|asked|on|empty|moved|nottaken|self|declined */}
                     <ReservedSlot slot="home-11" userId={slotUserId}>
                        {isReal ? (
                           <PayFromPayCard className="mx-5" />
                        ) : previewParams && searchParams.has('agency') ? (
                           <PayFromPayCard className="mx-5" preview={myAgencySample(searchParams.get('agency'))} />
                        ) : null}
                     </ReservedSlot>
                     {/* The daily Pandesal loop: renders nothing unless spending is on for them. */}
                     <ReservedSlot slot="home-12" userId={slotUserId}>
                        {isReal ? <TodayCard className="mx-5" growth={limitGrowth} /> : null}
                     </ReservedSlot>
                     <ReservedSlot slot="home-13" userId={slotUserId}>
                        {isReal ? <PaceQuestCard className="mx-5" quest={pace?.quest ?? null} language={language} /> : null}
                     </ReservedSlot>
                     {/* Phone sign-ups: add an email after the first loan request, then confirm it with a code. */}
                     <ReservedSlot slot="home-14" userId={slotUserId}>
                        {isReal && hasRequestedLoan ? <AddEmailCard /> : null}
                     </ReservedSlot>
                     <ReservedSlot slot="home-15" userId={slotUserId}>
                        {isReal ? <ConfirmEmailReminder placement="dashboard" /> : null}
                     </ReservedSlot>
                     <ReservedSlot slot="home-16" userId={slotUserId}>
                        {isReal && !showConnectFacebook ? <ContactLinesCard className="mx-5" /> : null}
                     </ReservedSlot>
                     {/* Existing accounts: attach Facebook so "Continue with Facebook" opens this account next time. */}
                     <ReservedSlot slot="home-17" userId={slotUserId}>
                        {isReal && phoneOnly === false ? <ConnectFacebookLoginCard language={language} /> : null}
                     </ReservedSlot>
                     {showConnectFacebook ? (
                        <ConnectFacebookBanner
                           declined={verificationState === 'declined'}
                           language={language}
                           onConnect={() => navigate('/verify')}
                        />
                     ) : null}
                     <ReservedSlot slot="home-18" userId={slotUserId}>
                        {waitingRewards.length ? (
                           <RewardsWaitingCard claimable={waitingRewards} onClaim={() => setClaimingVoucher(waitingRewards[0])} />
                        ) : null}
                     </ReservedSlot>
                     {showsConnectWallet(model, isClosed) ? <ConnectWalletBanner onConnect={() => navigate('/onboarding/wallet', model.dues.length ? { state: { returnTo: 'repay' } } : undefined)} /> : null}
                     {showRemindersBanner ? (
                        <TurnOnRemindersBanner
                           language={language}
                           variant={remindersVariant ?? 'enable'}
                           isBusy={push.isBusy}
                           onEnable={() => void push.enable()}
                        />
                     ) : null}
                     {/* Team added days to a loan as a one-time warning (loan_extensions.borrower_warning). Preview: ?extwarn=1 */}
                     <ReservedSlot slot="home-19" userId={slotUserId}>
                        {isReal || (previewParams && searchParams.has('extwarn')) ? (
                           <ExtensionWarningCard language={language} preview={!isReal} />
                        ) : null}
                     </ReservedSlot>
                     {/* Never answered the income question: one tap sets a limit that fits them (2026-11-27). The
                      Track A/B card is gone: borrowers only see their own next number. */}
                     <ReservedSlot slot="home-20" userId={slotUserId}>
                        {isReal && userId && model.isVerified && liveCeiling?.source === 'sign_up' && !liveCeiling.answered ? (
                           <AddIncomeCard userId={userId} language={language} />
                        ) : null}
                     </ReservedSlot>
                     {/* (At their top with cards v2, the at-the-top card below carries "Show my income": not both.) */}
                     <ReservedSlot slot="home-21" userId={slotUserId}>
                        {isReal && userId && !(cardsV2 && atCeiling) ? (
                           <ShowIncomeCard
                              userId={userId}
                              language={language}
                              verified={model.isVerified}
                              joinedAt={authUser?.createdAt}
                              hasOpenOverdueLoan={model.dues.some((due) => due.isOverdue)}
                           />
                        ) : null}
                     </ReservedSlot>
                     {/* cards v2 hook (switch cards_v2): at their own top, card A2/B4 invites proof of income. */}
                     <ReservedSlot slot="home-22" userId={slotUserId}>
                        {cardsV2 && atCeiling ? (
                           <AtTopCardV2 limit={payOnTimeLimit} variant={ladder?.mode === 'budget' ? 'flag' : 'steps'} locale={language} />
                        ) : null}
                     </ReservedSlot>
                     {/* "Help Moodeng say yes" (switch evidence_dashboard, off by default): renders nothing and asks nothing while off. */}
                     <ReservedSlot slot="home-23" userId={slotUserId}>
                        {isReal && userId && model.isVerified ? <HelpMoodengSayYes userId={userId} language={language} /> : null}
                     </ReservedSlot>
                     {/* "Who is this?" (switch money_goes_ask, off by default): the server answers "off" and nothing renders. */}
                     <ReservedSlot slot="home-24" userId={slotUserId}>
                        {isReal && userId && model.isVerified ? <WhoIsThisCard userId={userId} language={language} /> : null}
                     </ReservedSlot>
                     {/* "A few questions about your money" (switch returning_card_home, off by default): under anything about a
                      due or late loan, never while locked to /repay. DEV preview: ?money=1 */}
                     <ReservedSlot slot="home-25" userId={slotUserId}>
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
                     </ReservedSlot>
                     <MoreCard
                        className="mx-5"
                        model={model}
                        copy={copy}
                        language={language}
                        voucherState={ownVoucher.state}
                        closed={isClosed}
                        allMilestonesHref={`/dashboard/milestones${previewSearch}`}
                        onGet={setOpenMilestone}
                        onClaim={() => setClaimingVoucher(ownVoucher.voucher)}
                        rewardModeEnabled={isReal}
                        sharkRow={<DashboardStampStrip preview={!isReal} onOpen={() => navigate('/affiliate')} />}
                     />
                     {/* Play entry: last, below the limit/spin cards and every loan section (null when games + hub are off). */}
                     {/* The Today card (top) carries Play when Pandesal is on; no second Play card here. */}
                  </div>
               </CurrentLimitProvider>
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
               onStepChange={openTiersForTour}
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
               blocked={popupOpen || zooOpen || (parcelBusy && !ratesOpen)}
               onOpenChange={setRatesOpen}
            />
         ) : null}
         <ZooArrival
            state={zoo}
            lang={pdlLang(locale)}
            from="dashboard"
            blocked={popupOpen || ratesOpen || !fastRepay.isSettled || (parcelBusy && !zooOpen)}
            onOpenChange={setZooOpen}
         />
         {showFastRepay && fastRepay.notice ? (
            <FastRepayCarousel locale={fastRepay.locale} notice={fastRepay.notice} onClose={fastRepay.close} where="dashboard" />
         ) : null}
         {claimingVoucher ? (
            <VoucherClaimPopup voucher={claimingVoucher} isPreview={!isReal} onClose={() => setClaimingVoucher(null)} />
         ) : null}
      </div>
   );
}
