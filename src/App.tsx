import { lazy, Suspense, useCallback, useEffect, useRef } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import posthog from 'posthog-js';
import { useSelector, useStore } from 'react-redux';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import { AccountMergeGate } from '@/components/AccountMergeGate';
import { AdminGuard } from '@/components/AdminGuard';
import { PendingCodeBanner } from '@/components/auth/PendingCodeBanner';
import BottomNav from '@/components/BottomNav';
import { BottomNavActionProvider } from '@/components/BottomNavActionContext';
import { DuplicateAccountGate } from '@/components/DuplicateAccountGate';
import { ExpiredLoanRequestNotifier } from '@/components/ExpiredLoanRequestNotifier';
import Footer from '@/components/Footer';
import { LenderFundingPrompt } from '@/components/funding/LenderFundingPrompt';
import LenderHomeScreenPushPrompt from '@/components/funding/LenderHomeScreenPushPrompt';
import { GuestAccountGate } from '@/components/GuestAccountGate';
import Header from '@/components/Header/Header';
import InAppBrowserNotice from '@/components/InAppBrowserNotice';
import { LandingSessionCookie } from '@/components/landing/LandingSessionCookie';
import Loading from '@/components/Loading';
import LoanFormLink from '@/components/LoanFormLink';
import MarketingPageShell from '@/components/marketing/MarketingPageShell';
import { NewUserPauseGate, NewUserPauseScreen } from '@/components/NewUserPauseGate';
import { JourneyNudgeHost } from '@/components/onboarding/JourneyNudgeHost';
import OpenInBrowserPrompt from '@/components/OpenInBrowserPrompt';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { RoleGuard } from '@/components/RoleGuard';
import SafariHelpSheet from '@/components/SafariHelpSheet';
import { SocialContactRequiredNotifier } from '@/components/SocialContactRequiredNotifier';
import { KycDeclinedNotifier } from '@/components/verification/KycDeclinedNotifier';
import { VerificationUnsuccessfulModal } from '@/components/verification/VerificationUnsuccessfulModal';
import { VerifiedCelebrationNotifier } from '@/components/verification/VerifiedCelebrationNotifier';

import { useCardSwitchesLoader } from '@/hooks/useCardSwitches';
import { useDefaultedBorrowerSupport } from '@/hooks/useDefaultedBorrowerSupport';
import { useEvidenceSwitchesLoader } from '@/hooks/useEvidenceSwitches';
import { usePendingInviteRedemption } from '@/hooks/useFriendReferrals';
import { useMustConnect } from '@/hooks/useMustConnect';
import { usePostLoginReturn } from '@/hooks/usePostLoginReturn';
import { usePreloadNextPages } from '@/hooks/usePreloadNextPages';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { useRecordDeviceTimezone } from '@/hooks/useRecordDeviceTimezone';

import type { PhotoPreview } from '@/app/screen/LivePhoto';
import type { ScreenStage } from '@/app/screen/page';
import type { SmsTestStage } from '@/app/sms-test/page';
import { saveParkedAboutYou } from '@/lib/aboutYou';
import { adminFileFor } from '@/lib/adminStart';
import { clarityEvent, clarityTag, identifyClarity, isClarityEnabled, signupMethodLabel } from '@/lib/analytics/clarity';
import { describeBrowser, recordSignupContext, recordSignupSource } from '@/lib/attribution';
import { decideBottomNav } from '@/lib/bottomNavMode';
import { MY_RECORD_SAMPLES, RECORD_PAGE_SAMPLES } from '@/lib/creditRecordSample';
import { overdueFromMyLoans } from '@/lib/defaultedBorrowerSupport';
import { isGoodbye, showsGoodbye } from '@/lib/goodbyeGate';
import { saveParkedHouseholdPledge } from '@/lib/householdPledge';
import { hasStoredSession } from '@/lib/inAppHandoff';
import { lazyPage, PageLoadBoundary } from '@/lib/lazyPage';
import { trackNewAccount } from '@/lib/metaPixel';
import { MUST_CONNECT_ROUTES } from '@/lib/mustConnectGate';
import { claimPreScreening, joinPrescreenPath, redeemParkedTeamCode } from '@/lib/preScreening';
import { SPIN_PREVIEW_STATE } from '@/lib/spinWheel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { walletPage, withWalletStack } from '@/lib/walletPage';
import { type RootState } from '@/store/store';
import { PreviewParamsRoute } from '@/views/dashboard-v2/previewParams';

// Every page is its own file, loaded when it is opened (or just before: see PRELOAD_NEXT below and
// scripts/routePreloads.ts). Until 2026-12-23 they were all in one 6.7 MB file that a phone had to download before
// it could show even the sign-in box. Never go back to a plain `import X from '@/app/…/page'` here:
// src/test/routeSplit.test.ts stops it. walletPage = lazyPage for a page that uses a wallet (src/lib/walletPage.tsx). PURE lets the build drop the preview pages that production never uses.
const Account = /* @__PURE__ */ walletPage(() => import('@/views/account/Account'));
const AccountRestrictedPage = /* @__PURE__ */ walletPage(() => import('@/app/account-restricted/page'));
const AccountSettings = /* @__PURE__ */ walletPage(() => import('@/views/account/AccountSettings'));
const AccountWalletPreview = /* @__PURE__ */ walletPage(() => import('@/views/account/AccountWalletPreview'));
const AffiliateDashboardPage = /* @__PURE__ */ walletPage(() => import('@/app/affiliate/page'));
const AuthConfirm = /* @__PURE__ */ lazyPage(() => import('@/app/auth/confirm/page'));
const AuthStartPage = /* @__PURE__ */ lazyPage(() => import('@/app/auth/start/page'));
const AuthSuccess = /* @__PURE__ */ lazyPage(() => import('@/app/auth-success/page'));
const AuthMessengerSignIn = /* @__PURE__ */ lazyPage(() => import('@/app/auth/messenger/page'));
const AuthVerifyCode = /* @__PURE__ */ lazyPage(() => import('@/app/auth/verify-code/page'));
const Benefits = /* @__PURE__ */ lazyPage(() => import('@/app/benefits/page'));
const BlogDetailPage = /* @__PURE__ */ lazyPage(() => import('@/app/blogs/[slug]/page'));
const BlogsPage = /* @__PURE__ */ lazyPage(() => import('@/app/blogs/page'));
const CashoutFaceCheck = /* @__PURE__ */ lazyPage(() => import('@/views/withdraw/CashoutFaceCheck'));
const CongratulationsPage = /* @__PURE__ */ lazyPage(() => import('@/app/onboarding/congratulations/page'));
const ConnectBeforeKycPage = /* @__PURE__ */ lazyPage(() => import('@/app/onboarding/connect/page'));
const ConnectLinesPage = /* @__PURE__ */ lazyPage(() => import('@/app/connect/page'));
const ClaimPage = /* @__PURE__ */ lazyPage(() => import('@/app/claim/page'));
const ConnectLinesPreview = /* @__PURE__ */ lazyPage(() => import('@/app/connect/ConnectLinesPreview'));
const ContinuePage = /* @__PURE__ */ lazyPage(() => import('@/views/onboarding/ContinuePage'));
const CreatorApplyPage = /* @__PURE__ */ lazyPage(() => import('@/app/creator/page'));
const CreditLevelingGuidePage = /* @__PURE__ */ lazyPage(() => import('@/app/credit-leveling-guide/page'));
const CreditLineLenderPage = /* @__PURE__ */ walletPage(() => import('@/views/creditline/CreditLineLenderPage'));
const DashboardV2 = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/DashboardV2'));
const DashboardV2InviteLanding = /* @__PURE__ */ lazyPage(() =>
   import('@/views/dashboard-v2/DashboardV2Rewards').then((m) => ({ default: m.DashboardV2InviteLanding }))
);
const DashboardV2Milestones = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/DashboardV2Milestones'));
const DataDeletionPage = /* @__PURE__ */ lazyPage(() => import('@/app/data-deletion/page'));
const DiditVerification = /* @__PURE__ */ lazyPage(() => import('@/app/verify-didit/page'));
const DirectRepay = /* @__PURE__ */ lazyPage(() => import('@/views/repay/DirectRepay'));
const DocumentsPage = /* @__PURE__ */ lazyPage(() => import('@/app/documents/page'));
const DocumentsPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/DocumentsAskPreview'));
const FollowUpPage = /* @__PURE__ */ lazyPage(() => import('@/app/follow-up/page'));
const RecruitPage = /* @__PURE__ */ lazyPage(() => import('@/app/recruit/page'));
const RecruitTeamPreview = /* @__PURE__ */ lazyPage(() => import('@/app/recruit/TeamPreview'));
const ForgotPassword = /* @__PURE__ */ lazyPage(() => import('@/app/forgot-password/page'));
const FundWalletPreview = /* @__PURE__ */ walletPage(() => import('@/views/fund/FundWalletPreview'));
const Guide = /* @__PURE__ */ lazyPage(() => import('@/app/guide/page'));
const GoodbyeScreen = /* @__PURE__ */ lazyPage(() => import('@/components/goodbye/GoodbyeScreen'));
const GoodbyePreview = /* @__PURE__ */ lazyPage(() => import('@/components/goodbye/GoodbyePreview'));
const HelpPage = /* @__PURE__ */ lazyPage(() => import('@/app/help/page'));
const Home = /* @__PURE__ */ lazyPage(() => import('@/app/page'));
const IdLanding = /* @__PURE__ */ lazyPage(() => import('@/views/indonesia/IdLanding'));
const IdOnboarding = /* @__PURE__ */ lazyPage(() => import('@/views/indonesia/IdOnboarding'));
const IdOnboardingPreview = /* @__PURE__ */ lazyPage(() =>
   import('@/views/indonesia/IdOnboarding').then((m) => ({ default: m.IdOnboardingPreview }))
);
const IncomeAskPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/IncomeAskPreview'));
const InfoNeededPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/InfoNeededPreview'));
const LearnHowCreditLevelsWorkPage = /* @__PURE__ */ lazyPage(() => import('@/app/learn/how-credit-levels-work/page'));
const LearnIndexPage = /* @__PURE__ */ lazyPage(() => import('@/app/learn/page'));
const LearnWhyWeUseUsdcPage = /* @__PURE__ */ lazyPage(() => import('@/app/learn/why-we-use-usdc/page'));
const LenderDashboard = /* @__PURE__ */ lazyPage(() => import('@/app/lender/dashboard/page'));
const LenderDiversityPage = /* @__PURE__ */ lazyPage(() => import('@/app/lender-diversity/page'));
const LenderPerformance = /* @__PURE__ */ lazyPage(() => import('@/app/lender/performance/page'));
const LenderRequestBoard = /* @__PURE__ */ lazyPage(() => import('@/app/lender/request-board/page'));
const LenderSupportedPage = /* @__PURE__ */ walletPage(() => import('@/app/lender/supported/page'));
const LendLoanPage = /* @__PURE__ */ walletPage(() => import('@/app/lend/loan/[loanId]/page'));
const LineCallback = /* @__PURE__ */ lazyPage(() => import('@/app/auth/line/callback/page'));
const LoanRequestPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard/LoanRequestPreview'));
const Login = /* @__PURE__ */ lazyPage(() => import('@/app/login/page'));
const MessengerHandoff = /* @__PURE__ */ lazyPage(() => import('@/views/onboarding/MessengerHandoff'));
const MfaChallengePage = /* @__PURE__ */ lazyPage(() => import('@/app/mfa-challenge/page'));
const MilestonesPage = /* @__PURE__ */ lazyPage(() => import('@/app/milestones/page'));
const MoneyGuide = /* @__PURE__ */ lazyPage(() => import('@/views/academy/MoneyGuide'));
const MoneyGuideTopic = /* @__PURE__ */ lazyPage(() => import('@/views/academy/MoneyGuideTopic'));
const MoneyQuizPage = /* @__PURE__ */ lazyPage(() => import('@/app/money-quiz/page'));
const NextLoanPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/NextLoanPreview'));
const OnboardingWelcome = /* @__PURE__ */ lazyPage(() => import('@/app/onboarding/welcome/page'));
const PapersStepPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/PapersStepPreview'));
const PartnerInvitePage = /* @__PURE__ */ lazyPage(() => import('@/app/partner/page'));
const PayRoutePreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/PayRoutePreview'));
const PreScreeningPage = /* @__PURE__ */ lazyPage(() => import('@/app/screen/page'));
const PrivacyPage = /* @__PURE__ */ lazyPage(() => import('@/app/privacy/page'));
const PrivacyPolicyPage = /* @__PURE__ */ lazyPage(() => import('@/app/privacy-policy/page'));
const Profile = /* @__PURE__ */ walletPage(() => import('@/app/profile/page'));
const ProofPreview = /* @__PURE__ */ lazyPage(() => import('@/app/proof/ProofPreview'));
const MyFamilyPage = /* @__PURE__ */ lazyPage(() => import('@/app/family/page'));
const MyPapersPage = /* @__PURE__ */ lazyPage(() => import('@/app/papers/page'));
const ProofRequestPage = /* @__PURE__ */ lazyPage(() => import('@/app/proof/page'));
const PublicGuidePage = /* @__PURE__ */ lazyPage(() => import('@/app/learn/[slug]/page'));
const ReachPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/ReachPreview'));
const RepaidCreditLinePage = /* @__PURE__ */ walletPage(() => import('@/views/creditline/RepaidCreditLinePage'));
const Repay = /* @__PURE__ */ walletPage(() => import('@/views/repay/Repay'));
const NextStepPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/NextStepPreview'));
const RepayRoute = /* @__PURE__ */ walletPage(() => import('@/views/repay/RepayRoute'));
const RequestBoard = /* @__PURE__ */ walletPage(() => import('@/views/dashboard/RequestBoard'));
const RequestStatusPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/RequestStatusPreview'));
const ResetPassword = /* @__PURE__ */ lazyPage(() => import('@/app/reset-password/page'));
const RoleSelection = /* @__PURE__ */ lazyPage(() => import('@/app/role-selection/page'));
const SendPage = /* @__PURE__ */ lazyPage(() => import('@/app/send/page'));
const SendPreview = /* @__PURE__ */ lazyPage(() => import('@/app/send/SendPreview'));
const SentPapers = /* @__PURE__ */ lazyPage(() => import('@/views/account/SentPapers'));
const SentPapersPreview = /* @__PURE__ */ lazyPage(() => import('@/views/account/SentPapersPreview'));
const SettingsStylePreview = /* @__PURE__ */ walletPage(() => import('@/views/account/SettingsStylePreview'));
const SharkChompRoute = /* @__PURE__ */ lazyPage(() => import('@/app/chomp/SharkChompRoute'));
const SignOutPage = /* @__PURE__ */ lazyPage(() => import('@/app/sign-out/page'));
const SignUp = /* @__PURE__ */ lazyPage(() => import('@/app/signup/page'));
const Simple = /* @__PURE__ */ lazyPage(() => import('@/app/simple/page'));
const SmsTestPage = /* @__PURE__ */ lazyPage(() => import('@/app/sms-test/page'));
const SpinPage = /* @__PURE__ */ lazyPage(() => import('@/app/spin/page'));
const SupportFAQPage = /* @__PURE__ */ lazyPage(() => import('@/app/support/faq/page'));
const SupportGettingStartedPage = /* @__PURE__ */ lazyPage(() => import('@/app/support/getting-started/page'));
const SupportGuideDetailPage = /* @__PURE__ */ lazyPage(() => import('@/app/support/guides/[slug]/page'));
const SupportGuidesPage = /* @__PURE__ */ lazyPage(() => import('@/app/support/guides/page'));
const SupportPage = /* @__PURE__ */ lazyPage(() => import('@/app/support/page'));
const SupportUpdateDetailPage = /* @__PURE__ */ lazyPage(() => import('@/app/support/updates/[slug]/page'));
const SupportUpdatesPage = /* @__PURE__ */ lazyPage(() => import('@/app/support/updates/page'));
const TelegramCallback = /* @__PURE__ */ lazyPage(() => import('@/app/auth/telegram/callback/page'));
const TermsPage = /* @__PURE__ */ lazyPage(() => import('@/app/terms/page'));
const Test = /* @__PURE__ */ lazyPage(() => import('@/app/test/page'));
const TikTokCallback = /* @__PURE__ */ lazyPage(() => import('@/app/auth/tiktok/callback/page'));
const TodayPreview = /* @__PURE__ */ lazyPage(() => import('@/views/pandesal/TodayPreview'));
const TransactionDetail = /* @__PURE__ */ walletPage(() => import('@/views/transactions/TransactionDetail'));
const TransactionHistory = /* @__PURE__ */ lazyPage(() => import('@/views/transactions/TransactionHistory'));
const UnsubscribePage = /* @__PURE__ */ lazyPage(() => import('@/app/unsubscribe/page'));
const UserLenderDiversityPage = /* @__PURE__ */ lazyPage(() => import('@/app/user/[username]/lender-diversity/page'));
const UserProfile = /* @__PURE__ */ lazyPage(() => import('@/app/user/[username]/page'));
const UserProgressHistoryPage = /* @__PURE__ */ lazyPage(() => import('@/app/user/[username]/progress-history/page'));
const Ut = /* @__PURE__ */ lazyPage(() => import('@/app/ut/page'));
const VerifyFirst = /* @__PURE__ */ lazyPage(() => import('@/app/onboarding/verify/page'));
const VerifyFlow = /* @__PURE__ */ lazyPage(() => import('@/app/verify/page'));
const VerifyGuide = /* @__PURE__ */ lazyPage(() => import('@/views/academy/VerifyGuide'));
const VideoAnswersPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard-v2/VideoAnswersPreview'));
const WalletBlocked = /* @__PURE__ */ walletPage(() => import('@/app/onboarding/wallet/blocked/page'));
const WalletConnect = /* @__PURE__ */ walletPage(() => import('@/app/onboarding/wallet/page'));
const WalletConnected = /* @__PURE__ */ walletPage(() => import('@/app/onboarding/wallet/connected/page'));
const WalletFaceCheckPage = /* @__PURE__ */ walletPage(() => import('@/app/onboarding/wallet/face-check/page'));
const WhatsAppRemindersPreview = /* @__PURE__ */ lazyPage(() => import('@/views/dashboard/WhatsAppRemindersPreview'));
const WhyLend = /* @__PURE__ */ lazyPage(() => import('@/app/whylend/page'));
const Withdraw = /* @__PURE__ */ walletPage(() => import('@/views/withdraw/Withdraw'));
const WithdrawRoute = /* @__PURE__ */ walletPage(() => import('@/views/withdraw/WithdrawRoute'));
const WorldIdVerification = /* @__PURE__ */ lazyPage(() => import('@/app/verify-world-id/page'));

// Base lessons hook: the Play list loads as its own chunk.
const BasePlayPage = /* @__PURE__ */ lazyPage(() => import('@/views/baseLessons/BasePlayPage'));
// Pandesal hook: Moodeng's Panaderya and "While you wait" load as their own chunks.
const BakeryPage = /* @__PURE__ */ lazyPage(() => import('@/views/pandesal/BakeryPage'));
const DressPage = /* @__PURE__ */ lazyPage(() => import('@/views/pandesal/dress/DressPage'));
const WaitHubPage = /* @__PURE__ */ lazyPage(() => import('@/views/pandesal/WaitHubPage'));

// The team pages load as their own chunks, only when someone opens /admin (review 2026-11-30, S9): the tier
// names, the tier table and its peso edges live in them and must not be in what every borrower downloads.
// Never import anything from '@/app/admin' that leads to the tier table (src/app/admin/ladderTiers.ts)
// statically from here or from borrower code. Keep this list the same as ADMIN_ROUTE_ROOTS in vite.config.ts
// (it names their built files admin-*): src/test/bundleNoTiers.test.ts checks both, and
// `pnpm run check:bundle` checks the built files.
const loadAdminPanel = () => import('@/app/admin/page');
const loadPersonPage = () => import('@/app/admin/user/UserDossierPage');
const AdminPanel = lazy(() => withWalletStack(loadAdminPanel));
const UserDossierPage = lazy(loadPersonPage);
const IncomeCheckDetailPage = lazy(() => import('@/app/admin/incomeCheck/IncomeCheckDetailPage'));
const LessonsPreviewPage = lazy(() => import('@/app/admin/LessonsPreviewPage'));
// Opened on an admin address: its file downloads while the sign-in is checked, not after it. The guard still decides who sees it.
const adminFile = adminFileFor(typeof window === 'undefined' ? '' : window.location.pathname, hasStoredSession());
if (adminFile === 'panel') void loadAdminPanel().catch(() => undefined);
if (adminFile === 'person') void loadPersonPage().catch(() => undefined);
const CallTodayPreview = lazy(() => import('@/views/dashboard-v2/CallTodayPreview'));
const AgenciesPreview = lazy(() => import('@/views/dashboard-v2/AgenciesPreview'));
const StuckPreview = lazy(() => import('@/views/dashboard-v2/StuckPreview'));
const AdminHomePreview = lazy(() => import('@/views/dashboard-v2/AdminHomePreview'));

function Layout({ children }: { children: React.ReactNode }) {
   return (
      <div className="flex flex-col min-h-screen">
         <Header />
         <main className="flex-grow">{children}</main>
         <Footer />
      </div>
   );
}

// Tansan hook: caps + fiesta games (/play, /play/cap) load as their own chunk.
const TansanPage = /* @__PURE__ */ lazyPage(() => import('@/views/tansan/TansanPage'));
const RushPage = /* @__PURE__ */ lazyPage(() => import('@/views/tansan/rush/RushPage'));

/** <Routes> whose pages load from their own files: the loading screen while one is on its way, one button if it fails. */
// Page → the pages people usually open from it. Their files are fetched once the first one has settled.
const PRELOAD_NEXT = {
   '/sign-in': [AuthVerifyCode, DashboardV2],
   '/sign-up': [AuthVerifyCode, ConnectBeforeKycPage],
   '/auth/verify-code': [DashboardV2, RoleSelection],
   '/auth/messenger': [DashboardV2],
   '/auth-success': [RoleSelection],
   '/onboarding/role': [ConnectBeforeKycPage],
   '/onboarding/connect': [DashboardV2],
   '/dashboard': [RequestBoard, RepayRoute, TransactionHistory, Account],
   '/request-board': [DashboardV2, RepayRoute, Account],
   '/repay': [DashboardV2],
   '/account': [AccountSettings, DashboardV2],
   '/history': [DashboardV2]
};

function PageRoutes({ children }: { children: React.ReactNode }) {
   const { pathname } = useLocation();
   return (
      <PageLoadBoundary address={pathname}>
         <Suspense fallback={<Loading />}>
            <Routes>{children}</Routes>
         </Suspense>
      </PageLoadBoundary>
   );
}

const BOTTOM_NAV_ROUTES = [
   '/request-board',
   '/repay',
   '/dashboard',
   '/dashboard-v2-preview',
   '/lender/dashboard',
   '/lender/transactions',
   '/history',
   '/account',
   '/account/settings'
];

// Routes a defaulted borrower passes through when "Pay Now" requires connecting a wallet or
// verifying World ID first — Repay.tsx sends them here with `state: { returnTo: 'repay' }` so
// they can complete that detour without getting bounced to /account-restricted mid-flow.
const REPAY_CONTINUATION_ROUTES = [
   '/onboarding/wallet',
   '/onboarding/wallet/connected',
   // The wallet face check is part of getting a wallet, so a defaulted borrower who detoured
   // here from Repay must not be bounced to /account-restricted mid-scan.
   '/onboarding/wallet/face-check',
   '/verify-world-id'
];

// Borrower / lender homes and onboarding steps an affiliate is sent away from (to /affiliate).
const AFFILIATE_BOUNCE_ROUTES = [
   '/dashboard',
   '/request-board',
   '/lender/dashboard',
   '/onboarding/role',
   '/onboarding/welcome',
   '/onboarding/connect',
   '/onboarding/congratulations'
];

// An account this young when the app first sees it signed in is a fresh sign-up (same as the Meta pixel).
const CLARITY_NEW_ACCOUNT_WINDOW_MS = 30 * 60 * 1000;

const canShowPreviewRoutes = () => {
   if (import.meta.env.DEV) return true;
   if (typeof window === 'undefined') return false;

   return window.location.hostname.endsWith('.vercel.app');
};

// Income interview's own page: loaded only when its link is opened (with the interview's styles and art).
const InterviewResumePage = /* @__PURE__ */ lazyPage(() => import('@/app/screen/InterviewResumePage'));
const HistoryGuidePage = /* @__PURE__ */ lazyPage(() => import('@/app/screen/HistoryGuidePage'));
// "3 things to know before your call" on its own page (the call messages' link): its own chunk.
const BeforeYourCallPage = /* @__PURE__ */ lazyPage(() => import('@/app/before-your-call/page'));
// Credit record (switch 'credit_record', off by default): the shared page and her own "See all" page.
const CreditRecordPage = /* @__PURE__ */ lazyPage(() => import('@/app/r/page'));
const MyRecordPage = /* @__PURE__ */ lazyPage(() => import('@/app/record/page'));
const CompanyPage = /* @__PURE__ */ lazyPage(() => import('@/app/company/page'));
const CompanyDemoPage = /* @__PURE__ */ lazyPage(() => import('@/app/company/demo/page'));

export default function App() {
   const location = useLocation();
   usePreloadNextPages(location.pathname, PRELOAD_NEXT);
   const isPosthogEnabled = import.meta.env.PROD && Boolean(import.meta.env.VITE_PUBLIC_POSTHOG_KEY);
   // The PostHog person we identified, so reset() runs only on a real sign-out (see below).
   const posthogUserRef = useRef<string | null>(null);
   usePostLoginReturn();
   usePendingInviteRedemption();
   // One by one, never the whole slice: every profile read flips auth.isLoading twice, and each flip redrew every page.
   const user = useSelector((state: RootState) => state.auth!.user);
   const username = useSelector((state: RootState) => state.auth!.username);
   const isAuthChecked = useSelector((state: RootState) => state.auth!.isAuthChecked);
   const queryClient = useQueryClient();
   // A new loan's due day is measured in the borrower's own time zone, so keep it current.
   useRecordDeviceTimezone(user?.id);
   // Runtime card switches (cards_v2, which_loan_card): off unless the team turned them on for this person.
   useCardSwitchesLoader(user?.id);
   // Runtime evidence switches (evidence_signup / _business / _apps_recording / _dashboard): off unless turned on.
   useEvidenceSwitchesLoader(user?.id);
   const userLoansFetchedAt = useSelector((state: RootState) => state.loans.userLoansFetchedAt);
   const isAuthenticated = Boolean(user?.id && username);
   const shouldCheckDefaultedBorrower = isAuthChecked && isAuthenticated;
   const checkedUserId = shouldCheckDefaultedBorrower ? user.id : null;
   const store = useStore<RootState>();
   const readOverdueFromStore = useCallback(
      () => (checkedUserId ? overdueFromMyLoans(store.getState().loans!, checkedUserId) : null),
      [checkedUserId, store]
   );
   // That page makes its own check and sends them on to Home when nothing is late. With an older answer here, Home would
   // send them straight back, over and over: so opening it asks the server here too (one read answers both).
   const isOnRestrictedPage = location.pathname === '/account-restricted';
   const defaultedBorrower = useDefaultedBorrowerSupport(
      checkedUserId,
      userLoansFetchedAt,
      isOnRestrictedPage ? undefined : readOverdueFromStore
   );
   // Registers this device for push and keeps the stored subscription current.
   // No-ops on every browser that can't do push, and while signed out.
   // Lenders skip the on-load prompt: they're asked right after funding instead (RepaidPushCard).
   usePushNotifications(shouldCheckDefaultedBorrower ? user.id : null, { autoPrompt: user?.userRole === 'borrower' && !isGoodbye(user) });
   const isAccountRestricted = user?.accountStatus === 'blocked' || user?.accountStatus === 'banned';
   const isDefaultedBorrower = defaultedBorrower.support.overdueAmount > 0;
   const repayReturnTo = (location.state as { returnTo?: string } | null)?.returnTo === 'repay';
   const isOnRepayRoute = location.pathname === '/repay' || (repayReturnTo && REPAY_CONTINUATION_ROUTES.includes(location.pathname));
   const canRepayWhileDefaulted = isDefaultedBorrower && isOnRepayRoute;
   // A watchlisted (blocked) borrower still owes their lender: let them reach /repay for any open loan.
   const canRepayWhileBlocked = user?.accountStatus === 'blocked' && (defaultedBorrower.support.openAmount ?? 0) > 0 && isOnRepayRoute;
   const shouldShowAccountSupport = isAccountRestricted || isDefaultedBorrower;
   // Missing Messenger or WhatsApp: the home pages send them to /connect (never /repay; see lib/mustConnectGate).
   const mustConnectLines = useMustConnect(shouldCheckDefaultedBorrower && defaultedBorrower.checked ? shouldShowAccountSupport : null);
   const isUserDetailRoute = location.pathname.includes('/progress-history') || location.pathname.includes('/lender-diversity');
   const accountSettingsParams = new URLSearchParams(location.search);
   const isAccountSettingsDetail =
      location.pathname === '/account/settings' && (accountSettingsParams.has('section') || accountSettingsParams.has('edit'));
   const showPreviewRoutes = canShowPreviewRoutes();
   const isBottomNavRoute =
      Boolean(user?.id) &&
      !isAccountSettingsDetail &&
      (BOTTOM_NAV_ROUTES.includes(location.pathname) ||
         (location.pathname.startsWith('/user/') && !isUserDetailRoute) ||
         location.pathname.startsWith('/support') ||
         location.pathname === '/help' ||
         location.pathname.startsWith('/history/'));
   // Overdue / blocked borrowers on /repay get no tabs (each one led back to /account-restricted): see decideBottomNav.
   const bottomNavMode = decideBottomNav({
      onNavRoute: isBottomNavRoute,
      // Turned down for good: every tab would lead back to the goodbye screen.
      restricted: shouldShowAccountSupport || isGoodbye(user),
      repayOnlyHere: canRepayWhileDefaulted || canRepayWhileBlocked || (isGoodbye(user) && isOnRepayRoute),
      overdueCheckPending: shouldCheckDefaultedBorrower && !defaultedBorrower.checked,
      owes: (defaultedBorrower.support.openAmount ?? 0) > 0,
      onRepay: location.pathname === '/repay'
   });
   const showBottomNav = bottomNavMode !== 'none';

   useEffect(() => {
      if (!isPosthogEnabled) {
         return;
      }

      posthog.capture('$pageview', {
         $current_url: window.location.href
      });
   }, [isPosthogEnabled, location]);

   // A brand-new account: save where they came from (once; see lib/attribution).
   useEffect(() => {
      if (user?.id) {
         recordSignupSource(user.id);
         recordSignupContext(user.id);
         claimPreScreening(user.id);
         // Came from a team-code pre-screening link (moodeng.app/screen/MAHJID): attach that code.
         void redeemParkedTeamCode(user.createdAt);
         // Answered "About you" on the old sign-up, before the account existed: save it now.
         void saveParkedAboutYou();
         // The same for "Just you" (no mule accounts / household).
         void saveParkedHouseholdPledge();
         // Came from an affiliate's pre-screening link: Facebook → pre-screening → team ✅ → wallet.
         void joinPrescreenPath().then((joined) => {
            if (joined) void queryClient.invalidateQueries({ queryKey: ['prescreen-path'] });
         });
         trackNewAccount(user.id, user.createdAt);
      }
   }, [user?.id, user?.createdAt]);

   // Clarity: which browser/app this session is in (Clarity can't tell the Facebook app from Chrome),
   // and on the sign-up session, how they signed up — so recordings can be filtered by both.
   useEffect(() => {
      if (!isClarityEnabled) return;
      const { browser, os } = describeBrowser();
      clarityTag('browser', browser);
      clarityTag('os', os);
   }, []);

   useEffect(() => {
      if (!isClarityEnabled || !user?.id || !user.createdAt) return;
      const created = new Date(user.createdAt).getTime();
      if (Number.isNaN(created) || Date.now() - created > CLARITY_NEW_ACCOUNT_WINDOW_MS) return;
      const { browser, os } = describeBrowser();
      clarityTag('signup_browser', browser);
      clarityTag('signup_os', os);
      clarityEvent('signed_up');
      void getSupabaseBrowserClient()
         .auth.getSession()
         .then(({ data }) => {
            if (data.session?.user) clarityTag('signup_method', signupMethodLabel(data.session.user));
         })
         .catch(() => undefined);
   }, [user?.id, user?.createdAt]);

   useEffect(() => {
      if (!isPosthogEnabled) {
         return;
      }

      if (user?.id) {
         const personProperties = {
            email: user.email,
            username: user.username || username
         };
         posthog.identify(user.id, personProperties);
         // identify() only sends these on the first call for an id, and that call usually happens
         // before the profile has loaded, so most people ended up in PostHog with no username or email
         // (and couldn't be found by name). Set them explicitly once
         // they're known, so every user can be looked up by username or email.
         if (personProperties.email || personProperties.username) {
            posthog.setPersonProperties(personProperties);
         }
         identifyClarity(user.id);
         posthogUserRef.current = user.id;
         return;
      }

      // Only when someone who was signed in signs out. On every page load the user is briefly null while
      // the session loads; resetting then gave each visit a fresh anonymous id, so one visit showed up in
      // PostHog as 2–3 people (Nov 2026: 6 of 18 "people" on /screen were such duplicates).
      if (posthogUserRef.current) {
         posthog.reset();
         posthogUserRef.current = null;
      }
   }, [isPosthogEnabled, user?.email, user?.id, user?.username, username]);

   // Affiliates (signed up from a /partner link) never borrow or lend: their home is /affiliate.
   if (user?.userRole === 'affiliate' && AFFILIATE_BOUNCE_ROUTES.includes(location.pathname)) {
      return <Navigate to="/affiliate" replace />;
   }

   if (isAccountRestricted && !canRepayWhileBlocked && location.pathname !== '/account-restricted') {
      return <Navigate to="/account-restricted" replace />;
   }

   if (shouldShowAccountSupport && !canRepayWhileDefaulted && !canRepayWhileBlocked && location.pathname !== '/account-restricted') {
      return <Navigate to="/account-restricted" replace />;
   }

   // Turned down for good: one kind goodbye instead of the app. Paying back, cashing out and asking us stay open.
   if (showsGoodbye(user, location.pathname)) {
      return (
         <PageLoadBoundary address={location.pathname}>
            <LandingSessionCookie />
            <Suspense fallback={<Loading />}>
               <GoodbyeScreen />
            </Suspense>
         </PageLoadBoundary>
      );
   }

   if (mustConnectLines && MUST_CONNECT_ROUTES.includes(location.pathname)) {
      return <Navigate to="/connect" replace />;
   }

   return (
      <BottomNavActionProvider key={location.pathname}>
         <InAppBrowserNotice />
         {/* Inside Facebook's / Messenger's browser, before sign-up: open in Chrome / Safari, or continue. */}
         <OpenInBrowserPrompt />
         {/* "Open in Safari" inside Facebook's iPhone browser: the ⋯ steps (the Safari link is dropped there). */}
         <SafariHelpSheet />
         {/* Guests (email-first sign-up) confirm their email + set a password after connecting Facebook. */}
         <GuestAccountGate />
         {/* Two accounts, one person: "You already have a Moodeng account" (switch duplicate_account_help). */}
         <DuplicateAccountGate />
         {/* New sign-ups paused until NEW_USER_PAUSE_UNTIL: Moodeng's maintenance screen for anyone not approved yet. */}
         <NewUserPauseGate />
         {/* Approved on another account? Move this Facebook there (switch account_merge). */}
         <AccountMergeGate />
         {/* Back after Facebook killed the page mid-sign-in: one tap to the code screen. */}
         <PendingCodeBanner />
         {/* Tells the static home page whether to show "Continue where you left off" or "Sign out". */}
         <LandingSessionCookie />
         <ExpiredLoanRequestNotifier />
         <SocialContactRequiredNotifier />
         <VerifiedCelebrationNotifier />
         <KycDeclinedNotifier />
         <LenderFundingPrompt />
         {/* iPhone lenders who followed the Add to Home Screen guide: one tap to turn push on. */}
         {shouldCheckDefaultedBorrower && user.userRole === 'lender' ? <LenderHomeScreenPushPrompt userId={user.id} /> : null}
         <PageRoutes key={location.pathname}>
            <Route path="/" element={<Home />} />

            {/* Auth */}
            <Route path="/sign-in" element={<Login />} />
            <Route path="/sign-out" element={<SignOutPage />} />
            {/* Facility lender's report (BitRepo): password-protected, no account needed. */}
            <Route path="/creditline" element={<CreditLineLenderPage />} />
            <Route path="/repaidcreditline" element={<RepaidCreditLinePage />} />
            <Route path="/creditline/repaid" element={<RepaidCreditLinePage />} />
            {/* Desktop Messenger QR lands here on the phone (no sign-in; the code is the key). */}
            <Route path="/fb/:code" element={<MessengerHandoff />} />
            {/* "Pick up where you left off": the Messenger bot's link back, and the home page's. */}
            <Route path="/continue" element={<ContinuePage />} />
            <Route path="/sign-up" element={<SignUp />} />
            <Route path="/account-restricted" element={<AccountRestrictedPage />} />
            <Route path="/mfa-challenge" element={<MfaChallengePage />} />

            {/* Indonesia track (src/lib/idTrack.ts): Telegram-only sign-up and its own onboarding. Both
                handle signed-out visitors themselves (back to /id), so no ProtectedRoute. */}
            <Route path="/id" element={<IdLanding />} />
            <Route path="/id/onboarding" element={<IdOnboarding />} />
            {showPreviewRoutes ? <Route path="/id/onboarding-preview" element={<IdOnboardingPreview />} /> : null}

            {/* Onboarding */}
            <Route path="/onboarding/role" element={<RoleSelection />} />
            <Route
               path="/onboarding/welcome"
               element={
                  <ProtectedRoute>
                     <OnboardingWelcome />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/onboarding/wallet"
               element={
                  <ProtectedRoute>
                     <WalletConnect />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/onboarding/wallet/connected"
               element={
                  <ProtectedRoute>
                     <WalletConnected />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/onboarding/wallet/blocked"
               element={
                  <ProtectedRoute>
                     <WalletBlocked />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/onboarding/wallet/face-check"
               element={
                  <ProtectedRoute>
                     <WalletFaceCheckPage />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/connect"
               element={
                  <ProtectedRoute>
                     <ConnectLinesPage />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/onboarding/connect"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <ConnectBeforeKycPage />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/onboarding/verify"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <VerifyFirst />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/onboarding/congratulations"
               element={
                  <ProtectedRoute>
                     <CongratulationsPage />
                  </ProtectedRoute>
               }
            />
            {showPreviewRoutes ? <Route path="/goodbye-preview" element={<GoodbyePreview />} /> : null}
            {showPreviewRoutes ? (
               <Route
                  path="/new-user-pause-preview"
                  element={<NewUserPauseScreen lang={new URLSearchParams(window.location.search).get('lang') === 'fil' ? 'fil' : 'en'} />}
               />
            ) : null}
            {import.meta.env.DEV ? <Route path="/onboarding/wallet-preview" element={<WalletConnect />} /> : null}
            {import.meta.env.DEV ? <Route path="/onboarding/wallet-connected-preview" element={<WalletConnected />} /> : null}
            {import.meta.env.DEV ? <Route path="/onboarding/wallet-blocked-preview" element={<WalletBlocked />} /> : null}
            {import.meta.env.DEV ? <Route path="/onboarding/congratulations-preview" element={<CongratulationsPage />} /> : null}
            {import.meta.env.DEV ? <Route path="/onboarding/connect-preview" element={<ConnectBeforeKycPage />} /> : null}
            {import.meta.env.DEV ? <Route path="/onboarding/verify-preview" element={<VerifyFirst />} /> : null}
            {import.meta.env.DEV ? <Route path="/connect-preview" element={<ConnectLinesPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/account-wallet-preview" element={<AccountWalletPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/account-papers-preview" element={<SentPapersPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/account-settings-preview" element={<SettingsStylePreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/fund-wallet-preview" element={<FundWalletPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/loan-request-preview" element={<LoanRequestPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/whatsapp-reminders-preview" element={<WhatsAppRemindersPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/next-loan-preview" element={<NextLoanPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/video-answers-preview" element={<VideoAnswersPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/income-ask-preview" element={<IncomeAskPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/info-needed-preview" element={<InfoNeededPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/papers-step-preview" element={<PapersStepPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/request-status-preview" element={<RequestStatusPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/next-step-preview" element={<NextStepPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/pay-route-preview" element={<PayRoutePreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/reach-preview" element={<ReachPreview />} /> : null}
            {import.meta.env.DEV ? (
               <Route
                  path="/call-today-preview"
                  element={
                     <Suspense fallback={null}>
                        <CallTodayPreview />
                     </Suspense>
                  }
               />
            ) : null}
            {import.meta.env.DEV ? (
               <Route
                  path="/agencies-preview"
                  element={
                     <Suspense fallback={null}>
                        <AgenciesPreview />
                     </Suspense>
                  }
               />
            ) : null}
            {import.meta.env.DEV ? (
               <Route
                  path="/stuck-preview"
                  element={
                     <Suspense fallback={null}>
                        <StuckPreview />
                     </Suspense>
                  }
               />
            ) : null}
            {import.meta.env.DEV ? (
               <Route
                  path="/dev/admin-home"
                  element={
                     <Suspense fallback={null}>
                        <AdminHomePreview />
                     </Suspense>
                  }
               />
            ) : null}
            {import.meta.env.DEV ? <Route path="/history-preview" element={<TransactionDetail />} /> : null}

            {/* Verification */}
            <Route
               path="/verify"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <VerifyFlow />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/verify-world-id"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <WorldIdVerification />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {import.meta.env.DEV ? <Route path="/verify-world-id-preview" element={<WorldIdVerification />} /> : null}
            {import.meta.env.DEV ? (
               <Route
                  path="/verify-unsuccessful-preview"
                  element={<VerificationUnsuccessfulModal isOpen method="didit" onClose={() => {}} />}
               />
            ) : null}
            <Route
               path="/verify-didit"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <DiditVerification />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {import.meta.env.DEV ? <Route path="/verify-didit-preview" element={<DiditVerification />} /> : null}

            {/* Borrower — the redesigned v2 dashboard is the live borrower dashboard. */}
            <Route
               path="/dashboard"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <DashboardV2 />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {/* "Send them" on the Home card when papers are missing: opens the one link that asks for them all. */}
            <Route
               path="/papers"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <MyPapersPage />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {/* The link to send someone before Emma's call: the "Your family" card, with their answer in it when there is one. */}
            <Route
               path="/family"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <MyFamilyPage />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {/* The link to send someone whose raise waits: straight to the claim card. */}
            <Route
               path="/claim"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <ClaimPage />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/dashboard/milestones"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <DashboardV2Milestones />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/dashboard/refer"
               // Old referral links (and the old "Pay zero interest" page) all land on the one affiliate page.
               element={<Navigate to="/affiliate" replace />}
            />
            <Route path="/refer" element={<Navigate to="/affiliate" replace />} />
            {/* Moo affiliate, for every borrower ($5 per friend) and for code owners. */}
            <Route
               path="/affiliate"
               element={
                  <ProtectedRoute>
                     <AffiliateDashboardPage />
                  </ProtectedRoute>
               }
            />
            {import.meta.env.DEV ? <Route path="/affiliate-preview" element={<AffiliateDashboardPage sample />} /> : null}
            {/* Team helper's follow-up page: overdue, due soon and new borrowers with contacts (app_private.followup_helpers). */}
            <Route
               path="/follow-up"
               element={
                  <ProtectedRoute>
                     <FollowUpPage />
                  </ProtectedRoute>
               }
            />
            {import.meta.env.DEV ? <Route path="/follow-up-preview" element={<FollowUpPage sample />} /> : null}
            {/* Finds and writes to possible affiliates (app_private.recruiters). Shut for everyone without a row there. */}
            <Route
               path="/recruit"
               element={
                  <ProtectedRoute>
                     <RecruitPage />
                  </ProtectedRoute>
               }
            />
            {import.meta.env.DEV ? <Route path="/recruit-preview" element={<RecruitPage sample />} /> : null}
            {import.meta.env.DEV ? <Route path="/recruit-team-preview" element={<RecruitTeamPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/today-preview" element={<TodayPreview />} /> : null}
            {import.meta.env.DEV ? <Route path="/documents-preview" element={<DocumentsPreview />} /> : null}
            <Route
               path="/documents"
               element={
                  <ProtectedRoute>
                     <DocumentsPage />
                  </ProtectedRoute>
               }
            />
            {/* Public: Shark Chomp. /game/CODE is the short link the call reminders send (CODE = the call's
                start time); /chomp?at=&join= is the old long one, still working. */}
            <Route path="/game" element={<SharkChompRoute />} />
            <Route path="/game/:code" element={<SharkChompRoute />} />
            <Route path="/chomp" element={<SharkChompRoute />} />
            {/* Public: "3 things to know before your call" (switch call_lesson links to it; the page itself always plays). */}
            <Route
               path="/before-your-call"
               element={
                  <Suspense fallback={null}>
                     <BeforeYourCallPage />
                  </Suspense>
               }
            />
            {/* Tansan hook: the fiesta ground and peel-your-cap (signed-in borrowers; off = back to the dashboard). */}
            <Route
               path="/play"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <Suspense fallback={null}>
                           <TansanPage />
                        </Suspense>
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/play/cap"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <Suspense fallback={null}>
                           <TansanPage startAt="cap" />
                        </Suspense>
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {/* Morning Rush, its own chunk (switch `rush`; off = back to the dashboard). */}
            <Route
               path="/play/rush"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <Suspense fallback={null}>
                           <RushPage />
                        </Suspense>
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {/* The money quiz: one of the "earn a higher limit" quests (spec 6f, src/lib/pace.ts). */}
            <Route
               path="/money-quiz"
               element={
                  <ProtectedRoute>
                     <MoneyQuizPage />
                  </ProtectedRoute>
               }
            />
            {/* Moo-Spin prize wheel; /spin/CODE is a Facebook post or video from Admin → Spin wheel. */}
            <Route
               path="/spin"
               element={
                  <ProtectedRoute>
                     <SpinPage />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/spin/:code"
               element={
                  <ProtectedRoute>
                     <SpinPage />
                  </ProtectedRoute>
               }
            />
            {showPreviewRoutes ? <Route path="/spin-preview" element={<SpinPage sample={SPIN_PREVIEW_STATE} />} /> : null}
            {/* Public: add papers with no sign-in, from Chrome / Safari or the Messenger chat's link (moodeng.app/send/TOKEN). */}
            <Route path="/send/:token" element={<SendPage />} />
            {showPreviewRoutes ? <Route path="/send-preview/:name" element={<SendPreview />} /> : null}
            {/* Public: a worker's shared credit record (moodeng.app/r/CODE). An unknown or turned-off code, and the
                switch being off, all show one neutral line. It never links to /user/:username. */}
            <Route
               path="/r/:code"
               element={
                  <Suspense fallback={null}>
                     <CreditRecordPage />
                  </Suspense>
               }
            />
            {showPreviewRoutes
               ? Object.entries(RECORD_PAGE_SAMPLES).map(([name, sample]) => (
                    <Route
                       element={
                          <Suspense fallback={null}>
                             <CreditRecordPage key={name} preview={sample} />
                          </Suspense>
                       }
                       key={name}
                       path={`/r-preview/${name}`}
                    />
                 ))
               : null}
            {showPreviewRoutes ? (
               <Route
                  path="/record-preview"
                  element={
                     <Suspense fallback={null}>
                        <MyRecordPage preview={MY_RECORD_SAMPLES.shared} />
                     </Suspense>
                  }
               />
            ) : null}
            {/* Her own record as others see it ("See all" on the home card). */}
            <Route
               path="/record"
               element={
                  <ProtectedRoute>
                     <Suspense fallback={null}>
                        <MyRecordPage />
                     </Suspense>
                  </ProtectedRoute>
               }
            />
            {/* A company's own page (agency flow, switch agency_flow): moodeng.app/company#SECRET, by private link,
                no sign-in. A closed link and the switch being off look the same. /company/demo is public and
                made-up: it asks the server nothing. */}
            <Route
               path="/company"
               element={
                  <Suspense fallback={null}>
                     <CompanyPage />
                  </Suspense>
               }
            />
            <Route
               path="/company/demo"
               element={
                  <Suspense fallback={null}>
                     <CompanyDemoPage />
                  </Suspense>
               }
            />
            {/* Public: the proof link the team sends a new applicant after their call (moodeng.app/proof/TOKEN). */}
            <Route path="/proof/:token" element={<ProofRequestPage />} />
            {showPreviewRoutes ? <Route path="/proof-preview/:name?" element={<ProofPreview />} /> : null}
            {/* Public: the Sprint SMS test link the team sends testers (moodeng.app/sms-test?t=TOKEN). */}
            <Route path="/sms-test" element={<SmsTestPage />} />
            {/* Public: the optional pre-screening link affiliates send (moodeng.app/screen/CODE). */}
            {/* Public: the affiliate-only sign-up link the team makes on /admin (moodeng.app/partner/TOKEN). */}
            <Route path="/partner/:token" element={<PartnerInvitePage />} />
            {/* Public: creators apply to be affiliates (moodeng.app/creator); approved ones get a /partner link. */}
            <Route path="/creator" element={<CreatorApplyPage />} />
            <Route path="/screen" element={<PreScreeningPage />} />
            <Route path="/screen/:code" element={<PreScreeningPage />} />
            {/* Public: how to get a 30-day money history out of their app (the interview's Messenger help links here). */}
            {['/guide/history', '/guide/history/:token'].map((path) => (
               <Route
                  element={
                     <Suspense fallback={null}>
                        <HistoryGuidePage />
                     </Suspense>
                  }
                  key={path}
                  path={path}
               />
            ))}
            {/* Income interview: the link from Messenger and the help rounds (token-based, like the pre-screening itself). */}
            <Route
               path="/screen-interview/:token"
               element={
                  <Suspense fallback={null}>
                     <InterviewResumePage />
                  </Suspense>
               }
            />
            {import.meta.env.DEV ? (
               <Route
                  path="/screen-preview"
                  element={
                     <PreScreeningPage
                        preview={{
                           stage: (new URLSearchParams(window.location.search).get('stage') as ScreenStage | null) ?? 'intro',
                           question: Number(new URLSearchParams(window.location.search).get('q') ?? 0),
                           // v2 steps: photo=ready|live|review|expired, coach=1 (the hint), med=1 (the medical choices),
                           // send=1 (a video answer sending).
                           photo: (new URLSearchParams(window.location.search).get('photo') as PhotoPreview | null) ?? undefined,
                           coach: new URLSearchParams(window.location.search).get('coach') === '1',
                           med: new URLSearchParams(window.location.search).get('med') === '1',
                           agent: new URLSearchParams(window.location.search).get('agent') === '1',
                           send: new URLSearchParams(window.location.search).get('send') === '1',
                           // fix=1: the "one thing to fix" note after a stopped send.
                           fix: new URLSearchParams(window.location.search).get('fix') === '1',
                           // selfie=1 (with q=0): the selfie step after a typed intro.
                           selfie: new URLSearchParams(window.location.search).get('selfie') === '1',
                           // unheard=1|2 (with q=0): "I couldn't hear you", record again | type it.
                           unheard: Number(new URLSearchParams(window.location.search).get('unheard') ?? 0),
                           // sound=start|ok|none|hard (with q=0): the sound test before the first video.
                           sound: new URLSearchParams(window.location.search).get('sound') ?? undefined
                        }}
                     />
                  }
               />
            ) : null}
            {showPreviewRoutes ? (
               <Route
                  path="/sms-test-preview"
                  element={
                     <SmsTestPage
                        preview={{
                           stage: (new URLSearchParams(window.location.search).get('stage') as SmsTestStage | null) ?? 'form',
                           link: 'https://plum.gift/sample-link',
                           phone: '0918 123 4567',
                           done: new URLSearchParams(window.location.search).get('done')?.split(',') ?? []
                        }}
                     />
                  }
               />
            ) : null}
            {/* Dedicated preview routes opt IN to the sample-data params (?state= …); the real /dashboard never does. */}
            <Route
               path="/dashboard-v2-preview"
               element={
                  <PreviewParamsRoute>
                     <DashboardV2 />
                  </PreviewParamsRoute>
               }
            />
            {/* Mock borrower dashboard (two loans, $15 + $20) for Emma's video — sample data only, never writes. */}
            <Route path="/borrower-demo" element={<Navigate to="/dashboard-v2-preview?state=demo" replace />} />
            <Route
               path="/dashboard-v2-preview/milestones"
               element={
                  <PreviewParamsRoute>
                     <DashboardV2Milestones />
                  </PreviewParamsRoute>
               }
            />
            {/* The old "₱100 voucher each" invite page is gone (no referral voucher since 2026-11-01): the one affiliate page. */}
            <Route path="/dashboard-v2-preview/refer" element={<Navigate to="/affiliate" replace />} />
            <Route path="/dashboard-v2-preview/invite/:code" element={<DashboardV2InviteLanding />} />
            {/* Public: the friend-invite link people share (moodeng.app/invite/CODE). */}
            <Route path="/invite/:code" element={<DashboardV2InviteLanding />} />
            <Route
               path="/request-board"
               element={
                  <LoanFormLink>
                     <RequestBoard />
                  </LoanFormLink>
               }
            />
            <Route
               path="/repay"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <RepayRoute />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {showPreviewRoutes ? <Route path="/repay-preview" element={<Repay />} /> : null}
            {showPreviewRoutes ? <Route path="/repay-direct-preview" element={<DirectRepay preview />} /> : null}
            <Route
               path="/withdraw"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <WithdrawRoute />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {showPreviewRoutes ? <Route path="/withdraw-preview" element={<Withdraw />} /> : null}
            {showPreviewRoutes ? <Route path="/withdraw/face-check-preview" element={<CashoutFaceCheck preview />} /> : null}
            <Route
               path="/withdraw/face-check"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <CashoutFaceCheck />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/milestones"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <MilestonesPage />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {showPreviewRoutes ? <Route path="/milestones-preview" element={<MilestonesPage />} /> : null}
            <Route
               path="/lender-diversity"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <LenderDiversityPage />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />

            {/* Lender */}
            <Route
               path="/lender/dashboard"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <LenderDashboard />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/lender/request-board"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <LenderRequestBoard />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/lender/performance"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <LenderPerformance />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/lender/transactions"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <TransactionHistory />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />

            {/* Lender Loan Note purchase (direct link only — not in main nav).
                Public so logged-out users see the borrower/loan preview; the page itself
                gates the purchase action behind login + wallet. /help/:loanId aliases it.
                Bare (no Layout) like the other current-design pages (Repay, Withdraw,
                LenderPerformance) — it renders its own in-page back header, not the
                marketing nav/footer. */}
            <Route path="/lend/loan/:loanId" element={<LendLoanPage />} />
            <Route path="/help/:loanId" element={<LendLoanPage />} />
            <Route
               path="/lender/supported"
               element={
                  <ProtectedRoute>
                     <Layout>
                        <LenderSupportedPage />
                     </Layout>
                  </ProtectedRoute>
               }
            />

            {/* Shared authenticated */}
            <Route
               path="/history"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <TransactionHistory />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/history/:loanId"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <TransactionDetail />
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/account"
               element={
                  <ProtectedRoute>
                     <Account />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/account/papers"
               element={
                  <ProtectedRoute>
                     <SentPapers />
                  </ProtectedRoute>
               }
            />
            {/* Base lessons hook: the Play list (three Base games, replay for fun), opened from Account. */}
            <Route
               path="/base-games"
               element={
                  <ProtectedRoute>
                     <Suspense fallback={null}>
                        <BasePlayPage />
                     </Suspense>
                  </ProtectedRoute>
               }
            />
            {/* Pandesal hook: the bakery and the hub (signed-in borrowers; each page shows "closed" when its switch is off). */}
            <Route
               path="/bakery"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <Suspense fallback={null}>
                           <BakeryPage />
                        </Suspense>
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            {/* The dressing room (switch `dress`; off = "closed", as the bakery). */}
            <Route
               path="/dress"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <Suspense fallback={null}>
                           <DressPage />
                        </Suspense>
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/while-you-wait"
               element={
                  <ProtectedRoute>
                     <RoleGuard>
                        <Suspense fallback={null}>
                           <WaitHubPage />
                        </Suspense>
                     </RoleGuard>
                  </ProtectedRoute>
               }
            />
            <Route
               path="/account/settings"
               element={
                  <ProtectedRoute>
                     <AccountSettings />
                  </ProtectedRoute>
               }
            />

            {/* Admin → Users → click a name: one person's whole account */}
            <Route
               path="/admin/user/:userId"
               element={
                  <AdminGuard>
                     <Suspense fallback={null}>
                        <UserDossierPage />
                     </Suspense>
                  </AdminGuard>
               }
            />
            {/* Admin → Risk → Income check → one applicant (the list is the /admin/income-checks tab) */}
            <Route
               path="/admin/income-checks/:id"
               element={
                  <AdminGuard>
                     <Suspense fallback={null}>
                        <IncomeCheckDetailPage />
                     </Suspense>
                  </AdminGuard>
               }
            />
            {/* Team-only preview of the borrower lessons (static page in public/lessons/) */}
            <Route
               path="/admin/lessons-preview"
               element={
                  <AdminGuard>
                     <Suspense fallback={null}>
                        <LessonsPreviewPage />
                     </Suspense>
                  </AdminGuard>
               }
            />
            {/* Admin — :tab? makes every panel tab linkable (/admin/relay, /admin/points, …) */}
            <Route
               path="/admin/:tab?"
               element={
                  <AdminGuard>
                     <Suspense fallback={null}>
                        <AdminPanel />
                     </Suspense>
                  </AdminGuard>
               }
            />

            {/* Profile */}
            <Route
               path="/profile"
               element={
                  <ProtectedRoute>
                     <Layout>
                        <Profile />
                     </Layout>
                  </ProtectedRoute>
               }
            />

            {/* Auth flows */}
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/auth-success" element={<AuthSuccess />} />
            <Route path="/auth/confirm" element={<AuthConfirm />} />
            <Route path="/auth/verify-code" element={<AuthVerifyCode />} />
            <Route path="/auth/messenger" element={<AuthMessengerSignIn />} />
            <Route path="/auth/telegram/callback" element={<TelegramCallback />} />
            <Route path="/auth/line/callback" element={<LineCallback />} />
            <Route path="/auth/tiktok/callback" element={<TikTokCallback />} />
            <Route path="/auth/start/:provider" element={<AuthStartPage />} />

            {/* Help & Support */}
            {/* Public, shareable chat-first hub (Mecha). Coexists with /help/:loanId
                above — React Router ranks the more specific param route first. */}
            <Route path="/help" element={<HelpPage />} />
            <Route
               path="/support"
               element={
                  <ProtectedRoute>
                     <SupportPage />
                  </ProtectedRoute>
               }
            />
            <Route path="/support/getting-started" element={<SupportGettingStartedPage />} />
            <Route
               path="/support/guides"
               element={
                  <ProtectedRoute>
                     <SupportGuidesPage />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/support/guides/:slug"
               element={
                  <ProtectedRoute>
                     <SupportGuideDetailPage />
                  </ProtectedRoute>
               }
            />
            <Route path="/support/faq" element={<SupportFAQPage />} />
            <Route
               path="/support/updates"
               element={
                  <ProtectedRoute>
                     <SupportUpdatesPage />
                  </ProtectedRoute>
               }
            />
            <Route
               path="/support/updates/:slug"
               element={
                  <ProtectedRoute>
                     <SupportUpdateDetailPage />
                  </ProtectedRoute>
               }
            />

            {/* Public */}
            <Route path="/faq" element={<Navigate to="/support/faq" replace />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
            <Route path="/data-deletion" element={<DataDeletionPage />} />
            <Route path="/unsubscribe" element={<UnsubscribePage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route
               path="/academy"
               element={
                  <MarketingPageShell>
                     <Guide />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/academy/money"
               element={
                  <MarketingPageShell>
                     <MoneyGuide />
                  </MarketingPageShell>
               }
            />
            {/* Verify has its own page rather than the generic topic renderer: it is the
                one topic that needs real guide content (why KYC exists, what to bring,
                troubleshooting, FAQ) instead of a provider list. Static beats :topic. */}
            <Route
               path="/academy/money/verify"
               element={
                  <MarketingPageShell>
                     <VerifyGuide />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/academy/money/:topic"
               element={
                  <MarketingPageShell>
                     <MoneyGuideTopic />
                  </MarketingPageShell>
               }
            />
            <Route path="/guide" element={<Navigate to="/academy" replace />} />
            <Route
               path="/credit-leveling-guide"
               element={
                  <MarketingPageShell>
                     <CreditLevelingGuidePage />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/learn/how-credit-levels-work"
               element={
                  <MarketingPageShell>
                     <LearnHowCreditLevelsWorkPage />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/learn/why-we-use-usdc"
               element={
                  <MarketingPageShell>
                     <LearnWhyWeUseUsdcPage />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/learn"
               element={
                  <MarketingPageShell>
                     <LearnIndexPage />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/learn/:slug"
               element={
                  <MarketingPageShell>
                     <PublicGuidePage />
                  </MarketingPageShell>
               }
            />
            <Route path="/blog" element={<Navigate to="/blogs" replace />} />
            <Route
               path="/blogs"
               element={
                  <MarketingPageShell>
                     <BlogsPage />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/blogs/:slug"
               element={
                  <MarketingPageShell>
                     <BlogDetailPage />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/benefits"
               element={
                  <MarketingPageShell>
                     <Benefits />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/whylend"
               element={
                  <MarketingPageShell>
                     <WhyLend />
                  </MarketingPageShell>
               }
            />
            <Route
               path="/simple"
               element={
                  <Layout>
                     <Simple />
                  </Layout>
               }
            />
            <Route
               path="/test"
               element={
                  <Layout>
                     <Test />
                  </Layout>
               }
            />
            <Route path="/user/:username/lender-diversity" element={<UserLenderDiversityPage />} />
            <Route path="/user/:username/progress-history" element={<UserProgressHistoryPage />} />
            <Route path="/user/:username" element={<UserProfile />} />
            <Route
               path="/ut"
               element={
                  <Layout>
                     <Ut />
                  </Layout>
               }
            />

            {/* Fallback */}
            <Route path="*" element={<Navigate to={user?.id && username ? '/' : '/request-board'} replace />} />
         </PageRoutes>
         <JourneyNudgeHost bottomNavVisible={showBottomNav} />
         {showBottomNav ? <BottomNav payOnly={bottomNavMode === 'pay-only'} /> : null}
      </BottomNavActionProvider>
   );
}
