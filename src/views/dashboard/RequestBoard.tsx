import {
   type ChangeEvent,
   type FormEvent,
   type MouseEvent,
   type RefObject,
   Suspense,
   useCallback,
   useEffect,
   useLayoutEffect,
   useMemo,
   useRef,
   useState
} from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import posthog from 'posthog-js';
import { AlertTriangle, FileText, HelpCircle, LoaderCircle, Menu, Search, X } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAccount } from 'wagmi';

import FamilyStep, { useFamilyCard } from '@/components/aboutYou/FamilyStep';
import { FirstQuestionStep } from '@/components/aboutYou/FirstQuestions';
import LimitChoiceStep from '@/components/aboutYou/LimitChoiceStep';
import MoneyNowStep, { useMoneyNowCard } from '@/components/aboutYou/MoneyNowStep';
import PayRouteStep, { usePayRouteCard } from '@/components/aboutYou/PayRouteStep';
import PayStep, { usePayCard } from '@/components/aboutYou/PayStep';
import ReachStep, { useReachCard } from '@/components/aboutYou/ReachStep';
import { useCardsV2Enabled } from '@/components/cards2/flag';
import ContactLinesCard from '@/components/ContactLinesCard';
import NextStepCard from '@/components/NextStepCard';
import FilterSidebar from '@/components/filters/FilterSidebar';
import GuidedTourPreview, { type TourRoleOption } from '@/components/GuidedTourPreview';
import IouPointHistoryModal from '@/components/IouPointHistoryModal';
import Loading from '@/components/Loading';
import { TOAST_TYPES } from '@/components/ToastSystem/config/toastConfig';
import { useToast } from '@/components/ToastSystem/hooks/useToast';
import UserAvatar from '@/components/UserAvatar';
import { VerificationUnsuccessfulModal } from '@/components/verification/VerificationUnsuccessfulModal';
import { useVerifyYourself } from '@/components/verification/VerifyYourselfModal';
import LoadFilm from '@/components/waiting/LoadFilm';

import IndonesiaBadge from '@/components/IndonesiaBadge';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useFirstQuestions } from '@/hooks/useFirstQuestions';
import { useHasInviter } from '@/hooks/useFriendReferrals';
import { useIdOnboarding } from '@/hooks/useIdOnboarding';
import { useUsdIdrPeg } from '@/hooks/useUsdIdrPeg';
import { useIsBorrower } from '@/hooks/useIsBorrower';
import { useNextStepInstead } from '@/hooks/useNextStepInstead';
import { useIsFundingAdmin } from '@/hooks/useIsFundingAdmin';
import { useLoanFlow } from '@/hooks/useLoanFlow';
import { fetchWalletLast, useWalletLast } from '@/hooks/useWalletLast';
import { useVerificationJourney } from '@/hooks/useVerificationJourney';
import { useLoanDeal } from '@/hooks/useLoanDeal';
import { useOldLoanPlan } from '@/hooks/useOldLoanPlan';
import { usePagination } from '@/hooks/usePagination';
import { usePace } from '@/hooks/usePace';
import { useRequestStatus } from '@/hooks/useRequestStatus';
import { useLimitCeilingState } from '@/hooks/useLimitCeiling';
import { useVerificationStatusSync } from '@/hooks/useVerificationStatusSync';

import { toLocalDateString } from '@/utils/dateFormatters';
import { formatCurrency } from '@/utils/decimalHelpers';
import { filterLoans, type LoanFilters } from '@/utils/loanFilters';

import { STARTING_CREDIT_LIMIT } from '@/config/creditTiers';
import { logoImageSrc } from '@/config/navigationConfig';
import { useLocalization } from '@/i18n';
import type { BorrowerContextProfileData } from '@/lib/borrowerContextFit';
import { mapBorrowerContextForSave } from '@/lib/borrowerContextSave';
import { cardTurn } from '@/lib/cardTurn';
import { getBorrowerActiveLoanCount, getBorrowerUsedCreditAmount, isRequestBoardLoanVisible } from '@/lib/borrowerCreditUsage';
import { getEffectiveCreditLimit } from '@/lib/creditLeveling';
import { recordGuidedTourEvent } from '@/lib/guidedTourEvents';
import { readKept, writeKept } from '@/lib/keptField';
import { maximumRepayment } from '@/lib/loanPricing';
import { openLoanFirst } from '@/lib/openLoanFirst';
import { requestAlreadyIn } from '@/lib/requestAlreadyIn';
import { availableAfterFreshPace, capUsableLimit } from '@/lib/pace';
import { fetchHasRepaidLoan, HAS_REPAID_LOAN_QUERY_KEY, useWhichLoanCardEnabled, whichLoanModel, whichLoanView } from '@/lib/whichLoan';
import {
   BORROWER_GUIDED_TOUR_ID,
   GENERAL_GUIDED_TOUR_ID,
   LENDER_GUIDED_TOUR_ID,
   markGuidedTourCompleted,
   recordGuidedTourShown,
   shouldShowGuidedTour
} from '@/lib/guidedTourStorage';
import { ID_PATHS } from '@/lib/idTrack';
import { isLikelyPhilippines } from '@/lib/isLikelyPhilippines';
import { lazyPage } from '@/lib/lazyPage';
import { isCallStep } from '@/lib/nextStepModel';
import { isTransientNetworkError } from '@/lib/isTransientNetworkError';
import { isUserVerified, isVerificationPending } from '@/lib/isUserVerified';
import { chooseLimit, type LimitChoice } from '@/lib/limitChoice';
import { checkIdLoanTerms, ID_NO_RATE_TEXT, idLoanTermMessage, idUsdForIdr } from '@/lib/loanMarket';
import { checkLoanReason, type ReasonCheckLocale } from '@/lib/loanReasonCheck';
import { getLoanRequestCooldownMessage, type LoanRequestRepostStatus } from '@/lib/loanRequestRepostStatus';
import { setPendingSharedRequestId } from '@/lib/pendingSharedRequest';
import { captureApplicationSignals, type CapturedSignals, sendApplicationSignals } from '@/lib/recordApplicationSignals';
import {
   clearKeptLoanTerms,
   clearLoanRequestDraft,
   draftIsResumable,
   draftShowsAStep,
   loadKeptLoanTerms,
   loadLoanRequestDraft,
   loanRequestDraftSavedAt,
   type LoanRequestStepsDone,
   saveKeptLoanTerms,
   saveLoanRequestDraft
} from '@/lib/loanRequestDraft';
import { type LoanRequestDraftRow, type LoanRequestStopStep, syncLoanRequestDraft } from '@/lib/loanRequestDraftSync';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getVerificationUiState, VERIFICATION_STATE_CTA, VERIFICATION_STATE_LABEL } from '@/lib/verificationUiState';
import { clearVerifyFlow, readVerifyFlow, type VerifyMethod } from '@/lib/verifyFlow';
import { hasWalletAddressOnAccount } from '@/lib/walletProvider';
import { formatPointsMajor } from '@/shared/points';
import { fetchUser, fetchUserProfiles, updateBorrowerContext } from '@/store/slices/authSlice';
import { recheckFeeDiscountBeforeSubmit } from '@/lib/feeDiscountApi';
import { buildPaydaySplit, type NoDueDay, splitFitsPaydays } from '@/lib/paydayDates';
import { canSplitRepayment } from '@/lib/repaymentSchedule';
import { createLoan, deleteLoan, fetchLoanRequestRepostStatus, fetchLoans, getLenderRepaidCount } from '@/store/slices/loanSlice';
import {
   changedElsewhere,
   continueRequest,
   dismissedRequestCard,
   dismissRequestCard,
   requestCardId,
   sentPopupCard,
   sentRequestCard
} from '@/lib/requestStatus';
import { fetchMyRequestStatus } from '@/lib/requestStatusApi';
import { clearSickAnswers, keptSickAnswers } from '@/lib/sickReason';
import { saveSickAnswers, useSickQuestions } from '@/lib/sickReasonApi';
import { saveWhyNowAnswer, takePendingWhyNow, useWhyNowCard } from '@/lib/whyNow';
import type { AppDispatch, RootState } from '@/store/store';
import type { User } from '@/types/authTypes';
import { ERROR_CODES } from '@/types/errorCodes';
import { getToastKeyFromErrorCode } from '@/types/errorToastMapping';
import { type CreateLoanData, type Loan, LoanStatus, RepaymentStatus } from '@/types/loanTypes';
import type { AppliedReferralCode, LoanRequestResume } from '@/views/dashboard/components/LoanRequestModal';
import { ApprovedNextSteps, CONNECT_HIPPOS, markCelebrated, StepCelebration, wasCelebrated } from '@/views/dashboard/components/connectKit';
import DeleteLoanRequestModal from '@/views/dashboard/components/DeleteLoanRequestModal';
import EditLoanRequestModal from '@/views/dashboard/components/EditLoanRequestModal';
import LocationPrimingModal from '@/views/dashboard/components/LocationPrimingModal';
import LoanDealCard from '@/views/dashboard/components/LoanDealCard';
import OpenLoanFirstCard, { OldLoanFirst } from '@/views/dashboard/components/OpenLoanFirstCard';
import RequestAlreadyInCard from '@/views/dashboard/components/RequestAlreadyInCard';
import LimitClaimCard from '@/views/dashboard-v2/components/LimitClaimCard';
import OldLoanCard from '@/views/dashboard-v2/components/OldLoanCard';
import { CurrentLimitProvider } from '@/views/dashboard-v2/currentLimit';
import { RequestBoardFilterContextProvider } from '@/views/dashboard/components/RequestBoardFilterContext';
import WalletLastStep from '@/views/dashboard/components/WalletLastStep';
import { amountAfterClaim, useClaimFirst } from '@/views/dashboard/useClaimFirst';
import { useLimitChoice } from '@/views/dashboard/useLimitChoice';
import { PaceQuestCard } from '@/views/pace/PaceCards';
import RequestStatusCard from '@/views/dashboard/components/RequestStatusCard';
import SuccessModal from '@/views/dashboard/components/SuccessModal';
import UserCard from '@/views/dashboard/components/UserCard';
import LoadMoreButton from '@/views/profile/components/shared/LoadMoreButton';
import InviteEarnLabel from '@/views/referral/InviteEarnLabel';

// Temporarily hides the lender "IMPORTANT NOTE" fee banner on the request board.
// Flip to `true` to restore it (see the banner block below, gated on this flag).
const SHOW_LENDER_FEE_NOTE = false;

// Apply card for Indonesia-track borrowers (Bahasa first).
const ID_APPLY_CARD_TEXT = {
   finishTitle: { id: 'Selesaikan pendaftaran', en: 'Finish signing up' },
   finishBody: { id: 'Ikuti langkahnya, lalu ajukan pinjaman pertamamu.', en: 'Finish the steps, then apply for your first loan.' },
   borrow: { id: 'Pinjam', en: 'Borrow' },
   or: { id: ' atau ', en: ' or ' },
   repayWithin: { id: 'Bayar kembali dalam {n} hari.', en: 'Repay within {n} days.' },
   continue: { id: 'Lanjutkan', en: 'Continue' },
   apply: { id: 'Ajukan pinjaman', en: 'Apply For A Loan' }
} as const;

// The reason check answers in the borrower's language, so the line after it has to be in the same one.
const REASON_TRY_AGAIN: Record<ReasonCheckLocale, string> = {
   en: 'Update your reason, then tap “Make Your Request” again.',
   fil: 'I-update ang dahilan mo, tapos i-tap ulit ang “Gumawa ng request”.',
   id: 'Perbarui alasanmu, lalu ketuk “Kirim permintaanmu” lagi.',
   th: 'แก้ไขเหตุผลของคุณ แล้วแตะ “ส่งคำขอของคุณ” อีกครั้ง',
   vi: 'Cập nhật lý do của bạn, rồi nhấn “Gửi yêu cầu” lần nữa.'
};

// Stable empty-array identity so memos/selectors that fall back to "no loans" don't
// produce a fresh [] every render (which would churn downstream useMemos in a loop
// and crash the page — e.g. a blank screen when navigating Back into the board).
const EMPTY_LOANS: Loan[] = [];

const LENDER_NOTE_STORAGE_KEY = 'moodeng_lender_note_dismissed';
const REQUEST_BOARD_PREVIEW_REQUESTS_STORAGE_KEY = 'moodeng-request-board-preview-requests';
const IS_BORROWER_BASE_WALLET_GATE_ENABLED = true;
const VERIFIED_REQUEST_BOARD_TOUR_STEP_COUNT = 5;
/** How long a request that sends itself waits for the look at what changed meanwhile. */
const AUTO_SEND_LOOK_MS = 3000;
const UNVERIFIED_REQUEST_BOARD_TOUR_STEP_COUNT = 4;
const GUEST_REQUEST_BOARD_TOUR_STEP_COUNT = 8;
const DASHBOARD_TOUR_STEP_COUNT = 3;
const TOUR_STEP_EXTRA_DURATION_MS = 3500;
const REQUEST_BOARD_COMPLETION_HIGHLIGHT_MS = 5000;
// Shown before sign-up, so the ladder gate is never known here: staging's wording (src/lib/ladderGate.ts).

// The loan form is as big as the board itself: it comes once the board shows, so it is there by the time they tap
// Request. A tap before that shows the loading hippo until it opens.
const FundWalletSheet = lazyPage(() => import('@/views/fund/FundWalletSheet'));
const PublicQuestionsMenu = lazyPage(() => import('@/views/dashboard/components/PublicQuestionsMenu'));
const LoanRequestModal = lazyPage(() => import('@/views/dashboard/components/LoanRequestModal'));
const LoanFormLoading = () => (
   <div className="fixed inset-0 z-[80]">
      <Loading />
   </div>
);

const getDefaultRequestFilters = (): LoanFilters => ({
   amount: '',
   rate: '',
   date: null,
   loanTime: '',
   borrowType: [],
   network: [],
   search: '',
   sortBy: undefined
});

const hasAppliedRequestFilters = (filters: LoanFilters, customAmount: string) =>
   Boolean(
      filters.amount ||
      filters.rate ||
      filters.date ||
      filters.loanTime ||
      filters.sortBy ||
      (filters.borrowType?.length ?? 0) > 0 ||
      (filters.network?.length ?? 0) > 0 ||
      customAmount.trim()
   );

const REFERRAL_TEST_USER: User = {
   id: 'referral-test-user',
   username: 'referral-test',
   email: 'referral-test@moodeng.local',
   walletAddress: '0x0000000000000000000000000000000000000000',
   walletProvider: 'base_wallet',
   isWorldId: 'ACTIVE',
   mal: 3,
   nal: 0,
   cs: 100,
   userRole: 'borrower',
   createdAt: new Date(0).toISOString(),
   updatedAt: new Date(0).toISOString()
};

const getPreviewRequestDate = (dayOffset: number) => {
   const date = new Date();
   date.setUTCDate(date.getUTCDate() + dayOffset);
   date.setUTCHours(0, 0, 0, 0);
   return date.toISOString();
};

// Demo borrowers shown on the guest request board and lender tour. Moodeng is
// username-only (borrowers stay anonymous), so these are realistic self-chosen handles —
// distinct, with no "-demo" suffix or repeats — so the sample board reads like a genuine
// marketplace rather than placeholder data. Keyed by the loan's borrowerUser id.
const DEMO_BORROWER_HANDLES: Record<string, string> = {
   'request-board-preview-borrower-maya': 'mangorina23',
   'request-board-preview-borrower-jordan': 'jaycee88ph',
   'request-board-preview-borrower-ana': 'anareyna_07',
   'lender-tour-borrower-grace': 'graceling21',
   'lender-tour-borrower-noah': 'nikorider',
   'lender-tour-borrower-liway': 'sarisari_liwa'
};

// URL slug the lender tour's "Check Borrower Insights" step deep-links to. The demo
// profile page ignores the slug (it renders the shared demo insights user via ?demo=rich),
// so this just needs to look like a real handle rather than "maya-demo".
const LENDER_TOUR_BORROWER_HANDLE = DEMO_BORROWER_HANDLES['lender-tour-borrower-grace'];

const PREVIEW_REQUEST_BOARD_BORROWER_CONTEXTS: Record<string, BorrowerContextProfileData> = {
   'request-board-preview-borrower-maya': {
      incomeType: 'full-time',
      paydayType: 'end-of-month',
      paydayStart: 25,
      paydayEnd: 30,
      gapReasons: ['bills_before_payday', 'transport'],
      monthlyIncome: '200_400',
      monthlyExpenses: '50_150',
      profession: 'teacher',
      otherIncome: 'tutor'
   },
   'request-board-preview-borrower-jordan': {
      incomeType: 'part-time',
      paydayType: 'mid-month',
      paydayStart: 10,
      paydayEnd: 15,
      gapReasons: ['medical', 'family_needs'],
      monthlyIncome: 'under_200',
      monthlyExpenses: 'under_50',
      profession: 'market vendor',
      otherIncome: 'domestic work'
   },
   'request-board-preview-borrower-ana': {
      incomeType: 'freelance',
      paydayType: 'irregular',
      paydayStart: null,
      paydayEnd: null,
      gapReasons: ['bills_before_payday', 'transport'],
      monthlyIncome: '400_700',
      monthlyExpenses: '150_300',
      profession: 'graphic designer',
      otherIncome: 'online sales'
   },
   'lender-tour-borrower-grace': {
      incomeType: 'full-time',
      paydayType: 'end-of-month',
      paydayStart: 25,
      paydayEnd: 30,
      gapReasons: ['bills_before_payday', 'transport'],
      monthlyIncome: '200_400',
      monthlyExpenses: '50_150',
      profession: 'teacher',
      otherIncome: 'tutor'
   },
   'lender-tour-borrower-noah': {
      incomeType: 'part-time',
      paydayType: 'mid-month',
      paydayStart: 15,
      paydayEnd: 20,
      gapReasons: ['transport', 'family_needs'],
      monthlyIncome: '200_400',
      monthlyExpenses: '50_150',
      profession: 'delivery rider',
      otherIncome: 'weekend driving'
   },
   'lender-tour-borrower-liway': {
      incomeType: 'full-time',
      paydayType: 'irregular',
      paydayStart: null,
      paydayEnd: null,
      gapReasons: ['bills_before_payday', 'family_needs'],
      monthlyIncome: '400_700',
      monthlyExpenses: '150_300',
      profession: 'sari-sari store owner',
      otherIncome: 'online sales'
   }
};

const buildPreviewRequestBoardLoan = ({
   id,
   trackingId,
   borrowerUser,
   borrowerWallet,
   loanAmount,
   totalRepaymentAmount,
   reason,
   dueInDays
}: {
   id: string;
   trackingId: string;
   borrowerUser: string;
   borrowerWallet: string;
   loanAmount: number;
   totalRepaymentAmount: number;
   reason: string;
   dueInDays: number;
}): Loan => {
   const createdAt = getPreviewRequestDate(-1);

   return {
      id,
      trackingId,
      borrowerWallet,
      lenderWallet: '',
      borrowerUser,
      lenderUser: '',
      loanAmount,
      repaidAmount: 0,
      totalRepaymentAmount,
      reason,
      loanStatus: LoanStatus.REQUESTED,
      repaymentStatus: RepaymentStatus.UNPAID,
      dueDate: getPreviewRequestDate(dueInDays),
      coin: 'USDC',
      hash: [],
      createdAt,
      updatedAt: createdAt
   };
};

const buildPreviewRequestBoardLoans = (): Loan[] => [
   buildPreviewRequestBoardLoan({
      id: 'request-board-preview-loan-1',
      trackingId: 'PREVIEW-REQ-001',
      borrowerUser: 'request-board-preview-borrower-maya',
      borrowerWallet: '0x71c4000000000000000000000000000000009d42',
      loanAmount: 20,
      totalRepaymentAmount: 23,
      reason: 'Groceries and transport for the week',
      dueInDays: 14
   }),
   buildPreviewRequestBoardLoan({
      id: 'request-board-preview-loan-2',
      trackingId: 'PREVIEW-REQ-002',
      borrowerUser: 'request-board-preview-borrower-jordan',
      borrowerWallet: '0x71c4000000000000000000000000000000009d43',
      loanAmount: 15,
      totalRepaymentAmount: 17,
      reason: 'Medicine and school fees this week',
      dueInDays: 10
   }),
   buildPreviewRequestBoardLoan({
      id: 'request-board-preview-loan-3',
      trackingId: 'PREVIEW-REQ-003',
      borrowerUser: 'request-board-preview-borrower-ana',
      borrowerWallet: '0x71c4000000000000000000000000000000009d44',
      loanAmount: 30,
      totalRepaymentAmount: 34,
      reason: 'Bills and transport while waiting on a client payment',
      dueInDays: 21
   })
];

const isPreviewRequestBoardLoan = (loan: Pick<Loan, 'id'>) => loan.id.startsWith('request-board-preview-');

const isRequestBoardPreviewHost = () => {
   if (typeof window === 'undefined') return false;

   return (
      import.meta.env.DEV ||
      ['127.0.0.1', 'localhost'].includes(window.location.hostname) ||
      window.location.hostname.endsWith('.vercel.app')
   );
};

export const shouldShowPreviewRequestBoardLoans = (search: string, loans: Loan[]) => {
   if (!isRequestBoardPreviewHost()) return false;
   if (loans.some((loan) => isRequestBoardLoanVisible(loan))) return false;

   const params = new URLSearchParams(search);
   if (params.get('previewRequests') === '0') {
      window.sessionStorage.removeItem(REQUEST_BOARD_PREVIEW_REQUESTS_STORAGE_KEY);
      return false;
   }

   if (params.has('tour') || params.has('tourPreview') || params.has('lenderTourPreview') || params.has('referralTest')) return true;

   if (params.get('previewRequests') === '1') {
      return true;
   }

   return false;
};

type RequestBoardTourStep = {
   target: string;
   title: string;
   body: string;
   cardPlacement?: 'top' | 'bottom';
   durationMs?: number;
};

const slowTourStep = (step: RequestBoardTourStep): RequestBoardTourStep => ({
   ...step,
   durationMs: (step.durationMs ?? 6000) + TOUR_STEP_EXTRA_DURATION_MS
});
const LENDER_TOUR_USER: User = {
   id: 'lender-tour-user',
   username: 'lender-tour',
   email: 'lender-tour@moodeng.local',
   walletAddress: '0x1111111111111111111111111111111111111111',
   isWorldId: 'ACTIVE',
   mal: 0,
   nal: 0,
   cs: 320,
   userRole: 'lender',
   createdAt: new Date(0).toISOString(),
   updatedAt: new Date(0).toISOString()
};
const TOUR_SAMPLE_LOANS: Loan[] = [
   {
      id: 'lender-tour-loan-1',
      trackingId: 'LENDER-TOUR-001',
      borrowerWallet: '0x71c4000000000000000000000000000000009d42',
      lenderWallet: '',
      borrowerUser: 'lender-tour-borrower-grace',
      lenderUser: '',
      loanAmount: 15,
      repaidAmount: 0,
      totalRepaymentAmount: 17,
      reason: 'Emergency groceries',
      loanStatus: LoanStatus.REQUESTED,
      repaymentStatus: RepaymentStatus.UNPAID,
      dueDate: getPreviewRequestDate(7),
      coin: 'USDC',
      hash: [],
      createdAt: getPreviewRequestDate(-1),
      updatedAt: getPreviewRequestDate(-1)
   },
   {
      id: 'lender-tour-loan-2',
      trackingId: 'LENDER-TOUR-002',
      borrowerWallet: '0x71c4000000000000000000000000000000009d45',
      lenderWallet: '',
      borrowerUser: 'lender-tour-borrower-noah',
      lenderUser: '',
      loanAmount: 25,
      repaidAmount: 0,
      totalRepaymentAmount: 28,
      reason: 'Motorbike repair for delivery work',
      loanStatus: LoanStatus.REQUESTED,
      repaymentStatus: RepaymentStatus.UNPAID,
      dueDate: getPreviewRequestDate(12),
      coin: 'USDC',
      hash: [],
      createdAt: getPreviewRequestDate(-2),
      updatedAt: getPreviewRequestDate(-2)
   },
   {
      id: 'lender-tour-loan-3',
      trackingId: 'LENDER-TOUR-003',
      borrowerWallet: '0x71c4000000000000000000000000000000009d46',
      lenderWallet: '',
      borrowerUser: 'lender-tour-borrower-liway',
      lenderUser: '',
      loanAmount: 40,
      repaidAmount: 0,
      totalRepaymentAmount: 45,
      reason: 'Restock for my sari-sari store',
      loanStatus: LoanStatus.REQUESTED,
      repaymentStatus: RepaymentStatus.UNPAID,
      dueDate: getPreviewRequestDate(18),
      coin: 'USDC',
      hash: [],
      createdAt: getPreviewRequestDate(-1),
      updatedAt: getPreviewRequestDate(-1)
   }
];

export default function RequestBoard() {
   return (
      <RequestBoardFilterContextProvider>
         <RequestBoard$ />
      </RequestBoardFilterContextProvider>
   );
}

function RequestBoard$() {
   const location = useLocation();
   const pathname = location.pathname;
   const navigate = useNavigate();
   const dispatch = useDispatch<AppDispatch>();

   const { showToast, showToastByConfig } = useToast();

   const [showModal, setShowModal] = useState(false);
   const [showPurple, setShowPurple] = useState(false);
   // Location priming (PH market only): show our own "share location" step, then
   // let doCreateLoan fire the native prompt based on the borrower's choice.
   const [showLocationPriming, setShowLocationPriming] = useState(false);
   const locationResolverRef = useRef<((choice: 'share' | 'skip') => void) | null>(null);
   const { locale } = useLocalization();
   const [isSubmitting, setIsSubmitting] = useState(false);
   const [isCheckingReason, setIsCheckingReason] = useState(false);
   // The whole send, from the first check to the saved request: between two checks nothing said so, and the button was live.
   const [isSendingRequest, setIsSendingRequest] = useState(false);
   const [reasonWarning, setReasonWarning] = useState('');
   // Synchronous guard — prevents a second click from slipping through before
   // setIsSubmitting(true) has a chance to re-render and disable the button.
   const isSubmittingRef = useRef(false);
   const [showFilters, setShowFilters] = useState(false);
   const [showLenderNote, setShowLenderNote] = useState(false);
   const [showPublicQuestions, setShowPublicQuestions] = useState(false);
   const [showGuestWorldIdPreview, setShowGuestWorldIdPreview] = useState(false);
   const [hasWorldIdJustVerified, setHasWorldIdJustVerified] = useState(false);
   const [showWorldIdHighlight, setShowWorldIdHighlight] = useState(false);
   const [pendingSubmittedRequestId, setPendingSubmittedRequestId] = useState<string | null>(null);
   const [highlightedRequestId, setHighlightedRequestId] = useState<string | null>(null);
   const [requestToDelete, setRequestToDelete] = useState<Loan | null>(null);
   const [requestToEdit, setRequestToEdit] = useState<Loan | null>(null);
   const [isDeletingRequest, setIsDeletingRequest] = useState(false);
   const [showIouHistory, setShowIouHistory] = useState(false);
   const [showFundSheet, setShowFundSheet] = useState(false);
   const [isOpeningLoanRequest, setIsOpeningLoanRequest] = useState(false);
   const [failedVerifyMethod, setFailedVerifyMethod] = useState<VerifyMethod | null>(null);
   const verifyFailCheckedRef = useRef(false);
   const highlightParamRef = useRef<string | null>(null);
   const [sharedRequestId, setSharedRequestId] = useState<string | null>(null);

   const user = useSelector((state: RootState) => state.auth.user);
   const isFundingAdmin = useIsFundingAdmin();
   const username = useSelector((state: RootState) => state.auth.username);
   const userProfiles = useSelector((state: RootState) => state.auth.userProfiles);
   const isLoading = useSelector((state: RootState) => state.loans.isLoading);
   const requestBoardSearchParams = new URLSearchParams(location.search);
   const isReferralTestMode = import.meta.env.DEV && requestBoardSearchParams.has('referralTest');
   const forceTourPreview = import.meta.env.DEV && requestBoardSearchParams.has('tourPreview');
   const showWorldIdSuccessPreview = import.meta.env.DEV && requestBoardSearchParams.has('worldIdSuccessPreview');
   // DEV-only: ?verifyFailedPreview=worldid|didit force-shows the "we couldn't verify you" modal.
   const verifyFailedPreview = import.meta.env.DEV ? requestBoardSearchParams.get('verifyFailedPreview') : null;
   const showSubmittedRequestSuccessPreview = import.meta.env.DEV && requestBoardSearchParams.has('submittedRequestSuccessPreview');
   const showTourPreview = forceTourPreview || requestBoardSearchParams.has('tour');
   const shouldStartTourImmediately = requestBoardSearchParams.get('startTour') === '1';
   // ?tour=1 with no tourRole yet means someone explicitly asked for the tour (a "Take tour"
   // link, or the congrats screen after onboarding).
   const tourRole = requestBoardSearchParams.get('tourRole');
   const isExplicitTourRequest = showTourPreview && !isReferralTestMode && !forceTourPreview && !tourRole;
   // A guest who isn't signed in can pick "I want to lend" from the role chooser inside the
   // tour intro card (?tour=1&tourRole=lender). That should run the same mocked-lender preview
   // the DEV-only `lenderTourPreview` flag drives — minus the DEV gate — so real production
   // visitors can actually see it. Real, signed-in lenders never match this: it requires
   // the *real* auth state to be empty, not just `isAuthenticated` (which this very flag feeds).
   const isRealUserAuthenticated = Boolean(user?.id && username);
   // Only guests pick a side (borrow / lend / not sure) in the intro card. A signed-in borrower —
   // e.g. fresh from the congrats screen — already chose to borrow, so they get the borrower tour
   // intro on its own, with no lender or "not sure" options.
   const needsTourRoleChoice = isExplicitTourRequest && !isRealUserAuthenticated;
   const wantsGuestLenderTour = showTourPreview && !isRealUserAuthenticated && tourRole === 'lender';
   const isLenderTourPreview = (import.meta.env.DEV && requestBoardSearchParams.has('lenderTourPreview')) || wantsGuestLenderTour;
   const shouldForceReferralTestUser = isReferralTestMode && showTourPreview;
   const effectiveUser = isLenderTourPreview
      ? LENDER_TOUR_USER
      : isReferralTestMode && (shouldForceReferralTestUser || !(user?.id && username))
        ? REFERRAL_TEST_USER
        : user;
   const isAuthenticated = !!(effectiveUser?.id && (username || isReferralTestMode || isLenderTourPreview));
   const hasSelectedRole = Boolean(effectiveUser?.userRole);
   const needsRoleSelection = isAuthenticated && !hasSelectedRole;
   const isWorldIdVerified = isUserVerified(effectiveUser) || hasWorldIdJustVerified;
   const showVerify = !isWorldIdVerified;
   const isPending = isVerificationPending(effectiveUser);
   const verifyUiState = getVerificationUiState(effectiveUser);

   // One-shot: a user who started a verification (World ID or the traditional ID
   // check) but landed back here without finishing — declined, or the World App
   // handoff dropped them out — gets a friendly "we couldn't verify you" modal
   // with a route to support. The verify_flow key is cleared on success, so its
   // presence alongside an unverified, non-pending user means the attempt didn't
   // complete. Covers both methods via the flow's `method`.
   useEffect(() => {
      if (verifyFailCheckedRef.current || !isRealUserAuthenticated) return;
      verifyFailCheckedRef.current = true;
      if (isUserVerified(user) || isVerificationPending(user)) return;
      const pendingFlow = readVerifyFlow();
      if (pendingFlow) {
         setFailedVerifyMethod(pendingFlow.method);
         clearVerifyFlow();
      }
   }, [isRealUserAuthenticated, user]);
   const { modal: verifyModal } = useVerifyYourself();
   // Their next step on the way to a first loan (wallet → Messenger → bio → call → ✅ → apply): the
   // header link and the apply card follow it. "Apply" here opens this board's own loan form.
   const openLoanFormFromJourney = useCallback(() => setShowModal(true), []);
   const journey = useVerificationJourney(openLoanFormFromJourney);
   // Indonesia track (users.market = 'ID', docs/INDONESIA_TRACK.md): their own onboarding at
   // /id/onboarding instead of the journey above, and $5/$10 loans with short terms once the team
   // approved them after the call. Until then every "request" entry sends them to their next step.
   const { data: idOnboarding, isIndo, isLoading: isIdOnboardingLoading } = useIdOnboarding();
   const idLoanRules = isIndo && idOnboarding ? idOnboarding.rules : null;
   const idApproved = isIndo && idOnboarding?.access === 'approved';
   // Rupiah peg: ID borrowers promise a fixed rupiah total, priced at the server's USD/IDR.
   const { rate: usdIdrRate, isLoading: isUsdIdrRateLoading } = useUsdIdrPeg(isIndo);
   const idNeedsOnboarding = isIndo && !idApproved;
   const idLang: 'id' | 'en' = locale === 'id' ? 'id' : 'en';
   // Whatever opened the loan form (Apply card, ?applyLoan=1, the journey nudge, a resumed draft): an
   // Indonesian who isn't approved yet goes to their onboarding instead.
   useEffect(() => {
      if (!showModal || !idNeedsOnboarding) return;
      setShowModal(false);
      navigate(ID_PATHS.onboarding);
   }, [idNeedsOnboarding, navigate, showModal]);
   // Keep the verification badge honest: pull the real Didit status for pending users.
   useVerificationStatusSync();
   const storeIsBorrower = useIsBorrower();
   const isBorrower = isLenderTourPreview ? false : isReferralTestMode || storeIsBorrower;
   const queryClient = useQueryClient();
   const { data: lenderPointsData } = useQuery({
      queryKey: ['request-board-user-points', effectiveUser?.id],
      queryFn: async () => {
         const supabase = getSupabaseBrowserClient();
         const { data, error } = await supabase.from('user_points').select('points_total').eq('user_id', effectiveUser!.id).maybeSingle();
         if (error) throw error;
         return data;
      },
      enabled: !isBorrower && !isLenderTourPreview && Boolean(effectiveUser?.id),
      staleTime: 60_000
   });
   const lenderIouPoints = isLenderTourPreview ? String(effectiveUser?.cs ?? 0) : formatPointsMajor(lenderPointsData?.points_total ?? 0);
   const tourUserId = effectiveUser?.id;
   const isGeneralTour = showTourPreview && !isRealUserAuthenticated && tourRole === 'general';
   const shouldShowGeneralTour =
      isGeneralTour && (shouldStartTourImmediately || shouldShowGuidedTour(GENERAL_GUIDED_TOUR_ID, tourUserId, forceTourPreview));
   const shouldShowBorrowerTour =
      showTourPreview &&
      !isGeneralTour &&
      (!isAuthenticated || isBorrower) &&
      // An explicit "Take tour" always shows the intro, even if they've done the tour before.
      (isExplicitTourRequest || shouldStartTourImmediately || shouldShowGuidedTour(BORROWER_GUIDED_TOUR_ID, tourUserId, forceTourPreview));
   const shouldShowLenderTour =
      showTourPreview &&
      isLenderTourPreview &&
      isAuthenticated &&
      !isBorrower &&
      shouldShowGuidedTour(LENDER_GUIDED_TOUR_ID, tourUserId, forceTourPreview);
   const isGuestBorrowerTour = shouldShowBorrowerTour && !isAuthenticated;
   // Drives the "continue the tour onto the borrower's profile" link in UserCard — a guest
   // has no real session, so the link must carry the preview query params itself rather than
   // relying on a DEV-only check.
   const isGuestLenderTour = shouldShowLenderTour && wantsGuestLenderTour;
   const recordedTourViewsRef = useRef<Set<string>>(new Set());
   const pendingLoanDataRef = useRef<CreateLoanData | null>(null);
   // Tracks the exact reason text we've already shown a low-effort warning for, so a
   // second submit of the same reason goes through (the AI gate is a nudge, not a wall).

   const rawFloanRequests = useSelector((state: RootState) => state.loans?.loans?.floans);
   const floanRequests = useMemo(() => rawFloanRequests || [], [rawFloanRequests]);
   const [hasLoadedRequestBoardLoans, setHasLoadedRequestBoardLoans] = useState(false);
   // The list shows before its borrowers' names: the cards hold a name's space and don't each ask for their own.
   const [areBorrowerNamesLoading, setAreBorrowerNamesLoading] = useState(false);
   const liveRequestBoardLoans = hasLoadedRequestBoardLoans ? floanRequests : EMPTY_LOANS;
   const previewRequestBoardLoans = useMemo(buildPreviewRequestBoardLoans, []);
   const shouldUsePreviewRequestBoardLoans =
      hasLoadedRequestBoardLoans && shouldShowPreviewRequestBoardLoans(location.search, liveRequestBoardLoans);
   const requestBoardLoans = shouldUsePreviewRequestBoardLoans ? previewRequestBoardLoans : liveRequestBoardLoans;

   const today = toLocalDateString();
   const borrowerUserId = effectiveUser?.id || '';
   const lenderUserId = '';
   const [loanAmount, setLoanAmount] = useState('');
   const [totalRepaymentAmount, setTotalRepaymentAmount] = useState('');
   // Loans over $60: pay back in 2 parts (one loan, src/lib/repaymentSchedule.ts).
   const [payInParts, setPayInParts] = useState(false);
   // When their salary comes in ('YYYY-MM-DD', '' = not answered, 'none' = no fixed pay day). Saved as loans.salary_day.
   const [salaryDay, setSalaryDay] = useState('');
   // Their payday day(s) as the request form uses them ([] = none): the first of 2 parts lands on a payday + 2.
   // A ref, set as soon as the form knows: the automatic send can run before a state update would re-render here.
   const paydaysRef = useRef<number[]>([]);
   // The days nobody repays on (holidays, their birthday), for that first part.
   const noDaysRef = useRef<NoDueDay[]>([]);
   const setPaydays = useCallback((next: number[], noDays: NoDueDay[]) => {
      paydaysRef.current = next;
      noDaysRef.current = noDays;
   }, []);
   // Indonesia track: the fixed rupiah total (loans.repay_idr). totalRepaymentAmount follows it at today's rate.
   const [repayIdr, setRepayIdr] = useState('');
   const [reason, setReason] = useState('');
   const [days, setDays] = useState('');
   const [customAmount, setCustomAmount] = useState('');
   // Resumable request draft (see @/lib/loanRequestDraft): `loanRequestResume` is the snapshot we
   // reopen the modal into after a reload; `loanRequestFlowState` is the modal's latest step/bio,
   // which we combine with the terms above to persist. This is what stops the Facebook/Messenger
   // hop from dropping the borrower back at step 1.
   const [loanRequestResume, setLoanRequestResume] = useState<LoanRequestResume | null>(null);
   const [loanRequestFlowState, setLoanRequestFlowState] = useState<LoanRequestResume | null>(null);
   const didAttemptLoanRequestResumeRef = useRef(false);
   // Back from the ID check and now verified, back from proof of income, or "Send my request" on their card: the
   // modal sends the saved request itself.
   const [autoSendLoanRequest, setAutoSendLoanRequest] = useState(false);
   // First we look whether it was changed or sent somewhere else meanwhile, and what they can borrow now.
   const [autoSendLooked, setAutoSendLooked] = useState(false);
   const [requestChanged, setRequestChanged] = useState(false);
   const handleLoanRequestFlowStateChange = useCallback((state: LoanRequestResume) => {
      setLoanRequestFlowState(state);
   }, []);
   const [searchLoan, setSearchLoan] = useState('');
   const [appliedReferral, setAppliedReferral] = useState<AppliedReferralCode | null>(null);
   // Through onboarding but not ID-checked yet ('apply'): they fill in the loan form first and verify
   // as the last step of sending (verifyAtSubmit in LoanRequestModal). Size the form by the limit
   // they'll have once verified — reading 0 here said "above your current limit of $0" and blocked
   // every request. Creating the loan itself still requires verification.
   // Also once they've opened the ID check and come back unverified (left Didit early, declined, in
   // review — stage 'id_with_didit'): the form comes back with their saved terms and must still show
   // their real limit, not $0. Not for a duplicate face: that account is blocked.
   const isApplyingBeforeIdCheck =
      !journey.onboarding && (journey.stage === 'apply' || (journey.stage === 'id_with_didit' && verifyUiState !== 'duplicate'));
   const storedCreditLimit = isAuthenticated
      ? getEffectiveCreditLimit(effectiveUser.cs, isUserVerified(effectiveUser) || isApplyingBeforeIdCheck)
      : 0;
   // The usable limit (spec 6f, public.my_pace): never above the server's paced limit, which the request
   // trigger enforces. Asked again on mount and right before the form opens (that call makes it stick).
   // No answer (old database, network) = the stored limit, exactly as before.
   const paceState = usePace(isAuthenticated && isBorrower && !isReferralTestMode && !isLenderTourPreview);
   const paceLimit = paceState.pace?.limit ?? null;
   const effectiveCreditLimit = capUsableLimit(storedCreditLimit, paceLimit);
   const borrowerCreditLoans = useMemo(() => {
      if (!borrowerUserId) return [];

      return floanRequests.filter((loan) => loan.borrowerUser === borrowerUserId);
   }, [borrowerUserId, floanRequests]);
   const usedCreditAmount = useMemo(() => {
      return getBorrowerUsedCreditAmount(borrowerCreditLoans);
   }, [borrowerCreditLoans]);
   const activeBorrowerLoanCount = useMemo(() => getBorrowerActiveLoanCount(borrowerCreditLoans), [borrowerCreditLoans]);
   const hasReachedActiveLoanLimit = (effectiveUser.mal ?? 0) > 0 && activeBorrowerLoanCount >= (effectiveUser.mal ?? 0);
   const availableCreditLimit = Math.max(effectiveCreditLimit - usedCreditAmount, 0);
   // Funded loans use the whole limit: whatever opened the form (a link, the claim card, a saved request), show what is
   // still to pay instead of a form with $0 to borrow. Not while a request is being sent (it uses the limit itself),
   // in the tours, or for Indonesia (its own form). `formOpen` is the form really being on screen: the question cards
   // before it, the saved request and the team's copy all follow it.
   const isLimitUsedUp =
      isAuthenticated &&
      isBorrower &&
      !isIndo &&
      !isReferralTestMode &&
      !isLenderTourPreview &&
      !shouldShowBorrowerTour &&
      !isSubmitting &&
      effectiveCreditLimit > 0 &&
      availableCreditLimit <= 0;
   const payFirst = useMemo(() => (isLimitUsedUp ? openLoanFirst(borrowerCreditLoans) : null), [borrowerCreditLoans, isLimitUsedUp]);
   // The same with nothing to pay yet: a request that waits uses the whole limit, so say it is already in.
   const requestIn = useMemo(
      () => (isLimitUsedUp && payFirst === null ? requestAlreadyIn(borrowerCreditLoans) : null),
      [borrowerCreditLoans, isLimitUsedUp, payFirst]
   );
   const cardsV2 = useCardsV2Enabled();
   // Their old loan plan (src/lib/oldLoanPlan.ts), only once the form is wanted; null for everyone else.
   const oldLoan = useOldLoanPlan(isAuthenticated && isBorrower && !isIndo && showModal);
   // Started, but the agreement is not signed: that first, then the form (the server refuses the request without it).
   const signFirst = payFirst === null && !isSubmitting && oldLoan?.status === 'active' && oldLoan.contract !== null;
   // A small extra they agreed to on their next loan (src/lib/loanDeal.ts): the same, its own agreement first.
   const loanDeal = useLoanDeal(isAuthenticated && isBorrower && !isIndo && showModal);
   const signDealFirst = payFirst === null && !isSubmitting && !signFirst && Boolean(loanDeal?.contract);
   // A raise that waits is claimed before the form opens (src/views/dashboard/useClaimFirst.ts), so they never ask for
   // a loan at their old limit without knowing. Not when the request sends itself: they are done with the form then.
   const claimFirst = useClaimFirst({
      on:
         isAuthenticated &&
         isBorrower &&
         !isIndo &&
         !isReferralTestMode &&
         !isLenderTourPreview &&
         !shouldShowBorrowerTour &&
         !autoSendLoanRequest,
      opened: showModal && payFirst === null && !signFirst && !signDealFirst,
      ready: hasLoadedRequestBoardLoans
   });
   // A raise they claim there can free part of the limit: only after it, "your request is already in".
   const formWanted = showModal && payFirst === null && !signFirst && !signDealFirst && claimFirst.step === 'form';
   // Good repeat borrowers choose first: the same limit again without papers, or a new one (src/lib/limitChoice.ts).
   const limitChoice = useLimitChoice({
      on:
         isAuthenticated &&
         isBorrower &&
         !isIndo &&
         !isReferralTestMode &&
         !isLenderTourPreview &&
         !shouldShowBorrowerTour &&
         !autoSendLoanRequest,
      opened: formWanted && requestIn === null,
      skip: Boolean(loanRequestResume)
   });
   const formOpen = formWanted && requestIn === null && limitChoice.step === 'form';
   const handleLimitChoice = async (choice: LimitChoice): Promise<boolean> => {
      const { usd, kept } = limitChoice.choice;
      // "New" is the form as it always was: only a "keep" from before has to be taken back.
      if ((choice === 'keep' || kept) && !(await chooseLimit(choice))) return false;
      posthog.capture('limit_choice', { choice, usd });
      // What the form needs from them has changed with it.
      await queryClient.invalidateQueries({ queryKey: ['income-doc-requirement'] });
      if (choice === 'keep' && usd !== null) setLoanAmount(String(Math.min(usd, availableCreditLimit)));
      limitChoice.done();
      return true;
   };
   const handleClaimedFirst = (newLimit: number) => {
      claimFirst.onClaimed();
      const amount = amountAfterClaim(loanAmount, availableCreditLimit, newLimit - usedCreditAmount);
      if (amount === null) return;
      setLoanAmount(amount);
      // A saved request opens on the step they left, past the amount: back to the amount, so they see the new one.
      setLoanRequestResume((resume) =>
         resume
            ? {
                 ...resume,
                 flow: {
                    ...resume.flow,
                    showPapersStep: false,
                    showBorrowerContextStep: false,
                    showContactsStep: false,
                    showVideoCallStep: false
                 }
              }
            : resume
      );
   };
   const oldLoanExtra = oldLoan?.extra || loanDeal?.extra || 0;
   // Their list comes first, then the form's file; asked for sooner if the form opens (or the tour is about to open it).
   // Once wanted it stays, so a refresh of the list never takes the form away with what they typed.
   const [loanFormWanted, setLoanFormWanted] = useState(false);
   if (!loanFormWanted && (hasLoadedRequestBoardLoans || formOpen || shouldShowBorrowerTour)) setLoanFormWanted(true);
   // my_pace answered lower than the stored limit: an amount already in the form (a resumed draft, a
   // default set before the answer) that is above what is free comes down to it. Nothing changes otherwise.
   useEffect(() => {
      if (effectiveCreditLimit >= storedCreditLimit || availableCreditLimit <= 0) return;
      const amount = Number(loanAmount);
      if (Number.isFinite(amount) && amount > availableCreditLimit) setLoanAmount(String(availableCreditLimit));
   }, [availableCreditLimit, effectiveCreditLimit, loanAmount, storedCreditLimit]);
   // "Which loan do you want?" (spec 6b, src/lib/whichLoan.ts), behind the which_loan_card switch (default
   // off; VITE_WHICH_LOAN_CARD_ENABLED=true forces it on). Off: both reads below stay disabled and the card is
   // null, so the form is exactly as before.
   const whichLoanSwitch = useWhichLoanCardEnabled();
   const isWhichLoanOn =
      whichLoanSwitch && isAuthenticated && isBorrower && !isReferralTestMode && !isLenderTourPreview && !isGuestBorrowerTour;
   const { data: hasRepaidLoan } = useQuery({
      queryKey: HAS_REPAID_LOAN_QUERY_KEY,
      queryFn: fetchHasRepaidLoan,
      enabled: isWhichLoanOn,
      staleTime: 60_000,
      retry: false
   });
   const whichLoanCeiling = useLimitCeilingState(isWhichLoanOn);
   // Opened from the quest's "Request $X" (?amount=): they already picked an amount, so no card.
   const [skipWhichLoan, setSkipWhichLoan] = useState(false);
   const whichLoanCard = useMemo(() => {
      const model = whichLoanModel({
         enabled: isWhichLoanOn,
         hasRepaidLoan: hasRepaidLoan ?? null,
         storedLimit: storedCreditLimit,
         paceLimit,
         paceQuest: Boolean(paceState.pace?.quest),
         paceKnown: paceState.known,
         creditInUse: usedCreditAmount,
         ceiling: whichLoanCeiling.ceiling,
         ceilingKnown: whichLoanCeiling.known,
         skip: skipWhichLoan || Boolean(loanRequestResume) || autoSendLoanRequest
      });
      return model ? whichLoanView(model, locale === 'fil' ? 'fil' : 'en') : null;
   }, [
      autoSendLoanRequest,
      hasRepaidLoan,
      isWhichLoanOn,
      loanRequestResume,
      locale,
      paceLimit,
      paceState.known,
      paceState.pace?.quest,
      skipWhichLoan,
      storedCreditLimit,
      usedCreditAmount,
      whichLoanCeiling.ceiling,
      whichLoanCeiling.known
   ]);
   const canUseReferralBoost =
      isReferralTestMode ||
      (isAuthenticated &&
         isBorrower &&
         // Approved borrowers fill in the form before their ID check, so they get the referral card
         // there too — it was the only place to enter a code, and they never saw it.
         (isUserVerified(effectiveUser) || isApplyingBeforeIdCheck) &&
         effectiveCreditLimit <= STARTING_CREDIT_LIMIT &&
         borrowerCreditLoans.length === 0);
   // "Who invited you?" is asked here, before the first request (not at sign-up any more), only without a code.
   const hasInviter = useHasInviter(Boolean(effectiveUser?.hasReferral), formOpen, canUseReferralBoost && !isReferralTestMode);
   const hasBorrowerBaseWallet = !IS_BORROWER_BASE_WALLET_GATE_ENABLED || hasWalletAddressOnAccount(effectiveUser);
   // Wallet last (src/hooks/useWalletLast.ts): no wallet needed to open the loan form — it's made as the
   // very last step of sending (WalletLastStep), after the ID check. Not Indonesia (Walt, its own step).
   const { walletLast, isLoading: isWalletLastLoading } = useWalletLast();
   const walletMadeAtSend = walletLast && !isIndo;
   const canOpenLoanForm = hasBorrowerBaseWallet || walletMadeAtSend;
   const [showWalletLast, setShowWalletLast] = useState(false);
   // The wallet WalletLastStep just made (the profile may not have refreshed yet), and the submit it
   // interrupted, which runs again once the wallet exists.
   const walletOverrideRef = useRef<string | null>(null);
   const pendingWalletSubmitRef = useRef<{ borrowerContext?: import('@/lib/borrowerContextFit').BorrowerContextState } | null>(null);
   // A wallet the borrower JUST connected is live in wagmi before its address finishes
   // saving to their profile (useWalletSync → updateUser is async). During that window
   // `hasBorrowerBaseWallet` is still false; we use this to hold the "apply loan" intent
   // instead of bouncing them back to wallet setup — see the openLoanRequest effect below.
   const { isConnected: isWalletLiveConnected } = useAccount();
   const shouldOpenLoanRequest =
      (location.state as { openLoanRequest?: boolean } | null)?.openLoanRequest === true ||
      new URLSearchParams(location.search).get('applyLoan') === '1';

   // Never active: the loan form closes from its own backdrop (onBackdropPress). A document-wide
   // outside-click also caught taps on the form's popups, toasts and the location question.
   const loanRequestModalRef = useClickOutside<HTMLDivElement>(() => setShowModal(false), false) as RefObject<HTMLDivElement>;
   const publicQuestionsRef = useClickOutside<HTMLDivElement>(
      () => setShowPublicQuestions(false),
      showPublicQuestions
   ) as RefObject<HTMLDivElement>;
   const highlightedRequestRef = useRef<HTMLDivElement | null>(null);
   const lastScrolledHighlightedRequestIdRef = useRef<string | null>(null);
   const submittedRequestPreviewRunRef = useRef<string | null>(null);
   const editRequestModalRef = useClickOutside<HTMLDivElement>(() => setRequestToEdit(null), Boolean(requestToEdit)) as RefObject<HTMLDivElement>;
   const deleteRequestModalRef = useClickOutside<HTMLDivElement>(() => {
      if (!isDeletingRequest) setRequestToDelete(null);
   }, Boolean(requestToDelete)) as RefObject<HTMLDivElement>;

   const [filters, setFilters] = useState<LoanFilters>(() => getDefaultRequestFilters());
   const hasActiveRequestFilters = useMemo(() => hasAppliedRequestFilters(filters, customAmount), [filters, customAmount]);

   useEffect(() => {
      if (showWorldIdSuccessPreview) {
         setHasWorldIdJustVerified(true);
         setShowWorldIdHighlight(true);
      }
   }, [showWorldIdSuccessPreview]);

   useEffect(() => {
      if (!showWorldIdHighlight) return;

      const timeoutId = window.setTimeout(() => setShowWorldIdHighlight(false), REQUEST_BOARD_COMPLETION_HIGHLIGHT_MS);
      return () => window.clearTimeout(timeoutId);
   }, [showWorldIdHighlight]);

   useEffect(() => {
      if (!highlightedRequestId) {
         lastScrolledHighlightedRequestIdRef.current = null;
         return;
      }

      const timeoutId = window.setTimeout(() => setHighlightedRequestId(null), REQUEST_BOARD_COMPLETION_HIGHLIGHT_MS);
      return () => window.clearTimeout(timeoutId);
   }, [highlightedRequestId]);

   const clear = () => {
      setTotalRepaymentAmount('');
      setRepayIdr('');
      setLoanAmount('');
      setReason('');
      setDays('');
      setPayInParts(false);
      setSalaryDay('');
      setAppliedReferral(null);
   };

   // Resume a request that was mid-flow when the app reloaded (typically the Messenger hop on a
   // phone). Runs once, after auth + the user are known: restore the terms and reopen the modal into
   // the saved step. Verification is still re-read server-side by ContactsStep, so a stale snapshot
   // can only put the borrower back on the right screen — never falsely mark them verified.
   useEffect(() => {
      if (didAttemptLoanRequestResumeRef.current) return;
      if (!isAuthenticated || !isBorrower || !effectiveUser?.id) return;
      didAttemptLoanRequestResumeRef.current = true;

      const draft = loadLoanRequestDraft(effectiveUser.id);
      if (!draft || !draftIsResumable(draft)) {
         // The form was open on its first screen when the page reloaded: open it again, with what they typed (kept terms).
         if (readKept<string>('loan:open') === effectiveUser.id) setShowModal(true);
         return;
      }

      setLoanAmount(draft.terms.loanAmount);
      setTotalRepaymentAmount(draft.terms.totalRepaymentAmount);
      setReason(draft.terms.reason);
      setDays(draft.terms.days);
      setPayInParts(Boolean(draft.terms.payInParts));
      setAppliedReferral(draft.referral);
      setLoanRequestResume({
         flow: draft.flow,
         referral: draft.referral,
         borrowerContext: draft.borrowerContext,
         profileName: draft.profileName
      });
      const isWaitingOnIdCheck = Boolean(draft.sendAfterVerify || draft.prefillOnly);
      if (isWaitingOnIdCheck && !isUserVerified(effectiveUser)) {
         // ID still with Didit (e.g. manual review): keep the terms ready for when they tap Apply,
         // but don't pop the form open on every visit — there's nothing they can do until it clears.
         return;
      }
      // Back from proof of income (the last step): send it. The modal waits for fresh income facts,
      // and the gate still runs, so nothing goes out until a document is actually on file.
      if (draft.sendAfterVerify || draft.sendAfterDocs) {
         setAutoSendLoanRequest(true);
         const keptAt = loanRequestDraftSavedAt(effectiveUser.id);
         void Promise.race([
            Promise.all([fetchMyRequestStatus(), paceState.refresh()]).then(([status]) => status),
            // No answer: it goes on with what they filled in on this phone, as it always did.
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), AUTO_SEND_LOOK_MS))
         ]).then((status) => {
            const changed = changedElsewhere(status, draft.terms, keptAt);
            if (changed) {
               setLoanAmount(changed.loanAmount);
               setTotalRepaymentAmount(changed.totalRepaymentAmount);
               setReason(changed.reason);
               setDays(changed.days);
               setPayInParts(Boolean(changed.payInParts));
               setRequestChanged(true);
            }
            setAutoSendLooked(true);
         });
      }
      // Verified and shown the filled-in form once: that's what the kept terms were for. Use them up
      // now, so dismissing the form any way (backdrop, leaving the page) doesn't reopen it on every
      // visit for the next 3 days.
      if (draft.prefillOnly) saveLoanRequestDraft(effectiveUser.id, { ...draft, prefillOnly: false });
      setShowModal(true);
      // Resume once per load, against the profile as it is now.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [isAuthenticated, isBorrower, effectiveUser?.id]);

   // The team's copy of a request that's started but not sent yet (see @/lib/loanRequestDraftSync):
   // written a few seconds after the terms or the screen change, right away when the form sends them
   // off the page (proof of income, ID check), and on close. Only for the real signed-in borrower,
   // never the tour / referral test users. Closing never removes it; a new loan marks it sent.
   const canMirrorTeamDraft = Boolean(user?.id) && effectiveUser?.id === user?.id && isBorrower;
   // "Your request" (switch request_status_card): where their request is and what is missing. Off = nothing below changes.
   const myRequest = useRequestStatus(canMirrorTeamDraft && !shouldShowBorrowerTour ? user?.id : null);
   // Their next step in the words home uses, in place of the apply card.
   const boardNext = useNextStepInstead(user, journey, canMirrorTeamDraft && !shouldShowBorrowerTour && !isIndo);
   const refreshMyRequestRef = useRef(myRequest.refresh);
   refreshMyRequestRef.current = myRequest.refresh;
   const cardLanguage = locale === 'fil' ? 'fil' : 'en';
   const [dismissedRequest, setDismissedRequest] = useState(dismissedRequestCard);
   const draftInMotion = !formOpen && !payFirst && !requestIn && myRequest.read?.request?.stage === 'draft' ? myRequest.read.request : null;
   const myDraft = draftInMotion && requestCardId(draftInMotion) !== dismissedRequest ? draftInMotion : null;
   const pendingTeamDraftRef = useRef<LoanRequestDraftRow | null>(null);
   const teamDraftTimerRef = useRef<number | null>(null);
   const flushTeamDraft = useCallback(() => {
      if (teamDraftTimerRef.current !== null) {
         window.clearTimeout(teamDraftTimerRef.current);
         teamDraftTimerRef.current = null;
      }
      const row = pendingTeamDraftRef.current;
      pendingTeamDraftRef.current = null;
      // The card reads the server's copy: look again once it is saved.
      if (row) void syncLoanRequestDraft(row).then(() => refreshMyRequestRef.current());
   }, []);
   // Sending: drop the pending copy, so a late write can't undo the database's "sent" mark.
   const cancelTeamDraft = useCallback(() => {
      if (teamDraftTimerRef.current !== null) window.clearTimeout(teamDraftTimerRef.current);
      teamDraftTimerRef.current = null;
      pendingTeamDraftRef.current = null;
   }, []);
   // The form just closed: what they sent in it may have moved the card.
   useEffect(() => {
      if (!formOpen) void refreshMyRequestRef.current();
   }, [formOpen]);
   const currentStopStep: LoanRequestStopStep = loanRequestFlowState?.stopStep ?? 'terms';
   const referralCode = (loanRequestFlowState?.referral ?? appliedReferral)?.code ?? null;
   // Only these three, so typing on a later screen does not put the write off.
   const { contactsStepDone = false, videoCallStepDone = false, borrowerContextPromptSeen = false } = loanRequestFlowState?.flow ?? {};
   const stepsDone = useMemo(
      () => ({ contactsStepDone, videoCallStepDone, borrowerContextPromptSeen }),
      [contactsStepDone, videoCallStepDone, borrowerContextPromptSeen]
   );
   // Set once the form hands them off the page (left_for_documents / left_for_id_check), so a last
   // re-render on the way out can't overwrite that with the screen underneath. Reset on the next open.
   const teamDraftHandedOffRef = useRef(false);
   useEffect(() => {
      if (formOpen) teamDraftHandedOffRef.current = false;
   }, [formOpen]);
   useEffect(() => {
      // Not before their loans are in: until then we don't know they have anything left to borrow.
      if (!formOpen || !hasLoadedRequestBoardLoans || !canMirrorTeamDraft || teamDraftHandedOffRef.current) return;
      pendingTeamDraftRef.current = { loanAmount, totalRepaymentAmount, reason, days, step: currentStopStep, payInParts, referralCode, stepsDone };
      if (teamDraftTimerRef.current !== null) window.clearTimeout(teamDraftTimerRef.current);
      teamDraftTimerRef.current = window.setTimeout(flushTeamDraft, 4000);
   }, [formOpen, hasLoadedRequestBoardLoans, canMirrorTeamDraft, loanAmount, totalRepaymentAmount, reason, days, currentStopStep, payInParts, referralCode, stepsDone, flushTeamDraft]);
   // Leaving the page (or the form closing) mustn't drop the last few seconds of typing.
   useEffect(() => flushTeamDraft, [flushTeamDraft]);
   useEffect(() => {
      // The loans can load a moment after the form opened: with nothing left to borrow, what it had is not a request.
      if (payFirst || requestIn) cancelTeamDraft();
      else if (!formOpen) flushTeamDraft();
   }, [cancelTeamDraft, flushTeamDraft, formOpen, payFirst, requestIn]);
   const writeTeamDraftNow = useCallback(
      (step: LoanRequestStopStep, done?: LoanRequestStepsDone) => {
         if (!canMirrorTeamDraft) return;
         teamDraftHandedOffRef.current = true;
         pendingTeamDraftRef.current = { loanAmount, totalRepaymentAmount, reason, days, step, payInParts, referralCode, stepsDone: done ?? stepsDone };
         flushTeamDraft();
      },
      [canMirrorTeamDraft, days, flushTeamDraft, loanAmount, payInParts, reason, referralCode, stepsDone, totalRepaymentAmount]
   );

   // The ID check leaves for /verify and Didit, which unmounts this page and the form. Save the terms now (the
   // regular snapshot skips the terms screen) and mark them to be sent once the borrower is back verified — the
   // form promises "What you typed is kept". `done`: the ID check was the last step, so every step before it is
   // finished; without it ("Continue verification"), only what they finished in this open.
   const handleVerifyToSend = useCallback((done?: LoanRequestStepsDone) => {
      // Nothing typed yet (e.g. "View status" on an empty form): nothing to keep or send.
      if (!effectiveUser?.id || (!loanAmount && !reason)) return;
      writeTeamDraftNow('left_for_id_check', done);
      const flow = done ?? loanRequestFlowState?.flow;
      // Their "About you" answers go on the account now, not with the request: the ID check often ends in another
      // browser (from inside Messenger to Chrome), where this draft isn't, and they'd answer it all again.
      const about = loanRequestFlowState?.borrowerContext;
      if (!effectiveUser.incomeType && about?.incomeSetup && about.paydayWindow && about.cashGaps.length > 0) {
         const mapped = mapBorrowerContextForSave(about);
         // Saving an empty job would wipe the one on the account.
         void dispatch(updateBorrowerContext({ ...mapped, profession: mapped.profession ?? effectiveUser.profession ?? undefined }));
      }
      saveLoanRequestDraft(effectiveUser.id, {
         terms: { loanAmount, totalRepaymentAmount, reason, days, payInParts },
         referral: loanRequestFlowState?.referral ?? appliedReferral,
         // No step on screen when they come back: the request goes out by itself, and a step it still needs opens then.
         flow: {
            showReferralStep: false,
            showBorrowerContextStep: false,
            bioPage: 1,
            showContactsStep: false,
            showVideoCallStep: false,
            contactsStepDone: flow?.contactsStepDone ?? false,
            videoCallStepDone: flow?.videoCallStepDone ?? false,
            borrowerContextPromptSeen: flow?.borrowerContextPromptSeen ?? false
         },
         borrowerContext: loanRequestFlowState?.borrowerContext ?? { incomeSetup: '', paydayWindow: '', cashGaps: [] },
         profileName: loanRequestFlowState?.profileName ?? '',
         sendAfterVerify: true
      });
   }, [
      appliedReferral,
      days,
      dispatch,
      effectiveUser?.id,
      effectiveUser?.incomeType,
      effectiveUser?.profession,
      loanAmount,
      loanRequestFlowState,
      payInParts,
      reason,
      totalRepaymentAmount,
      writeTeamDraftNow
   ]);

   // "Send proof of income" ($40+) leaves for /documents. It's the LAST step (2026-11-15): Messenger,
   // WhatsApp, job, bio and the call are all done by now, so keep the request and send it by itself
   // once they're back with a document sent — they used to come back to a refilled form and had to
   // find Send again (and were told "you don't need to do anything").
   // `seen` = they went through the terms. Left before that screen: kept and filled in, but they send it themselves.
   const handleLeaveForDocuments = useCallback((seen: boolean) => {
      if (!effectiveUser?.id || (!loanAmount && !reason)) return;
      writeTeamDraftNow('left_for_documents');
      const flow = loanRequestFlowState?.flow;
      saveLoanRequestDraft(effectiveUser.id, {
         terms: { loanAmount, totalRepaymentAmount, reason, days, payInParts },
         referral: loanRequestFlowState?.referral ?? appliedReferral,
         flow: {
            showReferralStep: false,
            showBorrowerContextStep: false,
            bioPage: 1,
            showContactsStep: false,
            showVideoCallStep: false,
            // What they finished stays finished, so the send doesn't stop on a screen they've done.
            contactsStepDone: flow?.contactsStepDone ?? false,
            videoCallStepDone: flow?.videoCallStepDone ?? false,
            borrowerContextPromptSeen: flow?.borrowerContextPromptSeen ?? false
         },
         borrowerContext: loanRequestFlowState?.borrowerContext ?? { incomeSetup: '', paydayWindow: '', cashGaps: [] },
         profileName: loanRequestFlowState?.profileName ?? '',
         ...(seen ? { sendAfterDocs: true } : { prefillOnly: true })
      });
   }, [appliedReferral, days, effectiveUser?.id, loanAmount, loanRequestFlowState, payInParts, reason, totalRepaymentAmount, writeTeamDraftNow]);

   // The auto-send fired: drop the "send after verify" mark so a failed send (reason check, cooldown)
   // can't re-fire on every reload. The terms stay on the open form for them to fix and send.
   const handleAutoSubmitStarted = useCallback(() => {
      setAutoSendLoanRequest(false);
      if (!effectiveUser?.id) return;
      const draft = loadLoanRequestDraft(effectiveUser.id);
      if (draft?.sendAfterVerify || draft?.sendAfterDocs) saveLoanRequestDraft(effectiveUser.id, { ...draft, sendAfterVerify: false, sendAfterDocs: false });
   }, [effectiveUser?.id]);

   // Snapshot the in-progress request whenever the terms or the modal's step change, so a reload
   // mid-flow can resume. Only while the modal is open and only once the borrower is past the first
   // screen (draftIsResumable) — there's nothing worth reopening the whole modal for otherwise.
   useEffect(() => {
      if (!formOpen || !effectiveUser?.id || !loanRequestFlowState) return;
      // Handed off (ID check, proof of income): a last re-render of the terms underneath must not wipe "send it once
      // they're back". A step on screen again means they are still here: that is worth keeping.
      if (teamDraftHandedOffRef.current && !draftShowsAStep(loanRequestFlowState.flow)) return;
      const draft = {
         terms: { loanAmount, totalRepaymentAmount, reason, days, payInParts },
         referral: loanRequestFlowState.referral,
         flow: loanRequestFlowState.flow,
         borrowerContext: loanRequestFlowState.borrowerContext,
         profileName: loanRequestFlowState.profileName
      };
      if (draftIsResumable(draft)) saveLoanRequestDraft(effectiveUser.id, draft);
   }, [formOpen, effectiveUser?.id, loanRequestFlowState, loanAmount, totalRepaymentAmount, reason, days, payInParts]);

   // Only a reload leaves this mark behind: closing the form or going to another page takes it away.
   useEffect(() => {
      if (!formOpen || !effectiveUser?.id) return undefined;
      writeKept('loan:open', effectiveUser.id);
      return () => writeKept('loan:open', null);
   }, [formOpen, effectiveUser?.id]);

   // What they typed on the first screen outlives closing the form (see saveKeptLoanTerms): a stop for
   // proof of income or for connecting Messenger/WhatsApp can take hours, and nobody should type their
   // request twice. Filled back in when the form next opens empty; cleared once the request posts.
   useEffect(() => {
      if (!formOpen || !effectiveUser?.id || isIndo) return;
      if (!loanAmount && !reason && !days && !totalRepaymentAmount) {
         const kept = loadKeptLoanTerms(effectiveUser.id);
         if (!kept) return;
         setLoanAmount(kept.loanAmount);
         setTotalRepaymentAmount(kept.totalRepaymentAmount);
         setReason(kept.reason);
         setDays(kept.days);
         return;
      }
      saveKeptLoanTerms(effectiveUser.id, { loanAmount, totalRepaymentAmount, reason, days });
   }, [formOpen, effectiveUser?.id, isIndo, loanAmount, totalRepaymentAmount, reason, days]);

   // Straight to wallet setup, not Welcome: these borrowers already signed up and saw Welcome, and its
   // "Explore Moodeng" sent them right back here — a loop that let people skip setup entirely.
   const goToBorrowerOnboardingStart = useCallback(
      (returnTo?: string) => {
         setShowModal(false);
         navigate('/onboarding/wallet', returnTo ? { state: { returnTo } } : undefined);
      },
      [navigate]
   );

   const goToBorrowerWalletSetup = useCallback(
      (returnTo?: string, replace = false) => {
         setShowModal(false);
         navigate('/onboarding/wallet', { replace, state: returnTo ? { returnTo } : undefined });
      },
      [navigate]
   );

   const handleMissingBorrowerWallet = useCallback(() => {
      setShowModal(false);
      goToBorrowerWalletSetup('loan-request');
   }, [goToBorrowerWalletSetup]);

   const handleFiltersChange = (newFilters: Partial<LoanFilters>) => {
      setFilters((prev) => {
         const updated = { ...prev, ...newFilters };
         if ('date' in newFilters && newFilters.date !== null) updated.loanTime = '';
         if ('loanTime' in newFilters && newFilters.loanTime !== '') updated.date = null;
         return updated;
      });
   };

   const resetRequestFilters = useCallback(() => {
      setFilters(getDefaultRequestFilters());
      setCustomAmount('');
      setShowFilters(false);
   }, []);

   const handleFilterButtonClick = useCallback(() => {
      if (hasActiveRequestFilters) {
         resetRequestFilters();
         return;
      }

      setShowFilters((current) => !current);
   }, [hasActiveRequestFilters, resetRequestFilters]);

   const showLoanRequestCooldown = useCallback(
      (status: LoanRequestRepostStatus) => {
         showToast(TOAST_TYPES.WARNING, 'New request paused', getLoanRequestCooldownMessage(status), 'OK', 'acknowledge');
      },
      [showToast]
   );

   const ensureCanCreateLoanRequest = useCallback(async () => {
      if (!isAuthenticated || !isBorrower || isReferralTestMode || isLenderTourPreview) return true;

      try {
         const repostStatus = await dispatch(fetchLoanRequestRepostStatus()).unwrap();

         if (!repostStatus.canCreate) {
            showLoanRequestCooldown(repostStatus);
            return false;
         }

         return true;
      } catch (error) {
         console.error('Error checking loan request repost status:', (error as Error).message || error);
         showToast(
            TOAST_TYPES.ERROR,
            'Request limit unavailable',
            'We could not check your request limit. Please try again.',
            'OK',
            'acknowledge'
         );
         return false;
      }
   }, [dispatch, isAuthenticated, isBorrower, isLenderTourPreview, isReferralTestMode, showLoanRequestCooldown, showToast]);

   const handleApplyLoanClick = async (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      await openLoanForm();
   };

   /** Every check the "Apply" button makes, then the form. `beforeOpen` runs only when the form really opens. */
   const openLoanForm = async (beforeOpen?: (available: number) => void) => {
      if (isOpeningLoanRequest) return;
      if (idNeedsOnboarding) {
         navigate(ID_PATHS.onboarding);
         return;
      }
      setIsOpeningLoanRequest(true);

      try {
         // my_pace first: the form must open on the limit the server will accept.
         const { available: freshAvailable } = await availableAfterFreshPace(paceState.refresh, storedCreditLimit, usedCreditAmount);
         // A tap before the switch "wallet last" was read: wait for its answer, not for the wallet page.
         const canOpen =
            canOpenLoanForm ||
            (isWalletLastLoading &&
               !isIndo &&
               (await queryClient.fetchQuery({ queryKey: ['wallet-last'], queryFn: fetchWalletLast, staleTime: 60_000 }).catch(() => false)));
         if (!isWorldIdVerified && !canOpen) {
            goToBorrowerOnboardingStart('loan-request');
            return;
         }

         if (!canOpen) {
            handleMissingBorrowerWallet();
            return;
         }

         // Not ID-checked yet: that is the last step of sending, so the request they started opens filled in here too.
         if (!isWorldIdVerified) {
            beforeOpen?.(freshAvailable);
            setShowModal(true);
            return;
         }

         if (hasReachedActiveLoanLimit) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.LOAN_LIMIT_REACHED));
            return;
         }

         if (freshAvailable <= 0 && (payFirst || requestIn)) {
            setShowModal(true);
            return;
         }
         if (freshAvailable <= 0) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.LOAN_AMOUNT_EXCEEDS_LIMIT));
            return;
         }
         if (!(await ensureCanCreateLoanRequest())) {
            return;
         }
         beforeOpen?.(freshAvailable);
         setShowModal(true);
      } finally {
         window.setTimeout(() => setIsOpeningLoanRequest(false), 180);
      }
   };

   // The "Your request" card of an unsent request: back into the form where they stopped, filled in. Everything in
   // already (`ready`): their tap here is the send, so it goes out by itself, through the same checks as always. Only the
   // video answer left: the same, those checks stop on it.
   const continueMyRequest = async () => {
      const request = myRequest.read?.request;
      if (request?.stage !== 'draft' || !effectiveUser?.id) return;
      const isReady = myRequest.card?.key === 'ready' || myRequest.card?.items.some((item) => item.kind === 'video') === true;
      await openLoanForm((available) => {
         const { terms, draft, check } = continueRequest(request, loadLoanRequestDraft(effectiveUser.id), Date.now(), available);
         setLoanAmount(terms.loanAmount);
         setTotalRepaymentAmount(terms.totalRepaymentAmount);
         setReason(terms.reason);
         setDays(terms.days);
         setPayInParts(Boolean(terms.payInParts));
         setSkipWhichLoan(true);
         setAppliedReferral(draft.referral);
         setLoanRequestResume({
            flow: { ...draft.flow, showPapersStep: !isReady && !check },
            check,
            referral: draft.referral,
            borrowerContext: draft.borrowerContext,
            profileName: draft.profileName
         });
         // Never by itself with an amount or a day that no longer holds.
         // The card shows the team's copy, read just now.
         if (isReady && !check) {
            setAutoSendLooked(true);
            setAutoSendLoanRequest(true);
         }
      });
   };
   const continueMyRequestRef = useRef(continueMyRequest);
   continueMyRequestRef.current = continueMyRequest;
   // From the home card (?continue=1): once their request is known, straight back into it.
   const continueAskedRef = useRef(false);
   const wantsContinue = new URLSearchParams(location.search).get('continue') === '1';
   const continueKnown = myRequest.card !== null && myRequest.read?.request?.stage === 'draft' && hasLoadedRequestBoardLoans;
   useEffect(() => {
      if (!wantsContinue || !continueKnown || continueAskedRef.current) return;
      continueAskedRef.current = true;
      navigate(pathname, { replace: true, state: null });
      void continueMyRequestRef.current();
   }, [wantsContinue, continueKnown, navigate, pathname]);

   // Closed on the papers step with the card on: keep what they typed, the card on the board brings them back to it.
   const keepForCard = useCallback((): boolean => {
      const draft = myRequest.on && effectiveUser?.id ? loadLoanRequestDraft(effectiveUser.id) : null;
      if (!draft?.flow.showPapersStep) return false;
      saveLoanRequestDraft(effectiveUser.id, { ...draft, closedOnPapers: true });
      return true;
   }, [effectiveUser?.id, myRequest.on]);

   const handleLoanModalBackdropPress = useCallback(() => {
      keepForCard();
      setRequestChanged(false);
      setShowModal(false);
   }, [keepForCard]);
   const handleCloseModal = useCallback(() => {
      setShowModal(false);
      setSkipWhichLoan(false);
      pendingLoanDataRef.current = null;
      setLoanRequestResume(null);
      setLoanRequestFlowState(null);
      setAutoSendLoanRequest(false);
      setRequestChanged(false);
      // Terms already sent off to the ID check, closed while the ID is still being checked: keep
      // them so the form comes back filled in once verified — but no longer send it by itself.
      const draft = effectiveUser?.id ? loadLoanRequestDraft(effectiveUser.id) : null;
      if (draft && (draft.sendAfterVerify || draft.prefillOnly) && !isUserVerified(effectiveUser)) {
         saveLoanRequestDraft(effectiveUser.id, { ...draft, sendAfterVerify: false, prefillOnly: true });
         return;
      }
      if (keepForCard()) return;
      // Otherwise closing is a deliberate abandon — drop the resumable snapshot so it can't reopen later.
      clearLoanRequestDraft();
   }, [effectiveUser, keepForCard]);
   const handleVerifyHeaderClick = useCallback(() => {
      journey.go();
   }, [journey]);
   const handleRequestBoardTourStepChange = useCallback(
      (index: number) => {
         if (!isAuthenticated) {
            setShowGuestWorldIdPreview(index === 2);
            setShowModal(index === 3);
            setShowPublicQuestions(index === 6);

            if (index === 6) {
               window.setTimeout(() => {
                  const questionsPanel = document.querySelector<HTMLElement>('[data-tour-target="request-common-questions-panel"]');
                  questionsPanel?.scrollTo({ top: questionsPanel.scrollHeight, behavior: 'smooth' });
               }, 180);
            }
            return;
         }

         if (showVerify) {
            setShowModal(index >= 3);
            return;
         }

         if (index >= 2) setShowModal(true);
      },
      [isAuthenticated, showVerify]
   );
   useEffect(() => {
      if (!shouldShowBorrowerTour || forceTourPreview) return;

      const viewKey = `${BORROWER_GUIDED_TOUR_ID}:${tourUserId || 'guest'}`;
      if (recordedTourViewsRef.current.has(viewKey)) return;

      recordedTourViewsRef.current.add(viewKey);
      const shownCount = recordGuidedTourShown(BORROWER_GUIDED_TOUR_ID, tourUserId);
      void recordGuidedTourEvent({
         eventType: 'shown',
         metadata: { path: location.pathname, role: isBorrower ? 'borrower' : 'guest' },
         shownCount,
         tourId: BORROWER_GUIDED_TOUR_ID,
         userId: tourUserId
      });
   }, [forceTourPreview, isBorrower, location.pathname, shouldShowBorrowerTour, tourUserId]);

   useEffect(() => {
      if (!shouldShowLenderTour || forceTourPreview) return;

      const viewKey = `${LENDER_GUIDED_TOUR_ID}:${tourUserId || 'guest'}`;
      if (recordedTourViewsRef.current.has(viewKey)) return;

      recordedTourViewsRef.current.add(viewKey);
      const shownCount = recordGuidedTourShown(LENDER_GUIDED_TOUR_ID, tourUserId);
      void recordGuidedTourEvent({
         eventType: 'shown',
         metadata: { path: location.pathname, role: 'lender' },
         shownCount,
         tourId: LENDER_GUIDED_TOUR_ID,
         userId: tourUserId
      });
   }, [forceTourPreview, location.pathname, shouldShowLenderTour, tourUserId]);

   useEffect(() => {
      if (!shouldShowGeneralTour || forceTourPreview) return;

      const viewKey = `${GENERAL_GUIDED_TOUR_ID}:${tourUserId || 'guest'}`;
      if (recordedTourViewsRef.current.has(viewKey)) return;

      recordedTourViewsRef.current.add(viewKey);
      const shownCount = recordGuidedTourShown(GENERAL_GUIDED_TOUR_ID, tourUserId);
      void recordGuidedTourEvent({
         eventType: 'shown',
         metadata: { path: location.pathname, role: 'general' },
         shownCount,
         tourId: GENERAL_GUIDED_TOUR_ID,
         userId: tourUserId
      });
   }, [forceTourPreview, location.pathname, shouldShowGeneralTour, tourUserId]);

   const requestBoardTourStepCount = !isAuthenticated
      ? GUEST_REQUEST_BOARD_TOUR_STEP_COUNT
      : showVerify
        ? UNVERIFIED_REQUEST_BOARD_TOUR_STEP_COUNT
        : VERIFIED_REQUEST_BOARD_TOUR_STEP_COUNT;
   const borrowerTourTotalSteps =
      isAuthenticated && isBorrower ? requestBoardTourStepCount + DASHBOARD_TOUR_STEP_COUNT : requestBoardTourStepCount;
   const requestedTourStepIndex = Number(requestBoardSearchParams.get('tourStep'));
   const initialBorrowerTourStepIndex =
      Number.isInteger(requestedTourStepIndex) && requestedTourStepIndex >= 0
         ? Math.min(requestedTourStepIndex, Math.max(requestBoardTourStepCount - 1, 0))
         : 0;

   const GUEST_TOUR_ROLE_OPTIONS: TourRoleOption[] = [
      {
         id: 'borrower',
         title: 'I want to borrow',
         body: 'See how to request a short-term USDC loan and build trust through on-time repayment.'
      },
      {
         id: 'lender',
         title: 'I want to lend',
         body: 'See how to fund loan requests, review borrower trust signals, and earn by supporting people you believe in.'
      },
      {
         id: 'unsure',
         title: 'Not sure yet — just show me around',
         body: 'Get a quick overview of how Moodeng works before deciding which side to explore.'
      }
   ];

   const handleTourRoleSelect = useCallback(
      (roleId: string) => {
         if (roleId === 'unsure') {
            const params = new URLSearchParams(location.search);
            params.set('tourRole', 'general');
            params.set('startTour', '1');
            navigate(`${location.pathname}?${params.toString()}`, { replace: true });
            return;
         }
         const params = new URLSearchParams(location.search);
         params.set('tourRole', roleId);
         // startTour=1 makes the tour begin immediately without re-showing the intro card
         params.set('startTour', '1');
         navigate(`${location.pathname}?${params.toString()}`, { replace: true });
      },
      [location.pathname, location.search, navigate]
   );

   const handleRequestBoardTourFinish = useCallback(
      (reason: 'complete' | 'skip') => {
         setShowModal(false);
         if (reason === 'skip' || !isAuthenticated || !isBorrower) {
            if (!forceTourPreview) {
               markGuidedTourCompleted(BORROWER_GUIDED_TOUR_ID, tourUserId);
               void recordGuidedTourEvent({
                  eventType: 'skipped',
                  metadata: { path: location.pathname, role: isBorrower ? 'borrower' : 'guest' },
                  tourId: BORROWER_GUIDED_TOUR_ID,
                  userId: tourUserId
               });
            }
            return;
         }

         const dashboardTourSearch = new URLSearchParams({
            requestBoardTourSteps: String(requestBoardTourStepCount),
            tour: '1'
         });

         if (import.meta.env.DEV) {
            dashboardTourSearch.set('mockData', 'rich');
            dashboardTourSearch.set('tourPreview', '1');
         }

         navigate(`/dashboard?${dashboardTourSearch.toString()}`);
      },
      [forceTourPreview, isAuthenticated, isBorrower, location.pathname, navigate, requestBoardTourStepCount, tourUserId]
   );
   const handleRequestBoardTourStepNext = useCallback(
      (index: number) => {
         if (!isAuthenticated || !isBorrower || !showVerify || index !== 2) {
            return false;
         }

         setShowModal(false);
         navigate('/verify-world-id', { state: { returnTo: 'request-board-tour' } });
         return true;
      },
      [isAuthenticated, isBorrower, navigate, showVerify]
   );
   const handleLenderTourFinish = useCallback(
      (reason: 'complete' | 'skip') => {
         if (reason === 'skip') {
            if (!forceTourPreview) {
               markGuidedTourCompleted(LENDER_GUIDED_TOUR_ID, tourUserId);
               void recordGuidedTourEvent({
                  eventType: 'skipped',
                  metadata: { path: location.pathname, role: 'lender' },
                  tourId: LENDER_GUIDED_TOUR_ID,
                  userId: tourUserId
               });
            }
            // A guest's lender tour runs in a simulated "lender-tour" session; leaving them on
            // this URL would look like they're really signed in as that demo user. Drop the
            // preview params and return them to the public board.
            if (isGuestLenderTour) navigate('/request-board');
            return;
         }

         navigate(`/user/${LENDER_TOUR_BORROWER_HANDLE}?demo=rich&lenderTourPreview=1&tourPreview=1`);
      },
      [forceTourPreview, isGuestLenderTour, location.pathname, navigate, tourUserId]
   );
   const handleGeneralTourFinish = useCallback(
      (reason: 'complete' | 'skip') => {
         if (!forceTourPreview) {
            markGuidedTourCompleted(GENERAL_GUIDED_TOUR_ID, tourUserId);
            void recordGuidedTourEvent({
               eventType: reason === 'skip' ? 'skipped' : 'completed',
               metadata: { path: location.pathname, role: 'general' },
               tourId: GENERAL_GUIDED_TOUR_ID,
               userId: tourUserId
            });
         }
      },
      [forceTourPreview, location.pathname, tourUserId]
   );
   const generalTourSteps = useMemo(
      () => [
         {
            target: '[data-tour-target="request-first-card"]',
            title: 'The request board',
            body: 'This is where borrowers post short-term USDC loan requests and moo-lenders browse them. Both sides of Moodeng meet here.',
            durationMs: 6000
         },
         {
            target: '[data-tour-target="request-apply-card"]',
            title: 'Borrowers apply here',
            body: 'A borrower sets their loan amount, repayment date, and reason. Once verified, their request goes live on this board.',
            durationMs: 6000
         },
         {
            target: '[data-tour-target="request-latest-list"]',
            title: 'Moo-lenders browse & fund',
            body: "Moo-lenders scroll through open requests, check each borrower's repayment history and trust signals, then fund the ones they believe in.",
            cardPlacement: 'bottom',
            durationMs: 6000
         },
         {
            target: '[data-tour-target="request-auth-actions"]',
            title: 'Ready to get started?',
            body: "Create a free account to borrow or lend. Pick your role after signing up and we'll walk you through the rest.",
            durationMs: 6000
         }
      ],
      []
   );
   const requestBoardTourSteps = useMemo(() => {
      if (!isAuthenticated) {
         return [
            {
               target: '[data-tour-target="request-first-card"]',
               title: 'Request Board',
               body: 'This is the marketplace. Once a request is live, moo-lenders review the amount, repayment, and borrower before funding.',
               durationMs: 5200
            },
            {
               target: '[data-tour-target="request-apply-card"]',
               title: 'Apply for a loan',
               body: 'When you are ready to borrow, this card opens the loan request flow. Got a code from a friend? Add it so we know who invited you.',
               durationMs: 6500
            },
            {
               target: '[data-tour-target="guest-world-id-preview"]',
               title: 'Meet the team, then apply',
               body: 'Borrowers set up a wallet, connect Messenger and have a short call with the team. Their ID is checked when they send their first request, so moo-lenders know they are funding a real person.',
               cardPlacement: 'top',
               durationMs: 6500
            },
            {
               target: '[data-tour-target="loan-borrow-amount"]',
               title: 'Set your terms',
               body: 'This is where the borrower sets the amount, repayment, date, and reason. Sending it is when their ID gets checked.',
               durationMs: 6000
            },
            {
               target: '[data-tour-target="request-latest-list"]',
               title: 'Get funded, then repay',
               body: 'A moo-lender funds your request and USDC lands in your wallet. Repay on time and your Pandesal points — and your next limit — grow. Miss a repayment and it shows on your public profile, so moo-lenders lend on trust.',
               cardPlacement: 'bottom',
               durationMs: 7500
            },
            {
               target: '[data-tour-target="request-first-card"]',
               title: 'Browse open requests',
               body: 'Look through open requests before signing up — each card shows the amount, repayment, borrower, and reason.',
               durationMs: 5600
            },
            {
               target: '[data-tour-target="request-common-questions-panel"]',
               title: 'Common questions',
               body: 'The hamburger opens Help and Support questions here. Scroll the list to browse more answers without leaving the board.',
               durationMs: 5600
            },
            {
               target: '[data-tour-target="request-auth-actions"]',
               title: 'Ready to build credit?',
               body: 'Create your account to request your first loan — or sign in if you already have one.',
               durationMs: 5600
            }
         ].map(slowTourStep);
      }

      const baseSteps = showVerify
         ? [
              {
                 target: '[data-tour-target="request-latest-list"]',
                 title: 'Request Board',
                 body: 'This list is the marketplace. Once a request is live, moo-lenders can review the amount, repayment, and borrower profile before funding.',
                 cardPlacement: 'bottom',
                 durationMs: 6000
              },
              {
                 target: '[data-tour-target="request-apply-card"]',
                 title: 'Apply for a loan',
                 body: 'When you are ready to borrow, this card opens the loan request form.',
                 durationMs: 6000
              },
              {
                 target: '[data-tour-target="request-verify-world-id-link"]',
                 title: 'Meet the team, then apply',
                 body: 'New borrowers set up, have a short call with the team, then fill in a request. A quick ID check is the last step of sending it.',
                 durationMs: 6500
              },
              {
                 target: '[data-tour-target="loan-borrow-amount"]',
                 title: 'Loan terms preview',
                 body: 'This is where the borrower sets the amount, repayment, date, and reason. Sending it is when their ID gets checked.',
                 durationMs: 6000
              }
           ].map(slowTourStep)
         : [
              {
                 target: '[data-tour-target="request-latest-list"]',
                 title: 'Request Board',
                 body: 'This list is the marketplace. Once a request is live, moo-lenders can review the amount, repayment, and borrower profile before funding.',
                 cardPlacement: 'bottom',
                 durationMs: 6000
              },
              {
                 target: '[data-tour-target="request-apply-card"]',
                 title: 'Apply for a loan',
                 body: 'When you are ready to borrow, this card opens the loan request form.',
                 durationMs: 6000
              },
              {
                 target: '[data-tour-target="loan-borrow-amount"]',
                 title: 'Trust-building vs credit-building',
                 body: 'Borrowing below your limit can build trust history. Borrowing your full limit and repaying on time is what raises your Credit Level.',
                 durationMs: 7800
              },
              {
                 target: '[data-tour-target="loan-repayment-amount"]',
                 title: 'Your repayment is set for you',
                 body: 'Every loan is 10% on top, so there is nothing to work out. You choose how much, and your pay-back date (7 to 31 days).',
                 durationMs: 6400
              },
              {
                 target: '[data-tour-target="loan-reason"]',
                 title: 'Explain the reason',
                 body: 'A short, specific reason helps moo-lenders understand the request and builds trust before they fund it.',
                 durationMs: 6000
              }
           ].map(slowTourStep);

      return baseSteps;
   }, [isAuthenticated, showVerify]);
   const lenderTourSteps = [
      {
         target: '[data-tour-target="request-latest-list"]',
         title: 'Find open requests',
         body: 'As a moo-lender, this board shows people asking for short-term USDC support. Start by comparing the amount, repayment, due date, and reason.',
         cardPlacement: 'bottom',
         durationMs: 6500
      },
      {
         target: '[data-tour-target="lender-request-card"]',
         title: 'Review the request',
         body: 'Each card shows what the borrower needs, what they plan to repay, and whether their account is in good standing.',
         durationMs: 6200
      },
      {
         target: '[data-tour-target="lender-send-help-button"]',
         title: 'Fund with one tap',
         body: 'Tap Send Your Help. USDC goes straight from your wallet to the borrower once you approve.',
         durationMs: 5500
      },
      {
         target: '[data-tour-target="request-latest-list"]',
         title: 'Get repaid, watch for the fee',
         body: 'Repayment comes back to your wallet by the due date shown on each request. After your third funded loan, a small platform fee applies to help cover operating costs.',
         cardPlacement: 'bottom',
         durationMs: 7500
      },
      {
         target: '[data-tour-target="lender-borrower-details-link"]',
         title: 'Check Borrower Insights',
         body: 'Before funding, open Borrower Details to review repayment behavior, credit level, and trust signals. The tour continues there next.',
         durationMs: 6500
      }
   ];
   // Connect → Approve → Apply: a freshly approved borrower gets a glowing Apply card until they open
   // the application once. Only an explicit 'approved' (column deployed) with no seen stamp glows —
   // grandfathered users were stamped as seen by the migration.
   const loanFlow = useLoanFlow();
   // "Why now?" card in the request form (switch why_now_card, default off): asked once when the board
   // loads for a signed-in borrower, so the form opens on the right first screen with no flash.
   const whyNowCard = useWhyNowCard(Boolean(user?.id) && isBorrower);
   // A loan reason about illness: ask how serious it is (switch sick_questions).
   const sickQuestions = useSickQuestions(Boolean(user?.id) && isBorrower);
   // "Your family" card (switch family_card, default off): a borrower who never said who else lives on their
   // money answers once, over the request form, the first time they open it.
   const familyCard = useFamilyCard(Boolean(user?.id) && isBorrower);
   // "Your pay" card (switch pay_card, default off): pay, loans taken from it and other money out, asked once,
   // after the family card.
   const payCard = usePayCard(Boolean(user?.id) && isBorrower);
   // "How do you get paid?" card (switch pay_route_card, default off): where the pay arrives, which day and how much, who
   // sends it, then that account's history. Once, right after the pay card.
   const payRouteCard = usePayRouteCard(Boolean(user?.id) && isBorrower);
   // "How do we reach you?" card (switch reach_card, default off): a number we can text, the line they check, our deal. Once.
   const reachCard = useReachCard(Boolean(user?.id) && isBorrower);
   // "Your money now" card (switch returning_card, default off): work, home costs, extra income, what they owe and
   // how they'll repay, for a returning borrower; in full once, then "Still the same?" after each new loan. After the
   // pay card; the loan form follows.
   const moneyNow = useMoneyNowCard(Boolean(user?.id) && isBorrower);
   // "About you" and "Just you" before the form, for a new borrower who never met them on the way here (src/hooks/useFirstQuestions.ts).
   const firstQuestions = useFirstQuestions(Boolean(user?.id) && isBorrower);
   const answerFirst = (question: 'about' | 'pledge') => {
      firstQuestions.done(question);
      // "About you" asks for the family too.
      if (question === 'about') familyCard.done();
   };
   // One card at a time, in this order. The one on screen finishes first: each card's state loads on its own, and a late
   // one must not wipe out what they are typing.
   const cardsWanted = [
      firstQuestions.step !== null ? 'first' : null,
      familyCard.show === true ? 'family' : null,
      payCard.show === true ? 'pay' : null,
      payRouteCard.show === true ? 'route' : null,
      reachCard.show === true ? 'reach' : null,
      moneyNow.mode === 'full' || moneyNow.mode === 'recheck' ? 'money' : null
   ].filter((c): c is 'first' | 'family' | 'pay' | 'route' | 'reach' | 'money' => c !== null);
   const [cardOnScreen, setCardOnScreen] = useState<'first' | 'family' | 'pay' | 'route' | 'reach' | 'money' | null>(null);
   const card = cardTurn(cardOnScreen, isAuthenticated && isBorrower ? cardsWanted : []);
   const nowOnScreen = formOpen ? card : null;
   if (nowOnScreen !== cardOnScreen) setCardOnScreen(nowOnScreen);
   const loanAccessStatus = effectiveUser?.loanAccessStatus;
   const isFreshlyApproved = isBorrower && loanAccessStatus === 'approved' && !effectiveUser?.loanAccessSeenAt;
   const isLoanAccessPending = isBorrower && loanFlow !== 'open' && loanAccessStatus === 'pending';
   // Whole credit line in use: they can't apply for more, so the Apply card pitches the referral program instead.
   const showReferralCard =
      isBorrower && !journey.onboarding && !isFreshlyApproved && !isLoanAccessPending && effectiveCreditLimit > 0 && availableCreditLimit <= 0;
   // The finish line of onboarding: the first time a freshly approved borrower opens the app, a
   // full-screen "You're now a Moo-borrower!" before the loan form. Once per borrower (this device).
   const mooBorrowerDue = useMemo(
      () => isFreshlyApproved && Boolean(effectiveUser?.id) && !wasCelebrated(effectiveUser?.id ?? '', 'moo-borrower'),
      [isFreshlyApproved, effectiveUser?.id]
   );
   const [mooBorrowerDone, setMooBorrowerDone] = useState(false);
   // Latched: opening the loan form stamps the approval as seen, which must not pull this away mid-view.
   const [mooBorrowerShowing, setMooBorrowerShowing] = useState(false);
   if (mooBorrowerDue && !mooBorrowerShowing && !mooBorrowerDone) setMooBorrowerShowing(true);
   const finishMooBorrower = () => {
      if (effectiveUser?.id) markCelebrated(effectiveUser.id, 'moo-borrower');
      setMooBorrowerDone(true);
      setShowModal(true);
   };

   // JourneyNudge (app-wide) watches for the approval while they wait and brings them here the moment
   // it lands. Put the glowing "You're approved 🎉" Apply card in view so it's the first thing they see.
   useEffect(() => {
      if (!isFreshlyApproved) return;
      document.querySelector('[data-tour-target="request-apply-card"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
   }, [isFreshlyApproved]);

   // Landing here from the "✅ I'll be there" button in a Messenger call reminder
   // (video-call-confirm redirects to ?callConfirmed=yes|early|expired). Say thanks once, then tidy the URL.
   const callConfirmedParam = new URLSearchParams(location.search).get('callConfirmed');
   useEffect(() => {
      if (!callConfirmedParam) return;
      if (callConfirmedParam === 'yes') {
         showToast(TOAST_TYPES.SUCCESS, "Thanks — see you on the call!", "The team knows you're coming. The join link is in your email.", 'OK', 'acknowledge');
      } else if (callConfirmedParam === 'early') {
         // From the calendar event, tapped before the last 2 hours (video-call-confirm).
         showToast(TOAST_TYPES.INFO, 'A little early!', "Tap ✅ again 1 hour before your call — your calendar will remind you.", 'OK', 'acknowledge');
      } else {
         showToast(TOAST_TYPES.INFO, 'That link has expired', 'That call reminder is for an older booking. Check your latest message from Moodeng.', 'OK', 'acknowledge');
      }
      navigate(pathname, { replace: true });
   }, [callConfirmedParam, navigate, pathname, showToast]);

   useEffect(() => {
      if (!showModal || !isFreshlyApproved || !effectiveUser?.id) return;
      void (async () => {
         const { error } = await getSupabaseBrowserClient()
            .from('users')
            .update({ loan_access_seen_at: new Date().toISOString() } as never)
            .eq('id', effectiveUser.id);
         if (error) {
            console.error('Error stamping loan access seen:', error.message);
            return;
         }
         void dispatch(fetchUser());
      })();
   }, [dispatch, effectiveUser?.id, isFreshlyApproved, showModal]);

   const handleReferralRedeemed = useCallback(async () => {
      try {
         await dispatch(fetchUser()).unwrap();
      } catch (error) {
         console.error('Error refreshing user after referral redemption:', (error as Error).message || error);
      }
   }, [dispatch]);

   useEffect(() => {
      if (!shouldOpenLoanRequest || !isAuthenticated || !isBorrower || !effectiveUser?.id) return;
      // Wait for a my_pace read made on this visit: the form's amount starts at the limit.
      if (!paceState.known) return;
      let isActive = true;

      // Edge case: the borrower had no wallet, was asked to connect while applying, and just
      // came back via "Continue Application". The wallet is live-connected but its address is
      // still saving to their profile, so the gate below reads "no wallet". Don't bounce them
      // back to wallet setup — keep the intent and let this effect re-run once the save lands
      // (hasBorrowerBaseWallet flips true), which opens the modal. If the save fails,
      // useWalletSync disconnects, isWalletLiveConnected flips false, and the redirects apply.
      if (!hasBorrowerBaseWallet && isWalletLiveConnected) return;
      // Nor before the switch "wallet last" is read: an early "no wallet" sent them to the wallet page, or round through sign-up.
      if (!hasBorrowerBaseWallet && isWalletLastLoading) return;

      if (!isWorldIdVerified && !canOpenLoanForm) {
         navigate('/onboarding/welcome', { replace: true, state: { returnTo: 'loan-request' } });
         return;
      }

      if (!canOpenLoanForm) {
         goToBorrowerWalletSetup('loan-request', true);
         return;
      }

      if (!isWorldIdVerified) {
         setShowModal(true);
         navigate(pathname, { replace: true, state: null });
         return;
      }

      const openLoanRequestFromRoute = async () => {
         if (hasReachedActiveLoanLimit) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.LOAN_LIMIT_REACHED));
            navigate(pathname, { replace: true, state: null });
            return;
         }

         // Opening the form is the intent to ask: tell the server (my_pace(true), review 5) and take the
         // limit from that fresh answer. Looking at the dashboard alone never does this.
         const { available: freshAvailable } = await availableAfterFreshPace(paceState.refresh, storedCreditLimit, usedCreditAmount);
         if (!isActive) return;
         const canCreateRequest = await ensureCanCreateLoanRequest();
         if (!isActive) return;

         // ?amount= (the quest's "Request $X"): filled in, never above what is free to borrow.
         const askedAmount = Math.floor(Number(new URLSearchParams(location.search).get('amount')));
         if (canCreateRequest && askedAmount > 0 && freshAvailable > 0) {
            setLoanAmount(String(Math.min(askedAmount, freshAvailable)));
            setSkipWhichLoan(true);
         }
         if (canCreateRequest) setShowModal(true);
         navigate(pathname, { replace: true, state: null });
      };

      void openLoanRequestFromRoute();

      return () => {
         isActive = false;
      };
   }, [
      ensureCanCreateLoanRequest,
      hasReachedActiveLoanLimit,
      isAuthenticated,
      isBorrower,
      navigate,
      pathname,
      shouldOpenLoanRequest,
      showToastByConfig,
      hasBorrowerBaseWallet,
      canOpenLoanForm,
      isWalletLastLoading,
      isWalletLiveConnected,
      isWorldIdVerified,
      goToBorrowerWalletSetup,
      effectiveUser?.id,
      paceState.known,
      availableCreditLimit,
      location.search
   ]);

   const handleSubmit = async (
      e: FormEvent<HTMLFormElement>,
      borrowerContext?: import('@/lib/borrowerContextFit').BorrowerContextState
   ) => {
      e.preventDefault();
      // Check the ref first — it updates synchronously, unlike state which waits for a re-render.
      // This closes the window where a second click can slip through while the first is in-flight.
      if (isSubmittingRef.current || isSubmitting) return;
      isSubmittingRef.current = true;
      setIsSendingRequest(true);

      try {
         const borrowerWallet = walletOverrideRef.current ?? effectiveUser.walletAddress?.trim();
         const hasWalletNow = hasBorrowerBaseWallet || Boolean(walletOverrideRef.current);
         const trimmedReason = reason.trim();
         const parsedLoanAmount = Number.parseFloat(loanAmount);
         // Indonesia rupiah peg: the rupiah total is what they promise; the USD is that at today's
         // server rate (the server recomputes it the same way and overwrites what we send).
         const isIdPegged = Boolean(isIndo && idLoanRules);
         const parsedRepayIdr = isIdPegged ? Number(repayIdr) : null;
         if (isIdPegged && !usdIdrRate) {
            showToast(TOAST_TYPES.ERROR, idLang === 'id' ? 'Kurs belum tersedia' : 'No exchange rate yet', ID_NO_RATE_TEXT[idLang], 'OK', 'acknowledge');
            return;
         }
         const parsedRepaymentAmount =
            isIdPegged && usdIdrRate && parsedRepayIdr && Number.isFinite(parsedRepayIdr) && parsedRepayIdr > 0
               ? idUsdForIdr(parsedRepayIdr, usdIdrRate)
               : Number.parseFloat(totalRepaymentAmount);
         const parsedDueDate = days ? new Date(days) : null;

         if (!isWorldIdVerified && !hasWalletNow && !walletMadeAtSend) {
            goToBorrowerOnboardingStart('loan-request');
            return;
         }
         if (!isWorldIdVerified) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.WORLDID_REQUIRED));
            return;
         }
         if (!hasWalletNow && !walletMadeAtSend) {
            handleMissingBorrowerWallet();
            return;
         }
         if (hasReachedActiveLoanLimit) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.LOAN_LIMIT_REACHED));
            return;
         }
         if (!loanAmount || Number.isNaN(parsedLoanAmount) || parsedLoanAmount <= 0) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.LOAN_INVALID_AMOUNT));
            return;
         }
         if (parsedLoanAmount > availableCreditLimit) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.LOAN_AMOUNT_EXCEEDS_LIMIT));
            return;
         }
         if (
            (!isIdPegged && !totalRepaymentAmount) ||
            (isIdPegged && !parsedRepayIdr) ||
            Number.isNaN(parsedRepaymentAmount) ||
            parsedRepaymentAmount < parsedLoanAmount + 1
         ) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.LOAN_REPAYMENT_TOO_LOW));
            return;
         }
         // At most 20% on top per 31 days (George, 2026-11-18). Mirrors app_private.enforce_new_loan_terms.
         const maxRepay = isIndo ? null : maximumRepayment(parsedLoanAmount, days);
         if (maxRepay !== null && parsedRepaymentAmount > maxRepay + oldLoanExtra) {
            showToast(
               TOAST_TYPES.ERROR,
               'Repayment too high',
               `For this date you can repay at most $${maxRepay.toFixed(2)} (20% on top per month). Lower your repayment and try again.`,
               'OK',
               'acknowledge'
            );
            return;
         }
         if (isIndo && idLoanRules) {
            // Mirrors app_private.enforce_new_loan_terms: $5/$10, ≤ 1.5× back, due within the term.
            const idProblem = checkIdLoanTerms({
               amount: parsedLoanAmount,
               repayment: parsedRepaymentAmount,
               dueDate: days,
               today,
               rules: idLoanRules,
               approved: idApproved
            });
            if (idProblem) {
               showToast(
                  TOAST_TYPES.ERROR,
                  idLang === 'id' ? 'Periksa pinjamanmu' : 'Check your loan',
                  idLoanTermMessage(idProblem, idLoanRules, parsedLoanAmount, idLang, usdIdrRate),
                  'OK',
                  'acknowledge'
               );
               if (idProblem === 'not_approved') {
                  setShowModal(false);
                  navigate(ID_PATHS.onboarding);
               }
               return;
            }
         }
         if (!parsedDueDate || Number.isNaN(parsedDueDate.getTime())) {
            showToast(
               TOAST_TYPES.ERROR,
               'Repayment date required',
               'Choose a repayment date before making your request.',
               'OK',
               'acknowledge'
            );
            return;
         }
         if (!trimmedReason) {
            showToast(
               TOAST_TYPES.ERROR,
               'Reason required',
               'Add a short reason so moo-lenders know what the loan is for.',
               'OK',
               'acknowledge'
            );
            return;
         }

         // Reason gate. A reason that doesn't say what the money is for (or is junk, not in
         // English, or a purpose we never fund) stops the request — with a hint and, where it can,
         // a ready rewrite the borrower can use in one tap. Generic-but-real reasons pass with a tip
         // (see supabase/functions/check-loan-input/loan-reason-guide.md). Same door the reason
         // field knocked on while they were typing, so the verdict is usually cached. Fails open
         // only when the check itself can't run.
         setIsCheckingReason(true);
         const { ok: reasonOk, hint: reasonHint, category: reasonCategory } = await checkLoanReason(trimmedReason, locale as ReasonCheckLocale);
         setIsCheckingReason(false);

         if (!reasonOk) {
            const warningText = reasonHint || 'Tell moo-lenders what the money will be used for.';
            // Inline warning under the reason field stays put so the borrower can act on it.
            setReasonWarning(warningText);
            // The submit button sits at the bottom of a scrollable form, so the inline warning
            // can land off-screen after a tap. Pair it with a toast so there's always feedback.
            showToast(
               TOAST_TYPES.WARNING,
               reasonCategory === 'not_english' ? 'Please write it in English' : 'Improve your reason',
               `${warningText} ${REASON_TRY_AGAIN[reasonHint ? (locale as ReasonCheckLocale) : 'en']}`,
               'OK',
               'acknowledge'
            );
            return;
         }
         setReasonWarning('');

         // "In 2 parts": half back on a payday + 2 near halfway (else halfway), half on the date. Only where the form offered it.
         const repaymentSchedule =
            payInParts &&
            !isIdPegged &&
            canSplitRepayment(parsedLoanAmount, today, days.slice(0, 10)) &&
            splitFitsPaydays(paydaysRef.current, today, days.slice(0, 10), noDaysRef.current)
               ? buildPaydaySplit(parsedRepaymentAmount, today, days.slice(0, 10), paydaysRef.current, noDaysRef.current)
               : undefined;

         // Fee discount (spec 6k): if the form showed a smaller fee, make sure it is still theirs before sending.
         // Nothing on screen = nothing asked. Gone = stop: the form now shows the normal fee, they send again.
         if ((await recheckFeeDiscountBeforeSubmit({ loanAmount: parsedLoanAmount, total: parsedRepaymentAmount, split: Boolean(repaymentSchedule) })) === 'gone') {
            showToast(TOAST_TYPES.INFO, 'The fee changed', 'Your discount is not available right now. Check the amount you pay back, then send again.', 'OK', 'acknowledge');
            return;
         }

         // Wallet last: every check above passed, so this is the last thing before the request goes out. Then this submit runs
         // again (the reason's answer is kept). Made any earlier, a request that stops on its reason had used up a wallet.
         if (!hasWalletNow) {
            pendingWalletSubmitRef.current = { borrowerContext };
            setShowWalletLast(true);
            return;
         }

         const loanData = {
            borrowerUserId: borrowerUserId || '',
            borrowerWallet,
            lenderUserId,
            loanAmount: parsedLoanAmount,
            totalRepaymentAmount: parsedRepaymentAmount,
            reason: trimmedReason,
            dueDate: days,
            referralCodeId: appliedReferral?.id,
            referralCode: appliedReferral?.code,
            referralBoostAmount: appliedReferral?.boostAmount,
            ...(isIdPegged && parsedRepayIdr ? { repayIdr: parsedRepayIdr } : {}),
            ...(repaymentSchedule ? { repaymentSchedule } : {}),
            ...(!isIdPegged && /^\d{4}-\d{2}-\d{2}$/.test(salaryDay) ? { salaryDay } : {})
         };

         if (
            isUserVerified(effectiveUser) &&
            hasWalletNow &&
            !hasReachedActiveLoanLimit &&
            parsedLoanAmount <= availableCreditLimit &&
            parsedLoanAmount > 0 &&
            parsedRepaymentAmount >= parsedLoanAmount + 1
         ) {
            // If borrower hasn't filled in bio yet, save from modal context or show bio step
            if (!effectiveUser.incomeType) {
               if (borrowerContext?.incomeSetup && borrowerContext?.paydayWindow && borrowerContext?.cashGaps.length > 0) {
                  const mapped = mapBorrowerContextForSave(borrowerContext);
                  pendingLoanDataRef.current = loanData;
                  await handleBioSave({
                     incomeType: mapped.incomeType,
                     paydayType: mapped.paydayType,
                     paydayStart: mapped.paydayStart,
                     paydayEnd: mapped.paydayEnd,
                     gapReasons: mapped.gapReasons,
                     monthlyIncome: mapped.monthlyIncome,
                     monthlyExpenses: mapped.monthlyExpenses,
                     otherIncome: mapped.otherIncome,
                     profession: mapped.profession,
                     incomeDescription: mapped.incomeDescription
                  });
                  return;
               }
               pendingLoanDataRef.current = loanData;
               // The modal owns the bio pages, so without a word this was a
               // silent no-op — borrowers rage-tapped "Make Your Request" with nothing happening.
               showToast(
                  TOAST_TYPES.ERROR,
                  'Your info is missing',
                  'We need your "About you" details before posting. Close this and tap Request a loan again to fill them in — or tap Help and we\'ll sort it out.',
                  'OK',
                  'acknowledge'
               );
               return;
            }

            await doCreateLoan(loanData);
         } else {
            // Belt-and-suspenders: every failing precondition above already returns with its
            // own toast, so reaching here means a guard and this final check have drifted out
            // of sync — most likely the just-verified state, where isWorldIdVerified is true
            // (the borrower verified this session) but effectiveUser hasn't refreshed yet, so
            // isUserVerified() is still false. Never let "Make Your Request" silently no-op.
            console.warn('Loan request fell through the create guard with no matching reason', {
               verified: isUserVerified(effectiveUser),
               hasBorrowerBaseWallet: hasWalletNow,
               hasReachedActiveLoanLimit,
               withinLimit: parsedLoanAmount <= availableCreditLimit,
               positiveAmount: parsedLoanAmount > 0,
               repaymentOk: parsedRepaymentAmount >= parsedLoanAmount + 1
            });
            showToast(
               TOAST_TYPES.ERROR,
               "We couldn't submit that",
               "Something blocked this request. Please refresh and try again — if it keeps happening, tap Help and we'll sort it out.",
               'OK',
               'acknowledge'
            );
         }
      } finally {
         // Always release the synchronous guard when handleSubmit finishes.
         // doCreateLoan manages isSubmitting state separately for the loading UI.
         isSubmittingRef.current = false;
         setIsSendingRequest(false);
      }
   };

   // Show the location priming modal and resolve once the borrower picks. The
   // native geolocation prompt is fired by the caller only on 'share'.
   const askLocationConsent = () =>
      new Promise<'share' | 'skip'>((resolve) => {
         locationResolverRef.current = resolve;
         setShowLocationPriming(true);
      });
   const resolveLocationConsent = (choice: 'share' | 'skip') => {
      setShowLocationPriming(false);
      locationResolverRef.current?.(choice);
      locationResolverRef.current = null;
   };

   const doCreateLoan = async (loanData: CreateLoanData) => {
      setIsSubmitting(true);
      try {
         if (!(await ensureCanCreateLoanRequest())) {
            return;
         }
         // PH market only (for now): show the location priming step, then capture
         // GPS + device based on the borrower's choice — before the loan exists,
         // so the native prompt appears in context. Non-PH users are skipped.
         let captured: CapturedSignals | null = null;
         if (isLikelyPhilippines(locale)) {
            const choice = await askLocationConsent();
            captured = await captureApplicationSignals(choice === 'share');
         }
         cancelTeamDraft();
         const createdLoan = await dispatch(createLoan(loanData)).unwrap();
         // Their "Why now?" answer (only when that card showed): saved straight away; the server posts it as a reply under the team card.
         const whyNow = takePendingWhyNow();
         if (whyNow) void saveWhyNowAnswer(createdLoan.id, whyNow);
         // Someone is sick: their answers, saved apart from the request (it is readable by everyone). Team only.
         const sick = user?.id ? keptSickAnswers(user.id, loanData.reason ?? '') : null;
         if (sick) void saveSickAnswers(createdLoan.id, sick);
         clearSickAnswers();
         cancelTeamDraft();
         // Fire-and-forget: attach the captured signals so the fraud engine can
         // vet co-location / shared-device before the request is ever funded.
         if (captured) void sendApplicationSignals(createdLoan.id, captured);
         clear();
         // The request posted — the resumable snapshot is done its job, so drop it.
         clearLoanRequestDraft();
         clearKeptLoanTerms();
         setLoanRequestResume(null);
         setLoanRequestFlowState(null);
         setRequestChanged(false);
         setSearchLoan('');
         setCustomAmount('');
         setFilters(getDefaultRequestFilters());
         setPendingSubmittedRequestId(createdLoan.id);
         // On the board already, or with our team first? The popup says which. Never held up for long.
         if (myRequest.on) await Promise.race([myRequest.refresh(), new Promise((resolve) => window.setTimeout(resolve, 4000))]);
         setShowPurple(true);
         setShowModal(false);
         try {
            const loans = await dispatch(fetchLoans()).unwrap();
            const borrowerUserIds = [...new Set(loans.map((loan: Loan) => loan.borrowerUser).filter(Boolean))] as string[];
            if (borrowerUserIds.length > 0) {
               await dispatch(fetchUserProfiles(borrowerUserIds)).unwrap();
            }
         } catch (error) {
            console.error('Error refreshing loans after request creation:', (error as Error).message || error);
         }
         try {
            await dispatch(fetchUser()).unwrap();
         } catch (error) {
            console.error('Error fetching user:', (error as Error).message || error);
         }
      } catch (error) {
         console.error('Error creating loan:', (error as Error).message || error);
         // The database wants both lines (Messenger with its ID + WhatsApp) first. Refresh the profile
         // so the form's contact step opens for them next time they tap Send.
         if (String((error as Error)?.message ?? '').includes('contact_lines_missing')) {
            void dispatch(fetchUser());
            showToast(TOAST_TYPES.ERROR, 'Add Messenger and WhatsApp first', 'Tap Send again to connect them, then your request goes out.', 'OK', 'acknowledge');
            return;
         }
         showToast(
            TOAST_TYPES.ERROR,
            "Request wasn't saved",
            "We couldn't save this loan request. Please try again.",
            'Try Again',
            'retry_loan_request'
         );
      } finally {
         setIsSubmitting(false);
         isSubmittingRef.current = false;
      }
   };

   const handleBioSave = async (data: {
      incomeType: string;
      paydayType: string;
      paydayStart?: number | null;
      paydayEnd?: number | null;
      gapReasons: string[];
      monthlyIncome?: string;
      monthlyExpenses?: string;
      otherIncome?: string;
      profession?: string;
      incomeDescription?: string;
   }) => {
      try {
         await dispatch(
            updateBorrowerContext({
               incomeType: data.incomeType,
               paydayType: data.paydayType,
               paydayStart: data.paydayStart,
               paydayEnd: data.paydayEnd,
               gapReasons: data.gapReasons,
               monthlyIncome: data.monthlyIncome,
               monthlyExpenses: data.monthlyExpenses,
               otherIncome: data.otherIncome,
               profession: data.profession,
               incomeDescription: data.incomeDescription
            })
         ).unwrap();
      } catch (error) {
         console.error('Failed to save borrower context:', error);
      }
      const pending = pendingLoanDataRef.current;
      pendingLoanDataRef.current = null;
      if (pending) {
         await doCreateLoan(pending);
      }
   };

   const handleDays = (e: ChangeEvent<HTMLInputElement>) => {
      if (!e.target.value) {
         setDays('');
         return;
      }
      // Parse YYYY-MM-DD as calendar parts: new Date('YYYY-MM-DD') is UTC midnight, and reading
      // its local fields shifts the day back by one west of UTC.
      const [year, month, day] = e.target.value.split('-').map(Number);
      if (!year || !month || !day) {
         setDays('');
         return;
      }
      const utcDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
      setDays(utcDate.toISOString());
   };

   const dismissLenderNote = () => {
      setShowLenderNote(false);
      localStorage.setItem(LENDER_NOTE_STORAGE_KEY, 'true');
   };

   useEffect(() => {
      if (isBorrower || !user?.id) return;
      if (localStorage.getItem(LENDER_NOTE_STORAGE_KEY) === 'true') return;

      dispatch(getLenderRepaidCount(user.id))
         .unwrap()
         .then((count) => {
            if (count >= 2) setShowLenderNote(true);
         })
         .catch(() => undefined);
   }, [isBorrower, user?.id, dispatch]);

   useLayoutEffect(() => {
      if (typeof window === 'undefined' || window.location.hash) return;

      window.scrollTo(0, 0);
   }, [pathname]);

   useEffect(() => {
      if (typeof window !== 'undefined' && window.location.hash) {
         const element = document.getElementById(window.location.hash.replace('#', ''));
         if (element) element.scrollIntoView({ behavior: 'smooth' });
      }
   }, [pathname]);

   useEffect(() => {
      // `silent` skips the loading-state toggle so the periodic auto-refresh
      // re-fetches in the background without blanking the board.
      const loadLoans = async (silent = false) => {
         if (!silent) setHasLoadedRequestBoardLoans(false);
         setAreBorrowerNamesLoading(true);
         try {
            const loans = await dispatch(fetchLoans()).unwrap();
            // The requests show now, their borrowers' names a moment later.
            setHasLoadedRequestBoardLoans(true);
            const borrowerUserIds = [...new Set(loans.map((loan: Loan) => loan.borrowerUser).filter(Boolean))] as string[];
            if (borrowerUserIds.length > 0) {
               await dispatch(fetchUserProfiles(borrowerUserIds)).unwrap();
            }
         } catch (error) {
            if (!isTransientNetworkError(error)) {
               console.error('Error fetching data:', (error as Error).message || error);
            }
         } finally {
            if (!silent) setHasLoadedRequestBoardLoans(true);
            setAreBorrowerNamesLoading(false);
         }
      };
      loadLoans();
      // Auto-refresh the request board every 60s so newly posted requests appear
      // without a manual reload. Runs silently and pauses while the tab is hidden.
      const interval = setInterval(() => {
         if (typeof document !== 'undefined' && document.hidden) return;
         loadLoans(true);
      }, 60000);
      return () => clearInterval(interval);
   }, [dispatch]);

   const filteredLoans = useMemo(() => {
      const allFilters: LoanFilters = { ...filters, search: searchLoan, sortBy: filters.sortBy };
      return filterLoans(
         // On-hold requests (missed video call) stay visible only to their own borrower; over-cap ones also to the team.
         requestBoardLoans.filter((loan) => isRequestBoardLoanVisible(loan, new Date(), user?.id, isFundingAdmin)),
         allFilters,
         customAmount,
         userProfiles
      );
   }, [filters, searchLoan, requestBoardLoans, customAmount, userProfiles, user?.id, isFundingAdmin]);

   const {
      displayedItems: displayedLoans,
      displayedCount,
      totalCount,
      handleLoadMore
   } = usePagination({
      items: filteredLoans,
      resetDependencies: [filters, searchLoan]
   });

   const handleDeleteOwnRequestClick = useCallback(
      (loan: Loan) => {
         if (!effectiveUser?.id || loan.borrowerUser !== effectiveUser.id || loan.loanStatus !== 'Requested') return;

         setRequestToDelete(loan);
      },
      [effectiveUser?.id]
   );

   const handleEditOwnRequestClick = useCallback(
      (loan: Loan) => {
         if (!effectiveUser?.id || loan.borrowerUser !== effectiveUser.id || loan.loanStatus !== 'Requested') return;
         setRequestToEdit(loan);
      },
      [effectiveUser?.id]
   );

   const handleEditRequestSaved = useCallback(async () => {
      setRequestToEdit(null);
      showToast(TOAST_TYPES.SUCCESS, 'Request updated', 'Moo-lenders now see your new request.');
      await dispatch(fetchLoans())
         .unwrap()
         .catch((error: Error) => {
            console.error('Error refreshing loans after edit:', error.message || error);
         });
   }, [dispatch, showToast]);

   const handleCloseDeleteRequest = useCallback(() => {
      if (!isDeletingRequest) setRequestToDelete(null);
   }, [isDeletingRequest]);

   const handleConfirmDeleteRequest = useCallback(async () => {
      if (!requestToDelete || isDeletingRequest) return;

      if (!effectiveUser?.id || requestToDelete.borrowerUser !== effectiveUser.id || requestToDelete.loanStatus !== 'Requested') {
         setRequestToDelete(null);
         showToast(
            TOAST_TYPES.ERROR,
            "Request wasn't deleted",
            'Only the borrower who made a pending request can delete it.',
            'OK',
            'acknowledge'
         );
         return;
      }

      setIsDeletingRequest(true);
      try {
         await dispatch(deleteLoan(requestToDelete.id)).unwrap();
         setRequestToDelete(null);

         const repostStatus = await dispatch(fetchLoanRequestRepostStatus())
            .unwrap()
            .catch(() => null);

         showToast(
            TOAST_TYPES.SUCCESS,
            'Request deleted',
            repostStatus && !repostStatus.canCreate
               ? getLoanRequestCooldownMessage(repostStatus)
               : 'Moo-lenders will no longer see this request on the board.'
         );

         await Promise.all([
            dispatch(fetchLoans())
               .unwrap()
               .catch((error: Error) => {
                  console.error('Error refreshing loans after delete:', error.message || error);
               }),
            dispatch(fetchUser())
               .unwrap()
               .catch((error: Error) => {
                  console.error('Error refreshing user after loan request delete:', error.message || error);
               })
         ]);
      } catch (error) {
         console.error('Error deleting loan request:', (error as Error).message || error);
         showToast(
            TOAST_TYPES.ERROR,
            "Request wasn't deleted",
            'It may already be funded or unavailable. Refreshing the board now.',
            'OK',
            'acknowledge'
         );
         await dispatch(fetchLoans())
            .unwrap()
            .catch((fetchError: Error) => {
               console.error('Error refreshing loans after delete failure:', fetchError.message || fetchError);
            });
      } finally {
         setIsDeletingRequest(false);
      }
   }, [dispatch, effectiveUser?.id, isDeletingRequest, requestToDelete, showToast]);

   const handleSuccessModalClose = useCallback(() => {
      setShowPurple(false);
      if (!pendingSubmittedRequestId) return;

      setHighlightedRequestId(pendingSubmittedRequestId);
      setPendingSubmittedRequestId(null);
   }, [pendingSubmittedRequestId]);

   // From the "your request is already in" card: to that request on the board, like after sending it.
   const handleSeeMyRequest = () => {
      handleCloseModal();
      if (!requestIn) return;
      setSearchLoan('');
      setCustomAmount('');
      setFilters(getDefaultRequestFilters());
      setHighlightedRequestId(requestIn.loanId);
   };

   const firstName = user?.displayName?.split(' ')[0] || user?.username?.split(' ')[0] || user?.username || 'there';
   const displayFirstName =
      effectiveUser?.displayName?.split(' ')[0] || effectiveUser?.username?.split(' ')[0] || effectiveUser?.username || firstName;
   const accountEditPath = (edit: 'avatar' | 'name') => {
      const params = new URLSearchParams(location.search);
      params.set('edit', edit);
      return `/account/settings?${params.toString()}`;
   };
   // Every guided tour describes this list as "the marketplace where requests appear", so an
   // empty "No loan requests found" box undercuts the explanation. When the real board is empty
   // during any tour, show a sample request to point at instead of an empty state.
   const visibleLoans =
      (shouldShowGeneralTour || shouldShowBorrowerTour || shouldShowLenderTour) && displayedLoans.length === 0
         ? TOUR_SAMPLE_LOANS
         : displayedLoans;
   // Only blank the list while there's nothing to show yet. Any later loans fetch (auto-refresh,
   // wallet connect, a card's refresh) flips `isLoading`; swapping the cards for a spinner then
   // unmounts every card — and any modal open on it, e.g. Vault Lend mid wallet-connect.
   const isListLoading = !shouldShowLenderTour && (!hasLoadedRequestBoardLoans || (isLoading && visibleLoans.length === 0));

   useEffect(() => {
      if (!highlightedRequestId || lastScrolledHighlightedRequestIdRef.current === highlightedRequestId) return;
      if (!visibleLoans.some((loan) => loan.id === highlightedRequestId)) return;

      const frameId = window.requestAnimationFrame(() => {
         highlightedRequestRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
         lastScrolledHighlightedRequestIdRef.current = highlightedRequestId;
      });

      return () => window.cancelAnimationFrame(frameId);
   }, [highlightedRequestId, visibleLoans]);

   useEffect(() => {
      if (!showSubmittedRequestSuccessPreview || visibleLoans.length === 0) return;
      if (submittedRequestPreviewRunRef.current === location.search) return;

      submittedRequestPreviewRunRef.current = location.search;
      setHighlightedRequestId(visibleLoans[0].id);
   }, [location.search, showSubmittedRequestSuccessPreview, visibleLoans]);

   // A shared request link (/request-board?highlight=<loanId>) drops the viewer on the board
   // focused on that exact request: highlight it, scroll it into view, and open it fully (the
   // card mounts expanded via openByDefault) so they land on the ready-to-fund request.
   useEffect(() => {
      const params = new URLSearchParams(location.search);
      // ?loan= is the older spelling, still in Telegram / team posts already sent.
      const target = params.get('highlight') ?? params.get('loan');
      if (!target || highlightParamRef.current === target) return;
      if (!visibleLoans.some((loan) => loan.id === target)) return;

      highlightParamRef.current = target;
      setHighlightedRequestId(target);
      setSharedRequestId(target);
   }, [location.search, visibleLoans]);

   // Logged-out visitor opening a shared link: stash the target so sign-in can return them to
   // it (getPostSignInPath consumes it). Stashed regardless of whether the loan is loaded on
   // the public board yet, so it survives a delayed or empty first load.
   useEffect(() => {
      if (isAuthenticated) return;
      const params = new URLSearchParams(location.search);
      // ?loan= is the older spelling, still in Telegram / team posts already sent.
      const target = params.get('highlight') ?? params.get('loan');
      if (target) setPendingSharedRequestId(target);
   }, [isAuthenticated, location.search]);

   return (
      <>
         {mooBorrowerShowing && !mooBorrowerDone ? (
            <div className="fixed inset-0 z-[100] overflow-y-auto bg-white">
               <div className="mx-auto flex min-h-full w-full max-w-[440px] flex-col">
                  {/* What's left, step by step — so nobody has to ask "what's the process?" after the call. */}
                  <StepCelebration
                     continueLabel="Apply now"
                     image={CONNECT_HIPPOS.approved}
                     onDone={finishMooBorrower}
                     subtitle="You can apply for your loan now."
                     title="You’re approved! 🎉"
                  >
                     <ApprovedNextSteps idDone={isUserVerified(effectiveUser)} />
                  </StepCelebration>
               </div>
            </div>
         ) : null}
         <div id="top" className="min-h-screen bg-md-neutral-200">
            <div className="max-w-[440px] mx-auto pb-28">
               {/* Header — authenticated vs public */}
               {isAuthenticated ? (
                  <div className="flex items-center justify-between px-md-5 py-md-3">
                     <div className="flex items-center gap-3">
                        <UserAvatar size={48} />
                        <div className="flex flex-col gap-1">
                           <button
                              type="button"
                              onClick={() => navigate(accountEditPath('name'))}
                              className="w-fit rounded-md-sm text-left text-md-h5 font-semibold text-md-primary-2000 focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
                              aria-label="Edit display name"
                           >
                              Hello, {displayFirstName}
                           </button>
                           {needsRoleSelection ? (
                              <Link
                                 to="/onboarding/role"
                                 className="inline-flex w-fit items-center gap-1 rounded-md-sm bg-md-primary-100 px-2 py-1 text-md-b3 font-semibold text-md-primary-1200 underline-offset-2 hover:underline"
                              >
                                 Role not selected
                              </Link>
                           ) : isBorrower ? (
                              <div className="flex items-center gap-2">
                                 {showVerify ? (
                                    isPending ? (
                                       <button
                                          type="button"
                                          onClick={() => navigate('/verify')}
                                          className="inline-flex items-center gap-2 rounded-md-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
                                          aria-label="Verification in progress"
                                       >
                                          <span className="inline-flex items-center gap-1 px-md-1 py-md-0 bg-md-primary-100 rounded-md-sm">
                                             <span className="w-3 h-3 rounded-full bg-md-primary-1200 flex items-center justify-center">
                                                <span className="text-white text-[8px] font-bold">&#8987;</span>
                                             </span>
                                             <span className="text-md-b3 font-semibold text-md-primary-1200">
                                                {VERIFICATION_STATE_LABEL[verifyUiState]}
                                             </span>
                                          </span>
                                          <span className="text-md-b3 font-semibold text-md-primary-900 underline">
                                             {`${VERIFICATION_STATE_CTA[verifyUiState]} >`}
                                          </span>
                                       </button>
                                    ) : (
                                       <button
                                          type="button"
                                          onClick={handleVerifyHeaderClick}
                                          className="inline-flex items-center gap-2 rounded-md-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
                                          data-tour-target="request-verify-world-id-link"
                                          aria-label="Verify Yourself"
                                       >
                                          <span className="inline-flex items-center gap-1 px-md-1 py-md-0 bg-md-red-100 rounded-md-sm">
                                             <span className="w-3 h-3 rounded-full bg-md-red-800 flex items-center justify-center">
                                                <span className="text-white text-[8px] font-bold">!</span>
                                             </span>
                                             <span className="whitespace-nowrap text-md-b3 font-semibold text-md-red-800">Not Verified</span>
                                          </span>
                                          {/* The card right below has the same action as a big button (always, once it is their next step). */}
                                          {boardNext.card || boardNext.soon ? null : (
                                             <span className="text-md-b3 font-semibold text-md-primary-900 underline max-[400px]:hidden">
                                                <>{journey.cta}<span aria-hidden="true"> &gt;</span></>
                                             </span>
                                          )}
                                       </button>
                                    )
                                 ) : (
                                    <div className="relative">
                                       <span
                                          className={`inline-flex items-center gap-1 rounded-md-sm bg-md-green-100 px-md-1 py-md-0 transition-shadow duration-200 ${
                                             showWorldIdHighlight
                                                ? 'request-board-focus-highlight-badge ring-[3px] ring-md-primary-900/70 ring-offset-4 ring-offset-md-neutral-200'
                                                : ''
                                          }`}
                                       >
                                          <span className="w-3 h-3 rounded-full bg-md-green-900 flex items-center justify-center">
                                             <span className="text-white text-[8px] font-bold">&#10003;</span>
                                          </span>
                                          <span className="text-md-b3 font-semibold text-md-green-900">Verified</span>
                                       </span>
                                    </div>
                                 )}
                              </div>
                           ) : (
                              <button
                                 type="button"
                                 onClick={() => setShowIouHistory(true)}
                                 className="inline-flex items-center gap-1 px-2.5 py-1 bg-md-primary-900 rounded-md-sm w-fit hover:opacity-90 transition-opacity"
                                 title="View IOU point history"
                              >
                                 <span className="text-md-b3 font-semibold text-md-neutral-100 capitalize whitespace-nowrap">
                                    IOU {lenderIouPoints}
                                 </span>
                              </button>
                           )}
                        </div>
                     </div>
                     <button
                        type="button"
                        onClick={() => navigate('/support')}
                        aria-label="Open help and support center"
                        className="shrink-0 w-12 h-12 bg-white rounded-full shadow-md-card flex items-center justify-center transition-all duration-150 hover:brightness-105 active:scale-[0.96] active:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary-900"
                     >
                        <HelpCircle className="w-6 h-6 text-md-primary-900" strokeWidth={1.5} />
                     </button>
                  </div>
               ) : (
                  <div className="relative flex items-center justify-between px-md-5 py-md-3">
                     <div className="flex items-center gap-2">
                        <div className="w-10 h-10 rounded-full bg-md-primary-1200 flex items-center justify-center overflow-hidden">
                           <img src={logoImageSrc} alt="Moodeng" className="w-8 h-8 object-contain" />
                        </div>
                        <span className="text-md-h5 font-semibold text-md-heading">Moodeng</span>
                     </div>
                     <button
                        type="button"
                        onPointerDown={() => void PublicQuestionsMenu.preload()}
                        onClick={() => setShowPublicQuestions((isOpen) => !isOpen)}
                        data-tour-target="request-common-questions"
                        aria-label={showPublicQuestions ? 'Close common questions' : 'Open common questions'}
                        aria-expanded={showPublicQuestions}
                        className="size-11 rounded-full border border-md-primary-200 bg-white text-md-primary-1200 shadow-md-card inline-flex items-center justify-center active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary-900"
                     >
                        {showPublicQuestions ? <X className="size-5" strokeWidth={2.25} /> : <Menu className="size-5" strokeWidth={2.25} />}
                     </button>
                     {showPublicQuestions ? (
                        <Suspense fallback={null}>
                           <PublicQuestionsMenu
                              clickOutsideRef={publicQuestionsRef}
                              onClose={() => setShowPublicQuestions(false)}
                           />
                        </Suspense>
                     ) : null}
                  </div>
               )}

               {/* Content */}
               <div className="flex flex-col gap-5 px-md-4 py-md-3">
                  {/* Title */}
                  <div className="flex flex-col gap-1" data-tour-target="request-board-title">
                     <h1 className="text-md-h3 font-semibold text-md-heading">Microloan Request Board</h1>
                     <p className="text-md-b2 font-medium text-md-neutral-700">
                        {needsRoleSelection
                           ? 'Browse requests now. Choose a role when you are ready to borrow or lend.'
                           : isAuthenticated
                             ? 'Browse requests posted on Moodeng, or jump right in and get verified to start borrowing in USDC.'
                             : 'Browse requests publicly.'}
                     </p>
                  </div>

                  {needsRoleSelection ? (
                     <div className="relative overflow-hidden rounded-md-lg border border-md-primary-300 bg-md-primary-100 p-4 pr-[120px] shadow-md-card max-[374px]:pr-[104px]">
                        <div className="relative z-10 flex flex-col gap-3">
                           <div className="flex max-w-[286px] flex-col gap-1 max-[374px]:max-w-[220px]">
                              <p className="text-md-h5 font-semibold text-md-heading">Choose how you’ll use Moodeng</p>
                              <p className="text-md-b2 font-medium text-md-neutral-800">
                                 Pick borrower or moo-lender to unlock your dashboard, repayment, and history.
                              </p>
                           </div>
                           <Link
                              to="/onboarding/role"
                              className="inline-flex w-fit items-center justify-center rounded-md-lg bg-md-primary-1200 px-md-4 py-md-3 text-md-b1 font-semibold text-md-neutral-100"
                           >
                              Choose role
                           </Link>
                        </div>
                        <img
                           src="/hippos/sitting-down-pointing-hippo.webp"
                           alt=""
                           className="pointer-events-none absolute bottom-[-6px] right-1 h-[132px] w-[132px] object-contain max-[374px]:bottom-[-4px] max-[374px]:right-0 max-[374px]:h-[116px] max-[374px]:w-[116px]"
                           aria-hidden="true"
                        />
                     </div>
                  ) : null}

                  {/* Missing Messenger or WhatsApp: say so before they fill in a request. */}
                  {isAuthenticated && isBorrower && hasSelectedRole && !isIndo && !isReferralTestMode && !boardNext.card ? <ContactLinesCard next="loan" /> : null}

                  {/* Apply Loan Card — visible for authenticated borrowers, or as CTA for public. An unsent request takes its
                      place (its ✕ brings Apply back): only they see it, and a tap goes to what is missing. Not while the call
                      comes first. */}
                  {myDraft && myRequest.card && !isCallStep(boardNext.card) ? (
                     <RequestStatusCard
                        busy={isOpeningLoanRequest}
                        card={myRequest.card}
                        language={cardLanguage}
                        onAction={() => void continueMyRequest()}
                        onDismiss={() => setDismissedRequest(dismissRequestCard(myDraft))}
                        request={myDraft}
                     />
                  ) : boardNext.card ? (
                     <div data-tour-target="request-apply-card">
                        <NextStepCard card={boardNext.card} language={cardLanguage} where="board" />
                     </div>
                  ) : boardNext.soon ? (
                     <div aria-hidden="true" className="h-[196px] rounded-md-lg border border-[#f0f0f0] bg-md-primary-100" />
                  ) : isAuthenticated && isBorrower && hasSelectedRole ? (
                     <div
                        className={`bg-md-primary-100 border rounded-md-lg p-4 relative overflow-hidden max-[374px]:p-3 ${
                           isFreshlyApproved
                              ? 'border-md-primary-900 shadow-[0_0_0_4px_rgba(98,0,238,0.12),0_0_28px_rgba(98,0,238,0.35)]'
                              : 'border-[#f0f0f0]'
                        }`}
                        data-tour-target="request-apply-card"
                     >
                        <div className="flex flex-col gap-4 relative z-10">
                           <div className="flex flex-col gap-1 max-w-[232px] max-[374px]:max-w-none max-[374px]:pr-[76px]">
                              {isIndo ? (
                                 <>
                                    <IndonesiaBadge className="w-fit" />
                                    <p className="text-md-h5 font-semibold text-md-heading max-[374px]:text-[22px]">
                                       {idNeedsOnboarding
                                          ? ID_APPLY_CARD_TEXT.finishTitle[idLang]
                                          : `${ID_APPLY_CARD_TEXT.borrow[idLang]} ${(idLoanRules?.amounts ?? []).map((a) => `$${a}`).join(ID_APPLY_CARD_TEXT.or[idLang])}`}
                                    </p>
                                    <p className="text-md-b2 font-medium text-md-neutral-700">
                                       {idNeedsOnboarding
                                          ? ID_APPLY_CARD_TEXT.finishBody[idLang]
                                          : ID_APPLY_CARD_TEXT.repayWithin[idLang].replace('{n}', String(idLoanRules?.maxTermDays ?? 14))}
                                    </p>
                                 </>
                              ) : showReferralCard ? (
                                 <>
                                    <p className="text-md-b3 font-semibold uppercase tracking-wide text-md-primary-1200">Affiliate</p>
                                    <p className="text-md-h5 font-semibold text-md-heading max-[374px]:text-[22px]">
                                       <InviteEarnLabel cash="Earn $5 per friend" />
                                    </p>
                                    <p className="text-md-b2 font-medium text-md-neutral-700">Invite friends who borrow and repay.</p>
                                 </>
                              ) : journey.onboarding && journey.step ? (
                                 <>
                                    <p className="text-md-b3 font-semibold uppercase tracking-wide text-md-primary-1200">
                                       {`Step ${journey.step} of 3 to your first loan`}
                                    </p>
                                    <p className="text-md-h5 font-semibold text-md-heading max-[374px]:text-[22px]">{journey.title}</p>
                                    <p className="text-md-b2 font-medium text-md-neutral-700">{journey.body}</p>
                                 </>
                              ) : isFreshlyApproved ? (
                                 <>
                                    <p className="text-md-h5 font-semibold text-md-heading max-[374px]:text-[22px]">You&apos;re approved 🎉</p>
                                    <p className="text-md-b2 font-medium text-md-neutral-700">The team approved you — apply for your loan now.</p>
                                 </>
                              ) : isLoanAccessPending ? (
                                 <>
                                    <p className="text-md-h5 font-semibold text-md-heading max-[374px]:text-[22px]">
                                       {loanFlow === 'call' || effectiveUser?.hasReferral ? 'See you on the call' : 'We’re reviewing you'}
                                    </p>
                                    <p className="text-md-b2 font-medium text-md-neutral-700">
                                       {loanFlow === 'call' || effectiveUser?.hasReferral
                                          ? 'You can apply right after your video call.'
                                          : 'Thanks for reaching out — we’ll message you on Messenger soon.'}
                                    </p>
                                 </>
                              ) : (
                                 <>
                                    <p className="text-md-h5 font-semibold text-md-heading max-[374px]:text-[22px]">Need short-term support?</p>
                                    <p className="text-md-b2 font-medium text-md-neutral-700">
                                       <span className="max-[374px]:hidden">Borrow USDC to build trust and unlock higher loan levels.</span>
                                       <span className="hidden max-[374px]:inline">Borrow USDC to build trust. Unlock higher levels.</span>
                                    </p>
                                 </>
                              )}
                           </div>
                           <button
                              onClick={
                                 isIndo
                                    ? handleApplyLoanClick
                                    : showReferralCard
                                    ? () => navigate('/affiliate')
                                    : journey.onboarding
                                      ? (e) => { e.preventDefault(); journey.go(); }
                                      : handleApplyLoanClick
                              }
                              disabled={isOpeningLoanRequest}
                              aria-busy={isOpeningLoanRequest}
                              data-tour-target="request-apply-button"
                              className={`inline-flex min-h-[56px] w-fit items-center justify-center gap-md-1 rounded-md-lg bg-md-primary-1200 px-md-4 py-md-3 text-md-b1 font-semibold text-md-neutral-100 shadow-md-card transition-all duration-150 hover:brightness-110 active:scale-[0.97] active:brightness-90 disabled:pointer-events-none disabled:opacity-75 max-[374px]:min-h-12 max-[374px]:px-5 max-[374px]:py-3 max-[374px]:text-[15px] ${
                                 isFreshlyApproved ? 'animate-pulse ring-4 ring-md-primary-900/30' : ''
                              }`}
                           >
                              {isOpeningLoanRequest ? (
                                 <>
                                    <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
                                    Opening...
                                 </>
                              ) : isIndo ? (
                                 idNeedsOnboarding ? (
                                    <>{ID_APPLY_CARD_TEXT.continue[idLang]}<span aria-hidden="true"> →</span></>
                                 ) : (
                                    ID_APPLY_CARD_TEXT.apply[idLang]
                                 )
                              ) : showReferralCard ? (
                                 <>Invite<span aria-hidden="true"> →</span></>
                              ) : journey.onboarding ? (
                                 <>{journey.cta}<span aria-hidden="true"> →</span></>
                              ) : (
                                 'Apply For A Loan'
                              )}
                           </button>
                        </div>
                        <img
                           src={isFreshlyApproved ? CONNECT_HIPPOS.approved : '/hippos/thumb-up.webp'}
                           alt=""
                           className="absolute bottom-0 right-0 h-[136px] object-contain pointer-events-none max-[374px]:bottom-auto max-[374px]:right-1 max-[374px]:top-2 max-[374px]:h-[92px]"
                        />
                     </div>
                  ) : !isAuthenticated ? (
                     <div
                        className="bg-md-primary-100 border border-[#f0f0f0] rounded-md-lg p-4 relative overflow-hidden max-[374px]:p-3"
                        data-tour-target="request-apply-card"
                     >
                        <div className="flex flex-col gap-4 relative z-10">
                           <div className="flex flex-col gap-1 max-w-[232px] max-[374px]:max-w-none max-[374px]:pr-[76px]">
                              <p className="text-md-h5 font-semibold text-md-heading max-[374px]:text-[22px]">Need short-term support?</p>
                              <p className="text-md-b2 font-medium text-md-neutral-700">
                                 <span className="max-[374px]:hidden">Borrow USDC to build trust and unlock higher loan levels.</span>
                                 <span className="hidden max-[374px]:inline">Borrow USDC to build trust. Unlock higher levels.</span>
                              </p>
                           </div>
                           <Link
                              to="/sign-up"
                              className="inline-flex min-h-[56px] w-fit items-center justify-center rounded-md-lg border border-md-primary-1200 px-md-4 py-md-3 text-md-b1 font-semibold text-md-primary-1200 transition-all duration-150 hover:bg-md-primary-100 active:scale-[0.97] active:brightness-95 max-[374px]:min-h-12 max-[374px]:px-5 max-[374px]:py-3 max-[374px]:text-[15px]"
                           >
                              Apply For A Loan
                           </Link>
                        </div>
                        <img
                           src="/hippos/thumb-up.webp"
                           alt=""
                           className="absolute bottom-0 right-0 h-[136px] object-contain pointer-events-none max-[374px]:bottom-auto max-[374px]:right-1 max-[374px]:top-2 max-[374px]:h-[92px]"
                        />
                     </div>
                  ) : null}

                  {/* Fund Wallet Card — visible for authenticated lenders */}
                  {isAuthenticated && !isBorrower && (
                     <div className="bg-md-primary-100 border border-[#f0f0f0] rounded-md-lg p-4 relative overflow-hidden max-[374px]:p-3">
                        <div className="flex flex-col gap-4 relative z-10">
                           <div className="flex flex-col gap-1 max-w-[232px] max-[374px]:max-w-none max-[374px]:pr-[76px]">
                              <p className="text-md-h5 font-semibold text-md-heading max-[374px]:text-[22px]">Need USDC on Base?</p>
                              <p className="text-md-b2 font-medium text-md-neutral-700">
                                 Buy or bridge USDC to fund loans.
                              </p>
                           </div>
                           <button
                              onPointerDown={() => void FundWalletSheet.preload()}
                              onClick={() => setShowFundSheet(true)}
                              className="inline-flex min-h-[56px] w-fit items-center justify-center gap-md-1 rounded-md-lg bg-md-primary-1200 px-md-4 py-md-3 text-md-b1 font-semibold text-md-neutral-100 shadow-md-card transition-all duration-150 hover:brightness-110 active:scale-[0.97] active:brightness-90 max-[374px]:min-h-12 max-[374px]:px-5 max-[374px]:py-3 max-[374px]:text-[15px]"
                           >
                              Fund Wallet
                           </button>
                        </div>
                        <img
                           src="/hippos/thumb-up.webp"
                           alt=""
                           className="absolute bottom-0 right-0 h-[136px] object-contain pointer-events-none max-[374px]:bottom-auto max-[374px]:right-1 max-[374px]:top-2 max-[374px]:h-[92px]"
                        />
                     </div>
                  )}

                  {/* Tour explainer for visitors — a secondary helper below the Apply card
                      (Apply stays the primary action). Explains the whole Moodeng loop, so
                      the copy works for borrowers and lenders alike; no mascot, smaller
                      footprint than the Apply card. */}
                  {!isAuthenticated ? (
                     <div className="flex items-center justify-between gap-md-3 rounded-md-lg border border-md-primary-200 bg-md-primary-100 px-md-3 py-md-3">
                        <div className="flex min-w-0 flex-col gap-0.5">
                           <p className="text-md-b2 font-semibold text-md-heading">New here? Take the 60-sec tour</p>
                           <p className="text-md-b3 font-medium text-md-neutral-700 [text-wrap:balance]">
                              See how requests, funding, repayment, and trust fit together.
                           </p>
                        </div>
                        <Link
                           to={`/request-board?tour=1&tourRun=${Date.now()}`}
                           className="shrink-0 rounded-full bg-md-primary-1200 px-md-3 py-1.5 text-md-b3 font-semibold text-md-neutral-100 transition-all duration-150 hover:brightness-110 active:scale-[0.97]"
                        >
                           Start tour
                        </Link>
                     </div>
                  ) : null}

                  {/* Browse Section */}
                  <div className="flex flex-col gap-5" data-tour-target="request-latest-list">
                     <div className="flex flex-col gap-4">
                        <p className="text-md-h5 font-semibold text-md-heading">Browse Latest Requests</p>
                        <div className="flex items-center gap-4">
                           {/* Search Bar */}
                           <div className="min-w-0 flex-1 bg-md-neutral-100 border border-md-neutral-600 rounded-[12px] shadow-md-card flex items-center gap-2.5 p-3">
                              <Search className="w-6 h-6 text-md-neutral-800" strokeWidth={1.5} />
                              <input
                                 value={searchLoan}
                                 onChange={(e) => setSearchLoan(e.target.value)}
                                 className="min-w-0 flex-1 bg-transparent text-[16px] font-normal text-md-neutral-2000 placeholder:text-md-neutral-800 outline-none"
                                 placeholder="Search requests"
                                 type="search"
                              />
                           </div>
                           {/* Filter Button */}
                           <button
                              type="button"
                              onClick={handleFilterButtonClick}
                              aria-label={hasActiveRequestFilters ? 'Clear filters' : 'Open filters'}
                              aria-expanded={showFilters}
                              aria-pressed={hasActiveRequestFilters}
                              className={`shrink-0 rounded-[12px] border p-3 flex items-center justify-center transition-all duration-150 active:scale-[0.96] ${
                                 hasActiveRequestFilters
                                    ? 'border-md-primary-900 bg-md-primary-900 shadow-none'
                                    : showFilters
                                      ? 'border-md-primary-1200 bg-white shadow-[0_0_0_5px_rgba(96,16,210,0.16),0_5px_14px_rgba(96,16,210,0.16)]'
                                      : 'border-md-primary-1200 bg-white hover:shadow-[0_0_0_4px_rgba(96,16,210,0.1),0_4px_12px_rgba(96,16,210,0.12)]'
                              }`}
                           >
                              <img
                                 src="/icons/filter.svg"
                                 alt=""
                                 className={`w-6 h-6 ${hasActiveRequestFilters ? 'brightness-0 invert' : ''}`}
                              />
                           </button>
                        </div>
                     </div>

                     {/* Important Note — lender only. Temporarily hidden; flip SHOW_LENDER_FEE_NOTE to true to restore. */}
                     {SHOW_LENDER_FEE_NOTE && isAuthenticated && !isBorrower && showLenderNote && (
                        <div className="bg-[rgba(255,237,161,0.2)] rounded-md-lg flex items-start gap-4 px-4 py-[15px]">
                           <AlertTriangle className="w-5 h-5 shrink-0 text-md-yellow-700 mt-0.5" strokeWidth={2} />
                           <div className="flex-1 flex flex-col gap-1">
                              <p className="text-md-b3 font-semibold text-[#ae8c00]">IMPORTANT NOTE</p>
                              <p className="text-md-b3 font-normal text-black leading-[1.3]">
                                 Once moo-lenders have issued three loans, a fee will be charged to their accounts. This fee helps maintain the
                                 platform's operational costs and ensures continued support for all users.
                              </p>
                           </div>
                           <button onClick={dismissLenderNote} className="shrink-0 mt-0.5">
                              <X className="w-6 h-6 text-md-neutral-1400" strokeWidth={2} />
                           </button>
                        </div>
                     )}

                     {/* Filters Sidebar (toggled) */}
                     {showFilters && (
                        <FilterSidebar
                           filters={filters}
                           onFiltersChange={handleFiltersChange}
                           customAmount={customAmount}
                           onCustomAmountChange={setCustomAmount}
                           onClose={() => setShowFilters(false)}
                        />
                     )}

                     {/* Request Cards */}
                     <div className="flex flex-col gap-5">
                        {isListLoading ? (
                           <div className="flex justify-center py-[52px]">
                              <LoadFilm film="deal" label="Loading requests" />
                           </div>
                        ) : visibleLoans && visibleLoans.length > 0 ? (
                           visibleLoans.map((loan) => (
                              <div
                                 key={loan.id}
                                 ref={loan.id === highlightedRequestId ? highlightedRequestRef : undefined}
                                 data-tour-target={visibleLoans[0]?.id === loan.id ? 'request-first-card' : undefined}
                              >
                                 <UserCard
                                    {...loan}
                                    currentUserId={effectiveUser?.id}
                                    isBorrower={isBorrower}
                                    isAuthenticated={isAuthenticated}
                                    isHighlighted={loan.id === highlightedRequestId}
                                    openByDefault={loan.id === sharedRequestId}
                                    requestStatus={sentRequestCard(myRequest.read, loan.id)}
                                    onRequestStatusChanged={myRequest.refresh}
                                    statusLanguage={cardLanguage}
                                    isPreviewRequest={isPreviewRequestBoardLoan(loan)}
                                    areNamesLoading={areBorrowerNamesLoading}
                                    isDeletingOwnRequest={Boolean(isDeletingRequest && requestToDelete?.id === loan.id)}
                                    onDeleteOwnRequest={handleDeleteOwnRequestClick}
                                    onEditOwnRequest={handleEditOwnRequestClick}
                                    forceTourBorrowerLink={isGuestLenderTour}
                                    tourBorrowerUsername={loan.borrowerUser ? DEMO_BORROWER_HANDLES[loan.borrowerUser] : undefined}
                                    borrowerContextProfile={
                                       loan.borrowerUser ? PREVIEW_REQUEST_BOARD_BORROWER_CONTEXTS[loan.borrowerUser] : undefined
                                    }
                                 />
                              </div>
                           ))
                        ) : needsRoleSelection ? (
                           <div className="text-center py-20 text-md-neutral-1200 text-md-b2">
                              Public requests will appear here when available.
                           </div>
                        ) : hasActiveRequestFilters || searchLoan.trim() ? (
                           <div className="flex flex-col items-center gap-2 py-20 text-center">
                              <p className="text-md-neutral-1200 text-md-b2">No requests match your filters.</p>
                              <p className="text-md-neutral-1000 text-md-b3">Try widening your search or clearing your filters.</p>
                              <button
                                 type="button"
                                 onClick={() => {
                                    resetRequestFilters();
                                    setSearchLoan('');
                                 }}
                                 className="mt-1 text-md-primary-1200 text-md-b3 font-semibold underline underline-offset-2"
                              >
                                 Clear filters
                              </button>
                           </div>
                        ) : (
                           <div className="text-center py-20 text-md-neutral-1200 text-md-b2">No loan requests found.</div>
                        )}
                     </div>

                     {!isListLoading && !shouldShowLenderTour && (
                        <LoadMoreButton currentCount={displayedCount} totalCount={totalCount} onLoadMore={handleLoadMore} />
                     )}
                  </div>
               </div>
            </div>
         </div>

         {/* Bottom auth bar for logged-out users */}
         {!isAuthenticated && (
            <div
               className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-md-neutral-400 py-4 px-5"
               data-tour-target="request-auth-actions"
            >
               <div className="max-w-[440px] mx-auto flex items-center gap-3">
                  <Link
                     to="/sign-in"
                     className="flex-1 text-center py-3 rounded-md-lg border border-md-primary-1200 text-md-primary-1200 text-md-b1 font-semibold"
                  >
                     Sign In
                  </Link>
                  <Link
                     to="/sign-up"
                     className="flex-1 text-center py-3 rounded-md-lg bg-md-primary-1200 text-md-neutral-100 text-md-b1 font-semibold"
                  >
                     Sign Up
                  </Link>
               </div>
            </div>
         )}

         {showModal && payFirst ? (
            <OpenLoanFirstCard
               open={payFirst}
               offer={
                  oldLoan?.status === 'offered' ? (
                     <OldLoanCard locale={locale} onStarted={() => void dispatch(fetchLoans())} plan={oldLoan} />
                  ) : null
               }
               onClose={handleCloseModal}
               onRepay={() => {
                  handleCloseModal();
                  navigate('/repay');
               }}
            />
         ) : null}
         {showModal && signFirst && oldLoan ? (
            <OldLoanFirst onClose={handleCloseModal}>
               <OldLoanCard locale={locale} onStarted={() => {}} plan={oldLoan} />
            </OldLoanFirst>
         ) : null}
         {showModal && signDealFirst && loanDeal ? (
            <OldLoanFirst onClose={handleCloseModal}>
               <LoanDealCard deal={loanDeal} locale={locale} />
            </OldLoanFirst>
         ) : null}
         {formWanted && requestIn ? (
            <RequestAlreadyInCard onSee={handleSeeMyRequest} request={requestIn} status={sentRequestCard(myRequest.read, requestIn.loanId)} />
         ) : null}
         {showModal && claimFirst.step === 'wait' && payFirst === null && !signFirst && !signDealFirst ? <LoanFormLoading /> : null}
         {formWanted && requestIn === null && limitChoice.step === 'wait' ? <LoanFormLoading /> : null}
         {limitChoice.step === 'ask' && limitChoice.choice.usd !== null ? (
            <LimitChoiceStep
               initial={limitChoice.choice.kept ? 'keep' : null}
               limit={limitChoice.choice.usd}
               onChoose={handleLimitChoice}
               onClose={handleCloseModal}
            />
         ) : null}
         {claimFirst.step === 'claim' ? (
            <OldLoanFirst onClose={claimFirst.claimed && cardsV2 ? null : claimFirst.done} testId="claim-first">
               <CurrentLimitProvider value={effectiveCreditLimit > 0 ? effectiveCreditLimit : null}>
                  <LimitClaimCard inForm onClaimed={handleClaimedFirst} onClosed={claimFirst.done} />
               </CurrentLimitProvider>
            </OldLoanFirst>
         ) : null}
         {formOpen && card === 'first' && firstQuestions.step !== null && !idNeedsOnboarding && !isIdOnboardingLoading ? (
            firstQuestions.step === 'wait' ? (
               <LoanFormLoading />
            ) : (
               <div className="fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page" key={firstQuestions.step}>
                  <FirstQuestionStep onDone={answerFirst} step={firstQuestions.step} where="loan_form" />
               </div>
            )
         ) : null}
         {formOpen && card === 'family' && !idNeedsOnboarding && !isIdOnboardingLoading ? (
            <FamilyStep kidsBefore={familyCard.kids} onDone={familyCard.done} />
         ) : null}
         {formOpen && card === 'pay' && !idNeedsOnboarding && !isIdOnboardingLoading ? <PayStep offered={payCard.currency} onDone={payCard.done} /> : null}
         {formOpen && card === 'route' && !idNeedsOnboarding && !isIdOnboardingLoading ? <PayRouteStep onDone={payRouteCard.done} /> : null}
         {formOpen && card === 'reach' && !idNeedsOnboarding && !isIdOnboardingLoading ? (
            // "Not now" (only when the card cannot be finished, e.g. the one number they have is marked wrong): the form
            // goes on, nothing saved, the mark stays, the card comes back next time.
            <ReachStep numberOnly={user?.reachGiven === true} onDone={reachCard.done} onSkip={reachCard.done} />
         ) : null}
         {formOpen && card === 'money' && !idNeedsOnboarding && !isIdOnboardingLoading ? (
            <MoneyNowStep known={moneyNow.known} mode={moneyNow.mode === 'recheck' ? 'recheck' : 'full'} onDone={moneyNow.done} />
         ) : null}

         {((isAuthenticated && isBorrower) || isGuestBorrowerTour) && (
            <>
               {loanFormWanted ? (
                  <Suspense fallback={formOpen ? <LoanFormLoading /> : null}>
                     <LoanRequestModal
                        isOpen={formOpen && !idNeedsOnboarding && !isIdOnboardingLoading && card === null}
                        whyNowCard={whyNowCard.show === true}
                        whyNowQuestion={whyNowCard.question}
                        sickQuestions={sickQuestions}
                        idLoanRules={isGuestBorrowerTour ? null : idLoanRules}
                        repayIdr={repayIdr}
                        setRepayIdr={setRepayIdr}
                        usdIdrRate={usdIdrRate}
                        isUsdIdrRateLoading={isUsdIdrRateLoading}
                        onClose={handleCloseModal}
                        showVerify={isGuestBorrowerTour ? false : showVerify}
                        isPending={isGuestBorrowerTour ? false : isPending}
                        user={effectiveUser || REFERRAL_TEST_USER}
                        loanAmount={loanAmount}
                        setLoanAmount={setLoanAmount}
                        totalRepaymentAmount={totalRepaymentAmount}
                        setTotalRepaymentAmount={setTotalRepaymentAmount}
                        reason={reason}
                        setReason={(value) => {
                           setReason(value);
                           if (reasonWarning) setReasonWarning('');
                        }}
                        reasonWarning={reasonWarning}
                        days={days}
                        today={today}
                        handleDays={handleDays}
                        payInParts={payInParts}
                        setPayInParts={setPayInParts}
                        salaryDay={salaryDay}
                        setSalaryDay={setSalaryDay}
                        onPaydaysChange={setPaydays}
                        handleSubmit={handleSubmit}
                        onReferralApplied={setAppliedReferral}
                        onReferralRedeemed={handleReferralRedeemed}
                        isSubmitting={isSubmitting || isCheckingReason || isSendingRequest}
                        availableCreditLimit={availableCreditLimit}
                        extraAgreed={!oldLoan?.extra}
                        oldLoanExtra={oldLoanExtra}
                        creditInUse={usedCreditAmount > 0}
                        whichLoan={isGuestBorrowerTour || idLoanRules ? null : whichLoanCard}
                        topNotice={
                           paceState.pace?.quest ? (
                              <PaceQuestCard quest={paceState.pace.quest} language={locale === 'fil' ? 'fil' : 'en'} />
                           ) : null
                        }
                        canUseReferralBoost={canUseReferralBoost && !isIndo}
                        loanFlow={loanFlow}
                        offersInviteCode={!shouldShowBorrowerTour && canUseReferralBoost && !isIndo && !hasInviter}
                        resume={loanRequestResume}
                        onFlowStateChange={handleLoanRequestFlowStateChange}
                        onVerifyToSend={handleVerifyToSend}
                        onLeaveForDocuments={handleLeaveForDocuments}
                        autoSubmit={autoSendLoanRequest && autoSendLooked}
                        changedElsewhere={requestChanged}
                        onAutoSubmitStarted={handleAutoSubmitStarted}
                        onBackdropPress={handleLoanModalBackdropPress}
                        keepsChecking={myRequest.on === true}
                        clickOutsideRef={loanRequestModalRef}
                     />
                  </Suspense>
               ) : null}
               {/* No tap-outside dismiss: a stray tap where the borrower just tapped "Make Your
                   Request" was closing this before they registered the request went through. They
                   dismiss it deliberately via "Go to dashboard" or a swipe down. */}
               <SuccessModal
                  isOpen={showPurple}
                  onClose={handleSuccessModalClose}
                  clickOutsideRef={undefined}
                  language={cardLanguage}
                  status={pendingSubmittedRequestId ? sentPopupCard(myRequest.read, pendingSubmittedRequestId) : null}
               />
               {showWalletLast ? (
                  <WalletLastStep
                     onClose={() => {
                        pendingWalletSubmitRef.current = null;
                        setShowWalletLast(false);
                     }}
                     onDone={(address) => {
                        walletOverrideRef.current = address;
                        setShowWalletLast(false);
                        const pending = pendingWalletSubmitRef.current;
                        pendingWalletSubmitRef.current = null;
                        void handleSubmit({ preventDefault: () => undefined } as FormEvent<HTMLFormElement>, pending?.borrowerContext);
                     }}
                  />
               ) : null}
               <LocationPrimingModal
                  open={showLocationPriming}
                  onShare={() => resolveLocationConsent('share')}
                  onSkip={() => resolveLocationConsent('skip')}
               />
               <EditLoanRequestModal
                  loan={requestToEdit}
                  clickOutsideRef={editRequestModalRef}
                  locale={locale as 'en' | 'fil' | 'id' | 'th' | 'vi'}
                  onClose={() => setRequestToEdit(null)}
                  onSaved={handleEditRequestSaved}
               />
               <DeleteLoanRequestModal
                  loan={requestToDelete}
                  clickOutsideRef={deleteRequestModalRef}
                  isDeleting={isDeletingRequest}
                  onClose={handleCloseDeleteRequest}
                  onConfirm={handleConfirmDeleteRequest}
               />
            </>
         )}
         {isGuestBorrowerTour && showGuestWorldIdPreview && <GuestWorldIdTourPreview />}
         {shouldShowBorrowerTour && (
            <GuidedTourPreview
               key={`borrower-tour-${location.search}`}
               initialStepIndex={initialBorrowerTourStepIndex}
               startImmediately={shouldStartTourImmediately}
               onFinish={handleRequestBoardTourFinish}
               onRoleSelect={needsTourRoleChoice ? handleTourRoleSelect : undefined}
               onStepChange={handleRequestBoardTourStepChange}
               onStepNext={handleRequestBoardTourStepNext}
               roleOptions={needsTourRoleChoice ? GUEST_TOUR_ROLE_OPTIONS : undefined}
               introTitle={isAuthenticated && isBorrower ? 'Learn how to borrow' : undefined}
               introBody={
                  isAuthenticated && isBorrower
                     ? 'A one-minute walkthrough of requesting your first loan and paying it back. You can skip it and use everything normally.'
                     : undefined
               }
               totalSteps={borrowerTourTotalSteps}
               steps={requestBoardTourSteps}
            />
         )}
         {shouldShowLenderTour && (
            <GuidedTourPreview
               key={`lender-tour-${location.search}`}
               startImmediately={shouldStartTourImmediately}
               // When returning from the Borrower Insights step via Back, resume at the
               // requested step (?tourStep=) instead of restarting from step 1.
               initialStepIndex={
                  Number.isInteger(requestedTourStepIndex) && requestedTourStepIndex >= 0
                     ? Math.min(requestedTourStepIndex, lenderTourSteps.length - 1)
                     : 0
               }
               onFinish={handleLenderTourFinish}
               totalSteps={11}
               steps={lenderTourSteps}
            />
         )}
         {shouldShowGeneralTour && (
            <GuidedTourPreview
               key={`general-tour-${location.search}`}
               startImmediately
               onFinish={handleGeneralTourFinish}
               steps={generalTourSteps}
            />
         )}
         <IouPointHistoryModal
            userId={isLenderTourPreview ? null : effectiveUser?.id}
            isOpen={showIouHistory}
            onClose={() => setShowIouHistory(false)}
         />
         {verifyModal}
         <VerificationUnsuccessfulModal
            isOpen={failedVerifyMethod !== null || verifyFailedPreview !== null}
            method={failedVerifyMethod ?? (verifyFailedPreview === 'didit' ? 'didit' : 'worldid')}
            onClose={() => setFailedVerifyMethod(null)}
         />
         {showFundSheet ? (
            <Suspense fallback={null}>
               <FundWalletSheet isOpen onClose={() => setShowFundSheet(false)} walletAddress={effectiveUser?.walletAddress} />
            </Suspense>
         ) : null}
      </>
   );
}

// Inert preview of the real "Verify Yourself" chooser (see VerifyYourselfModal) for the
// tour to spotlight — mirrors its current copy (ID + selfie primary, World ID secondary)
// instead of rendering the legacy World-ID-only modal.
function GuestWorldIdTourPreview() {
   return (
      <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#12071f]/40 px-[21px] pb-[48px]">
         <div
            data-tour-target="guest-world-id-preview"
            className="flex w-full max-w-[398px] flex-col gap-md-3 overflow-hidden rounded-[20px] bg-white p-md-4 shadow-2xl max-h-[45vh]"
         >
            <div className="flex flex-col items-center gap-1 text-center">
               <h2 className="text-md-h4 font-semibold text-md-heading">Verify Yourself</h2>
               <p className="text-md-b2 text-md-neutral-1200">
                  A one-time ID check so moo-lenders know you're a real person — it takes about 3 minutes.
               </p>
            </div>
            <div className="w-full rounded-md-lg border-2 border-md-primary-1200 bg-md-primary-100 p-4 flex items-center gap-3">
               <div className="shrink-0 w-10 h-10 rounded-md-md flex items-center justify-center bg-md-primary-1200 text-md-neutral-100">
                  <FileText size={20} />
               </div>
               <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                     <span className="text-md-b1 font-semibold text-md-primary-1200">Verify Your ID</span>
                     <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-md-primary-1200 text-md-neutral-100">
                        Recommended
                     </span>
                  </div>
                  <p className="text-md-b3 text-md-neutral-1000 mt-0.5 leading-snug">
                     Quick national ID &amp; selfie check — available in select countries.
                  </p>
               </div>
            </div>
            <p className="text-md-b3 text-md-neutral-700 text-center">World App users can verify with World ID instead.</p>
         </div>
      </div>
   );
}
