import {
   type ChangeEvent,
   type FocusEvent,
   type FormEvent,
   type PointerEvent,
   type RefObject,
   Suspense,
   useCallback,
   useEffect,
   useMemo,
   useRef,
   useState
} from 'react';

import { Check, CheckCircle, ChevronLeft, ChevronRight, HelpCircle, Loader2, Ticket, TriangleAlert, X } from 'lucide-react';
import posthog from 'posthog-js';
import { DayPicker } from 'react-day-picker';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';

import { FeeDiscountLine, useFeeDiscountForRequest } from '@/components/feeDiscount/FeeDiscountLine';
import { FlipFace, useTapFlip } from '@/components/motion/TapDelight';
import OldLoanLine from '@/components/OldLoanLine';
import PrivacyConsentCard from '@/components/privacy/PrivacyConsentCard';
import SlideAcross from '@/components/slide/SlideAcross';
import AskSupportButton from '@/components/support/AskSupportButton';
import { useVerifyYourself } from '@/components/verification/VerifyYourselfModal';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import SendingCover from '@/components/waiting/SendingCover';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';

import { useIncomeAsk } from '@/hooks/useIncomeAsk';
import { useIncomeDocFacts } from '@/hooks/useIncomeDocRequirement';
import { useMyPapersAtOpen } from '@/hooks/useMyPapers';
import type { LoanFlow } from '@/hooks/useLoanFlow';
import { saveMyPayday, usePaydayDue } from '@/hooks/usePaydayDue';
import { useVerificationJourney } from '@/hooks/useVerificationJourney';
import { useSecondContactAsk } from '@/hooks/useSecondContactAsk';
import { useVideoQuestions } from '@/hooks/useVideoQuestions';

import { onlyEmailReaches, type ReminderReach, requestContactSteps } from '@/config/contactVerification';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { useRepayDayWords } from '@/i18n/repayDayWords';
import { currentSentences } from '@/i18n/sentences';
import { LettersLeftLabel, LettersMissingLabel } from '@/i18n/SentenceLabels';
import type { BorrowerContextState } from '@/lib/borrowerContextFit';
import { emptyBorrowerContext, mapBorrowerContextForSave } from '@/lib/borrowerContextSave';
import { isValidInviteCode, redeemFriendInvite, type RedeemInviteResult } from '@/lib/friendReferrals';
import { type IdLoanRules, idTermOptions } from '@/lib/idTrack';
import { INCOME_ASK_REQUIRED, isStaleIncomeReview } from '@/lib/incomeAsk';
import { gateMessage, type IncomeDocGate, incomeDocGate, incomeDocWaits } from '@/lib/incomeDocSteps';
import { isLikelyPhilippines } from '@/lib/isLikelyPhilippines';
import { dropKept, readKept, useKept, writeKept } from '@/lib/keptField';
import { lazyPage } from '@/lib/lazyPage';
import { fetchMyPapers } from '@/lib/papersApi';
import { dayMonthOf, type MyPapers, papersCanSend, papersStepNeeded } from '@/lib/papersStep';
import {
   approxIdr,
   clipRepayIdr,
   daysUntil,
   formatIdr,
   ID_NO_RATE_TEXT,
   idLoanTermMessage,
   idRepayIdrBounds,
   idRepayIdrChoices,
   idUsdForIdr
} from '@/lib/loanMarket';
import { FIXED_TERM_DAYS, fixedRepayment, minimumRepayment, PICK_MAX_DAYS, PICK_MIN_DAYS } from '@/lib/loanPricing';
import {
   buildPaydaySplit,
   freeDueDay,
   lastPickDay,
   movedFrom,
   type NoDueDay,
   noDueReason,
   paydayBefore,
   paydayDueDay,
   paydayDueOptions,
   paydayDueSuggestion,
   paydayWindowFromDays,
   readPaydayWindow,
   splitFitsPaydays
} from '@/lib/paydayDates';
import {
   checkLoanReason,
   getCachedReasonVerdict,
   type ReasonAttempt,
   type ReasonCategory,
   type ReasonCheckLocale
} from '@/lib/loanReasonCheck';
import type { LoanRequestFlowState, LoanRequestStepsDone } from '@/lib/loanRequestDraft';
import { loanRequestStopStep, type LoanRequestStopStep } from '@/lib/loanRequestDraftSync';
import { withOldLoanExtra } from '@/lib/oldLoanPlan';
import { usePrivacyConsent } from '@/lib/privacyConsent';
import { getPushPermission, hasActivePushSubscription, isPushConfigured, isPushSupported } from '@/lib/push/webPushClient';
import { type QuickQuestion } from '@/lib/quickQuestions';
import {
   checkReasonQuality,
   looksNotEnglish,
   REASON_MAX_LENGTH,
   reasonLeft,
   reasonLength,
   reasonMissing
} from '@/lib/reasonQuality';
import { buildTwoPartSchedule, canSplitRepayment } from '@/lib/repaymentSchedule';
import type { ContinueCheck } from '@/lib/requestStatus';
import { saveSecondContact, type SecondContactApp } from '@/lib/secondContact';
import { fetchMySocialHandles, needsSocialHandles, SOCIAL_HANDLES_MIN_USD, type SocialHandles } from '@/lib/socialHandles';
// HOOK statement step (spec 3.11 update): a fresh 30-day history at the front of the form, only when
// my_statement_state() says required and stale (switch statement_required). Off / failing → nothing changes.
import { useStatementGate } from '@/lib/statement/useStatementGate';
import { uploadAvatarForCurrentUser } from '@/lib/supabase/avatarStorage';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { TWO_MONTHS_COPY } from '@/lib/twoMonths';
import { useUsdcRate } from '@/lib/useUsdcRate';
import { getVerificationUiState, VERIFICATION_STATE_CTA } from '@/lib/verificationUiState';
import {
   amountForChoice,
   isAboveSmallCap,
   isWhichLoanPending,
   smallLoanCap,
   type WhichLoanChoice,
   type WhichLoanView
} from '@/lib/whichLoan';
import { isVagueReason, keepSickAnswers, keptSickAnswers, mentionsSickness, papersReason, type SickAnswers } from '@/lib/sickReason';
import { peekPendingWhyNow, setPendingWhyNow } from '@/lib/whyNow';
import { shouldShowWhyNow, type WhyNowAnswer } from '@/lib/whyNowCopy';
import { fetchUser, updateBorrowerContext, updateProfession, updateUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import { type User } from '@/types/authTypes';
import AvatarUploadModal from '@/views/account/AvatarUploadModal';
import { BorrowerContextLoanStep, inputShellClass } from '@/views/dashboard/components/BorrowerContextStep';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';
import ConnectStep, { LoanAccessPendingCard, LoanAccessRejectedCard } from '@/views/dashboard/components/ConnectStep';
import ContactsStep from '@/views/dashboard/components/ContactsStep';
import IncomeAskStep from '@/views/dashboard/components/IncomeAskStep';
import PapersStep from '@/views/dashboard/components/PapersStep';
import PapersWeHave from '@/views/dashboard/components/PapersWeHave';
import VideoAnswersStep from '@/views/dashboard/components/VideoAnswersStep';
import PaydayPicker from '@/views/dashboard/components/PaydayPicker';
import RepayDateField from '@/views/dashboard/components/RepayDateField';
import RepayDaySheet, { CALENDAR_SETTLE_MS } from '@/views/dashboard/components/RepayDaySheet';
import JobStep from '@/views/dashboard/components/JobStep';
import LockedFormTap from '@/views/dashboard/components/LockedFormTap';
import SecondContactStep from '@/views/dashboard/components/SecondContactStep';
import SickStep from '@/views/dashboard/components/SickStep';
import { SocialHandlesStep } from '@/views/dashboard/components/SocialHandlesStep';
import VideoCallStep from '@/views/dashboard/components/VideoCallStep';
import WhichLoanCard from '@/views/dashboard/components/WhichLoanCard';
import WhyNowStep from '@/views/dashboard/components/WhyNowStep';

import { termsTooltipIconSrc } from './termsTooltipIcon';

const StatementStep = lazyPage(() => import('@/components/statement/StatementStep'));

interface LoanRequestModalProps {
   clickOutsideRef: RefObject<HTMLDivElement>;
   isOpen: boolean;
   onClose: () => void;
   showVerify: boolean;
   isPending?: boolean;
   user: User;
   loanAmount: string;
   setLoanAmount: (value: string) => void;
   totalRepaymentAmount: string;
   setTotalRepaymentAmount: (value: string) => void;
   reason: string;
   setReason: (value: string) => void;
   reasonWarning?: string;
   days: string;
   today: string;
   handleDays: (e: ChangeEvent<HTMLInputElement>) => void;
   handleSubmit: (e: FormEvent<HTMLFormElement>, borrowerContext?: BorrowerContextState) => void;
   onReferralApplied?: (referral: AppliedReferralCode | null) => void;
   onReferralRedeemed?: () => Promise<void>;
   isSubmitting: boolean;
   availableCreditLimit: number;
   /** Their old loan plan adds this to what they pay back (src/lib/oldLoanPlan.ts); 0 for everyone else. */
   oldLoanExtra?: number;
   /** That extra is one they agreed to (src/lib/loanDeal.ts), not for an old loan. */
   extraAgreed?: boolean;
   /** Another loan or request uses part of the limit: the form then says what is left, not "limit". */
   creditInUse?: boolean;
   /** Shown at the top of the amount step (the pace engine's quest card, spec 6f). */
   topNotice?: React.ReactNode;
   /**
    * "Which loan do you want?" (spec 6b, src/lib/whichLoan.ts): shown before the amount for a borrower with a
    * repaid loan. Null (the default, and always with the which_loan_card switch off) = the form as before.
    */
   whichLoan?: WhichLoanView | null;
   canUseReferralBoost?: boolean;
   requireBorrowerContextStep?: boolean;
   startOnBorrowerContextStep?: boolean;
   /** Nobody invited them yet: the small "Have an invite code?" link on the first card (until 2027-01-01 a card of its own). */
   offersInviteCode?: boolean;
   /** Which borrower flow is live (useLoanFlow in RequestBoard). Defaults to 'open' — no gate. */
   loanFlow?: LoanFlow;
   /**
    * A snapshot to resume into after a full page reload (see loanRequestDraft) — used when the
    * borrower comes back from the Facebook/Messenger hop and our app reloaded, so we drop them
    * back on the step they were on instead of at step 1. Null/undefined = a normal fresh open.
    */
   resume?: LoanRequestResume | null;
   /**
    * Reports the modal's live step + bio + referral state so the parent (RequestBoard) can persist a
    * resumable draft. Should be a stable callback so it doesn't re-fire on every parent render.
    */
   onFlowStateChange?: (state: LoanRequestResume) => void;
   /**
    * Called right before the ID check opens, so the parent can save the terms and send them once the borrower
    * comes back verified. `done` = the ID check was the only thing left: which steps they finished on the way.
    */
   onVerifyToSend?: (done?: LoanRequestStepsDone) => void;
   /** "Send proof of income" leaves for /documents: keep what they typed for when they come back. */
   onLeaveForDocuments?: (seen: boolean) => void;
   /** Back from the ID check, verified, with saved terms: send the request without another tap. */
   autoSubmit?: boolean;
   /** The request was changed or sent on another phone since: never sent by itself, they look at it first. */
   changedElsewhere?: boolean;
   /** The "Your request" card is on: closing while papers are read loses nothing, so the papers step offers it. */
   keepsChecking?: boolean;
   /** Fired once when the auto-submit is triggered, so the parent can stop asking for it. */
   onAutoSubmitStarted?: () => void;
   /** A tap on the dimmed backdrop itself (not the form, its popups, toasts or other dialogs). */
   onBackdropPress?: () => void;
   /**
    * "Why now?" card first (RequestBoard asks why_now_card_state: switch on + repaid in the last 48h).
    * Default false: the form is exactly as before.
    */
   whyNowCard?: boolean;
   /** Data first: the one rotating quick question the server picked for this request (null = none). */
   whyNowQuestion?: QuickQuestion | null;
   /** Switch sick_questions: ask how serious it is when the reason mentions illness. Default false: never asked. */
   sickQuestions?: boolean;
   /** The developer preview only: show "Which do you use most?" without asking the server. */
   previewSecondContact?: boolean;
   /**
    * Indonesia track (users.market = 'ID'): the server's loan rules. When set the form shows $5/$10
    * chips, 7/14-day terms and capped repayment chips, and skips the referral, bio, contacts, video
    * call, income-doc and ID-check steps — they were all done in /id/onboarding.
    */
   idLoanRules?: IdLoanRules | null;
   /** Indonesia rupiah peg: the fixed rupiah total they promise (string, whole rupiah). */
   repayIdr?: string;
   setRepayIdr?: (value: string) => void;
   /** The server's USD/IDR (get_usd_idr_rate); null = no fresh rate, so ID requests can't be sent. */
   usdIdrRate?: number | null;
   /** Loans over $60: pay back in 2 parts (src/lib/repaymentSchedule.ts). Owned by RequestBoard. */
   payInParts?: boolean;
   setPayInParts?: (value: boolean) => void;
   /**
    * The payday the due date comes after, 'YYYY-MM-DD' ('' = none, 'none' = no fixed pay day). Owned by RequestBoard,
    * saved on the loan (loans.salary_day). The form fills it from their payday (PaydayPicker): due = payday + 2.
    */
   salaryDay?: string;
   setSalaryDay?: (value: string) => void;
   /** Their payday day(s) of the month when the form uses them ([] = none) and the days nobody repays on, for RequestBoard's 2-part schedule. */
   onPaydaysChange?: (paydays: number[], noDays: NoDueDay[]) => void;
   isUsdIdrRateLoading?: boolean;
}

// Everything the modal owns that a resume needs: which screen the borrower is on, the referral they
// applied, and the bio answers they'd typed. The loan terms live in RequestBoard and are persisted
// there, so they aren't repeated here.
export interface LoanRequestResume {
   flow: LoanRequestFlowState;
   referral: AppliedReferralCode | null;
   borrowerContext: BorrowerContextState;
   profileName: string;
   /** From their card: what no longer holds, shown on the first screen before the papers. */
   check?: ContinueCheck | null;
   /** The screen they're on, for the team's "Started, not sent" list. Not used to resume. */
   stopStep?: LoanRequestStopStep;
}

export type AppliedReferralCode = {
   id: string;
   code: string;
   boostAmount: number;
};

type DismissGestureMode = 'down' | 'side' | 'referral';

const FRIEND_INVITE_ERRORS: Record<Exclude<RedeemInviteResult, 'joined' | 'invalid_code'>, string> = {
   self_referral: "That's your own code. Share it with a friend instead.",
   already_referred: "You've already joined with a friend's code.",
   not_a_new_account: "Friend codes are for new accounts that haven't borrowed yet."
};

const REFERRAL_TEST_CODES: Record<string, AppliedReferralCode> = {
   BELLE: { id: 'referral-test-belle', code: 'BELLE', boostAmount: 0 }
};

type TooltipId = 'terms' | 'limit' | 'left' | 'usdc';

const tooltipCopy: Record<TooltipId, string> = {
   terms: 'Choose how much you want to borrow, when you will repay, and why you need the loan.',
   limit: 'Your current maximum borrow amount. Borrow your full limit and repay on time, and it will probably go up.',
   left: 'What you can still borrow while your other loan or request is open.',
   usdc: 'USDC is digital dollars accepted by major exchanges, making borrowing and lending easier across countries.'
};

const isIgnorableMilestoneError = (error: { code?: string; message?: string }) =>
   error.code === 'PGRST202' ||
   error.code === 'P0002' ||
   error.code === '23514' ||
   error.message?.includes('record_milestone_completion') ||
   error.message?.includes('Milestone not found') ||
   error.message?.includes('Milestone criteria not met');

const parseIsoDate = (value: string) => {
   if (!value) return undefined;

   const [year, month, day] = value.slice(0, 10).split('-').map(Number);
   if (!year || !month || !day) return undefined;

   return new Date(year, month - 1, day);
};

const NO_DAYS: NoDueDay[] = [];

const formatDateInputValue = (date: Date) => {
   const year = date.getFullYear();
   const month = String(date.getMonth() + 1).padStart(2, '0');
   const day = String(date.getDate()).padStart(2, '0');
   return `${year}-${month}-${day}`;
};

const shouldAllowDateYearEditing = (todayDate: Date) => todayDate.getMonth() >= 9;

const formatDateLabel = (date: Date) => {
   const day = String(date.getDate()).padStart(2, '0');
   const month = String(date.getMonth() + 1).padStart(2, '0');
   return `${day}/${month}/${date.getFullYear()}`;
};

const formatDateDigits = (date: Date, allowYearEditing: boolean) => {
   const day = String(date.getDate()).padStart(2, '0');
   const month = String(date.getMonth() + 1).padStart(2, '0');
   return allowYearEditing ? `${day}${month}${date.getFullYear()}` : `${day}${month}`;
};

const addDays = (date: Date, days: number) => {
   const nextDate = new Date(date);
   nextDate.setDate(nextDate.getDate() + days);
   return nextDate;
};

const inferLoanDate = (digits: string, todayDate: Date, maxDate: Date, allowYearEditing: boolean) => {
   if (digits.length !== (allowYearEditing ? 8 : 4)) return undefined;

   const day = Number(digits.slice(0, 2));
   const month = Number(digits.slice(2, 4));
   if (!day || !month) return undefined;

   const year = allowYearEditing ? Number(digits.slice(4, 8)) : todayDate.getFullYear();
   if (!year) return undefined;

   const candidate = new Date(year, month - 1, day);
   if (candidate.getMonth() !== month - 1 || candidate.getDate() !== day) return undefined;

   if (candidate < todayDate || candidate > maxDate) return undefined;
   return candidate;
};

function EmptyCalendarNav() {
   return null;
}

function InfoTooltip({
   id,
   activeTooltip,
   setActiveTooltip,
   label,
   iconSrc,
   iconClassName = 'h-5 w-5',
   iconStrokeWidth = 1.35,
   panelClassName = 'left-1/2 top-full mt-md-1 -translate-x-1/2',
   arrowClassName = 'left-1/2 top-[-5px] -translate-x-1/2 rotate-45'
}: {
   id: TooltipId;
   activeTooltip: TooltipId | null;
   setActiveTooltip: (id: TooltipId | null) => void;
   label: string;
   iconSrc?: string;
   iconClassName?: string;
   iconStrokeWidth?: number;
   panelClassName?: string;
   arrowClassName?: string;
}) {
   const isOpen = activeTooltip === id;

   return (
      <span className="relative inline-flex">
         <button
            aria-expanded={isOpen}
            aria-label={label}
            className="relative inline-flex shrink-0 items-center justify-center text-md-primary-900 before:absolute before:-inset-3 before:content-['']"
            onClick={(event) => {
               event.stopPropagation();
               setActiveTooltip(isOpen ? null : id);
            }}
            onPointerDown={(event) => event.stopPropagation()}
            type="button"
         >
            {iconSrc ? (
               <img alt="" aria-hidden="true" className={iconClassName} src={iconSrc} />
            ) : (
               <HelpCircle aria-hidden="true" className={iconClassName} strokeWidth={iconStrokeWidth} />
            )}
         </button>
         {isOpen ? (
            <span
               className={`absolute z-50 flex w-[220px] max-w-[calc(100vw-64px)] items-center justify-center rounded-[8px] bg-[#360975] p-[10px] text-center text-md-b3 font-normal leading-[18px] text-md-primary-100 shadow-md-card ${panelClassName}`}
               onPointerDown={(event) => event.stopPropagation()}
               role="tooltip"
            >
               {tooltipCopy[id]}
               <span aria-hidden="true" className={`absolute h-3 w-3 bg-[#360975] ${arrowClassName}`} />
            </span>
         ) : null}
      </span>
   );
}

const UsdcIcon = () => (
   <svg aria-hidden="true" className="h-6 w-6 shrink-0" fill="none" viewBox="0 0 24 24">
      <path
         d="M9.75 4.75C6.72 5.63 4.5 8.44 4.5 11.75s2.22 6.12 5.25 7M14.25 4.75c3.03.88 5.25 3.69 5.25 7s-2.22 6.12-5.25 7M12 7.75v8M14.25 9.75c-.35-.62-1.08-1-2.04-1-1.11 0-1.96.53-1.96 1.38 0 .89.81 1.17 2.02 1.47 1.33.33 2.23.73 2.23 1.75 0 .93-.91 1.65-2.18 1.65-1.06 0-1.91-.39-2.32-1.08"
         stroke="currentColor"
         strokeLinecap="round"
         strokeLinejoin="round"
         strokeWidth="1.8"
      />
   </svg>
);

// Words a sentence doesn't end on. The reason check used to fire 0.9s after the 40th character, so
// "I am building a good credit history and I" came back "vague — what is the money for?" while the
// borrower was still typing it (most "vague" verdicts in Oct 2026 were cut off like that).
const DANGLING_WORDS = new Set([
   'a',
   'an',
   'the',
   'and',
   'or',
   'but',
   'so',
   'for',
   'to',
   'of',
   'in',
   'on',
   'at',
   'by',
   'from',
   'with',
   'as',
   'because',
   'that',
   'which',
   'my',
   'our',
   'your',
   'his',
   'her',
   'their',
   'i',
   'im',
   "i'm",
   'is',
   'am',
   'are',
   'was',
   'will',
   'have',
   'has',
   'need',
   'buy',
   'pay',
   'use',
   'some'
]);

const looksUnfinished = (text: string) => {
   const trimmed = text.trim();
   if (/[.!?…)"']$/.test(trimmed)) return false;
   const lastWord =
      trimmed
         .split(/\s+/)
         .pop()
         ?.toLowerCase()
         .replace(/[^a-z']/g, '') ?? '';
   return DANGLING_WORDS.has(lastWord);
};

// The two states every typed letter lands on. Always these same objects: a new one each time drew the whole form twice.
const REASON_CHECK_IDLE = { status: 'idle' as const, hint: '', suggestion: '', category: '' as const };
const REASON_CHECK_PENDING = { status: 'pending' as const, hint: '', suggestion: '', category: '' as const };

/** Which loan-form rule stopped a submit, so PostHog shows what trips borrowers (8 of 16 needed 3+ taps). */
const trackLoanFormRule = (event: string, properties: Record<string, unknown>) => {
   if (!import.meta.env.PROD) return;
   posthog.capture(event, properties);
};

/**
 * Under the prefilled repayment box: what they get and what they pay back, in pesos in the Philippines
 * (Abby, 2026-11-26: borrowers think in pesos, not percentages). Dollars elsewhere.
 */
function PayBackLine({ amount, total }: { amount: number; total: number }) {
   const phpRate = useUsdcRate('php');
   const inPhilippines = useMemo(() => isLikelyPhilippines(), []);
   const money = (usd: number) => (inPhilippines ? `≈ ₱${Math.round(usd * phpRate.value).toLocaleString()}` : `$${usd.toFixed(2)}`);
   return (
      <p className="text-md-b3 font-normal leading-[18px] text-md-neutral-1200" data-testid="pay-back-line">
         You get <span className="font-semibold text-md-heading">{money(amount)}</span> · you pay back{' '}
         <span className="font-semibold text-md-primary-1200">{money(total)}</span>
      </p>
   );
}

/**
 * The USDC chip on the amount field. 5 people tapped it expecting something; now it flips in place
 * to the amount in pesos (or "1 USDC = $1" outside the Philippines) and flips back after 3s.
 */
function UsdcAmountChip({ amount }: { amount: string }) {
   const { flipped, flip } = useTapFlip(3000);
   const phpRate = useUsdcRate('php');
   const [inPhilippines] = useState(() => isLikelyPhilippines());
   const value = Number(amount);
   const pesos = Math.round((Number.isFinite(value) && value > 0 ? value : 1) * phpRate.value).toLocaleString();
   const back = inPhilippines ? (Number.isFinite(value) && value > 0 ? `≈ ₱${pesos}` : `$1 ≈ ₱${pesos}`) : '1 USDC = $1';

   return (
      <button
         type="button"
         onClick={flip}
         aria-label={flipped ? back : 'USDC'}
         className="flex min-w-[112px] items-center justify-center self-stretch border-r border-md-neutral-600 bg-[#2775ca] px-md-3 py-md-2 text-md-b1 font-normal text-md-neutral-100 [perspective:400px] active:brightness-95"
      >
         <FlipFace
            flipped={flipped}
            front={
               <span className="flex items-center gap-md-1">
                  <UsdcIcon />
                  USDC
               </span>
            }
            back={<span className="whitespace-nowrap font-semibold">{back}</span>}
         />
      </button>
   );
}

function FieldError({ message, more }: { message: string; more?: string }) {
   return (
      <div role="alert" className="flex items-start gap-1.5 text-md-b3 font-medium leading-[18px] text-md-red-500">
         <TriangleAlert className="mt-[1px] size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
         <span>
            <span>{message}</span>
            {/* What to do about it, as its own sentence. */}
            {more ? <span className="block">{more}</span> : null}
         </span>
      </div>
   );
}

// ── Indonesia track: $5/$10, 7 or 14 days, a fixed rupiah repayment ≤ 1.5× ────────────────────
// Replaces the free amount, repayment and date fields for market-ID borrowers (idLoanRules set).
// Mirrors app_private.enforce_new_loan_terms (see src/lib/loanMarket.ts). Bahasa first.
// The rupiah peg (20261107160000): they promise a fixed rupiah total (repayIdr); the USD it's worth
// today (totalRepaymentAmount) is what the server checks and floats with the rate until repaid.
const ID_FORM_TEXT = {
   amountLabel: { id: 'Jumlah pinjaman', en: 'Borrow amount' },
   amountHint: { id: 'Dikirim ke Walt kamu (dompet di Telegram).', en: 'Sent to your Walt (the wallet in Telegram).' },
   firstLoan: {
      id: '⭐ Pinjaman pertama maksimal ${n}. Bayar tepat waktu → berikutnya bisa lebih besar.',
      en: '⭐ Your first loan is up to ${n}. Pay on time → the next one can be bigger.'
   },
   overLimit: { id: 'Di atas limit', en: 'Above limit' },
   limit: { id: 'Limit kamu', en: 'Your limit' },
   repayLabel: { id: 'Total yang kamu kembalikan', en: 'Total you’ll repay' },
   pickAmountFirst: { id: 'Pilih jumlah dulu.', en: 'Pick an amount first.' },
   orType: { id: 'Atau ketik', en: 'Or type' },
   toLender: { id: 'untuk moo-lender kamu', en: 'goes to your moo-lender' },
   termLabel: { id: 'Kapan kamu bayar?', en: 'When will you repay?' },
   days: { id: 'hari', en: 'days' },
   youPay: { id: 'Kamu bayar', en: 'You repay' },
   today: { id: 'hari ini', en: 'today' },
   pegNote: {
      id: 'Jumlah rupiah ini tetap. Nilai USDT-nya ikut kurs hari kamu bayar.',
      en: 'This rupiah amount is fixed. Its USDT value follows the rate on the day you pay.'
   },
   loadingRate: { id: 'Memuat kurs rupiah…', en: 'Loading the rupiah rate…' }
} as const;

const fmtUsd = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

const noopSetString = (value: string) => {
   void value;
};

const idChipClass = (active: boolean, disabled = false) =>
   `inline-flex flex-col items-center justify-center rounded-md-lg border-2 transition active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-1 ${
      disabled
         ? 'cursor-not-allowed border-md-neutral-600 bg-md-neutral-100 text-md-neutral-700 opacity-50'
         : active
           ? 'border-md-primary-900 bg-md-primary-100 text-md-primary-1200 shadow-[0_5px_12px_rgba(105,48,232,0.12)]'
           : 'border-md-neutral-600 bg-md-neutral-100 text-md-heading'
   }`;

function IdLoanTermsFields({
   rules,
   lang,
   limitAmount,
   loanAmount,
   setLoanAmount,
   setTotalRepaymentAmount,
   repayIdr,
   setRepayIdr,
   usdIdrRate,
   isRateLoading,
   selectedDate,
   todayDate,
   onPickDate,
   termErrors,
   clearError
}: {
   rules: IdLoanRules;
   lang: 'id' | 'en';
   limitAmount: number;
   loanAmount: string;
   setLoanAmount: (value: string) => void;
   setTotalRepaymentAmount: (value: string) => void;
   repayIdr: string;
   setRepayIdr: (value: string) => void;
   usdIdrRate: number | null;
   isRateLoading: boolean;
   selectedDate: string;
   todayDate: Date;
   onPickDate: (date: Date) => void;
   termErrors: { amount?: string; repayment?: string; date?: string };
   clearError: (key: 'amount' | 'repayment' | 'date') => void;
}) {
   const t = (key: keyof typeof ID_FORM_TEXT) => ID_FORM_TEXT[key][lang];
   const amount = Number(loanAmount);
   const hasAmount = Boolean(loanAmount) && rules.amounts.includes(amount);
   const rate = usdIdrRate;
   const bounds = hasAmount ? idRepayIdrBounds(amount, rate) : null;
   const choices = useMemo(() => (hasAmount ? idRepayIdrChoices(amount, rate) : []), [amount, hasAmount, rate]);
   const idr = Number(repayIdr);
   const hasIdr = Boolean(repayIdr) && Number.isFinite(idr) && idr > 0;
   const isChoice = hasIdr && choices.includes(idr);
   const [customRepay, setCustomRepay] = useState(() => (hasIdr && !isChoice ? repayIdr : ''));

   // The USD the server will check is the rupiah at today's rate: keep it in step (also when the
   // rate refreshes while the form is open).
   useEffect(() => {
      if (!rate) return;
      const n = Number(repayIdr);
      setTotalRepaymentAmount(repayIdr && Number.isFinite(n) && n > 0 ? String(idUsdForIdr(n, rate)) : '');
   }, [rate, repayIdr, setTotalRepaymentAmount]);

   // An amount with no rupiah yet (e.g. a restored draft, or the rate arrived late): start them on
   // the middle suggestion, like picking the amount does.
   useEffect(() => {
      if (!hasAmount || repayIdr || customRepay || !choices.length) return;
      setRepayIdr(String(choices[Math.floor(choices.length / 2)]));
   }, [choices, customRepay, hasAmount, repayIdr, setRepayIdr]);

   const pickAmount = (next: number) => {
      setLoanAmount(String(next));
      clearError('amount');
      // Keep their rupiah when it still fits; otherwise start them on the middle suggestion.
      const nextBounds = idRepayIdrBounds(next, rate);
      const current = Number(repayIdr);
      if (!nextBounds || !repayIdr || !Number.isFinite(current) || current < nextBounds.min || current > nextBounds.max) {
         const nextChoices = idRepayIdrChoices(next, rate);
         setRepayIdr(nextChoices.length ? String(nextChoices[Math.floor(nextChoices.length / 2)]) : '');
         setCustomRepay('');
         clearError('repayment');
      }
   };

   const pickRepay = (value: number) => {
      setRepayIdr(String(value));
      setCustomRepay('');
      clearError('repayment');
   };

   const usdToday = hasIdr && rate ? idUsdForIdr(idr, rate) : null;
   const extra = hasAmount && usdToday !== null ? Math.round((usdToday - amount) * 100) / 100 : 0;

   return (
      <>
         <div className="flex flex-col gap-md-1" data-tour-target="loan-borrow-amount">
            <div className="flex items-center justify-between gap-md-2">
               <span className="text-md-b2 font-[590] text-md-heading">{t('amountLabel')}</span>
               <span className="rounded-md-md bg-md-primary-100 px-md-1 py-md-0 text-md-b3 text-[#3e0a88] dark:bg-[#2a1740] dark:text-[#f8f4ff]">
                  {t('limit')}: ${limitAmount || '0'}
               </span>
            </div>
            <div className="grid grid-cols-2 gap-md-2" id="borrow-amount" role="radiogroup" aria-label={t('amountLabel')}>
               {rules.amounts.map((option) => {
                  const disabled = option > limitAmount;
                  const active = hasAmount && amount === option;
                  const approx = approxIdr(option, rate);
                  return (
                     <button
                        key={option}
                        aria-checked={active}
                        className={`${idChipClass(active, disabled)} min-h-[76px] gap-0.5 px-md-2 py-md-2`}
                        disabled={disabled}
                        onClick={() => pickAmount(option)}
                        role="radio"
                        type="button"
                     >
                        <span className="text-[28px] font-semibold leading-none tracking-[-0.03em]">${option}</span>
                        <span className="text-md-b3 font-medium opacity-80">
                           {disabled ? t('overLimit') : approx ? `USDC · ${approx}` : 'USDC'}
                        </span>
                     </button>
                  );
               })}
            </div>
            {termErrors.amount ? <FieldError message={termErrors.amount} /> : null}
            <p className="text-md-b3 font-normal text-md-neutral-1200">{t('amountHint')}</p>
            {rules.firstLoanMax ? (
               <p className="text-md-b3 font-medium text-md-heading">{t('firstLoan').replace('{n}', String(rules.firstLoanMax))}</p>
            ) : null}
         </div>

         <div className="flex flex-col gap-md-1" data-tour-target="loan-repayment-amount">
            <label className="text-md-b2 font-[590] text-md-heading" htmlFor="repayment-amount">
               {t('repayLabel')}
            </label>
            {!rate ? (
               <p className="rounded-md-md bg-md-neutral-200 px-md-2 py-md-1 text-md-b3 text-md-neutral-1200" id="repayment-amount">
                  {isRateLoading ? t('loadingRate') : ID_NO_RATE_TEXT[lang]}
               </p>
            ) : bounds ? (
               <>
                  <div className="grid grid-cols-3 gap-md-1" role="radiogroup" aria-label={t('repayLabel')}>
                     {choices.map((choice) => {
                        const active = idr === choice && !customRepay;
                        return (
                           <button
                              key={choice}
                              aria-checked={active}
                              className={`${idChipClass(active)} min-h-[52px] px-md-1 py-md-1`}
                              onClick={() => pickRepay(choice)}
                              role="radio"
                              type="button"
                           >
                              <span className="text-md-b2 font-semibold">{formatIdr(choice)}</span>
                              <span className="text-[11px] font-medium leading-tight opacity-75">
                                 ≈ {fmtUsd(idUsdForIdr(choice, rate))}
                              </span>
                           </button>
                        );
                     })}
                  </div>
                  <input
                     className={`${inputShellClass} px-md-3 py-md-2 text-md-b1 font-normal text-md-heading placeholder:text-md-neutral-1200 focus:outline-none ${
                        termErrors.repayment ? '!border-md-red-500' : customRepay ? '!border-md-primary-900' : ''
                     }`}
                     id="repayment-amount"
                     inputMode="numeric"
                     onBlur={() => {
                        if (!customRepay) return;
                        // Clip to what the server takes: Rp 500 steps, at least $1 more, at most 1.5×.
                        const clipped = clipRepayIdr(Number(customRepay), amount, rate);
                        if (clipped === null) return;
                        setCustomRepay(String(clipped));
                        setRepayIdr(String(clipped));
                     }}
                     onChange={(e: ChangeEvent<HTMLInputElement>) => {
                        // Rupiah are whole: drop "Rp", dots, commas and spaces.
                        const next = e.target.value.replace(/^\s*rp\s*/i, '').replace(/[.,\s]/g, '');
                        if (!/^\d{0,9}$/.test(next)) return;
                        setCustomRepay(next);
                        setRepayIdr(next);
                        clearError('repayment');
                     }}
                     placeholder={`${t('orType')}: ${formatIdr(bounds.min)}–${formatIdr(bounds.max)}`}
                     type="text"
                     value={customRepay ? formatIdr(Number(customRepay)).replace(/^Rp\s/, '') : ''}
                  />
               </>
            ) : (
               <p className="rounded-md-md bg-md-neutral-200 px-md-2 py-md-1 text-md-b3 text-md-neutral-1200" id="repayment-amount">
                  {t('pickAmountFirst')}
               </p>
            )}
            {termErrors.repayment ? <FieldError message={termErrors.repayment} /> : null}
            {!termErrors.repayment && rate && hasIdr && usdToday !== null ? (
               <div className="flex flex-col gap-0.5 rounded-md-md bg-md-primary-100 px-md-2 py-md-1 dark:bg-[#2a1740]">
                  <p className="text-md-b2 font-semibold text-md-heading">
                     {t('youPay')} {formatIdr(idr)}{' '}
                     <span className="font-normal text-md-neutral-1200">
                        (≈ {usdToday.toFixed(2)} USDT {t('today')})
                     </span>
                  </p>
                  <p className="text-md-b3 font-normal leading-[18px] text-md-neutral-1200">{t('pegNote')}</p>
                  {extra > 0 ? (
                     <p className="text-md-b3 font-normal leading-[18px] text-md-neutral-1200">
                        <span className="font-semibold text-md-primary-1200">≈ {fmtUsd(extra)}</span> {t('toLender')}.
                     </p>
                  ) : null}
               </div>
            ) : null}
         </div>

         <div className="flex flex-col gap-md-1" data-tour-target="loan-repayment-date">
            <span className="text-md-b2 font-[590] text-md-heading">{t('termLabel')}</span>
            <div className="grid grid-cols-2 gap-md-2" id="repaymentDate" role="radiogroup" aria-label={t('termLabel')}>
               {idTermOptions(rules).map((termDays) => {
                  const date = addDays(todayDate, termDays);
                  const active = selectedDate === formatDateInputValue(date);
                  return (
                     <button
                        key={termDays}
                        aria-checked={active}
                        className={`${idChipClass(active)} min-h-[64px] gap-0.5 px-md-2 py-md-1`}
                        onClick={() => {
                           onPickDate(date);
                           clearError('date');
                        }}
                        role="radio"
                        type="button"
                     >
                        <span className="text-md-h5 font-semibold leading-none">
                           {termDays} {t('days')}
                        </span>
                        <span className="text-md-b3 font-medium opacity-75">{formatDateLabel(date)}</span>
                     </button>
                  );
               })}
            </div>
            {termErrors.date ? <FieldError message={termErrors.date} /> : null}
         </div>
      </>
   );
}

// The ordered set of screens a single loan-request flow (PART 2 · Apply) can pass through. Which of
// these actually appear depends on the borrower: bio pages only for first-time borrowers, the
// contact step only when they have no verified line yet, and — in the 'open' flow only — the
// video call when there's no referral code. (In the call/approval flows, PART 1 · Connect happens
// before any of this; see ConnectStep.)
type RequestStepKey = 'terms' | 'bio1' | 'bio2' | 'job' | 'contacts' | 'social' | 'videocall' | 'income' | 'second_contact';

// Human labels for each possible step key, used by the progress rail below.
const STEP_KEY_LABEL: Record<RequestStepKey, string> = {
   terms: 'Your terms',
   bio1: 'About you',
   bio2: 'Repayment context',
   job: 'Your job',
   contacts: 'Contact',
   social: 'Instagram / TikTok',
   videocall: 'Meet the team',
   income: 'Proof of income',
   second_contact: 'WhatsApp or Viber'
};

// Progress rail shown at the bottom of the multi-step request flow. Path-aware: the number of
// dots reflects THIS borrower's actual journey — bio pages appear only for first-time borrowers
// (no saved income context), the contact step only until they've verified a line, and the video
// call only in the open flow without a referral code. Completed
// steps turn green, the current one gets a purple ring, upcoming ones stay grey, and a "Step X of Y"
// line spells it out so the borrower can see exactly how much is left.
function StepDots({ steps, current }: { steps: RequestStepKey[]; current: number }) {
   const total = steps.length;
   const label = STEP_KEY_LABEL[steps[current - 1]] ?? '';
   const nodes: React.ReactNode[] = [];
   steps.forEach((_key, index) => {
      const step = index + 1;
      const isDone = step < current;
      const isNow = step === current;
      nodes.push(
         <span
            key={`dot-${step}`}
            className={`grid size-[22px] shrink-0 place-items-center rounded-full text-md-b4 font-[700] transition ${
               isDone
                  ? 'bg-md-green-700 text-md-neutral-100'
                  : isNow
                    ? 'bg-md-primary-1200 text-md-neutral-100 ring-4 ring-md-primary-100'
                    : 'text-md-neutral-1200'
            }`}
         >
            {isDone ? <Check className="size-3.5" strokeWidth={3} /> : step}
         </span>
      );
      if (index < total - 1) {
         nodes.push(
            <span
               key={`bar-${step}`}
               className={`mx-1.5 h-[3px] flex-1 rounded-full ${step < current ? 'bg-md-green-700' : 'bg-md-neutral-400'}`}
            />
         );
      }
   });
   return (
      <div role="group" aria-label={`Loan request progress: step ${current} of ${total}, ${label}`}>
         <div className="flex w-full items-center" aria-hidden="true">
            {nodes}
         </div>
         <p className="mt-1.5 text-center text-[12px] font-[590] leading-[16px] text-md-neutral-1200" aria-hidden="true">
            Step {current} of {total} · {label}
         </p>
      </div>
   );
}

// Green check that pops in beside a bio question once it's answered — instant "that one's done".
export default function LoanRequestModal({
   clickOutsideRef,
   isOpen,
   onClose,
   showVerify,
   isPending = false,
   user,
   loanAmount,
   setLoanAmount,
   totalRepaymentAmount,
   setTotalRepaymentAmount,
   reason,
   setReason,
   reasonWarning,
   days,
   today,
   handleDays,
   handleSubmit,
   onReferralApplied,
   onReferralRedeemed,
   isSubmitting,
   availableCreditLimit,
   oldLoanExtra = 0,
   extraAgreed = false,
   creditInUse = false,
   topNotice = null,
   whichLoan = null,
   canUseReferralBoost = true,
   requireBorrowerContextStep = true,
   startOnBorrowerContextStep = false,
   offersInviteCode = true,
   loanFlow = 'open',
   resume = null,
   onFlowStateChange,
   onVerifyToSend,
   onLeaveForDocuments,
   autoSubmit = false,
   changedElsewhere = false,
   keepsChecking = false,
   onAutoSubmitStarted,
   onBackdropPress,
   whyNowCard = false,
   whyNowQuestion = null,
   sickQuestions = false,
   previewSecondContact = false,
   idLoanRules = null,
   repayIdr = '',
   setRepayIdr = noopSetString,
   usdIdrRate = null,
   isUsdIdrRateLoading = false,
   payInParts = false,
   setPayInParts,
   salaryDay = '',
   setSalaryDay,
   onPaydaysChange
}: LoanRequestModalProps) {
   const isIdLoan = idLoanRules !== null;
   const dispatch = useDispatch<AppDispatch>();
   const navigate = useNavigate();
   // After the ID check, come back to this form (the draft keeps what they typed — loanRequestDraft).
   const { open: openVerify, modal: verifyModal } = useVerifyYourself('loan-request');
   // They reached the ID check in this open of the form: nothing else was left. Its button says so then, and
   // papers our team still has to look at are not shown a second time.
   const [idCheckReached, setIdCheckReached] = useState(false);
   // The ID check, last: save what they typed first — it leaves this page.
   const verifyToSend = (done: LoanRequestStepsDone) => {
      onVerifyToSend?.(done);
      setIdCheckReached(true);
      openVerify();
   };
   // "Continue verification" / "Try again" / "View status": keep what they typed (including edits
   // since the first tap) for when they come back verified.
   const goToVerifyStatus = () => {
      onVerifyToSend?.();
      navigate('/verify');
   };
   // Where they are on the way to their first loan (wallet → Messenger → bio → call → ✅, then apply
   // with the ID check as the last step of sending) and what their next button does.
   const journey = useVerificationJourney(openVerify, user);
   // Still onboarding: the form is shown locked. Through onboarding but not ID-verified: the form is
   // open, with the same steps as everyone (papers and video questions too), and the ID check comes last.
   // Indonesia track: they did ID + liveness, contacts, bio and the call in /id/onboarding, so only a
   // missing Moodeng wallet locks the form, and the ID check never runs at the end of a request.
   const inPhilippines = useMemo(() => isLikelyPhilippines(), []);
   const formLocked = !isPending && journey.onboarding && (!isIdLoan || journey.stage === 'wallet');
   const verifyAtSubmit = !isIdLoan && !isPending && !journey.onboarding && journey.stage === 'apply';
   // Pre-KYC gate, call booked or done but no ✅ yet: say plainly they're not approved (not "finish setting up").
   const awaitingApproval = formLocked && journey.stage === 'call_booked';
   const lockedWhy = awaitingApproval
      ? "You're not approved yet, so you can't send a request. The team approves you after your call."
      : `Finish setting up first to send a request — you're on step ${journey.step} of 3.`;
   const formRef = useRef<HTMLFormElement | null>(null);
   const reasonTextareaRef = useRef<HTMLTextAreaElement | null>(null);
   const dismissGestureRef = useRef<{ x: number; y: number; mode: DismissGestureMode } | null>(null);
   const dismissOffsetRef = useRef({ x: 0, y: 0 });
   const [dismissOffset, setDismissOffset] = useState({ x: 0, y: 0 });
   const [isCalendarOpen, setIsCalendarOpen] = useState(false);
   const [activeTooltip, setActiveTooltip] = useState<TooltipId | null>(null);
   // Skip the referral card for a borrower already waiting on the team (gated flows) — also on the
   // very first paint, not just after the open-reset effect runs.
   const [showReferralStep, setShowReferralStep] = useState(false);
   const [referralCode, setReferralCode] = useState('');
   const [appliedReferral, setAppliedReferral] = useState<AppliedReferralCode | null>(null);
   // The server said somebody invited them already: the link has nothing left to ask.
   const [inviteSettled, setInviteSettled] = useState(false);
   const [referralCodeError, setReferralCodeError] = useState('');
   // A friend's invite code (not an admin promo code): links them as the inviter, no limit boost.
   const [friendInviteCode, setFriendInviteCode] = useState<string | null>(null);
   const [isApplyingReferralCode, setIsApplyingReferralCode] = useState(false);
   const [showBorrowerContextStep, setShowBorrowerContextStep] = useState(startOnBorrowerContextStep);
   // The bio step is split into two short pages so borrowers never face one long scroll.
   const [bioPage, setBioPage] = useState<1 | 2>(1);
   // The contact step (verified Messenger/WhatsApp) sits after bio, before the real submit — only
   // for borrowers without a verified line yet. contactsStepDone tracks "completed in this flow".
   const [showContactsStep, setShowContactsStep] = useState(false);
   // Existing borrowers (at least one funded loan before) only add their Facebook — one card, no
   // video call; the call is for brand-new borrowers. See requestContactSteps.
   const [isExistingBorrower, setIsExistingBorrower] = useState(false);
   useEffect(() => {
      if (!user.id) return undefined;
      let cancelled = false;
      (async () => {
         const { count } = await getSupabaseBrowserClient()
            .from('loans')
            .select('id', { count: 'exact', head: true })
            .eq('borrower_user_id', user.id)
            .not('funded_at', 'is', null);
         if (!cancelled) setIsExistingBorrower((count ?? 0) > 0);
      })();
      return () => {
         cancelled = true;
      };
   }, [user.id]);
   // No working push, no Messenger link and no WhatsApp → only email reaches them, so the contacts step
   // comes back with reminders required (George, 2026-10-18). Unknown (RPC failed) → today's flow.
   // Only for those who already confirmed a line: anyone else connects Facebook in the step, and that
   // gives Messenger, so they're reachable (2026-10-18: 7 past borrowers, all without Facebook yet).
   const [onlyEmail, setOnlyEmail] = useState(false);
   // Notifications can work in this browser (e.g. they came back in Chrome) but aren't on for this
   // device: require them here too, whatever else reaches them (George, 2026-10-19). Blocked ones aren't
   // asked again (the step makes them optional), and Facebook's browser / iPhone Safari can't show them.
   const [pushOffHere, setPushOffHere] = useState(false);
   // 'yes' once the line above is an answer and not only its start value.
   const [pushKnown, setPushKnown] = useState<'no' | 'yes' | 'failed'>('no');
   useEffect(() => {
      if (!isPushSupported() || !isPushConfigured() || getPushPermission() === 'denied') {
         setPushKnown('yes');
         return undefined;
      }
      let cancelled = false;
      hasActivePushSubscription()
         .then((on) => {
            if (cancelled) return;
            setPushOffHere(!on);
            setPushKnown('yes');
         })
         .catch(() => !cancelled && setPushKnown('failed'));
      return () => {
         cancelled = true;
      };
   }, [user.id]);
   const needsReminders = (onlyEmail || pushOffHere) && Boolean(user.hasVerifiedContact);
   // The same switch ContactsStep reads: false = it asks for no WhatsApp. null = not answered yet; no answer = as if it asks.
   const [whatsappAsked, setWhatsappAsked] = useState<boolean | null>(null);
   useEffect(() => {
      if (!isOpen) return undefined;
      let cancelled = false;
      void Promise.resolve(getSupabaseBrowserClient().rpc('get_whatsapp_reminders_enabled')).then(
         ({ data, error }) => {
            if (!cancelled) setWhatsappAsked(error || data !== false);
         },
         () => !cancelled && setWhatsappAsked(true)
      );
      return () => {
         cancelled = true;
      };
   }, [isOpen]);
   useEffect(() => {
      if (!user.id) return undefined;
      let cancelled = false;
      (async () => {
         try {
            const { data, error } = await getSupabaseBrowserClient().rpc('get_my_reminder_reach');
            const reach = (Array.isArray(data) ? data[0] : data) as ReminderReach | null;
            if (cancelled || error) return;
            setOnlyEmail(onlyEmailReaches(reach));
         } catch {
            // Can't tell: leave the step as it was.
         }
      })();
      return () => {
         cancelled = true;
      };
   }, [user.id]);
   const [contactsStepDone, setContactsStepDone] = useState(false);
   // Job question for profiles without one (see needsJobStep).
   const [showJobStep, setShowJobStep] = useState(false);
   const [jobStepDone, setJobStepDone] = useState(false);
   // Open flow only: the no-referral video call, booked (not attended) before the request posts.
   const [showVideoCallStep, setShowVideoCallStep] = useState(false);
   const [videoCallStepDone, setVideoCallStepDone] = useState(false);
   // Proof of income in steps that follow the credit ladder ($40, $60, $100, $140 today —
   // telegram_bot_settings.income_doc_tiers). The card says what this amount still needs.
   const [incomeGate, setIncomeGate] = useState<Extract<IncomeDocGate, { ok: false }> | null>(null);
   const showIncomeGate = incomeGate !== null;
   // "Before you send: show your income" (IncomeAskStep): an invitation, once per open of the form.
   const [showIncomeAsk, setShowIncomeAsk] = useState(false);
   const incomeAskSkippedRef = useRef(false);
   // The form's order (integration 2026-11-30): Why now? → ONE front step (proof of income missing or stale:
   // the income ask; the 30-day statement step mounts here too) → Which loan? → amount and terms. Done for
   // this open of the form once they added it or (when it may be skipped) said "Not now".
   const [frontStepDone, setFrontStepDone] = useState(false);
   const incomeDocFacts = useIncomeDocFacts(isOpen);
   // Papers before send (papers_rule, 2026-12-15): after the form is filled and before the request goes out, the
   // papers this person still needs (my_papers). Replaces the IncomeAskStep for them; off = the form as before.
   const papersAtOpen = useMyPapersAtOpen(isOpen && !isIdLoan);
   const overTwoMonths = papersAtOpen.twoMonthsOver !== null && Number(loanAmount) > papersAtOpen.twoMonthsOver;
   const [papersStep, setPapersStep] = useState<Extract<MyPapers, { on: true }> | null>(null);
   const [pillSlot, setPillSlot] = useState<HTMLElement | null>(null);
   // Reopened to go back to the papers step, and the server has not said yet what is on it (slow or no signal).
   const [papersBack, setPapersBack] = useState(false);
   // The day they had picked before, when it can't be picked any more: said next to the new one.
   const [oldDay, setOldDay] = useState<string | null>(null);
   // One send past the papers check (set right before the handler runs again); each tap checks afresh.
   const papersPassRef = useRef(false);
   const papersCheckingRef = useRef(false);
   // Surprise video questions (video_questions, 2026-12-16): three short answers on camera about their own papers,
   // the last thing before the request goes out. Off, done, or the check failing = the form as before.
   const videoQuestions = useVideoQuestions(isOpen && !isIdLoan ? user?.id : null);
   const [showVideoAnswers, setShowVideoAnswers] = useState(false);
   const videoAnswersDoneRef = useRef(false);
   // The latest check said the rule is on for them: no IncomeAskStep invitation at the send.
   const papersRuleOnRef = useRef(false);
   // $60 and up: Instagram / TikTok as more ways to reach them (asked once; "I don't use these" is saved too).
   const [showSocialStep, setShowSocialStep] = useState(false);
   const [socialStepDone, setSocialStepDone] = useState(false);
   // Their reason mentions illness: who, how serious, more costs, who else pays (@/lib/sickReason). Asked after the
   // terms; the answers wait on the phone with this exact reason until the request is created (RequestBoard saves them).
   const [showSickStep, setShowSickStep] = useKept('loan:sick-open', false);
   // "Which do you use most?" (WhatsApp or Viber): the last question, once, and never in the way of the request.
   const secondContactAsked = useSecondContactAsk(isOpen && !isIdLoan ? user?.id : null) || previewSecondContact;
   const [showSecondContact, setShowSecondContact] = useState(false);
   const secondContactDoneRef = useRef(false);
   // "Why now?" (switch why_now_card, default off): one card before the terms for a re-request within 48h
   // of repaying. The server decides (why_now_card_state); off / loading / error = not shown, modal unchanged.
   const [whyNowAnswered, setWhyNowAnswered] = useState(false);
   const showWhyNowStep = shouldShowWhyNow({ serverSaysShow: whyNowCard, isIdLoan, answered: whyNowAnswered }) && !showBorrowerContextStep;
   const [socialHandles, setSocialHandles] = useState<SocialHandles | null>(null);
   useEffect(() => {
      if (!isOpen) return;
      let cancelled = false;
      fetchMySocialHandles()
         .then((handles) => {
            if (!cancelled) setSocialHandles(handles);
         })
         .catch(() => undefined);
      return () => {
         cancelled = true;
      };
   }, [isOpen]);
   useEffect(() => {
      if (!showBorrowerContextStep) return;
      formRef.current?.scrollTo({ top: 0 });
   }, [bioPage, showBorrowerContextStep]);
   // Inline, per-field validation for the terms step — shown under each field instead of a
   // toast that could hide behind the card. Checked before the borrower can advance/submit.
   const [termErrors, setTermErrors] = useState<{ amount?: string; repayment?: string; date?: string; reason?: string; salary?: string }>({});
   const [borrowerContext, setBorrowerContext] = useState<BorrowerContextState>(emptyBorrowerContext);
   const [borrowerContextPromptSeen, setBorrowerContextPromptSeen] = useState(false);
   const [borrowerProfileName, setBorrowerProfileName] = useState(user.displayName ?? user.username ?? '');
   const [borrowerProfileError, setBorrowerProfileError] = useState('');
   const [showBorrowerAvatarModal, setShowBorrowerAvatarModal] = useState(false);
   const [isSavingBorrowerProfile, setIsSavingBorrowerProfile] = useState(false);
   const [isSavingBorrowerAvatar, setIsSavingBorrowerAvatar] = useState(false);
   // Momentary — drives the shake when an unverified borrower taps "Make Your Request".
   const [verifyNudge, setVerifyNudge] = useState(false);
   // Not verified: the form is shown greyed out and locked. A tap on it answers with the card that
   // says why and what's next, instead of letting them fill in a request they can't send.
   // 10%-a-month check on the repayment (a suggestion, not a rule): "borrow $15, repay $16 in three
   // months" never gets funded. On send, a too-low offer opens a popup with a one-tap fix; "Keep mine"
   // goes ahead. Remembered per amount/repayment/date, so it asks once.
   const [returnNudge, setReturnNudge] = useState<{ amount: number; months: number; key: string } | null>(null);
   const returnAckRef = useRef('');
   const lowRepaymentCheck = () => {
      // Indonesia loans are capped at 1.5× over 7–14 days; the 10%-a-month nudge doesn't apply.
      if (isIdLoan) return null;
      // Every other loan is a flat 10% whatever the date (7–31 days), pre-filled, and the server takes
      // nothing else (enforce_new_loan_terms). "A little low… use $16.95" on a 39-day loan was wrong, and its button
      // made a request the server refuses (George, 2026-12-13).
      if (fixedTermTotal != null) return null;
      const min = minimumRepayment(Number(loanAmount), days, undefined, { split: splitOn });
      const repay = Number(totalRepaymentAmount);
      if (!min || !Number.isFinite(repay) || repay >= min.amount) return null;
      const key = `${loanAmount}|${totalRepaymentAmount}|${days}`;
      return returnAckRef.current === key ? null : { ...min, key };
   };
   // Live verdict from the DeepSeek effort check on the reason field. 'idle' = nothing worth
   // checking yet, 'checking' = call in flight, 'weak' = it came back with a hint,
   // 'unavailable' = the check couldn't run, so we stay silent rather than praise unchecked text.
   // `suggestion` is a ready-to-post English rewrite built from their text (the translation when
   // it wasn't in English); `category` says why it was flagged, or 'tip' for a pass with advice.
   const dayWords = useRepayDayWords();
   const reasonLocale = (useOptionalLocalization()?.locale ?? 'en') as ReasonCheckLocale;
   // HOOK statement step: required and stale → the step first; the form can't be sent until it is done (or
   // they took the "a person decides" way). Indonesia is never asked (the server says so too).
   const statementGate = useStatementGate('loan_request', isOpen && !isIdLoan);
   // Data privacy consent (switch privacy_consent): an account that never ticked it sees it once, first.
   const privacyConsent = usePrivacyConsent(isOpen);
   const [statementDone, setStatementDone] = useState(false);
   const showStatement = statementGate.gate === 'loan' && !statementDone;
   const idLang: 'id' | 'en' = (reasonLocale as string) === 'id' ? 'id' : 'en';
   // Rupiah peg: without the server's rate an ID request can't be priced, so it can't be sent.
   const idNoRate = isIdLoan && !usdIdrRate;
   const [liveReasonCheck, setLiveReasonCheck] = useState<{
      // 'pending' = waiting for typing to settle before asking; nothing judged yet.
      // 'reviewing' = the second opinion is thinking it over (see isStuck).
      status: 'idle' | 'pending' | 'checking' | 'reviewing' | 'ok' | 'weak' | 'unavailable';
      hint: string;
      suggestion: string;
      category: ReasonCategory | '';
      escalated?: boolean;
   }>(REASON_CHECK_IDLE);
   const liveChecksUsedRef = useRef(0);
   // Second opinion. Once a borrower is stuck — two different reasons flagged, or stopped on submit by
   // the reason twice — the check goes to the slower reasoning reviewer with their earlier attempts. It
   // lets a reason through that really is fine, or explains exactly what's still missing.
   const flaggedAttemptsRef = useRef<ReasonAttempt[]>([]);
   const blockedReasonSubmitsRef = useRef(0);
   /** The last tap the reason stopped: which rule, and how long it was (never the words). */
   const lastReasonStopRef = useRef<{ rule: string; length: number; tries: number } | null>(null);
   const currentReasonRef = useRef('');
   const noteFlagged = useCallback((text: string, hint: string) => {
      const trimmed = text.trim();
      if (!trimmed || flaggedAttemptsRef.current.some((a) => a.text === trimmed)) return;
      flaggedAttemptsRef.current = [...flaggedAttemptsRef.current, { text: trimmed, hint }].slice(-5);
   }, []);
   const isStuck = useCallback(() => flaggedAttemptsRef.current.length >= 2 || blockedReasonSubmitsRef.current >= 2, []);
   const historyExcluding = useCallback((text: string) => flaggedAttemptsRef.current.filter((a) => a.text !== text.trim()), []);

   const isVerified = !showVerify;
   // No income evidence on file yet (ceiling from the sign-up answer, nothing sent): @/lib/incomeAsk. The
   // document read is the form's own (incomeDocFacts): a usable send, read fresh, means nothing to ask.
   const incomeAsk = useIncomeAsk({
      enabled: isOpen && !isIdLoan,
      userId: user.id,
      verified: isVerified,
      joinedAt: user.createdAt,
      locale: reasonLocale,
      // An unapproved send left in review 3+ days (isStaleIncomeReview) no longer counts: asked again.
      docStatus: incomeDocFacts.fresh
         ? incomeDocFacts.doc
            ? incomeDocFacts.doc.approved !== true && isStaleIncomeReview(incomeDocFacts.doc.createdAt)
               ? 'redo'
               : 'waiting'
            : 'none'
         : null
   });
   // The front step, after Why now? and before Which loan?: the 30-day statement when my_statement_state() says
   // it is required and stale (switch statement_required), else the income ask while it has something to ask
   // (switch income_ask; a stale proof makes it required). Switches off: false, the form exactly as before.
   const frontStatement = showStatement && Boolean(statementGate.state);
   const showFrontStep =
      !isIdLoan &&
      !showWhyNowStep &&
      !showBorrowerContextStep &&
      (frontStatement || (!formLocked && !frontStepDone && incomeAsk.loanRequest === true && !papersAtOpen.on));
   const verifyUiState = getVerificationUiState(user);
   const verifyPendingTitle =
      verifyUiState === 'review'
         ? 'Manual review in progress'
         : verifyUiState === 'unfinished'
           ? 'Verification not finished'
           : verifyUiState === 'declined'
             ? "Verification didn't pass"
             : verifyUiState === 'duplicate'
               ? 'This ID is on another account'
               : 'Verification in progress';
   const verifyPendingBody =
      verifyUiState === 'review'
         ? 'A human reviewer is double-checking your documents — this can take up to 1 business day.'
         : verifyUiState === 'unfinished'
           ? 'You left before finishing all the steps. Tap below to continue or start over.'
           : verifyUiState === 'declined'
             ? "We couldn't verify your identity. Tap below to try again or contact us."
             : verifyUiState === 'duplicate'
               ? 'Your ID check matched a Moodeng account that already exists. Message us and we’ll help you sort it out.'
               : "Your documents are being reviewed. We'll notify you once confirmed.";
   const verifyPendingCta = `${VERIFICATION_STATE_CTA[verifyUiState]} →`;
   // The note by the send button, worded by where the ID check actually is — "still being checked"
   // was shown to people whose check was declined or never finished, too.
   const verifyPendingNote =
      verifyUiState === 'declined'
         ? "Your ID check didn't pass — try again to send this request. What you typed is kept."
         : verifyUiState === 'unfinished'
           ? 'Finish your ID check to send this request. What you typed is kept.'
           : verifyUiState === 'duplicate'
             ? 'This ID is already on another Moodeng account — message us to sort it out.'
             : 'Your verification is still being checked — you can send this request once it clears.';
   const limitAmount = Math.max(availableCreditLimit, 0);
   const overLimitText = creditInUse
      ? `You have $${limitAmount} left to borrow right now.`
      : `That's above your current limit of $${limitAmount}.`;
   // "Which loan?" (spec 6b): only on the Philippines form, never while the form is locked. A choice lasts
   // until the form closes. No card (whichLoan null) = choice stays null = everything below is unchanged.
   const [whichLoanChoice, setWhichLoanChoice] = useState<WhichLoanChoice | null>(null);
   useEffect(() => {
      if (!isOpen) setWhichLoanChoice(null);
   }, [isOpen]);
   const whichLoanView = !isIdLoan && !formLocked ? whichLoan : null;
   const whichLoanPending = isWhichLoanPending(whichLoanView, whichLoanChoice);
   // "A smaller loan": the amount must stay below $X (null = no extra cap).
   const smallCap = smallLoanCap(whichLoanView, whichLoanChoice);
   const chooseWhichLoan = (choice: WhichLoanChoice) => {
      if (!whichLoanView) return;
      setWhichLoanChoice(choice);
      setLoanAmount(amountForChoice(whichLoanView, choice));
      setTermErrors((prev) => ({ ...prev, amount: undefined }));
   };
   const selectedDate = days ? days.slice(0, 10) : '';
   // Payday + 2 (George, 2026-12-13; 20261213190000_payday_plus_one): the loan is due 2 days after their payday (1 until 2026-12-31).
   // The server says what it knows (exact day(s), or the pre-screening's 15th/last day); without an exact answer
   // the form asks "Your payday?" once (PaydayPicker) and saves it to users.payday_days. null info = switch off.
   const paydayRead = usePaydayDue(isOpen && !isIdLoan);
   const paydayInfo = paydayRead ?? null;
   // Still reading: the automatic send (back from /documents) waits, so the 2 parts it sends are the ones shown.
   const paydayPending = paydayRead === undefined;
   const [pickedPaydays, setPickedPaydays] = useState<number[] | null>(null);
   useEffect(() => {
      if (!isOpen) setPickedPaydays(null);
   }, [isOpen]);
   const asksPayday = !isIdLoan && paydayInfo !== null && Boolean(setSalaryDay);
   const paydays = asksPayday ? (pickedPaydays ?? paydayInfo?.paydays ?? []) : [];
   const paydayNoFixed = asksPayday && (pickedPaydays ? pickedPaydays.length === 0 : paydayInfo?.exact === true && !paydayInfo.paydays.length);
   const paydayKnown = asksPayday && paydays.length > 0 && (pickedPaydays !== null || paydayInfo?.exact === true);
   // Big holidays and their birthday: never a repayment day (George, 2026-12-31). The server says which.
   const noDays = paydayInfo?.noDays ?? NO_DAYS;
   const paydayDue = paydayDueDay(paydays, today, noDays);
   // They may pick another day; a day that is not a payday + 2 gets one suggestion (George, 2026-12-13).
   const paydayDueDays = paydayKnown ? paydayDueOptions(paydays, today, noDays) : [];
   const paydaySuggestion = paydayKnown && selectedDate ? paydayDueSuggestion(paydays, today, selectedDate, noDays) : null;
   const paydaysKey = paydayDue ? paydays.join(',') : '';
   useEffect(() => {
      onPaydaysChange?.(paydaysKey ? paydaysKey.split(',').map(Number) : [], noDays);
   }, [paydaysKey, noDays, onPaydaysChange]);
   // "Pay in 2 parts" (loans over $60, at least 4 weeks): one loan, half back on a payday + 2 near halfway, half on the date.
   // With a payday on file, only when that first part can go on a payday + 2 too (splitFitsPaydays).
   const splitAvailable =
      !isIdLoan &&
      Boolean(setPayInParts) &&
      canSplitRepayment(Number(loanAmount), today, selectedDate) &&
      splitFitsPaydays(paydays, today, selectedDate, noDays);
   const splitOn = splitAvailable && payInParts;
   const selectedCalendarDate = parseIsoDate(selectedDate);
   // A draft can hold anything: only a real day is shown.
   const shownDay = selectedCalendarDate ? selectedDate : '';
   const todayDate = parseIsoDate(today) ?? new Date();
   const maxLoanDate = addDays(todayDate, idLoanRules ? idLoanRules.maxTermDays : 120);
   const allowYearEditing = shouldAllowDateYearEditing(todayDate);
   const selectedDateDigits = selectedCalendarDate ? formatDateDigits(selectedCalendarDate, allowYearEditing) : '';
   const [typedDateDigits, setTypedDateDigits] = useState(selectedDateDigits);
   const [calendarMonth, setCalendarMonth] = useState(selectedCalendarDate ?? todayDate);
   const isRepaymentDateFilled = Boolean(inferLoanDate(typedDateDigits, todayDate, maxLoanDate, allowYearEditing));
   const hasReferralCode = referralCode.trim().length > 0;
   const hasAppliedReferralCode = appliedReferral !== null || friendInviteCode !== null;
   const hasReferralCodeError = referralCodeError.length > 0;
   const isReferralTestMode = import.meta.env.DEV && new URLSearchParams(window.location.search).has('referralTest');
   // Unapproved borrowers (call/approval flows) go from the referral card to "Let's connect", not to
   // the application.
   const referralContinueText =
      loanFlow !== 'open' && (user.loanAccessStatus === 'none' || user.loanAccessStatus === 'rejected')
         ? 'Continue'
         : 'Continue to application';
   const referralPrimaryActionText =
      hasAppliedReferralCode || !hasReferralCode ? referralContinueText : hasReferralCodeError ? 'Try again' : 'Apply code';
   // Before the ID check too (verifyAtSubmit): the referral card is where a code gets entered.
   const canOfferReferral = (isVerified || verifyAtSubmit) && canUseReferralBoost && !isIdLoan;
   const shouldShowReferralStep = showReferralStep && canOfferReferral;
   const showInviteLink =
      offersInviteCode &&
      canOfferReferral &&
      !hasAppliedReferralCode &&
      !inviteSettled &&
      !showReferralStep &&
      !(loanFlow !== 'open' && user.loanAccessStatus === 'pending');
   const canContinueBorrowerContext = Boolean(
      borrowerContext.incomeSetup &&
      readPaydayWindow(borrowerContext.paydayWindow).exact &&
      borrowerContext.monthlyIncome &&
      borrowerContext.monthlyExpenses &&
      borrowerContext.cashGaps.length > 0
   );
   const currentBorrowerDisplayName = user.displayName ?? user.username ?? '';
   const isPreviewUser = user.email.endsWith('@moodeng.local') || user.id.includes('preview');

   // Bio pages (terms → bio-1 → bio-2) only appear for first-time borrowers; returning borrowers
   // with saved income context submit straight from the terms step.
   const isMultiStepRequestFlow = !isIdLoan && requireBorrowerContextStep && !user.incomeType && (isVerified || verifyAtSubmit);

   // Connect → Approve → Apply gate (docs/HANDOFF_BORROWER_VERIFICATION.md §13) — in the call and
   // approval flows. A verified borrower who hasn't been approved yet goes through PART 1
   // (ConnectStep) instead of the application; while an admin decides (or their call is still
   // ahead) they see a "reviewing" card. Everyone new attends a call before a request can exist:
   //   * referred → a setup call with Emma (local exchange: how to deposit, cash out and repay —
   //     lesson from borrowers who couldn't pay back on time), whichever flow is on;
   //   * no referral → the round-robin call ('call' flow) or admin approval ('approval' flow).
   // undefined status = the column isn't deployed yet → treated as approved, so this can never lock
   // anyone out ahead of the migration.
   const hasReferral = Boolean(user.hasReferral || appliedReferral);
   const isGateOn = loanFlow !== 'open';
   const connectMode: 'call' | 'approval' = hasReferral || loanFlow === 'call' ? 'call' : 'approval';
   const loanAccessStatus = user.loanAccessStatus ?? 'approved';
   const isLoanAccessPending = isGateOn && isVerified && loanAccessStatus === 'pending';
   // Rejected is final: a goodbye card, never the connect steps (no call to book, nothing to send).
   const isLoanAccessRejected = isGateOn && isVerified && loanAccessStatus === 'rejected';
   const needsLoanAccessConnect = isGateOn && isVerified && loanAccessStatus === 'none';
   const isLoanAccessGated = isLoanAccessPending || isLoanAccessRejected || needsLoanAccessConnect;

   // An admin may have decided while this tab was open — re-check when the waiting borrower opens
   // the modal, so an approval shows up without a page reload.
   useEffect(() => {
      if (!isOpen || !(isLoanAccessPending || isLoanAccessRejected)) return;
      void dispatch(fetchUser());
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [isOpen]);
   const contactSteps = requestContactSteps({
      userId: user.id,
      isExistingBorrower,
      hasAppliedReferral: hasReferral,
      hasAttendedCall: Boolean(user.attendedCall)
   });
   // Indonesia track: Telegram + WhatsApp + Messenger were verified in /id/onboarding.
   // Every request needs both lines on the account (George, 2026-11-15): Messenger with its ID (sent the
   // code) AND a confirmed WhatsApp. Whoever is missing either does the step; once both are saved it's skipped.
   // Messenger is there, reminders are in order, and WhatsApp is not asked for at all now (its switch is off): the step would
   // hold one green card and a Continue. Only when all of that is known; else it shows, as before.
   const contactsAskNothing = Boolean(user.hasMessengerLink) && whatsappAsked === false && pushKnown === 'yes' && !needsReminders;
   const contactsUnknown = Boolean(user.hasMessengerLink) && (whatsappAsked === null || pushKnown === 'no');
   const needsContactsStep =
      !isIdLoan && contactSteps.contacts && !contactsAskNothing && (!user.hasMessengerLink || !user.whatsappVerified || needsReminders);
   // Contact lines BEFORE the statement / income front step (George, 2026-12-12): a returning borrower was sent
   // off for proof of income first, waited on the team, and would only then have met the WhatsApp step. Everything
   // that decides whether they can send at all comes first; the income screens are the last stop.
   const [contactsFirst, setContactsFirst] = useState(false);
   const contactsBeforeFront =
      showFrontStep &&
      needsContactsStep &&
      !contactsStepDone &&
      !shouldShowReferralStep &&
      !isLoanAccessPending &&
      !isLoanAccessRejected &&
      !needsLoanAccessConnect;
   useEffect(() => {
      if (!isOpen || !contactsBeforeFront || contactsUnknown || showContactsStep) return;
      setContactsFirst(true);
      setShowContactsStep(true);
   }, [isOpen, contactsBeforeFront, contactsUnknown, showContactsStep]);
   // No job on the profile (and none typed in the bio step just now): ask once, saved to the profile.
   const needsJobStep = !isIdLoan && !user.profession?.trim() && !borrowerContext.profession?.trim();

   // The real, path-aware list of steps for THIS borrower — drives the progress rail so the dot
   // count and "Step X of Y" match exactly what they'll go through.
   // Open flow only (today's rule): no referral → book (not attend) the round-robin call before the
   // request posts. In the call/approval flows the call happened before applying (PART 1).
   const needsVideoCallStep = !isIdLoan && loanFlow === 'open' && contactSteps.videoCall;
   // This amount needs proof of income they haven't sent yet (shown on the terms card too, so the
   // last step isn't a surprise).
   const incomeGateNow = isIdLoan || !Number(loanAmount) ? null : incomeDocGate(Number(loanAmount), incomeDocFacts);
   const needsIncomeStep = Boolean(incomeGateNow && !incomeGateNow.ok);
   // Their newest paper waits to be read: the send would stop on "We have your paper". Kept in a ref for the papers check,
   // whose answer comes back after this render.
   const paperWaits = !isIdLoan && incomeDocWaits(Number(loanAmount), incomeDocFacts);
   const paperWaitsRef = useRef(false);
   paperWaitsRef.current = paperWaits;
   // Same order as handleLoanFormSubmit asks them. A step stays on the rail once it's done (its "needs"
   // flag flips off when the answer saves), so the count doesn't shrink under them mid-flow.
   const needsSocialStep =
      !isIdLoan && Number(loanAmount) >= SOCIAL_HANDLES_MIN_USD && (needsSocialHandles(socialHandles) || socialStepDone);
   const contactsOnRail = needsContactsStep || contactsStepDone;
   const requestSteps: RequestStepKey[] = [
      // Asked ahead of the statement / income screen (contactsBeforeFront): first dot, so the count never steps back.
      ...(contactsOnRail && contactsFirst ? (['contacts'] as const) : []),
      'terms',
      ...(contactsOnRail && !contactsFirst ? (['contacts'] as const) : []),
      ...(needsSocialStep ? (['social'] as const) : []),
      ...(isMultiStepRequestFlow ? (['bio1', 'bio2'] as const) : []),
      ...(needsJobStep || jobStepDone ? (['job'] as const) : []),
      ...(needsVideoCallStep ? (['videocall'] as const) : []),
      // Last, because it's the one step that leaves the form (see handleLoanFormSubmit).
      ...(needsIncomeStep ? (['income'] as const) : []),
      // Not behind the proof of income: from there the request goes out by itself.
      ...(secondContactAsked && !needsIncomeStep ? (['second_contact'] as const) : [])
   ];
   const currentStepKey: RequestStepKey = showSecondContact
      ? 'second_contact'
      : showIncomeGate
        ? 'income'
        : showSocialStep
          ? 'social'
          : showJobStep
            ? 'job'
            : showContactsStep
              ? 'contacts'
              : showVideoCallStep
                ? 'videocall'
                : showBorrowerContextStep
                  ? bioPage === 1
                     ? 'bio1'
                     : 'bio2'
                  : 'terms';
   const currentStep = Math.max(1, requestSteps.indexOf(currentStepKey) + 1);
   // Show the rail whenever the borrower is inside the request flow (verified, approved, past the
   // optional referral step) and the journey is more than a single screen.
   const showStepProgress = isVerified && !isLoanAccessGated && !shouldShowReferralStep && requestSteps.length > 1;

   useEffect(() => {
      setTypedDateDigits(selectedDateDigits);
   }, [selectedDateDigits]);

   useEffect(() => {
      setCalendarMonth(selectedCalendarDate ?? todayDate);
   }, [selectedDate, today]);

   // Reset the form only when the modal opens. It used to re-run whenever these props changed
   // too, so saving the bio's display name (user.displayName) or a profile refetch mid-flow wiped
   // the bio answers while the contacts step stayed on screen — its Continue then bounced the
   // borrower back to an empty bio page 1.
   const wasOpenRef = useRef(false);
   // Each resume snapshot is applied at most once: after that, a normal reopen in the same session
   // resets cleanly like it always did. (The "Your request" card can hand over a new one.)
   const resumeConsumedRef = useRef<typeof resume>(null);
   // Read at open: reopened only to send (back from /documents), the "Why now?" answer already given stays.
   const autoSubmitAtOpenRef = useRef(autoSubmit);
   autoSubmitAtOpenRef.current = autoSubmit;
   useEffect(() => {
      if (!isOpen) {
         // Closed or sent: nothing of it waits for the next request.
         if (wasOpenRef.current) dropKept('loan:');
         wasOpenRef.current = false;
         return;
      }
      if (wasOpenRef.current) return;
      wasOpenRef.current = true;
      // A popup left up when the form last closed must not greet them on the next open.
      setReturnNudge(null);
      // Open again after a reload of this tab: the questions they were on stay open.
      if (readKept<boolean>('loan:sick-open') !== true) setShowSickStep(false);
      setIdCheckReached(false);

      // Resuming after a reload (typically back from the Messenger hop, which reloaded our app in
      // the same tab): drop the borrower exactly where they were instead of resetting to step 1.
      // Verification itself isn't trusted from the snapshot — ContactsStep re-reads it from the DB.
      if (resume && resumeConsumedRef.current !== resume) {
         resumeConsumedRef.current = resume;
         // Opened again from their card, after a close: no step left over from last time may cover the one they need.
         setIncomeGate(null);
         setShowIncomeAsk(false);
         setPapersStep(null);
         papersPassRef.current = false;
         papersRuleOnRef.current = false;
         setShowVideoAnswers(false);
         videoAnswersDoneRef.current = false;
         setShowSecondContact(false);
         setShowJobStep(false);
         setShowReferralStep(resume.flow.showReferralStep);
         setShowBorrowerContextStep(resume.flow.showBorrowerContextStep);
         setBioPage(resume.flow.bioPage);
         setShowContactsStep(resume.flow.showContactsStep);
         setShowVideoCallStep(resume.flow.showVideoCallStep);
         setContactsStepDone(resume.flow.contactsStepDone);
         setVideoCallStepDone(resume.flow.videoCallStepDone);
         setBorrowerContextPromptSeen(resume.flow.borrowerContextPromptSeen);
         setBorrowerContext(resume.borrowerContext);
         setBorrowerProfileName(resume.profileName || user.displayName || user.username || '');
         setTermErrors({});
         setBorrowerProfileError('');
         setShowBorrowerAvatarModal(false);
         setReferralCode('');
         setAppliedReferral(resume.referral);
         onReferralApplied?.(resume.referral);
         setReferralCodeError('');
         setIsApplyingReferralCode(false);
         // Back on the papers step (reload from the photo picker, or later that day): show it again with
         // what the server has now. Nothing is sent by itself; they tap "Send request".
         // Something to look at first: they are still on their way to the papers.
         setPapersBack((resume.flow.showPapersStep === true || Boolean(resume.check)) && !isIdLoan);
         // Their own day stays, while it is one they can pick.
         datePickedRef.current = true;
         if (resume.check) {
            if (resume.check.amount) setTermErrors({ amount: overLimitText });
            const first = resume.check.amount ? 'borrow-amount' : 'repaymentDate';
            window.requestAnimationFrame(() => document.getElementById(first)?.scrollIntoView?.({ block: 'center' }));
         }
         if (resume.flow.showPapersStep && !isIdLoan) {
            // On a slow line the terms are on the screen first: "Checking…" on their button, or they send from there meanwhile.
            look(true);
            void fetchMyPapers(papersReason(reason, keptSickAnswers(user.id, reason)), Number(loanAmount)).then((res) => {
               look(false);
               // No answer: still the place to come back to, so the draft keeps it.
               if (res) setPapersBack(false);
               if (res && res.on && papersStepNeeded(res)) {
                  papersRuleOnRef.current = true;
                  setPapersStep(res);
               }
            });
            videoAnswersDoneRef.current = false;
         }
         return;
      }

      // Reloaded in the middle: the invite code and "Why now?" they gave are still theirs.
      const inviteBefore = readKept<{ referral: typeof appliedReferral }>('loan:invite');
      const whyBefore = readKept<WhyNowAnswer>('loan:answered-why');
      // The code card opens from its link only.
      setShowReferralStep(false);
      setInviteSettled(false);
      setShowBorrowerContextStep(startOnBorrowerContextStep);
      setBioPage(1);
      setIncomeGate(null);
      setShowIncomeAsk(false);
      incomeAskSkippedRef.current = false;
      setPapersStep(null);
      setPapersBack(false);
      papersPassRef.current = false;
      papersRuleOnRef.current = false;
      setShowVideoAnswers(false);
      videoAnswersDoneRef.current = false;
      setShowSecondContact(false);
      setFrontStepDone(false);
      setTermErrors({});
      setBorrowerContext(emptyBorrowerContext);
      setBorrowerContextPromptSeen(false);
      setShowJobStep(false);
      setJobStepDone(false);
      // Back from sending proof of income to send the request (autoSubmit): their "Why now?" answer from
      // before is kept, so the card is not asked again and the answer is still saved with the request.
      const keepWhyNow = autoSubmitAtOpenRef.current && peekPendingWhyNow() !== null;
      setWhyNowAnswered(keepWhyNow || whyBefore !== null);
      if (!keepWhyNow) setPendingWhyNow(whyBefore);
      setBorrowerProfileName(user.displayName ?? user.username ?? '');
      setBorrowerProfileError('');
      setShowBorrowerAvatarModal(false);
      setReferralCode('');
      setAppliedReferral(inviteBefore?.referral ?? null);
      setReferralCodeError('');
      setIsApplyingReferralCode(false);
      onReferralApplied?.(inviteBefore?.referral ?? null);
   }, [
      canOfferReferral,
      canUseReferralBoost,
      isOpen,
      isVerified,
      onReferralApplied,
      resume,
      reason,
      isIdLoan,
      startOnBorrowerContextStep,
      user.displayName,
      user.username,
      loanFlow,
      user.loanAccessStatus
   ]);
   // After the effect above, which reads it at open: the code they gave.
   useEffect(() => {
      if (isOpen) writeKept('loan:invite', appliedReferral ? { referral: appliedReferral } : null);
   }, [isOpen, appliedReferral]);

   // Back from the ID check with the terms they'd already sent off: send them now, through the same
   // submit path as a tap (so every check — limit, reason, bio, location — still runs and can stop it
   // on screen). Once per open; waits a frame so the restored terms are on the form first. Also before the
   // ID check (back from /documents, or "Send my request" on their card): the same path ends at the ID check.
   const autoSubmittedRef = useRef(false);
   // It was going to send itself, and something in it is not what they saw: the first screen instead, and their own tap sends.
   const autoStoppedRef = useRef(false);
   // The note about their old day has been on the screen (not under the cover).
   const oldDaySeenRef = useRef(false);
   const oldDayNote = useRef<HTMLParagraphElement>(null);
   // Always the newest submit handler: the one captured by the effect's render can carry stale
   // derived state (the typed date is synced from `days` by an effect, one render later).
   const submitHandlerRef = useRef<((event: FormEvent<HTMLFormElement>) => void) | null>(null);
   // A wait of ours between the tap and the next screen (their papers, their statement): it used to show nothing at all,
   // with the button still live, so people tapped it again and again.
   const [looking, setLooking] = useState(false);
   const lookingRef = useRef(false);
   const look = (on: boolean) => {
      // A ref too: a second tap in the same moment already finds it on.
      lookingRef.current = on;
      setLooking(on);
   };
   // They sent from a later step (papers, video, "Not now") and the form goes on by itself: the terms must not come back
   // on screen with a live button meanwhile. Off again as soon as a step or the form needs them.
   const [goingOn, setGoingOn] = useState(false);
   // Runs the submit handler again by itself. A frame or a tick later: the state it needs is on by then.
   const goOn = (wait: (run: () => void) => void = (run) => window.requestAnimationFrame(run)) =>
      wait(() => {
         look(false);
         submitHandlerRef.current?.({ preventDefault: () => {} } as FormEvent<HTMLFormElement>);
      });
   const soon = (run: () => void) => window.setTimeout(run, 0);
   useEffect(() => {
      if (!isOpen) {
         autoSubmittedRef.current = false;
         autoStoppedRef.current = false;
         oldDaySeenRef.current = false;
         return;
      }
      if (!autoSubmit || !(isVerified || verifyAtSubmit) || autoSubmittedRef.current || autoStoppedRef.current) return;
      if (!loanAmount || !totalRepaymentAmount || !reason) return;
      // Wait until the restored date is on the form, or validation says "Choose when you will repay."
      if (!isRepaymentDateFilled) return;
      // Back from /documents: wait for a fresh read of their proof of income. The cached one is from
      // before they sent it and would bounce them straight back to "Show us your income first".
      if (!incomeDocFacts.fresh) return;
      // And for their payday (the due date and the first of 2 parts come from it).
      if (paydayPending) return;
      // Never with terms they did not see: a day that had to change, an amount over today's limit, or changed on another phone.
      const isOver = !isIdLoan && Number(loanAmount) > limitAmount;
      const isDayFine = isIdLoan || (Boolean(parseIsoDate(selectedDate)) && canPickDay(selectedDate));
      if (changedElsewhere || oldDay || !isDayFine || isOver) {
         autoStoppedRef.current = true;
         onAutoSubmitStarted?.();
         lookAtTermsFirst(isOver);
         return;
      }
      autoSubmittedRef.current = true;
      onAutoSubmitStarted?.();
      // They answered the "a little low" question before the ID check (or weren't asked) — don't
      // ask again. And call the submit handler directly: requestSubmit() isn't on older iOS Safari.
      returnAckRef.current = `${loanAmount}|${totalRepaymentAmount}|${days}`;
      setGoingOn(true);
      look(true);
      goOn();
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [
      autoSubmit,
      incomeDocFacts.fresh,
      isOpen,
      isRepaymentDateFilled,
      isVerified,
      loanAmount,
      onAutoSubmitStarted,
      paydayPending,
      reason,
      totalRepaymentAmount,
      verifyAtSubmit
   ]);

   /** The first screen, on what changed; everything else they answered stays, and their own tap sends it from there. */
   const lookAtTermsFirst = (isOver: boolean) => {
      papersPassRef.current = false;
      setPapersStep(null);
      setShowVideoAnswers(false);
      setShowSecondContact(false);
      setShowBorrowerContextStep(false);
      setShowContactsStep(false);
      setShowVideoCallStep(false);
      setPapersBack(!isIdLoan);
      setGoingOn(false);
      look(false);
      if (isOver) setTermErrors({ amount: overLimitText });
      trackLoanFormRule('loan_form_look_first', { over: isOver, changed: changedElsewhere });
      const first = isOver || changedElsewhere ? 'borrow-amount' : 'repaymentDate';
      window.requestAnimationFrame(() => document.getElementById(first)?.scrollIntoView?.({ block: 'center' }));
   };

   // "OK" on "We have your paper" (their paper waits to be read): the filled request is kept the same way as when they
   // leave for /documents (3 days), so it goes on by itself when they come back after the read. They land on Home, which
   // says it is our turn. Without a parent that keeps it (the preview), OK only closes.
   const leaveWhilePaperWaits = () => {
      trackLoanFormRule('loan_form_paper_wait_ok', { amount: Number(loanAmount) });
      if (!onLeaveForDocuments) {
         onClose();
         return;
      }
      onLeaveForDocuments(true);
      navigate('/dashboard');
   };

   // Before leaving for the ID check, get a real verdict on the reason. The live check may still be
   // running (or have failed) — then the request went to Didit and the automatic send afterwards
   // stopped on "Improve your reason". Capped so a slow check never strands them; fails open.
   const [isCheckingBeforeVerify, setIsCheckingBeforeVerify] = useState(false);
   const verifyToSendAfterChecks = async (done: LoanRequestStepsDone) => {
      if (isCheckingBeforeVerify) return;
      setIsCheckingBeforeVerify(true);
      const verdict = await Promise.race([
         checkLoanReason(reason.trim(), reasonLocale),
         new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 8000))
      ]);
      setIsCheckingBeforeVerify(false);
      if (verdict?.checked && !verdict.ok) {
         setLiveReasonCheck({ status: 'weak', hint: verdict.hint, suggestion: verdict.suggestion, category: verdict.category });
         setTermErrors((prev) => ({ ...prev, reason: verdict.hint || 'Tell moo-lenders what the money will be used for.' }));
         document.getElementById('reason')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
         return;
      }
      verifyToSend(done);
   };

   // Report the live step + bio + referral up so RequestBoard can snapshot a resumable draft. Runs
   // only while open; the parent decides whether the snapshot is far enough along to keep.
   useEffect(() => {
      if (!isOpen || !onFlowStateChange) return;
      onFlowStateChange({
         flow: {
            showReferralStep,
            showBorrowerContextStep,
            bioPage,
            showContactsStep,
            showVideoCallStep,
            contactsStepDone,
            videoCallStepDone,
            borrowerContextPromptSeen,
            // The video questions come after the papers: the same draft rule (kept for the day, nothing sent by itself).
            showPapersStep: papersStep !== null || showVideoAnswers || papersBack
         },
         referral: appliedReferral,
         borrowerContext,
         profileName: borrowerProfileName,
         stopStep: loanRequestStopStep({
            showIncomeGate,
            showReferralStep: shouldShowReferralStep,
            isLoanAccessGated,
            showSocialStep,
            showJobStep,
            showContactsStep,
            showVideoCallStep,
            showBorrowerContextStep,
            bioPage,
            showPapersStep: papersStep !== null || papersBack,
            showVideoAnswers,
            showSecondContact,
            showSickStep
         })
      });
   }, [
      isOpen,
      onFlowStateChange,
      showIncomeGate,
      shouldShowReferralStep,
      isLoanAccessGated,
      showSocialStep,
      showJobStep,
      showReferralStep,
      showBorrowerContextStep,
      bioPage,
      showContactsStep,
      showVideoCallStep,
      contactsStepDone,
      videoCallStepDone,
      borrowerContextPromptSeen,
      papersStep,
      papersBack,
      showVideoAnswers,
      showSecondContact,
      showSickStep,
      appliedReferral,
      borrowerContext,
      borrowerProfileName
   ]);

   useEffect(() => {
      if (!isOpen || shouldShowReferralStep) return;

      window.requestAnimationFrame(() => {
         if (!formRef.current) return;

         formRef.current.scrollTop = 0;
      });
   }, [isOpen, shouldShowReferralStep, showVerify]);

   // Lock the page behind the modal while it's open. Without this, over-scrolling inside the
   // modal chains through to the Request Board underneath (it scrolls instead of the card).
   // Paired with `overscroll-contain` on the modal's own scroll areas below.
   useEffect(() => {
      if (!isOpen) return undefined;

      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
         document.body.style.overflow = previousOverflow;
      };
   }, [isOpen]);

   useEffect(() => {
      if (!isOpen) return undefined;

      const closeTooltip = () => setActiveTooltip(null);
      const closeTooltipOnEscape = (event: globalThis.KeyboardEvent) => {
         if (event.key === 'Escape') closeTooltip();
      };

      document.addEventListener('pointerdown', closeTooltip);
      document.addEventListener('keydown', closeTooltipOnEscape);

      return () => {
         document.removeEventListener('pointerdown', closeTooltip);
         document.removeEventListener('keydown', closeTooltipOnEscape);
      };
   }, [isOpen]);

   // Escape closes the modal — standard keyboard affordance. An open calendar closes first;
   // an open tooltip is handled by the effect above, so we defer to it that press.
   useEffect(() => {
      if (!isOpen) return undefined;
      const onKeyDown = (event: globalThis.KeyboardEvent) => {
         if (event.key !== 'Escape') return;
         if (isCalendarOpen) {
            setIsCalendarOpen(false);
            return;
         }
         if (activeTooltip) return;
         onClose();
      };
      document.addEventListener('keydown', onKeyDown);
      return () => document.removeEventListener('keydown', onKeyDown);
   }, [isOpen, isCalendarOpen, activeTooltip, onClose]);

   const selectCalendarDate = (date: Date | undefined) => {
      if (!date) return;

      const normalizedDate = formatDateInputValue(date);
      setTypedDateDigits(formatDateDigits(date, allowYearEditing));
      handleDays({ target: { value: normalizedDate } } as ChangeEvent<HTMLInputElement>);
      setIsCalendarOpen(false);
   };

   // Fixed terms (George, 2026-11-25): Philippines requests are always 30 days at 10%. The form still
   // runs on RequestBoard's amount/repayment/date state (drafts, auto-submit and the /documents return
   // all read it), so the terms are written into that state instead of being typed. The amount starts
   // at their full limit; borrowing less is the only choice. Indonesia keeps its own fields.
   // Payday + 2 (above): the latest payday + 2 they can pick, else 30 days.
   const plainTermDate = formatDateInputValue(addDays(todayDate, FIXED_TERM_DAYS));
   const fixedTermDate = paydayDue ?? freeDueDay(plainTermDate, formatDateInputValue(addDays(todayDate, PICK_MAX_DAYS)), noDays);
   const fixedTermTotal = isIdLoan ? null : withOldLoanExtra(fixedRepayment(Number(loanAmount), { split: splitOn }), oldLoanExtra, splitOn);
   // Fee discount (spec 6k): dollars off what THEY pay back on this request (0 = none). The request itself is unchanged.
   const feeDiscount = useFeeDiscountForRequest(Number(loanAmount), fixedTermTotal ?? 0, splitOn, isOpen && !isIdLoan);
   useEffect(() => {
      if (!isOpen || isIdLoan) return;
      // "A smaller loan" opens the field empty: never refill it with the full limit.
      if (smallCap != null) return;
      if (!loanAmount && limitAmount > 0) setLoanAmount(String(limitAmount));
      // eslint-disable-next-line react-hooks/exhaustive-deps -- on open (or a new limit) only; a cleared field stays cleared
   }, [isOpen, isIdLoan, limitAmount]);
   // Borrowers pick the date again (George, 2026-12-03): any day 7..31 days out (lastPickDay), still 10%. The suggestion above
   // fills the field until they pick a day themselves; a stale or out-of-range date goes back to the suggestion.
   const pickMinDate = formatDateInputValue(addDays(todayDate, PICK_MIN_DAYS));
   const pickMaxDate = lastPickDay(paydays, today, noDays);
   const canPickDay = (day: string) => day >= pickMinDate && day <= pickMaxDate && !noDueReason(day, noDays);
   const datePickedRef = useRef(false);
   const [justFilled, setJustFilled] = useState(0);
   useEffect(() => {
      if (isOpen) return;
      datePickedRef.current = false;
      setOldDay(null);
   }, [isOpen]);
   useEffect(() => {
      // The day they picked there is theirs too.
      if (!changedElsewhere) return;
      datePickedRef.current = true;
      setOldDay(null);
   }, [changedElsewhere]);
   useEffect(() => {
      if (!isOpen || isIdLoan) return;
      // Their own day from before may be a payday + 2 past the usual last day: only once we know their paydays.
      if (datePickedRef.current && selectedDate && paydayPending) return;
      if (datePickedRef.current && canPickDay(selectedDate)) return;
      if (datePickedRef.current && parseIsoDate(selectedDate)) setOldDay(selectedDate);
      datePickedRef.current = false;
      if (selectedDate === fixedTermDate) return;
      selectCalendarDate(parseIsoDate(fixedTermDate) ?? undefined);
      setJustFilled((count) => count + 1);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- selectCalendarDate is recreated every render
   }, [isOpen, isIdLoan, selectedDate, fixedTermDate, pickMinDate, pickMaxDate, noDays, paydayPending]);
   // The form has just set the date by itself: the row of days shows the way there, for a second.
   useEffect(() => {
      if (!justFilled) return undefined;
      const timer = window.setTimeout(() => setJustFilled(0), 1000);
      return () => window.clearTimeout(timer);
   }, [justFilled]);
   const pickDay = (day: string) => {
      datePickedRef.current = true;
      setOldDay(null);
      setJustFilled(0);
      selectCalendarDate(parseIsoDate(day));
      setTermErrors((prev) => (prev.date ? { ...prev, date: undefined } : prev));
   };
   // Both ways to pay, on the two tiles: in 2 parts the total is a little lower.
   const tiles = (() => {
      const amount = Number(loanAmount);
      const once = withOldLoanExtra(fixedRepayment(amount), oldLoanExtra, false);
      const inParts = fixedRepayment(amount, { split: true });
      if (!splitAvailable || once === null || inParts === null) return null;
      const parts = buildPaydaySplit(inParts, today, selectedDate, paydays, noDays);
      const halfway = paydays.length ? undefined : buildTwoPartSchedule(inParts, today, selectedDate)[0].due;
      return { once: once - feeDiscount, parts, part1Moved: movedFrom(parts[0].due, paydays, noDays, halfway) };
   })();
   // Their payday answer (PaydayPicker): saved for next time, and the date follows it unless they pick one later.
   const pickPaydays = (next: number[]) => {
      setPickedPaydays(next);
      datePickedRef.current = false;
      setTermErrors((prev) => (prev.salary ? { ...prev, salary: undefined } : prev));
      void saveMyPayday(next);
   };
   // The payday question is the FIRST screen of the request when we don't know it (George, 2026-12-13: before the
   // income screens). One tap and it's gone; the terms then show "Your payday: 20th · Change".
   const showPaydayFirst = asksPayday && !paydayPending && !paydayKnown && !paydayNoFixed && !formLocked && !showBorrowerContextStep;
   // The bio ("How moo-lenders see you") shows the answer they already gave, never the question again.
   const paydayAnswerKey = paydayNoFixed ? 'varies' : paydayKnown ? paydayWindowFromDays(paydays) : '';
   useEffect(() => {
      if (!isOpen || !paydayAnswerKey) return;
      setBorrowerContext((current) =>
         readPaydayWindow(current.paydayWindow).exact ? current : { ...current, paydayWindow: paydayAnswerKey }
      );
   }, [isOpen, paydayAnswerKey, showBorrowerContextStep]);
   // loans.salary_day: the payday the due date comes after ('none' = it changes, '' = not on a payday).
   useEffect(() => {
      if (!isOpen || !asksPayday) return;
      const next = paydayNoFixed ? 'none' : paydayDueDays.includes(selectedDate) ? paydayBefore(selectedDate, paydays) : '';
      if (next !== salaryDay) setSalaryDay?.(next);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- paydayDueDays is rebuilt every render; paydaysKey stands for it
   }, [isOpen, asksPayday, paydayNoFixed, paydayKnown, paydaysKey, today, selectedDate, salaryDay, setSalaryDay]);
   // A second quick tap lands on the calendar that has just opened: it must not close it again, nor pick a day.
   const calendarOpenedAt = useRef(0);
   const openDateCalendar = () => {
      calendarOpenedAt.current = Date.now();
      setCalendarMonth(selectedCalendarDate ?? todayDate);
      setIsCalendarOpen(true);
   };
   const closeDateCalendar = useCallback(() => setIsCalendarOpen(false), []);
   useEffect(() => {
      if (!isOpen || isIdLoan) return;
      const next = fixedTermTotal === null ? '' : fixedTermTotal.toFixed(2);
      if (totalRepaymentAmount !== next) setTotalRepaymentAmount(next);
   }, [isOpen, isIdLoan, fixedTermTotal, totalRepaymentAmount, setTotalRepaymentAmount]);

   const scrollFieldIntoView = (event: FocusEvent<HTMLElement>) => {
      const field = event.currentTarget;

      window.setTimeout(() => {
         const form = formRef.current;
         if (form) {
            const fieldRect = field.getBoundingClientRect();
            const formRect = form.getBoundingClientRect();
            const nextTop = form.scrollTop + fieldRect.top - formRect.top - form.clientHeight / 2 + fieldRect.height / 2;

            form.scrollTo({ behavior: 'smooth', top: Math.max(0, nextTop) });
         }

         field.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }, 90);
   };

   const resizeReasonTextarea = (textarea: HTMLTextAreaElement | null) => {
      if (!textarea) return;

      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
   };

   useEffect(() => {
      resizeReasonTextarea(reasonTextareaRef.current);
   }, [reason, isOpen]);
   // The hint in the empty box can grow without a letter typed: it is translated after the form is drawn, and a phone's
   // big text or a turned phone makes it longer. Then the box is measured again, or the hint is cut off.
   useEffect(() => {
      const box = reasonTextareaRef.current;
      const shell = box?.parentElement;
      if (!isOpen || !box || !shell || typeof ResizeObserver === 'undefined') return undefined;
      const again = () => resizeReasonTextarea(box);
      const size = new ResizeObserver(again);
      size.observe(shell);
      const words = new MutationObserver(again);
      words.observe(box, { attributes: true, attributeFilter: ['placeholder'] });
      return () => {
         size.disconnect();
         words.disconnect();
      };
   }, [isOpen]);

   // Clear the date error as soon as a valid repayment date is entered (typed or picked).
   useEffect(() => {
      if (isRepaymentDateFilled) setTermErrors((prev) => (prev.date ? { ...prev, date: undefined } : prev));
   }, [isRepaymentDateFilled]);

   // The final reason check runs at submit, which can happen from the bio, contacts or video-call
   // step, but its warning (with the hint and a ready rewrite) renders under the reason field on
   // the terms step. Whenever it fires, bring the borrower back to the terms step so they can fix
   // it. A weak reason no longer posts, so there's no "submit again to post anyway" to preserve.
   useEffect(() => {
      if (!reasonWarning) return;
      setShowBorrowerContextStep(false);
      setShowContactsStep(false);
      setShowVideoCallStep(false);
   }, [reasonWarning]);

   const handleReferralCodeChange = (value: string) => {
      setReferralCode(value);
      setReferralCodeError('');
      if (friendInviteCode && value.trim().toUpperCase() !== friendInviteCode) setFriendInviteCode(null);

      if (appliedReferral && value.trim().toUpperCase() !== appliedReferral.code) {
         setAppliedReferral(null);
         onReferralApplied?.(null);
      }
   };

   const applyReferralCode = async (): Promise<boolean> => {
      const cleanCode = referralCode.trim().toUpperCase();
      if (!cleanCode) return false;

      setReferralCode(cleanCode);
      setIsApplyingReferralCode(true);

      try {
         if (isReferralTestMode) {
            const testReferral = REFERRAL_TEST_CODES[cleanCode];

            if (!testReferral) {
               setAppliedReferral(null);
               onReferralApplied?.(null);
               setReferralCodeError('Referral code incorrect. If you have issues, contact support.');
               return false;
            }

            setAppliedReferral(testReferral);
            onReferralApplied?.(testReferral);
            setReferralCodeError('');
            return true;
         }

         // Friend invite codes (ABCDEF12345) link the friend who shared it; anything else is a promo code.
         if (isValidInviteCode(cleanCode)) {
            const result = await redeemFriendInvite(cleanCode);
            if (result === 'joined') {
               setFriendInviteCode(cleanCode);
               return true;
            }
            // Someone already invited them (one inviter per person): nothing to do, just carry on.
            if (result === 'already_referred') {
               setReferralCode('');
               setReferralCodeError('');
               setShowReferralStep(false);
               setInviteSettled(true);
               return true;
            }
            if (result !== 'invalid_code') {
               setReferralCodeError(FRIEND_INVITE_ERRORS[result]);
               return false;
            }
         }

         const supabase = getSupabaseBrowserClient();
         const { data, error } = await supabase.rpc('redeem_referral_code', { code_input: cleanCode }).single();

         // A friend's invite is already on the account (migration 20261121200000): carry on, no error.
         if (error && /already/i.test(error.message)) {
            setReferralCode('');
            setReferralCodeError('');
            setShowReferralStep(false);
            setInviteSettled(true);
            return true;
         }
         if (error) throw error;

         if (!data) {
            setAppliedReferral(null);
            onReferralApplied?.(null);
            setReferralCodeError('Referral code incorrect. If you have issues, contact support.');
            return false;
         }

         const nextReferral = {
            id: data.id,
            code: data.code,
            boostAmount: Number(data.boost_amount)
         };

         setReferralCode(nextReferral.code);
         setAppliedReferral(nextReferral);
         onReferralApplied?.(nextReferral);
         setReferralCodeError('');
         await onReferralRedeemed?.();
         return true;
      } catch (error) {
         console.error('Error validating referral code:', (error as Error).message || error);
         setAppliedReferral(null);
         onReferralApplied?.(null);
         const message = (error as Error).message || '';
         setReferralCodeError(message.includes('Referral code') ? message : "We couldn't check that code. Please try again.");
         return false;
      } finally {
         setIsApplyingReferralCode(false);
      }
   };

   const handleReferralPrimaryAction = async () => {
      if (!hasReferralCode || hasAppliedReferralCode) {
         setShowReferralStep(false);
         return;
      }

      await applyReferralCode();
   };

   const recordBorrowerProfileMilestone = async (milestoneId: 'profile-name-added' | 'profile-image-added') => {
      if (isPreviewUser || !user.id) return;

      try {
         const supabase = getSupabaseBrowserClient();
         const { error } = await supabase.rpc('record_milestone_completion', {
            user_id_input: user.id,
            milestone_id_input: milestoneId,
            metadata_input: {
               source: 'loan_request_profile_step'
            }
         });

         if (error && !isIgnorableMilestoneError(error)) {
            console.error(`Failed to record ${milestoneId} milestone:`, error.message);
         }
      } catch (error) {
         console.error(`Failed to record ${milestoneId} milestone:`, error);
      }
   };

   const saveBorrowerProfile = async () => {
      const trimmedProfileName = borrowerProfileName.trim();
      if (!trimmedProfileName || isPreviewUser) return true;
      if (trimmedProfileName === currentBorrowerDisplayName) {
         await recordBorrowerProfileMilestone('profile-name-added');
         return true;
      }

      setIsSavingBorrowerProfile(true);
      setBorrowerProfileError('');
      try {
         const result = await dispatch(updateUser({ displayName: trimmedProfileName }));
         if (updateUser.fulfilled.match(result)) {
            await recordBorrowerProfileMilestone('profile-name-added');
            return true;
         }

         throw new Error(result.error?.message || 'Failed to save profile name.');
      } catch (error) {
         setBorrowerProfileError(error instanceof Error ? error.message : 'Failed to save profile name.');
         return false;
      } finally {
         setIsSavingBorrowerProfile(false);
      }
   };

   const handleBorrowerAvatarSave = async (file: File, avatarBackground: string) => {
      setIsSavingBorrowerAvatar(true);
      setBorrowerProfileError('');
      try {
         if (isPreviewUser) {
            setShowBorrowerAvatarModal(false);
            return;
         }

         const avatarUrl = await uploadAvatarForCurrentUser(file);
         const result = await dispatch(updateUser({ avatarUrl, avatarBackground }));
         if (updateUser.fulfilled.match(result)) {
            await recordBorrowerProfileMilestone('profile-image-added');
            setShowBorrowerAvatarModal(false);
            return;
         }

         throw new Error(result.error?.message || 'Failed to update profile image.');
      } finally {
         setIsSavingBorrowerAvatar(false);
      }
   };

   // Inline validation of the terms fields (amount, repayment, date, reason). Runs on the
   // terms step before the borrower can advance to the bio step or submit — so a missing
   // reason (the #1 confusion) is caught right here, under the field, not via a toast that
   // hides behind the next card.
   const MAX_LIVE_REASON_CHECKS = 12;
   // Per-field "valid" flags — drive the green success border so each box confirms when it's
   // correctly filled (feedback the borrower can see), separate from the red error state.
   const parsedAmountNum = Number(loanAmount);
   const amountValid =
      Boolean(loanAmount) &&
      !Number.isNaN(parsedAmountNum) &&
      parsedAmountNum > 0 &&
      parsedAmountNum <= limitAmount &&
      !isAboveSmallCap(parsedAmountNum, smallCap);
   // Length is necessary but not sufficient: 46 characters of "dwadwadwad" used to earn a
   // green "Looks good". Two checks now stand between the borrower and that tick:
   //   1. checkReasonQuality — instant, offline, catches text that isn't words yet;
   //   2. check-loan-input (DeepSeek) — the same judge that runs on submit, pulled forward so
   //      the tick means what it says instead of appearing and then being contradicted.
   // Both only withhold the tick; neither blocks. The submit gate stays the enforcement point.
   const reasonMeetsLength = reasonMissing(reason) === 0;
   const reasonQuality = checkReasonQuality(reason);
   const reasonShapeOk = reasonMeetsLength && reasonQuality.ok;
   const reasonValid = reasonShapeOk && liveReasonCheck.status === 'ok';

   // Ask the effort check while they're still in the field, once typing settles. Cheap to do:
   // it's the flash model, it only fires on text that already passed the offline shape check,
   // each distinct text is asked once (shared cache with the submit gate), and an unreachable
   // check leaves the borrower exactly where they were — silent, never falsely praised.
   useEffect(() => {
      const trimmed = reason.trim();
      // Text the offline check already spotted as not English still goes to the AI check: it
      // comes back with an English translation the borrower can use in one tap.
      if (!reasonShapeOk && !(reasonMeetsLength && reasonQuality.code === 'not-english')) {
         setLiveReasonCheck(REASON_CHECK_IDLE);
         return;
      }

      const cached = getCachedReasonVerdict(trimmed, reasonLocale);
      // A quick "weak" verdict isn't the last word for a stuck borrower: ask for the second opinion.
      if (cached && (cached.ok || cached.escalated || !isStuck())) {
         setLiveReasonCheck({
            status: cached.ok ? 'ok' : 'weak',
            hint: cached.hint,
            suggestion: cached.suggestion,
            category: cached.category,
            escalated: cached.escalated
         });
         return;
      }

      // Budget: a borrower rewriting their reason twenty times shouldn't mean twenty DeepSeek
      // calls. Past the cap the field goes quiet and the submit gate does the judging.
      if (liveChecksUsedRef.current >= MAX_LIVE_REASON_CHECKS) {
         setLiveReasonCheck({ status: 'unavailable', hint: '', suggestion: '', category: '' });
         return;
      }

      let cancelled = false;
      setLiveReasonCheck(REASON_CHECK_PENDING);
      // Give a half-written sentence time to be finished before judging it.
      const settleMs = looksUnfinished(trimmed) ? 4000 : 1500;
      const timer = window.setTimeout(async () => {
         liveChecksUsedRef.current += 1;
         const stuck = isStuck();
         setLiveReasonCheck({ status: stuck ? 'reviewing' : 'checking', hint: '', suggestion: '', category: '' });
         const verdict = await checkLoanReason(trimmed, reasonLocale, stuck ? { history: historyExcluding(trimmed) } : undefined);
         if (cancelled) return;
         if (!verdict.checked) {
            setLiveReasonCheck({ status: 'unavailable', hint: '', suggestion: '', category: '' });
            return;
         }
         if (!verdict.ok) noteFlagged(trimmed, verdict.hint);
         if (verdict.escalated) {
            trackLoanFormRule('loan_reason_second_opinion', {
               passed: verdict.ok,
               category: verdict.category,
               attempts: flaggedAttemptsRef.current.length,
               from: 'typing'
            });
         }
         setLiveReasonCheck({
            status: verdict.ok ? 'ok' : 'weak',
            hint: verdict.hint,
            suggestion: verdict.suggestion,
            category: verdict.category,
            escalated: verdict.escalated
         });
      }, settleMs);

      return () => {
         cancelled = true;
         window.clearTimeout(timer);
      };
   }, [reason, reasonShapeOk, reasonMeetsLength, reasonQuality.code, reasonLocale, isStuck, historyExcluding, noteFlagged]);
   currentReasonRef.current = reason.trim();

   // Stopped on submit again by the reason: get the second opinion on this same text right away.
   const runSecondOpinion = async (text: string) => {
      setLiveReasonCheck((prev) => ({ ...prev, status: 'reviewing' }));
      const verdict = await checkLoanReason(text, reasonLocale, { history: historyExcluding(text) });
      if (currentReasonRef.current !== text) return; // they've edited it since; the live check takes over
      if (!verdict.checked) {
         setLiveReasonCheck((prev) => ({ ...prev, status: 'weak' }));
         return;
      }
      trackLoanFormRule('loan_reason_second_opinion', {
         passed: verdict.ok,
         category: verdict.category,
         attempts: flaggedAttemptsRef.current.length,
         from: 'submit'
      });
      setLiveReasonCheck({
         status: verdict.ok ? 'ok' : 'weak',
         hint: verdict.hint,
         suggestion: verdict.suggestion,
         category: verdict.category,
         escalated: verdict.escalated
      });
      // Passed: clear the red message so the next tap goes through. Still weak: show the clearer hint.
      setTermErrors((prev) => ({ ...prev, reason: verdict.ok ? undefined : verdict.hint || prev.reason }));
   };
   const validateTerms = (): boolean => {
      const errors: typeof termErrors = {};
      const rules: Record<string, string> = {};

      const amount = Number(loanAmount);
      if (idLoanRules) {
         // Same rules as the server (app_private.enforce_new_loan_terms), worded in their language.
         if (!idLoanRules.amounts.includes(amount)) {
            errors.amount = idLoanTermMessage('amount', idLoanRules, amount, idLang);
            rules.amount = 'id_amount';
         } else if (amount > limitAmount) {
            errors.amount = `${idLang === 'id' ? 'Di atas limit kamu' : 'Above your limit'} ($${limitAmount}).`;
            rules.amount = 'over_limit';
         } else {
            // Rupiah peg: a whole-rupiah total (Rp 500 steps) whose USD today fits the server's range.
            const idrBounds = idRepayIdrBounds(amount, usdIdrRate);
            const idr = Number(repayIdr);
            if (!idrBounds) {
               errors.repayment = ID_NO_RATE_TEXT[idLang];
               rules.repayment = 'id_no_rate';
            } else if (!repayIdr || !Number.isFinite(idr) || idr < idrBounds.min) {
               errors.repayment = idLoanTermMessage('repayment_low', idLoanRules, amount, idLang, usdIdrRate);
               rules.repayment = 'id_repayment_low';
            } else if (idr > idrBounds.max) {
               errors.repayment = idLoanTermMessage('repayment_high', idLoanRules, amount, idLang, usdIdrRate);
               rules.repayment = 'id_repayment_high';
            } else if (idr % 500 !== 0) {
               errors.repayment = idLang === 'id' ? 'Gunakan kelipatan Rp 500.' : 'Use steps of Rp 500.';
               rules.repayment = 'id_repayment_step';
            }
         }
         const termDays = days ? daysUntil(today, days) : null;
         if (termDays === null || termDays < 1 || termDays > idLoanRules.maxTermDays) {
            errors.date = idLoanTermMessage('date', idLoanRules, amount, idLang);
            rules.date = 'id_term';
         }
      } else if (!loanAmount || Number.isNaN(amount) || amount <= 0) {
         errors.amount = 'Enter how much you want to borrow.';
         rules.amount = 'missing';
      } else if (amount > limitAmount) {
         errors.amount = overLimitText;
         rules.amount = 'over_limit';
      } else if (whichLoanView && isAboveSmallCap(amount, smallCap)) {
         // "A smaller loan" was chosen: less than $X.
         errors.amount = `${whichLoanView.lessThan}.`;
         rules.amount = 'over_small_choice';
      }

      const repayment = Number(totalRepaymentAmount);
      if (idLoanRules) {
         // Checked above.
      } else if (!totalRepaymentAmount || Number.isNaN(repayment)) {
         errors.repayment = 'Enter the amount you will repay.';
         rules.repayment = 'missing';
      } else if (!Number.isNaN(amount) && repayment < amount + 1) {
         errors.repayment = 'Repayment must be at least $1 more than you borrow.';
         rules.repayment = 'below_borrow_plus_1';
      }

      if (asksPayday && !paydayKnown && !paydayNoFixed) {
         errors.salary = 'Tap your payday.';
         rules.salary = 'missing';
      }

      if (!idLoanRules && !isRepaymentDateFilled) {
         errors.date = 'Choose when you will repay.';
         rules.date = 'missing';
      }

      const trimmedReason = reason.trim();
      if (!trimmedReason) {
         errors.reason = 'Please add a reason so moo-lenders know what the loan is for.';
         rules.reason = 'missing';
      } else if (reasonMissing(reason) > 0) {
         errors.reason = currentSentences().lettersMissingEnglish(reasonMissing(reason));
         rules.reason = 'too_short';
      } else if (reasonQuality.code === 'not-english') {
         // Lenders are in the US/EU: a request they can't read can't be funded. The AI's hint says it in
         // the borrower's language when it came back in time.
         errors.reason =
            (liveReasonCheck.status === 'weak' && liveReasonCheck.hint) ||
            'Please write your reason in English so moo-lenders can read it.';
         rules.reason = 'not_english_offline';
      } else if (liveReasonCheck.status === 'reviewing') {
         errors.reason = 'One moment, taking a closer look at your reason.';
         rules.reason = 'reviewing';
      } else if (liveReasonCheck.status === 'weak') {
         // The check that ran while they typed already said this reason doesn't tell lenders what
         // the money is for. Stop here, on the step where they can fix it, not after the bio,
         // contacts and call steps. The hint and a ready rewrite show under the field.
         errors.reason = liveReasonCheck.hint || 'Tell moo-lenders what the money will be used for.';
         rules.reason = `ai_${liveReasonCheck.category || 'weak'}`;
      }

      setTermErrors(errors);
      if (rules.reason && rules.reason !== 'reviewing' && rules.reason !== 'missing' && rules.reason !== 'too_short') {
         blockedReasonSubmitsRef.current += 1;
         noteFlagged(trimmedReason, errors.reason ?? '');
         if (isStuck() && !liveReasonCheck.escalated) void runSecondOpinion(trimmedReason);
      }
      const length = reasonLength(reason);
      const last = lastReasonStopRef.current;
      if (last) {
         trackLoanFormRule('loan_reason_next_try', {
            passed: !rules.reason,
            before: last.rule,
            length_before: last.length,
            reason: rules.reason ?? null,
            length,
            tries: last.tries + 1
         });
      }
      lastReasonStopRef.current = rules.reason ? { rule: rules.reason, length, tries: (last?.tries ?? 0) + 1 } : null;
      if (Object.keys(rules).length > 0) {
         trackLoanFormRule('loan_form_validation_error', {
            ...rules,
            fields: Object.keys(rules),
            locale: reasonLocale,
            ...(rules.reason ? { reason_length: length, reason_try: (last?.tries ?? 0) + 1 } : {})
         });
      }

      // Make sure the first problem is actually seen: if the borrower tapped submit from the
      // bottom of the form, scroll the first invalid field into view (the error is inline, not
      // a toast, so it must be on-screen to help).
      const firstInvalidId = (['amount', 'repayment', 'salary', 'date', 'reason'] as const)
         .filter((key) => errors[key])
         .map((key) => ({ amount: 'borrow-amount', repayment: 'repayment-amount', salary: 'paydayPicker', date: 'repaymentDate', reason: 'reason' })[key])[0];
      if (firstInvalidId) {
         // The reason is the one to write: the box is ready to type in, after what is there. Right in the tap, or an
         // iPhone keeps its keyboard down. Not while our own check is still looking at it.
         const box = reasonTextareaRef.current;
         if (firstInvalidId === 'reason' && box && rules.reason !== 'reviewing') {
            box.focus({ preventScroll: true });
            box.setSelectionRange(box.value.length, box.value.length);
         }
         window.requestAnimationFrame(() => {
            document.getElementById(firstInvalidId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
         });
      }

      return Object.keys(errors).length === 0;
   };

   const handleLoanFormSubmit = (event: FormEvent<HTMLFormElement>) => {
      if (isSubmitting || lookingRef.current) {
         event.preventDefault();
         return;
      }
      // Their day had to change while a later step was on the screen: they see the new one before anything goes out.
      if (oldDay && !oldDaySeenRef.current) {
         event.preventDefault();
         lookAtTermsFirst(false);
         return;
      }
      // HOOK statement step: never sent past a required statement (auto-submit / return from KYC included). While
      // the answer is still coming, wait for it, then try once more (the step shows instead if it is required).
      if (showStatement) {
         event.preventDefault();
         return;
      }
      if (statementGate.loading) {
         event.preventDefault();
         look(true);
         void statementGate.refresh().then(
            () => goOn(soon),
            () => look(false)
         );
         return;
      }

      // The submit button stays tappable while unverified on purpose: a dead grey button
      // teaches nothing. Answer the tap — shake the button, pulse the note right above it
      // that says why, and bring both on screen. Deliberately no toast: it lands bottom-right,
      // straight on top of the "Verify Yourself" button we're sending them to.
      // Through onboarding (verifyAtSubmit): not stopped here. They answer and send everything first, and the
      // ID check is the last thing below (George, 2026-12-27).
      if (!isVerified && !verifyAtSubmit) {
         event.preventDefault();
         setVerifyNudge(true);
         window.setTimeout(() => setVerifyNudge(false), 1200);
         document.getElementById('loan-verify-blocker')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
         return;
      }

      // On the terms step, validate its own fields inline before going anywhere. Skipped once
      // we're on the bio step (terms were already validated to get there).
      if (!showBorrowerContextStep && !validateTerms()) {
         event.preventDefault();
         return;
      }

      // Messenger + WhatsApp come FIRST, right after the terms (2026-11-15): they used to be the last
      // step, so someone missing a line filled in everything else (and could be stopped for proof of
      // income for hours) before ever being shown what they lacked. ContactsStep's onContinue sets
      // contactsStepDone and re-fires this handler. (Approved through Connect: verified in PART 1.)
      if (needsContactsStep && !contactsStepDone && !showContactsStep) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowContactsStep(true);
         return;
      }

      if (!showBorrowerContextStep) {
         const low = lowRepaymentCheck();
         if (low) {
            event.preventDefault();
            trackLoanFormRule('loan_form_low_return_nudge', { amount: Number(loanAmount), repay: Number(totalRepaymentAmount) });
            setReturnNudge(low);
            return;
         }
      }

      // Someone is sick: ask how serious before the request goes out. Only "emergency": ask what happened first.
      // Any answer goes on; only a new reason asks again.
      const asksSick = mentionsSickness(reason) || isVagueReason(reason);
      if (sickQuestions && !isIdLoan && asksSick && !keptSickAnswers(user.id, reason)) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowSickStep(true);
         return;
      }

      // Instagram / TikTok from $60. Only when we know they have neither (a failed lookup never blocks the loan).
      if (
         !isIdLoan &&
         Number(loanAmount) >= SOCIAL_HANDLES_MIN_USD &&
         needsSocialHandles(socialHandles) &&
         !socialStepDone &&
         !showSocialStep
      ) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowSocialStep(true);
         trackLoanFormRule('loan_form_social_handles_step', { amount: Number(loanAmount) });
         return;
      }

      // Borrowers who already saved their bio context (income/payday/etc.) shouldn't be
      // re-prompted on every loan request — that data lives on their profile and persists.
      // Returning users can update it from Account Settings instead.
      const hasSavedBorrowerContext = Boolean(user.incomeType);

      if (!isIdLoan && requireBorrowerContextStep && !hasSavedBorrowerContext && !borrowerContextPromptSeen && !showBorrowerContextStep) {
         event.preventDefault();
         setShowBorrowerContextStep(true);
         setBioPage(1);
         return;
      }

      // No job on the profile: one question, saved, before the contact lines.
      if (needsJobStep && !jobStepDone && !showJobStep) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowJobStep(true);
         return;
      }

      // Open flow, no referral code → a human at Moodeng hasn't vouched for this borrower yet, so
      // they SCHEDULE (not complete) a short video call before their request goes out. (The call
      // flow moves the call before the application instead, and unlocks it only after attendance.)
      if (needsVideoCallStep && !videoCallStepDone && !showVideoCallStep) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowContactsStep(false);
         setShowVideoCallStep(true);
         return;
      }

      // Proof of income LAST (2026-11-15). It's the only step that leaves the form (for /documents)
      // and can take a while, so everything else is answered first; the board then sends the request
      // by itself once they're back with a document sent (sendAfterDocs). It used to sit in the
      // middle: borrowers came back to a refilled form, still had to tap Send, then met the job and
      // WhatsApp steps — and the documents page told them they didn't need to do anything.
      // Indonesia track: proof of income was sent (and not declined) in /id/onboarding.
      // Papers before send (papers_rule): every paper they still need, collected here before the request goes out.
      // Off for them (switch off, test, Indonesia, a pass): straight on, as before. The check failing: on too
      // (the trigger and the proof guard behind it hold the request for its papers).
      if (!isIdLoan) {
         if (papersPassRef.current) {
            papersPassRef.current = false;
         } else if (!papersAtOpen.off) {
            event.preventDefault();
            if (papersCheckingRef.current) return;
            papersCheckingRef.current = true;
            look(true);
            void fetchMyPapers(papersReason(reason, keptSickAnswers(user.id, reason)), Number(loanAmount)).then((res) => {
               papersCheckingRef.current = false;
               setPapersBack(false);
               papersRuleOnRef.current = res?.on === true;
               // "Send my request" on their card, back from the ID check, or a second tap on it: they sent from the papers
               // step already and nothing on it is left for them, so it isn't shown again.
               // Or their paper waits to be read and nothing on the step is left for them: it would only show a "Send request"
               // that cannot send, so the form goes straight to "We have your paper".
               const alreadySent = (autoSubmittedRef.current || autoStoppedRef.current || idCheckReached || paperWaitsRef.current) && papersCanSend(res);
               if (res && res.on && papersStepNeeded(res) && !alreadySent) {
                  look(false);
                  setShowBorrowerContextStep(false);
                  setShowContactsStep(false);
                  setShowVideoCallStep(false);
                  setPapersStep(res);
                  trackLoanFormRule('loan_form_papers_step', { amount: Number(loanAmount) });
                  return;
               }
               papersPassRef.current = true;
               goOn(soon);
            });
            return;
         }
      }

      const gate = isIdLoan ? ({ ok: true } as const) : incomeDocGate(Number(loanAmount), incomeDocFacts);
      if (!gate.ok) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowContactsStep(false);
         setShowVideoCallStep(false);
         setIncomeGate(gate);
         trackLoanFormRule('loan_form_income_doc_gate', { amount: Number(loanAmount), step: gate.step.min, missing: gate.missing });
         return;
      }

      // Nothing required for this amount, but we hold no income evidence for them: invite them to add it
      // before the request goes out. "Not now" comes straight back here and sends.
      if (!isIdLoan && incomeAsk.loanRequest && !incomeAskSkippedRef.current && !papersRuleOnRef.current) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowContactsStep(false);
         setShowVideoCallStep(false);
         setShowIncomeAsk(true);
         return;
      }

      // Surprise video questions: last, so they are asked about the papers just sent, and the request goes out right after.
      if (videoQuestions.due && !videoAnswersDoneRef.current) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowContactsStep(false);
         setShowVideoCallStep(false);
         setShowVideoAnswers(true);
         return;
      }

      // "Which do you use most?" (WhatsApp or Viber): the very last question, before the ID check or the send. Not when the
      // form is sending by itself (back from the ID check or /documents): that request goes out without another tap.
      if (secondContactAsked && !secondContactDoneRef.current && !autoSubmittedRef.current && !autoStoppedRef.current) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         setShowContactsStep(false);
         setShowVideoCallStep(false);
         setShowSecondContact(true);
         return;
      }

      // The bio answers ride along whenever the bio was completed in this flow — the contacts and
      // video-call steps come after it, so by submit time the bio step is no longer on screen.
      const bioDone = showBorrowerContextStep || borrowerContextPromptSeen;

      // The ID check, last: everything above is done and saved, so once they're back verified the request goes
      // out by itself. It used to come right after the terms, and the electric bill was asked for behind it.
      if (verifyAtSubmit) {
         event.preventDefault();
         setShowBorrowerContextStep(false);
         void verifyToSendAfterChecks({ contactsStepDone: true, videoCallStepDone: true, borrowerContextPromptSeen: bioDone });
         return;
      }

      handleSubmit(event, bioDone ? borrowerContext : undefined);
   };
   submitHandlerRef.current = handleLoanFormSubmit;

   // Every question above is answered or not asked: the next thing that happens is the request going out. Only then is the
   // button a slide ("Slide to send your request"). Anything we don't know yet, and it stays the button.
   const sendsNow =
      isVerified &&
      !isIdLoan &&
      papersAtOpen.off &&
      !statementGate.loading &&
      !showStatement &&
      (!needsContactsStep || contactsStepDone) &&
      !(sickQuestions && (mentionsSickness(reason) || isVagueReason(reason)) && !keptSickAnswers(user.id, reason)) &&
      !(Number(loanAmount) >= SOCIAL_HANDLES_MIN_USD && needsSocialHandles(socialHandles) && !socialStepDone) &&
      !(requireBorrowerContextStep && !user.incomeType && !borrowerContextPromptSeen) &&
      (!needsJobStep || jobStepDone) &&
      (!needsVideoCallStep || videoCallStepDone) &&
      incomeDocGate(Number(loanAmount), incomeDocFacts).ok &&
      !(incomeAsk.loanRequest && !incomeAskSkippedRef.current) &&
      !videoQuestions.due &&
      !(secondContactAsked && !secondContactDoneRef.current);
   // Still a question of ours between the papers step and the send.
   const askedAfterPapers =
      (videoQuestions.due && !videoAnswersDoneRef.current) || (secondContactAsked && !secondContactDoneRef.current);
   const working = isSubmitting || looking || isCheckingBeforeVerify;
   // The cover: from the moment it really goes out, or while the form goes on by itself after a later step.
   const covered = isSubmitting || (goingOn && working);
   useEffect(() => {
      if (goingOn && !working) setGoingOn(false);
   }, [goingOn, working]);
   useEffect(() => {
      if (!oldDay) oldDaySeenRef.current = false;
      else if (oldDayNote.current && !covered && !looking) oldDaySeenRef.current = true;
   });
   usePreloadFilms([WAIT_FILMS.send], isOpen && isVerified && !working);

   // Synchronous guard — prevents double-tap on "Save bio info" from firing twice
   // before isSavingProfile state has a chance to re-render and disable the button.
   const isBioSubmittingRef = useRef(false);
   const [isCheckingBio, setIsCheckingBio] = useState(false);
   // Tracks the exact profession+situation text we've already warned about, so a second
   // tap of the same input goes through (a nudge to clarify, not a hard block).
   const bioInputWarnedRef = useRef<string>('');

   // Runs the shared low-effort check on a single bio free-text field. Fails open so a
   // slow/unavailable check never traps a borrower mid-request.
   const checkBioInput = async (text: string, kind: 'profession' | 'situation'): Promise<{ ok: boolean; hint: string }> => {
      try {
         const { data } = await getSupabaseBrowserClient().functions.invoke('check-loan-input', {
            body: { text, kind }
         });
         return { ok: data?.ok !== false, hint: data?.hint ?? '' };
      } catch (error) {
         console.error('check-loan-input (bio) failed, allowing:', error);
         return { ok: true, hint: '' };
      }
   };

   // Low-effort gate on the borrower's free-text bio input (profession + "describe your
   // situation") — the "CSR"/"nothing" case. Both fields live on bio page 1, so this runs on
   // page 1's Continue (not the final submit) — the borrower sees it where the field is.
   // Same soft nudge as the loan reason: warn once, then let a second tap of the same text through.
   // Returns true = ok to proceed, false = we warned (stop here).
   // Said under the box it is about: it was a message at the top of the screen, gone after a moment.
   const [bioNote, setBioNote] = useState<{ field: 'work' | 'situation'; text: string } | null>(null);
   const runBioInputLowEffortCheck = async (): Promise<boolean> => {
      setBioNote(null);
      const professionText = borrowerContext.profession?.trim() ?? '';
      const situationText = borrowerContext.incomeDescription?.trim() ?? '';
      const bioSignature = `${professionText}||${situationText}`;
      if (bioInputWarnedRef.current === bioSignature) return true;

      // "Describe your situation" is prose a lender reads, so the English rule applies here
      // too — checked offline first, before spending a DeepSeek call. The profession field is
      // deliberately exempt: "sari-sari store owner" is what the job is called, not a sentence
      // in another language, and its own rubric already accepts those terms.
      if (looksNotEnglish(situationText)) {
         bioInputWarnedRef.current = bioSignature;
         setBioNote({ field: 'situation', text: 'Please write this in English so moo-lenders can read it.' });
         return false;
      }

      setIsCheckingBio(true);
      let hint = '';
      let hintFor: 'work' | 'situation' = 'work';
      try {
         if (professionText) {
            const r = await checkBioInput(professionText, 'profession');
            if (!r.ok) hint = r.hint;
         }
         if (!hint && situationText) {
            const r = await checkBioInput(situationText, 'situation');
            if (!r.ok) {
               hint = r.hint;
               hintFor = 'situation';
            }
         }
      } finally {
         setIsCheckingBio(false);
      }

      if (hint) {
         bioInputWarnedRef.current = bioSignature;
         setBioNote({ field: hintFor, text: hint });
         return false;
      }
      return true;
   };

   const handleBioPage1Continue = async () => {
      if (!borrowerContext.incomeSetup) return;
      if (isBioSubmittingRef.current) return;
      isBioSubmittingRef.current = true;
      try {
         if (await runBioInputLowEffortCheck()) setBioPage(2);
      } finally {
         isBioSubmittingRef.current = false;
      }
   };

   const handleBorrowerContextContinue = async () => {
      if (!canContinueBorrowerContext) return;
      if (isBioSubmittingRef.current) return;
      isBioSubmittingRef.current = true;

      try {
         const isProfileSaved = await saveBorrowerProfile();
         if (!isProfileSaved) return;

         // On the account now, not only with the request: another phone has them and does not ask again. Never waited for: if it does
         // not get through, they still go with the request, as before.
         if (!isPreviewUser) {
            const mapped = mapBorrowerContextForSave(borrowerContext);
            // Saving an empty job would wipe the one on the account.
            void dispatch(updateBorrowerContext({ ...mapped, profession: mapped.profession ?? user.profession ?? undefined }));
         }
         setBorrowerContextPromptSeen(true);
         // Call handleLoanFormSubmit directly — requestSubmit() silently fails on older iOS Safari
         handleLoanFormSubmit({ preventDefault: () => {} } as React.FormEvent<HTMLFormElement>);
      } finally {
         isBioSubmittingRef.current = false;
      }
   };

   const handleSickStepDone = (answers: SickAnswers) => {
      keepSickAnswers(user.id, reason, answers);
      // Answered: another reason asks from the first question again.
      dropKept('loan:sick');
      setShowSickStep(false);
      handleLoanFormSubmit({ preventDefault: () => {} } as React.FormEvent<HTMLFormElement>);
   };

   // Saved or not, the request goes on: this number is only a second way to reach them.
   const handleSecondContactAnswer = async (app: SecondContactApp | 'none', digits: string | null) => {
      const saved = isPreviewUser || (await saveSecondContact(app, digits));
      trackLoanFormRule('loan_form_second_contact', { app, saved });
      secondContactDoneRef.current = true;
      setShowSecondContact(false);
      // The papers were already checked on the way here.
      papersPassRef.current = true;
      setGoingOn(true);
      look(true);
      goOn();
   };

   const handleSocialStepContinue = (saved: SocialHandles) => {
      setSocialHandles(saved);
      setSocialStepDone(true);
      setShowSocialStep(false);
      handleLoanFormSubmit({ preventDefault: () => {} } as React.FormEvent<HTMLFormElement>);
   };

   const handleJobStepSave = async (job: string) => {
      await dispatch(updateProfession(job)).unwrap();
      setBorrowerContext((prev) => ({ ...prev, profession: job }));
      setJobStepDone(true);
      setShowJobStep(false);
      handleLoanFormSubmit({ preventDefault: () => {} } as React.FormEvent<HTMLFormElement>);
   };

   const handleJobStepBack = () => {
      setShowJobStep(false);
      setShowBorrowerContextStep(isMultiStepRequestFlow);
      if (isMultiStepRequestFlow) setBioPage(2);
   };

   const handleContactsStepContinue = () => {
      setContactsStepDone(true);
      setShowContactsStep(false);
      // Opened ahead of the statement / income step (contactsFirst): nothing to send yet, the form carries on
      // from its start. Keyed on how this step was opened, not on what the statement check says now: they may
      // sit in Messenger for minutes. (After the Messenger hop reloads the page the effect sets it again.)
      if (contactsFirst) return;
      handleLoanFormSubmit({ preventDefault: () => {} } as React.FormEvent<HTMLFormElement>);
   };

   // The contacts step is the first stop after the terms, so Back returns to the terms.
   const handleContactsStepBack = () => {
      // It was the first screen: there is nothing behind it, so Back closes the form.
      if (contactsFirst) {
         setContactsFirst(false);
         setShowContactsStep(false);
         onClose();
         return;
      }
      setShowContactsStep(false);
      setShowBorrowerContextStep(false);
   };

   const handleVideoCallStepContinue = () => {
      setVideoCallStepDone(true);
      setShowVideoCallStep(false);
      handleLoanFormSubmit({ preventDefault: () => {} } as React.FormEvent<HTMLFormElement>);
   };

   const handleVideoCallStepBack = () => {
      setShowVideoCallStep(false);
      setShowBorrowerContextStep(isMultiStepRequestFlow);
      if (isMultiStepRequestFlow) setBioPage(2);
   };

   // PART 1 done: the request is with the team. Refresh the profile so loan_access_status flips to
   // pending and the modal swaps to the "reviewing" card.
   const handleLoanAccessSubmitted = async () => {
      try {
         await dispatch(fetchUser()).unwrap();
      } catch (error) {
         console.error('Error refreshing user after loan-access submit:', (error as Error).message || error);
      }
   };

   // Bio inside the Connect filter: save it to the profile right away (the admin card shows it before
   // the call, and after approval the application skips it because user.incomeType is set).
   const handleConnectAboutContinue = async (done: () => void) => {
      if (!canContinueBorrowerContext) return;
      // The DEV preview borrower has no session to save with (same as saveBorrowerProfile).
      if (isPreviewUser) {
         done();
         return;
      }
      if (isBioSubmittingRef.current) return;
      isBioSubmittingRef.current = true;
      try {
         const isProfileSaved = await saveBorrowerProfile();
         if (!isProfileSaved) return;
         const mapped = mapBorrowerContextForSave(borrowerContext);
         await dispatch(
            updateBorrowerContext({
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
            })
         ).unwrap();
         setBorrowerContextPromptSeen(true);
         done();
      } catch (error) {
         console.error('Failed to save borrower context (connect):', error);
         setBorrowerProfileError("Couldn't save — please try again.");
      } finally {
         isBioSubmittingRef.current = false;
      }
   };

   const handleConnectBack = () => onClose();

   const handleBorrowerContextBack = () => {
      // From bio page 2, Back returns to page 1; from page 1, Back returns to the terms step.
      if (bioPage === 2) {
         setBioPage(1);
         return;
      }
      setShowBorrowerContextStep(false);
   };

   const handleCashGapToggle = (value: string) => {
      setBorrowerContext((current) => {
         const hasValue = current.cashGaps.includes(value);
         return {
            ...current,
            cashGaps: hasValue ? current.cashGaps.filter((gap) => gap !== value) : [...current.cashGaps, value]
         };
      });
   };

   // The two-page bio ("How lenders see you"). Rendered by the application (PART 2) and, for
   // unreferred borrowers in the call/approval flows, inside the Connect filter (PART 1).
   const renderBioStep = (opts: { onBack: () => void; onContinue: () => void; submitLabel?: string }) => (
      <BorrowerContextLoanStep
         page={bioPage}
         context={borrowerContext}
         currentAvatarBackground={user.avatarBackground}
         currentAvatarUrl={user.avatarUrl}
         isSubmitting={isSubmitting}
         isSavingProfile={isSavingBorrowerProfile || isCheckingBio}
         monthlyIncome={borrowerContext.monthlyIncome ?? ''}
         monthlyExpenses={borrowerContext.monthlyExpenses ?? ''}
         onBack={opts.onBack}
         onNextPage={handleBioPage1Continue}
         onCashGapToggle={handleCashGapToggle}
         onContinue={opts.onContinue}
         onIncomeSelect={(value) =>
            setBorrowerContext((current) => ({
               ...current,
               incomeSetup: value,
               // Drop the free-text explanation if they move off "Something else".
               incomeDescription: value === 'contract' ? current.incomeDescription : ''
            }))
         }
         onMonthlyIncomeSelect={(v) => setBorrowerContext((prev) => ({ ...prev, monthlyIncome: v }))}
         onMonthlyExpensesSelect={(v) => setBorrowerContext((prev) => ({ ...prev, monthlyExpenses: v }))}
         onOtherIncomeChange={(v) => setBorrowerContext((prev) => ({ ...prev, otherIncome: v }))}
         fieldNote={bioNote}
         onProfessionChange={(v) => {
            if (bioNote?.field === 'work') setBioNote(null);
            setBorrowerContext((prev) => ({ ...prev, profession: v }));
         }}
         onIncomeDescriptionChange={(v) => {
            if (bioNote?.field === 'situation') setBioNote(null);
            setBorrowerContext((prev) => ({ ...prev, incomeDescription: v }));
         }}
         onPaydaySelect={(value) => {
            setBorrowerContext((current) => ({ ...current, paydayWindow: value }));
            // The same answer as the payday screen: the date follows it, and it's saved for next time.
            const answer = readPaydayWindow(value);
            if (asksPayday && answer.exact) pickPaydays(answer.paydays);
         }}
         onProfileImageClick={() => setShowBorrowerAvatarModal(true)}
         onProfileNameChange={(value) => {
            setBorrowerProfileName(value);
            setBorrowerProfileError('');
         }}
         profileName={borrowerProfileName}
         profileSaveError={borrowerProfileError}
         submitLabel={opts.submitLabel}
      />
   );

   if (!isOpen) return null;

   const isInteractiveReferralTarget = (target: EventTarget | null) =>
      target instanceof HTMLElement && Boolean(target.closest('input, button, textarea, select, a'));

   const startDismissGesture = (event: PointerEvent<HTMLElement>, mode: DismissGestureMode) => {
      if (mode === 'referral' && isInteractiveReferralTarget(event.target)) return;

      dismissGestureRef.current = { x: event.clientX, y: event.clientY, mode };
      dismissOffsetRef.current = { x: 0, y: 0 };
      event.currentTarget.setPointerCapture(event.pointerId);
   };

   const moveDismissGesture = (event: PointerEvent<HTMLElement>) => {
      const gesture = dismissGestureRef.current;
      if (!gesture) return;

      const deltaX = event.clientX - gesture.x;
      const deltaY = event.clientY - gesture.y;
      const nextOffset =
         gesture.mode === 'down'
            ? { x: 0, y: Math.max(0, deltaY) }
            : gesture.mode === 'referral'
              ? { x: Math.max(-120, Math.min(120, deltaX)), y: 0 }
              : { x: Math.max(0, deltaX), y: 0 };

      dismissOffsetRef.current = nextOffset;
      setDismissOffset(nextOffset);
   };

   const endDismissGesture = (event: PointerEvent<HTMLElement>) => {
      const gesture = dismissGestureRef.current;
      if (!gesture) return;

      event.currentTarget.releasePointerCapture(event.pointerId);
      const shouldClose =
         (gesture.mode === 'down' && dismissOffsetRef.current.y > 88) || (gesture.mode === 'side' && dismissOffsetRef.current.x > 76);
      const shouldSkipReferral = gesture.mode === 'referral' && dismissOffsetRef.current.x > 88;
      const shouldCancelReferral = gesture.mode === 'referral' && dismissOffsetRef.current.x < -88;

      dismissGestureRef.current = null;
      dismissOffsetRef.current = { x: 0, y: 0 };
      setDismissOffset({ x: 0, y: 0 });

      if (shouldSkipReferral) {
         setShowReferralStep(false);
         return;
      }

      // The code card was opened from the form: swiping it away goes back there, never out of the form.
      if (shouldCancelReferral) return setShowReferralStep(false);
      if (shouldClose) onClose();
   };

   // The first card of the form: "Let's connect", their payday, or the terms.
   const onFirstCard =
      !privacyConsent.needed &&
      (needsLoanAccessConnect ||
         !(
            isLoanAccessGated ||
            showJobStep ||
            showContactsStep ||
            papersStep ||
            showVideoAnswers ||
            showSecondContact ||
            showIncomeAsk ||
            showIncomeGate ||
            showSickStep ||
            showSocialStep ||
            showVideoCallStep ||
            showBorrowerContextStep ||
            (!showPaydayFirst && (showWhyNowStep || showFrontStep))
         ));

   return (
      <div
         className="fixed inset-0 z-[70] flex items-end justify-center overflow-hidden overscroll-contain bg-[#1f1b29]/32 sm:items-center sm:px-5 sm:py-6"
         // Close only on a tap on the dimmed backdrop itself. A document-wide "outside the form"
         // listener also fired on the form's own popups ("A little low for lenders"), toasts and the
         // location question — phones send a mousedown on every tap, so their buttons closed the
         // whole form instead of doing what they say.
         onMouseDown={(event) => {
            if (event.target === event.currentTarget) onBackdropPress?.();
         }}
      >
         <section
            ref={clickOutsideRef}
            className="relative mx-auto flex max-h-[94dvh] w-full max-w-[440px] flex-col overflow-hidden rounded-t-[28px] border border-[#e7e0ec] bg-[#fdfcfd] shadow-[0_24px_80px_rgba(44,19,82,0.18)] transition-transform duration-150 ease-out sm:max-h-[calc(100dvh-48px)] sm:rounded-[24px]"
            style={{ transform: `translate(${dismissOffset.x}px, ${dismissOffset.y}px)` }}
         >
            {!shouldShowReferralStep ? (
               <div
                  aria-label="Swipe right to close loan form"
                  className="absolute bottom-0 left-0 top-0 z-10 w-8 touch-none cursor-ew-resize select-none"
                  onPointerDown={(event) => startDismissGesture(event, 'side')}
                  onPointerMove={moveDismissGesture}
                  onPointerUp={endDismissGesture}
                  onPointerCancel={endDismissGesture}
                  role="presentation"
               />
            ) : null}
            <div className="pointer-events-none absolute left-1/2 top-2 z-20 h-1 w-11 -translate-x-1/2 rounded-full bg-[#cec6d7] sm:hidden" />
            <header
               // Above the cover: they can still close it.
               className={`${covered ? 'relative z-[31] ' : ''}flex touch-none cursor-grab select-none items-center justify-between px-5 active:cursor-grabbing ${
                  isLoanAccessGated || showContactsStep || showJobStep || showSocialStep || showSecondContact
                     ? 'bg-[#f3ecff] pb-0 pt-5 dark:bg-[#211735] sm:pt-3'
                     : 'border-b border-[#e7e0ec] pb-4 pt-6 sm:pt-4'
               }`}
               onPointerDown={(event) => startDismissGesture(event, 'down')}
               onPointerMove={moveDismissGesture}
               onPointerUp={endDismissGesture}
               onPointerCancel={endDismissGesture}
            >
               <div className={`flex min-w-0 items-center gap-md-1 pr-3${papersStep ? ' flex-1' : ''}`}>
                  {papersStep || showVideoAnswers || showSecondContact ? (
                     <>
                        <h2 className="sr-only">Before you send</h2>
                        {/* The papers step puts its progress here, above the swipe strip on the left edge: all of it takes a tap. */}
                        {papersStep ? <div className="relative z-[11] min-w-0 flex-1" ref={setPillSlot} /> : null}
                     </>
                  ) : showPaydayFirst &&
                  !shouldShowReferralStep &&
                  !isLoanAccessGated &&
                  !showJobStep &&
                  !showContactsStep &&
                  !showSocialStep &&
                  !showVideoCallStep ? (
                     <h2 className="text-[22px] font-[590] leading-[26px] tracking-[-0.44px] text-md-heading">Your payday</h2>
                  ) : frontStatement &&
                  showFrontStep &&
                  !shouldShowReferralStep &&
                  !isLoanAccessGated &&
                  !showJobStep &&
                  !showContactsStep &&
                  !showIncomeAsk &&
                  !showIncomeGate &&
                  !showSocialStep &&
                  !showVideoCallStep ? (
                     <h2 className="sr-only">Your last 30 days</h2>
                  ) : shouldShowReferralStep ? (
                     <h2 className="text-md-h6 text-md-heading">Invited by someone?</h2>
                  ) : isLoanAccessGated || showContactsStep || showJobStep || showSocialStep || showIncomeGate ? (
                     // These screens carry their own hippo hero + title (Figma style) — no duplicate header.
                     <h2 className="sr-only">
                        {showIncomeGate
                           ? 'Last step: your income'
                           : isLoanAccessPending
                             ? 'Almost there'
                             : showJobStep
                               ? 'Your job'
                               : showSocialStep
                                 ? 'More ways to reach you'
                                 : showContactsStep
                                   ? isExistingBorrower
                                      ? 'Add your Facebook and WhatsApp'
                                      : 'How can we reach you'
                                   : "Let's connect"}
                     </h2>
                  ) : showWhyNowStep && !showVideoCallStep && !showSocialStep && !showJobStep && !showContactsStep ? (
                     // The card carries its own "Why now?" title.
                     <h2 className="sr-only">Why now?</h2>
                  ) : showSickStep ? (
                     <h2 className="text-[22px] font-[590] leading-[26px] tracking-[-0.44px] text-md-heading">A few quick questions</h2>
                  ) : showVideoCallStep ? (
                     <h2 className="text-[22px] font-[590] leading-[26px] tracking-[-0.44px] text-md-heading">Schedule a video call</h2>
                  ) : showBorrowerContextStep ? (
                     <div className="min-w-0">
                        <h2 className="text-[22px] font-[590] leading-[26px] tracking-[-0.44px] text-md-heading">
                           How moo-lenders see you
                        </h2>
                        <p className="mt-1 text-[13px] font-normal leading-[18px] text-md-neutral-1200 [@media(max-height:640px)]:hidden">
                           Add practical context without sharing private details.
                        </p>
                     </div>
                  ) : (
                     <>
                        <h2 className="text-[22px] font-[590] leading-[26px] tracking-[-0.44px] text-md-heading">Set your loan terms</h2>
                        <InfoTooltip
                           activeTooltip={activeTooltip}
                           arrowClassName="right-[42px] top-[-5px] rotate-45"
                           iconClassName="h-[18px] w-[18px]"
                           iconSrc={termsTooltipIconSrc}
                           id="terms"
                           label="Explain setting loan terms"
                           panelClassName="right-[-40px] top-full mt-md-1"
                           setActiveTooltip={setActiveTooltip}
                        />
                     </>
                  )}
               </div>
               <button
                  aria-label="Close loan form"
                  onClick={(event) => {
                     event.stopPropagation();
                     onClose();
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  className="flex size-10 shrink-0 items-center justify-center rounded-full text-md-neutral-1200 transition duration-150 ease-out hover:bg-md-primary-100 hover:text-md-primary-1200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2 dark:text-[#f8f4ff] dark:hover:bg-[#2a2235] dark:hover:text-white dark:focus-visible:ring-offset-[#1b1525]"
                  type="button"
               >
                  <X aria-hidden="true" className="h-6 w-6" strokeWidth={2} />
               </button>
            </header>

            {showInviteLink && onFirstCard ? (
               <div className={`-mb-3 flex shrink-0 justify-end px-5 ${needsLoanAccessConnect ? 'bg-[#f3ecff] dark:bg-[#211735]' : ''}`}>
                  <button
                     className="min-h-[44px] text-[15px] font-semibold text-md-primary-1200 underline underline-offset-4 dark:text-[#c4b5fd]"
                     data-testid="loan-invite-link"
                     onClick={() => setShowReferralStep(true)}
                     type="button"
                  >
                     Have an invite code?
                  </button>
               </div>
            ) : null}
            {privacyConsent.needed ? (
               <PrivacyConsentCard
                  embedded
                  version={privacyConsent.version}
                  where="loan_request"
                  onDone={privacyConsent.done}
                  onNotNow={onClose}
               />
            ) : shouldShowReferralStep ? (
               <div
                  className="flex min-h-0 touch-pan-y flex-col gap-md-2 overflow-y-auto overscroll-contain p-md-2 text-md-b2 text-md-heading"
                  onPointerDown={(event) => startDismissGesture(event, 'referral')}
                  onPointerMove={moveDismissGesture}
                  onPointerUp={endDismissGesture}
                  onPointerCancel={endDismissGesture}
               >
                  <div className="flex items-start gap-md-2 rounded-md-lg border border-md-neutral-400 bg-[#faf7ff] p-md-2 dark:border-[#3a3046] dark:bg-[#241c30]">
                     <div className="flex min-w-0 flex-1 flex-col gap-md-1">
                        <span className="w-fit rounded-full bg-md-primary-100 px-md-2 py-md-0 text-md-b3 font-normal text-md-primary-900 dark:bg-[#3b2a5c] dark:text-[#d9c8ff]">
                           Optional
                        </span>
                        <div>
                           <h3 className="text-md-h6 font-medium leading-[26px] text-md-heading dark:text-[#f8f4ff]">
                              Have a referral code?
                           </h3>
                           <p className="mt-md-0 text-md-b3 font-normal leading-[20px] text-md-neutral-1200 dark:text-[#c9bfd6]">
                              Add it so we know who invited you.
                           </p>
                        </div>
                     </div>
                     <img
                        alt=""
                        aria-hidden="true"
                        className="-my-md-1 h-[112px] w-[112px] shrink-0 self-center object-contain"
                        src="/hippos/referral-boost.webp"
                     />
                  </div>

                  <label className="sr-only" htmlFor="referral-code">
                     Referral code
                  </label>
                  <div
                     className={`flex items-center gap-md-2 rounded-md-input border border-solid bg-md-neutral-100 px-md-3 py-md-1 shadow-md-card transition duration-150 ease-out focus-within:ring-2 ${
                        hasReferralCodeError
                           ? 'border-md-red-500 focus-within:ring-md-red-100'
                           : hasAppliedReferralCode
                             ? 'border-[#178447] focus-within:ring-[#d7f5df]'
                             : 'border-md-neutral-600 focus-within:border-md-primary-900 focus-within:ring-md-primary-100'
                     }`}
                  >
                     <Ticket
                        aria-hidden="true"
                        className={`h-6 w-6 shrink-0 ${hasReferralCodeError ? 'text-md-red-500' : 'text-md-primary-900'}`}
                        strokeWidth={1.7}
                     />
                     <input
                        className="min-w-0 flex-1 bg-transparent text-md-b1 font-normal text-md-heading placeholder:text-md-neutral-1200 focus:outline-none"
                        id="referral-code"
                        onChange={(event: ChangeEvent<HTMLInputElement>) => handleReferralCodeChange(event.target.value)}
                        placeholder="Enter code"
                        type="text"
                        value={referralCode}
                     />
                  </div>

                  {hasReferralCodeError ? (
                     <div className="rounded-md-md bg-md-red-100 px-md-2 py-md-1 text-md-b3 font-normal text-md-red-500 dark:bg-[#3a1a1f] dark:text-[#ff9aa5]">
                        {referralCodeError}
                     </div>
                  ) : appliedReferral ? (
                     <div className="flex items-center gap-md-1 rounded-md-md bg-[#eefbf2] px-md-2 py-md-1 text-md-b3 font-normal text-[#178447] dark:bg-[#12301f] dark:text-[#7be0a0]">
                        <CheckCircle aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
                        <span>
                           Code <span data-i18n-skip>{appliedReferral.code}</span> added. Thanks for telling us!
                        </span>
                     </div>
                  ) : friendInviteCode ? (
                     <div className="flex items-center gap-md-1 rounded-md-md bg-[#eefbf2] px-md-2 py-md-1 text-md-b3 font-normal text-[#178447] dark:bg-[#12301f] dark:text-[#7be0a0]">
                        <CheckCircle aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
                        <span>
                           Friend code <span data-i18n-skip>{friendInviteCode}</span> added. You both earn rewards when you repay.
                        </span>
                     </div>
                  ) : null}

                  <button
                     className="w-full rounded-md-lg bg-md-primary-1200 px-md-4 py-md-2 text-md-b1 font-medium text-md-neutral-100 transition duration-150 ease-out hover:bg-[#5200c8] active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-md-neutral-600 disabled:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
                     disabled={isApplyingReferralCode}
                     onClick={handleReferralPrimaryAction}
                     type="button"
                  >
                     {isApplyingReferralCode ? 'Checking code...' : referralPrimaryActionText}
                  </button>

                  {/* A code that is refused never holds them here. */}
                  {hasAppliedReferralCode ? null : (
                     <button
                        className="min-h-[44px] w-full text-center text-[16px] font-semibold text-[#594d65] dark:text-[#d9cfe8]"
                        onClick={() => setShowReferralStep(false)}
                        type="button"
                     >
                        Back
                     </button>
                  )}
               </div>
            ) : isLoanAccessPending ? (
               <LoanAccessPendingCard mode={connectMode} withEmma={hasReferral} userId={user.id} onClose={onClose} />
            ) : isLoanAccessRejected ? (
               <LoanAccessRejectedCard onClose={onClose} retryAt={user.loanAccessRetryAt} />
            ) : needsLoanAccessConnect ? (
               <ConnectStep
                  userId={user.id}
                  displayName={currentBorrowerDisplayName}
                  referralCode={appliedReferral?.code}
                  missedCall={loanAccessStatus === 'none' && Boolean(user.missedLastCall)}
                  mode={connectMode}
                  withEmma={hasReferral}
                  needsAbout={!user.incomeType}
                  renderAbout={({ onBack: aboutBack, onDone }) => (
                     <div className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-5 text-md-b2 text-md-heading">
                        {renderBioStep({
                           onBack: () => (bioPage === 2 ? setBioPage(1) : aboutBack()),
                           onContinue: () => void handleConnectAboutContinue(onDone),
                           submitLabel: 'Continue'
                        })}
                     </div>
                  )}
                  onBack={handleConnectBack}
                  onSubmitted={handleLoanAccessSubmitted}
               />
            ) : showJobStep ? (
               <JobStep initialValue={borrowerContext.profession ?? ''} onBack={handleJobStepBack} onSave={handleJobStepSave} />
            ) : showContactsStep ? (
               <ContactsStep
                  requireAllLines={!user.hasMessengerLink || !user.whatsappVerified}
                  userId={user.id}
                  source="loan_request"
                  onBack={handleContactsStepBack}
                  onContinue={handleContactsStepContinue}
                  isSubmitting={isSubmitting}
                  requireReminders={needsReminders}
                  intro={
                     needsReminders ? (
                        <ConnectHero
                           image={CONNECT_HIPPOS.hello}
                           subtitle="Turn on payment reminders so you never miss a due date."
                           title="One quick thing 💜"
                        />
                     ) : isExistingBorrower ? (
                        <ConnectHero
                           image={CONNECT_HIPPOS.hello}
                           subtitle={
                              <>
                                 Add your Facebook and WhatsApp so we can reach you. We also have a <b>$10 referral program</b> we&apos;d
                                 love to tell you about!
                              </>
                           }
                           title="So we can help you more 💜"
                        />
                     ) : undefined
                  }
               />
            ) : papersStep ? (
               <PapersStep
                  language={reasonLocale === 'fil' ? 'fil' : 'en'}
                  reason={papersReason(reason, keptSickAnswers(user.id, reason))}
                  amount={Number(loanAmount) || null}
                  repay={Number(totalRepaymentAmount) || null}
                  initial={papersStep}
                  person={user.id}
                  pillSlot={pillSlot}
                  onBack={() => setPapersStep(null)}
                  onKeepChecking={keepsChecking ? onClose : undefined}
                  // Only when the ID check really is what comes next.
                  verifyNext={verifyAtSubmit && !askedAfterPapers}
                  // The slide only where this really sends the request.
                  sendsNow={isVerified && !askedAfterPapers}
                  onSend={() => {
                     setPapersStep(null);
                     setGoingOn(true);
                     look(true);
                     // The income gate after this step reads the proof just sent, not the read from before it.
                     void papersAtOpen.refreshIncomeFacts().then(() => {
                        papersPassRef.current = true;
                        goOn();
                     });
                  }}
               />
            ) : showVideoAnswers ? (
               <VideoAnswersStep
                  context="loan"
                  language={reasonLocale === 'fil' ? 'fil' : 'en'}
                  onBack={() => setShowVideoAnswers(false)}
                  onDone={(answered) => {
                     videoAnswersDoneRef.current = true;
                     if (answered) videoQuestions.markDone();
                     setShowVideoAnswers(false);
                     // The papers were already checked on the way here.
                     papersPassRef.current = true;
                     setGoingOn(true);
                     look(true);
                     goOn();
                  }}
               />
            ) : showSecondContact ? (
               <SecondContactStep onAnswer={handleSecondContactAnswer} onBack={() => setShowSecondContact(false)} />
            ) : showIncomeAsk ? (
               <IncomeAskStep
                  language={reasonLocale === 'fil' ? 'fil' : 'en'}
                  // A proof older than the refresh window (data first) cannot be skipped.
                  required={INCOME_ASK_REQUIRED || incomeAsk.required === true}
                  fresh={incomeAsk.reason === 'refresh'}
                  onAdd={() => {
                     onLeaveForDocuments?.(true);
                     navigate(
                        `/documents?back=loan&amount=${encodeURIComponent(loanAmount)}&repay=${encodeURIComponent(totalRepaymentAmount)}`
                     );
                  }}
                  onSkip={() => {
                     incomeAskSkippedRef.current = true;
                     setShowIncomeAsk(false);
                     setGoingOn(true);
                     look(true);
                     goOn();
                  }}
               />
            ) : showIncomeGate ? (
               <div
                  className={`flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pt-5 text-md-b2 text-md-heading ${
                     incomeGate?.missing === 'waiting' ? '' : 'pb-5'
                  }`}
               >
                  <ConnectHero
                     image={incomeGate?.missing === 'waiting' ? CONNECT_HIPPOS.waiting : CONNECT_HIPPOS.cashout}
                     title={incomeGate?.missing === 'waiting' ? 'We have your paper' : 'Last step: your income'}
                     subtitle={incomeGate ? gateMessage(incomeGate) : undefined}
                  />
                  {/* Their paper waits to be read: what we hold from them, each with a tick, and nothing to send. */}
                  {incomeGate?.missing === 'waiting' ? (
                     <PapersWeHave
                        amount={Number(loanAmount) || null}
                        language={reasonLocale === 'fil' ? 'fil' : 'en'}
                        reason={papersReason(reason, keptSickAnswers(user.id, reason))}
                     />
                  ) : (
                     <p className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
                        Everything else is done. Send it and your loan request goes out by itself.
                     </p>
                  )}
                  {/* "OK" stays in view on a small phone: the other way out, the X, throws the filled request away. */}
                  <div
                     className={`mt-auto flex flex-col gap-1 ${
                        incomeGate?.missing === 'waiting' ? 'sticky bottom-0 z-10 -mx-5 bg-md-neutral-100 px-5 pb-5 pt-3' : 'pt-1'
                     }`}
                  >
                     {incomeGate?.missing === 'waiting' ? (
                        <PrimaryButton data-testid="paper-wait-ok" onClick={leaveWhilePaperWaits}>
                           OK
                        </PrimaryButton>
                     ) : (
                        <>
                           <PrimaryButton
                              onClick={() => {
                                 onLeaveForDocuments?.(true);
                                 navigate(
                                    `/documents?back=loan&amount=${encodeURIComponent(loanAmount)}&repay=${encodeURIComponent(totalRepaymentAmount)}`
                                 );
                              }}
                           >
                              Send proof of income
                           </PrimaryButton>
                           <GhostButton onClick={() => setIncomeGate(null)}>Change the amount</GhostButton>
                        </>
                     )}
                  </div>
               </div>
            ) : showSickStep ? (
               <SickStep
                  askWhatHappened={!mentionsSickness(reason)}
                  onBack={() => {
                     // Back to the form: they may write another reason, so nothing of this one is carried over.
                     dropKept('loan:sick');
                     setShowSickStep(false);
                  }}
                  onDone={handleSickStepDone}
               />
            ) : showSocialStep ? (
               <SocialHandlesStep initial={socialHandles} onContinue={handleSocialStepContinue} onBack={() => setShowSocialStep(false)} />
            ) : showVideoCallStep ? (
               <VideoCallStep
                  userId={user.id}
                  // A past call (e.g. one they missed) doesn't count: show the booking screen again.
                  requireUpcoming
                  onBack={handleVideoCallStepBack}
                  onContinue={handleVideoCallStepContinue}
                  isSubmitting={isSubmitting}
               />
            ) : showPaydayFirst ? (
               <div
                  className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-5 py-4 text-md-b2 text-md-heading"
                  data-testid="loan-payday-step"
               >
                  <p className="text-md-b2 font-normal text-md-neutral-1200">Your loan is due 2 days after, so your salary is in.</p>
                  <PaydayPicker known={false} noFixedDay={false} onNoFixedDay={() => pickPaydays([])} onPick={pickPaydays} paydays={[]} />
               </div>
            ) : showWhyNowStep ? (
               <WhyNowStep
                  question={whyNowQuestion}
                  onNext={(answer) => {
                     setPendingWhyNow(answer);
                     // A photo cannot be kept: then the card is asked once more after a reload.
                     writeKept('loan:answered-why', answer.photo ? null : answer);
                     setWhyNowAnswered(true);
                  }}
               />
            ) : showFrontStep ? (
               // ONE front step, required when the proof is stale (no "Not now" then).
               <div className="flex min-h-0 flex-1 flex-col" data-testid="loan-front-step">
                  {/* statement-step mount */}
                  {frontStatement && statementGate.state ? (
                     <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain" data-testid="statement-step">
                        <Suspense fallback={null}>
                           <StatementStep
                              context="loan_request"
                              lang={(reasonLocale as string) === 'fil' ? 'fil' : 'en'}
                              onDone={() => setStatementDone(true)}
                              state={statementGate.state}
                           />
                        </Suspense>
                     </div>
                  ) : (
                     <IncomeAskStep
                        language={reasonLocale === 'fil' ? 'fil' : 'en'}
                        required={INCOME_ASK_REQUIRED || incomeAsk.required === true}
                        fresh={incomeAsk.reason === 'refresh'}
                        onAdd={() => {
                           onLeaveForDocuments?.(false);
                           navigate(
                              `/documents?back=loan&amount=${encodeURIComponent(loanAmount)}&repay=${encodeURIComponent(totalRepaymentAmount)}`
                           );
                        }}
                        onSkip={() => {
                           // Said "Not now" here: not asked again at the send.
                           incomeAskSkippedRef.current = true;
                           setFrontStepDone(true);
                        }}
                     />
                  )}
               </div>
            ) : (
               <form
                  ref={formRef}
                  onSubmit={handleLoanFormSubmit}
                  className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-5 text-md-b2 text-md-heading"
               >
                  {showBorrowerContextStep ? (
                     renderBioStep({ onBack: handleBorrowerContextBack, onContinue: handleBorrowerContextContinue })
                  ) : whichLoanPending && whichLoanView ? (
                     // "Which loan do you want?" first (spec 6b); the fields below open once they choose.
                     <WhichLoanCard view={whichLoanView} onChoose={chooseWhichLoan} />
                  ) : (
                     <>
                        {changedElsewhere ? (
                           <p
                              className="text-pretty text-[15px] font-[590] leading-[20px] text-md-heading"
                              data-i18n-skip={reasonLocale === 'fil' ? true : undefined}
                              data-testid="loan-changed-elsewhere"
                           >
                              {reasonLocale === 'fil'
                                 ? 'Nabago o na-send na ang request na ito sa ibang phone o browser. I-check muna bago i-send.' // FIL: native check
                                 : 'This request was changed or sent on another phone or browser. Check it before you send.'}
                           </p>
                        ) : null}
                        {whichLoanView && whichLoanChoice ? (
                           <button
                              type="button"
                              className="w-fit text-md-b2 font-semibold text-md-primary-1200 underline-offset-2 hover:underline"
                              onClick={() => setWhichLoanChoice(null)}
                           >
                              ‹ {whichLoanView.back}
                           </button>
                        ) : null}
                        {showVerify ? (
                           <div
                              className={`flex shrink-0 items-center gap-md-2 overflow-hidden rounded-md-lg border border-md-neutral-400 bg-[#fff6d0] px-md-3 py-md-2 ${
                                 verifyNudge ? 'blocked-tap-attention' : ''
                              }`}
                              data-tour-target="loan-verification-card"
                              id="loan-verify-top"
                           >
                              <div className="flex min-w-0 max-w-[220px] flex-1 flex-col gap-md-1">
                                 <div className="flex flex-col gap-md-0">
                                    {formLocked && journey.step ? (
                                       <p className="text-md-b3 font-semibold uppercase tracking-wide text-[#92400e]">
                                          {awaitingApproval ? 'Waiting for team approval' : `Finish setting up · Step ${journey.step} of 3`}
                                       </p>
                                    ) : null}
                                    <p className="text-md-b2 font-medium text-md-primary-2000">
                                       {isPending ? verifyPendingTitle : verifyAtSubmit ? 'Last step: verify your ID' : journey.title}
                                    </p>
                                    <p className="text-md-b3 font-normal text-md-neutral-1400">
                                       {isPending
                                          ? verifyPendingBody
                                          : verifyAtSubmit
                                            ? "Fill in your request below. When you send it, you'll verify your ID — about 2 minutes, one time only."
                                            : journey.body}
                                    </p>
                                 </div>
                                 {verifyAtSubmit ? null : (
                                    <button
                                       onClick={isPending ? goToVerifyStatus : journey.go}
                                       className="w-fit rounded-[12px] bg-md-primary-1200 px-md-2 py-md-1 text-md-b2 font-semibold text-md-neutral-100 transition duration-150 ease-out hover:bg-[#5200c8] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
                                       type="button"
                                    >
                                       {isPending ? (
                                          verifyPendingCta
                                       ) : (
                                          <>
                                             {journey.cta}
                                             <span aria-hidden="true"> →</span>
                                          </>
                                       )}
                                    </button>
                                 )}
                              </div>
                              <img
                                 alt=""
                                 aria-hidden="true"
                                 className="h-[86px] w-[96px] shrink-0 object-contain"
                                 src="/hippos/welcome.webp"
                              />
                           </div>
                        ) : null}
                        {!isPending ? verifyModal : null}
                        {topNotice}

                        {/* Locked until verified: visible (so they see what they're working toward) but
                            greyed out; a tap anywhere on it says why, right there, with the button to their next step. */}
                        <div className="relative">
                           <div
                              aria-disabled={formLocked || undefined}
                              className={
                                 formLocked
                                    ? 'pointer-events-none flex select-none flex-col gap-5 opacity-50 grayscale'
                                    : 'flex flex-col gap-5'
                              }
                              inert={formLocked || undefined}
                           >
                              {idLoanRules ? (
                                 <IdLoanTermsFields
                                    clearError={(key) => setTermErrors((prev) => ({ ...prev, [key]: undefined }))}
                                    lang={idLang}
                                    limitAmount={limitAmount}
                                    loanAmount={loanAmount}
                                    onPickDate={selectCalendarDate}
                                    rules={idLoanRules}
                                    selectedDate={selectedDate}
                                    setLoanAmount={setLoanAmount}
                                    setTotalRepaymentAmount={setTotalRepaymentAmount}
                                    repayIdr={repayIdr}
                                    setRepayIdr={setRepayIdr}
                                    usdIdrRate={usdIdrRate}
                                    isRateLoading={isUsdIdrRateLoading}
                                    termErrors={termErrors}
                                    todayDate={todayDate}
                                 />
                              ) : (
                                 <>
                                    <div className="flex flex-col gap-md-1" data-tour-target="loan-borrow-amount">
                                       <div className="flex items-center justify-between gap-md-2">
                                          <label className="text-md-b2 font-[590] text-md-heading" htmlFor="borrow-amount">
                                             Borrow Amount
                                          </label>
                                          <div className="flex items-center gap-md-0 rounded-md-md bg-md-primary-100 px-md-1 py-md-0 text-md-b3 font-normal text-[#3e0a88] dark:border dark:border-[#7c4ed8]/40 dark:bg-[#2a1740] dark:text-[#f8f4ff]">
                                             {creditInUse ? (
                                                <span>Left to borrow: ${limitAmount || '0'}</span>
                                             ) : (
                                                <span>Current Limit: ${limitAmount || '0'}</span>
                                             )}
                                             <InfoTooltip
                                                activeTooltip={activeTooltip}
                                                arrowClassName="left-1/2 top-[-5px] -translate-x-1/2 rotate-45"
                                                iconClassName="h-4 w-4"
                                                id={creditInUse ? 'left' : 'limit'}
                                                label="Explain current borrow limit"
                                                panelClassName="right-0 top-full mt-md-1"
                                                setActiveTooltip={setActiveTooltip}
                                             />
                                          </div>
                                       </div>
                                       <div
                                          className={`flex items-center ${inputShellClass} ${termErrors.amount ? '!border-md-red-500' : amountValid ? '!border-md-primary-900' : ''}`}
                                       >
                                          <UsdcAmountChip amount={loanAmount} />
                                          <input
                                             onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                                // Whole cents only: a lender's wallet sends 2-decimal amounts, so a
                                                // sub-cent request could never be funded. Commas are thousands
                                                // separators ("1,000"), so they're dropped.
                                                const next = e.target.value.replace(/,/g, '');
                                                if (!/^\d*(\.\d{0,2})?$/.test(next)) return;
                                                setLoanAmount(next);
                                                if (termErrors.amount) setTermErrors((prev) => ({ ...prev, amount: undefined }));
                                             }}
                                             onFocus={scrollFieldIntoView}
                                             onBlur={() => {
                                                // Say it when they leave the field, not after they tap Make Your Request.
                                                // Deferred: blur fires before the tap that caused it lands, and the
                                                // message pushing the form down would make that tap miss its button.
                                                const value = Number(loanAmount);
                                                if (loanAmount && Number.isFinite(value) && value > limitAmount) {
                                                   window.setTimeout(
                                                      () =>
                                                         setTermErrors((prev) => ({
                                                            ...prev,
                                                            amount: overLimitText
                                                         })),
                                                      250
                                                   );
                                                } else if (loanAmount && whichLoanView && isAboveSmallCap(value, smallCap)) {
                                                   const lessThan = `${whichLoanView.lessThan}.`;
                                                   window.setTimeout(() => setTermErrors((prev) => ({ ...prev, amount: lessThan })), 250);
                                                }
                                             }}
                                             className="min-w-0 flex-1 bg-transparent px-md-3 py-md-2 text-md-b1 font-normal text-md-heading placeholder:text-md-neutral-1200 focus:outline-none"
                                             id="borrow-amount"
                                             inputMode="decimal"
                                             placeholder="Set your desired amount"
                                             type="text"
                                             value={loanAmount}
                                          />
                                       </div>
                                       {termErrors.amount ? (
                                          <FieldError
                                             message={termErrors.amount}
                                             more={termErrors.amount === overLimitText ? 'Type a smaller amount.' : undefined}
                                          />
                                       ) : null}
                                       {!termErrors.amount && overTwoMonths ? (
                                          // Before they fill in the rest: over $20 the history is two months.
                                          <p className="text-md-b3 font-medium text-md-heading" data-testid="amount-two-months">
                                             {TWO_MONTHS_COPY[reasonLocale === 'fil' ? 'fil' : 'en'].amount(papersAtOpen.twoMonthsOver ?? 0)}
                                          </p>
                                       ) : null}
                                       {!termErrors.amount && incomeGateNow && !incomeGateNow.ok && !paperWaits ? (
                                          // Said up front, so the last step isn't a surprise. Not "$100+ needs…": that
                                          // read as "only big loans need it" when proof of income starts at $40.
                                          <p className="text-md-b3 font-medium text-md-heading">
                                             This amount needs proof of income — the last step.
                                          </p>
                                       ) : null}
                                       <div className="flex justify-end gap-md-1 text-md-b3 font-normal text-md-neutral-1200">
                                          <InfoTooltip
                                             activeTooltip={activeTooltip}
                                             iconClassName="h-4 w-4"
                                             iconStrokeWidth={1.35}
                                             id="usdc"
                                             label="Explain USDC loans"
                                             panelClassName="left-1/2 top-full mt-md-1 -translate-x-1/2"
                                             setActiveTooltip={setActiveTooltip}
                                          />
                                          <span>All loans are issued and repaid in USDC.</span>
                                       </div>
                                    </div>

                                    {/* Fixed terms (2026-11-25): the original two fields, prefilled and locked — 10% on top,
                               due in 30 days (George: "I just wanted it prefilled"). The amount is the only choice. */}
                                    <div className="flex flex-col gap-md-1" data-tour-target="loan-repayment-amount">
                                       <label className="text-md-b2 font-[590] text-md-heading" htmlFor="repayment-amount">
                                          You pay back
                                       </label>
                                       {/* Ours to work out, so it does not look like a box to fill in: 9 people tapped it, 22 times (Dec 2026). */}
                                       <input
                                          readOnly
                                          aria-readonly="true"
                                          className="w-full border-0 bg-transparent p-0 text-[22px] font-semibold leading-[28px] text-md-heading focus:outline-none"
                                          tabIndex={-1}
                                          id="repayment-amount"
                                          type="text"
                                          value={fixedTermTotal ? (fixedTermTotal - feeDiscount).toFixed(2) : ''}
                                       />
                                       {/* It follows from the amount: never asked for on its own. */}
                                       {termErrors.repayment && !termErrors.amount ? <FieldError message={termErrors.repayment} /> : null}
                                       {fixedTermTotal && Number(loanAmount) > 0 ? (
                                          <>
                                             <PayBackLine amount={Number(loanAmount)} total={fixedTermTotal - feeDiscount} />
                                             <OldLoanLine
                                                agreed={extraAgreed}
                                                extra={splitOn ? 0 : oldLoanExtra}
                                                total={fixedTermTotal - feeDiscount}
                                             />
                                             <FeeDiscountLine amount={Number(loanAmount)} total={fixedTermTotal} discount={feeDiscount} />
                                          </>
                                       ) : null}
                                    </div>

                                    {asksPayday ? (
                                       <PaydayPicker
                                          error={termErrors.salary}
                                          known={paydayKnown}
                                          noFixedDay={paydayNoFixed}
                                          onNoFixedDay={() => pickPaydays([])}
                                          onPick={pickPaydays}
                                          paydays={paydays}
                                       />
                                    ) : null}

                                    <div className="flex flex-col gap-md-1" data-tour-target="loan-repayment-date">
                                       <label className="text-md-b2 font-[590] text-md-heading" htmlFor="repaymentDate">
                                          Set Repayment Date
                                       </label>
                                       <RepayDateField
                                          bestDays={paydayDueDays}
                                          day={shownDay}
                                          filledDay={fixedTermDate}
                                          id="repaymentDate"
                                          invalid={Boolean(termErrors.date)}
                                          justFilled={justFilled > 0}
                                          noDays={noDays}
                                          onOpen={openDateCalendar}
                                          onUse={pickDay}
                                          paydays={paydayKnown ? paydays : []}
                                          suggestion={paydaySuggestion}
                                          todayDay={today}
                                          usualDay={!paydayDue && selectedDate === fixedTermDate ? plainTermDate : undefined}
                                       >
                                          {termErrors.date ? <FieldError message={termErrors.date} /> : null}
                                          {oldDay ? (
                                             <p
                                                className="text-pretty text-[14px] font-[590] leading-[19px] text-md-heading"
                                                data-i18n-skip={reasonLocale === 'fil' ? true : undefined}
                                                data-testid="loan-old-day"
                                                ref={oldDayNote}
                                             >
                                                {reasonLocale === 'fil'
                                                   ? `${dayMonthOf(oldDay)} ang pinili mo dati. Hindi na puwede ang araw na iyon, kaya bago na ito.` // FIL: native check
                                                   : `You picked ${dayMonthOf(oldDay)} before. That day no longer works, so this is a new one.`}
                                             </p>
                                          ) : null}
                                       </RepayDateField>
                                       {paydaySuggestion ? null : (
                                          <p className="text-md-b3 font-normal leading-[18px] text-md-neutral-1200">
                                             On time = probably a bigger limit next time.
                                          </p>
                                       )}
                                    </div>

                                    {splitAvailable ? (
                                       <div className="flex flex-col gap-md-1" data-tour-target="loan-pay-in-parts">
                                          <span className="text-md-b2 font-[590] text-md-heading">How will you pay it back?</span>
                                          <div
                                             className="grid grid-cols-2 gap-md-1"
                                             role="radiogroup"
                                             aria-label="How will you pay it back?"
                                          >
                                             {[
                                                {
                                                   on: false,
                                                   title: 'All at once',
                                                   lines: tiles ? [`$${tiles.once.toFixed(2)} · ${dayWords.day(selectedDate)}`] : []
                                                },
                                                {
                                                   on: true,
                                                   title: 'In 2 parts',
                                                   lines: tiles
                                                      ? tiles.parts.map((part) => `$${part.amount.toFixed(2)} · ${dayWords.day(part.due)}`)
                                                      : []
                                                }
                                             ].map((option) => {
                                                const active = payInParts === option.on;
                                                return (
                                                   <button
                                                      key={option.title}
                                                      type="button"
                                                      role="radio"
                                                      aria-checked={active}
                                                      onClick={() => setPayInParts?.(option.on)}
                                                      className={`flex min-h-[56px] flex-col items-start justify-center rounded-md-input border px-md-2 py-md-1 text-left transition active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 ${
                                                         active
                                                            ? 'border-md-primary-900 bg-md-primary-100'
                                                            : 'border-md-neutral-700 bg-md-neutral-100'
                                                      }`}
                                                   >
                                                      <span
                                                         className={`text-md-b2 font-semibold ${active ? 'text-md-primary-1200' : 'text-md-heading'}`}
                                                      >
                                                         {option.title}
                                                      </span>
                                                      {option.lines.map((line) => (
                                                         <span
                                                            className="text-md-b3 font-normal tabular-nums leading-[18px] text-md-neutral-1200"
                                                            data-i18n-skip
                                                            key={line}
                                                         >
                                                            {line}
                                                         </span>
                                                      ))}
                                                   </button>
                                                );
                                             })}
                                          </div>
                                          {payInParts && tiles?.part1Moved ? (
                                             <p
                                                className="text-pretty text-md-b2 font-medium text-md-heading"
                                                data-i18n-skip
                                                data-testid="repay-part-1"
                                             >
                                                {dayWords.movedPart1(tiles.part1Moved, tiles.parts[0].due)}
                                             </p>
                                          ) : null}
                                       </div>
                                    ) : null}
                                 </>
                              )}

                              <div className="flex flex-col gap-md-1" data-tour-target="loan-reason">
                                 <label className="text-md-b2 font-[590] text-md-heading" htmlFor="reason">
                                    Reason for Borrowing
                                 </label>
                                 <div
                                    className={`${inputShellClass} flex flex-col px-md-3 py-md-2 ${termErrors.reason ? '!border-md-red-500' : reasonValid ? '!border-md-primary-900' : ''}`}
                                 >
                                    <textarea
                                       ref={reasonTextareaRef}
                                       aria-describedby="reason-count"
                                       aria-invalid={termErrors.reason ? true : undefined}
                                       maxLength={REASON_MAX_LENGTH}
                                       onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
                                          setReason(e.target.value);
                                          if (termErrors.reason) setTermErrors((prev) => ({ ...prev, reason: undefined }));
                                       }}
                                       onFocus={scrollFieldIntoView}
                                       className="min-h-[48px] resize-none overflow-hidden bg-transparent text-md-b1 font-normal text-md-heading placeholder:text-md-neutral-1200 focus:outline-none"
                                       id="reason"
                                       placeholder="Why do you need this loan? Write in English."
                                       rows={1}
                                       value={reason}
                                    />
                                    {/* The verdict arrives asynchronously, so announce it — a screen-reader
                                  user would otherwise never learn the reason was flagged. */}
                                    <div className="mt-md-2 flex items-start justify-between gap-md-2 text-md-b3 font-normal leading-[18px] text-md-neutral-1200 select-none">
                                       <div aria-live="polite" className="min-w-0">
                                       {(() => {
                                          // A red error below is already saying it — don't say it twice in
                                          // two colours.
                                          if (termErrors.reason) return <span />;
                                          // While short, the count on the right says what is missing; this keeps the other half of the rule.
                                          if (reasonLength(reason) > 0 && !reasonMeetsLength) return <span>Write in English.</span>;
                                          if (reasonMeetsLength) {
                                             // Offline shape check first (instant), then whatever the
                                             // effort check came back with. The tick only appears once
                                             // both have actually passed it.
                                             // The AI's hint, when it has one, explains in the borrower's app
                                             // language; prefer it over the offline check's English line.
                                             const weakHint =
                                                liveReasonCheck.status === 'weak' && liveReasonCheck.hint
                                                   ? liveReasonCheck.hint
                                                   : !reasonQuality.ok
                                                     ? reasonQuality.hint
                                                     : liveReasonCheck.status === 'weak'
                                                       ? 'Add a bit more detail so moo-lenders understand the need.'
                                                       : '';
                                             if (weakHint) {
                                                return (
                                                   <span className="inline-flex items-start gap-1.5 font-medium text-[#92400e]">
                                                      <TriangleAlert
                                                         className="mt-[1px] size-4 shrink-0"
                                                         strokeWidth={2}
                                                         aria-hidden="true"
                                                      />
                                                      {weakHint}
                                                   </span>
                                                );
                                             }
                                             // Couldn't reach the check — say nothing rather than tick
                                             // text nobody judged. Submit still works; the gate there
                                             // fails open too.
                                             if (liveReasonCheck.status === 'unavailable' || liveReasonCheck.status === 'pending') {
                                                return <span>Short and specific helps moo-lenders trust it.</span>;
                                             }
                                             if (liveReasonCheck.status === 'reviewing') {
                                                return <span className="font-medium text-md-neutral-1200">Taking a closer look…</span>;
                                             }
                                             if (liveReasonCheck.status !== 'ok') {
                                                return <span className="font-medium text-md-neutral-1200">Checking your reason…</span>;
                                             }
                                             return (
                                                <span className="inline-flex items-center gap-1 font-medium text-md-primary-1200">
                                                   <Check className="size-4 shrink-0" strokeWidth={2.6} aria-hidden="true" />
                                                   Looks good
                                                </span>
                                             );
                                          }
                                          // Lenders are in the US and EU, so the ask is stated up front
                                          // rather than sprung on the borrower after 40 characters.
                                          return (
                                             <span>
                                                At least 40 characters, in English — short and specific helps moo-lenders trust it.
                                             </span>
                                          );
                                       })()}
                                       </div>
                                       {/* What is missing, then a quiet tick (gone once the real one or a hint shows), then what still fits. */}
                                       <span className="shrink-0 font-medium tabular-nums" id="reason-count">
                                          {reasonLength(reason) === 0 || termErrors.reason ? null : !reasonMeetsLength ? (
                                             <span className="text-md-primary-1200">
                                                <LettersMissingLabel count={reasonMissing(reason)} />
                                             </span>
                                          ) : reasonLeft(reason) !== null ? (
                                             <LettersLeftLabel count={reasonLeft(reason) ?? 0} />
                                          ) : reasonQuality.ok && liveReasonCheck.status !== 'weak' && liveReasonCheck.status !== 'ok' ? (
                                             <>
                                                <Check aria-hidden="true" className="size-4" strokeWidth={2.2} />
                                                <span className="sr-only">Long enough</span>
                                             </>
                                          ) : null}
                                       </span>
                                    </div>
                                    {termErrors.reason ? (
                                       <div
                                          role="alert"
                                          className="mt-md-1 flex items-start gap-1.5 text-md-b3 font-medium leading-[18px] text-md-red-500"
                                       >
                                          <TriangleAlert className="mt-[1px] size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                                          <span>{termErrors.reason}</span>
                                       </div>
                                    ) : null}
                                    {(() => {
                                       // A ready-to-post rewrite built from their own words. One tap uses it.
                                       // Never the English translation of a non-English reason: writing it in
                                       // English themselves is part of the screening (lenders only read English),
                                       // and a one-tap translation let someone who can't write English through.
                                       const suggestion =
                                          liveReasonCheck.category !== 'not_english' &&
                                          liveReasonCheck.suggestion &&
                                          liveReasonCheck.suggestion.trim() !== reason.trim()
                                             ? liveReasonCheck.suggestion
                                             : '';
                                       const suggestionRow = suggestion ? (
                                          <div className="mt-1.5 flex items-start justify-between gap-md-2 rounded-md-md bg-md-primary-100 px-md-2 py-md-1 dark:bg-[#281b35]">
                                             <p className="min-w-0 text-md-b3 leading-[18px] text-md-heading">
                                                <span className="font-semibold text-md-primary-1200">Try this: </span>
                                                {suggestion}
                                             </p>
                                             <button
                                                type="button"
                                                onClick={() => {
                                                   setReason(suggestion);
                                                   if (termErrors.reason) setTermErrors((prev) => ({ ...prev, reason: undefined }));
                                                }}
                                                className="shrink-0 rounded-full bg-md-primary-1200 px-md-2 py-0.5 text-md-b3 font-semibold text-md-neutral-100 transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900"
                                             >
                                                Use this
                                             </button>
                                          </div>
                                       ) : null;
                                       const helpLink = (
                                          <div className="mt-1.5 pl-[22px]">
                                             <AskSupportButton
                                                variant="link"
                                                label={
                                                   liveReasonCheck.category === 'not_english' || reasonQuality.code === 'not-english'
                                                      ? 'Message us to help write this in English'
                                                      : 'Message us for help wording this'
                                                }
                                                topic={`Please help me word my loan reason: "${reason}"`}
                                             />
                                          </div>
                                       );

                                       if (reasonWarning) {
                                          return (
                                             <div className="mt-md-1 border-t border-[#f0c98a] pt-md-1">
                                                <div className="flex items-start gap-1.5 text-md-b3 font-medium leading-[18px] text-[#92400e]">
                                                   <TriangleAlert className="mt-[1px] size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                                                   <span>{reasonWarning}</span>
                                                </div>
                                                {suggestionRow}
                                                {helpLink}
                                             </div>
                                          );
                                       }
                                       // The hint is already in the counter row above; add the way out.
                                       if (reasonQuality.code === 'not-english' || liveReasonCheck.status === 'weak') {
                                          return (
                                             <>
                                                {suggestionRow}
                                                {helpLink}
                                             </>
                                          );
                                       }
                                       // Passed, with advice: optional, never blocking.
                                       if (
                                          liveReasonCheck.status === 'ok' &&
                                          liveReasonCheck.category === 'tip' &&
                                          (liveReasonCheck.hint || suggestion)
                                       ) {
                                          return (
                                             <>
                                                {liveReasonCheck.hint ? (
                                                   <p className="mt-md-1 text-md-b3 leading-[18px] text-md-neutral-1200">
                                                      <span className="font-semibold">Tip: </span>
                                                      {liveReasonCheck.hint}
                                                   </p>
                                                ) : null}
                                                {suggestionRow}
                                             </>
                                          );
                                       }
                                       return null;
                                    })()}
                                 </div>
                                 {/* An example to read, never a button: nothing is written for them. English in every language, because the answer is. */}
                                 {reason || formLocked ? null : (
                                    <p className="text-md-b3 leading-[18px] text-md-neutral-1200" data-testid="reason-example">
                                       <span>Like this:</span>{' '}
                                       <span data-i18n-skip lang="en">
                                          I need {inPhilippines ? '₱800' : '$15'} for my son’s school fees due on Friday.
                                       </span>
                                    </p>
                                 )}
                              </div>
                           </div>
                           {formLocked ? (
                              <LockedFormTap onTap={() => trackLoanFormRule('loan_form_locked_tap', { stage: journey.stage })} why={lockedWhy}>
                                 <button
                                    className="min-h-[44px] w-fit rounded-[12px] bg-md-primary-1200 px-md-3 text-md-b2 font-semibold text-md-neutral-100 transition duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
                                    onClick={journey.go}
                                    type="button"
                                 >
                                    {journey.cta}
                                    <span aria-hidden="true"> →</span>
                                 </button>
                              </LockedFormTap>
                           ) : null}
                        </div>

                        {/* Unverified borrowers used to meet a grey button that did nothing when
                            tapped — the only explanation was the yellow card scrolled far above.
                            Say it here, where the tap happens, with the way out attached. */}
                        {!isVerified ? (
                           <div
                              className={`flex flex-col gap-md-1 rounded-md-lg border border-[#f0c98a] bg-[#fff6d0] px-md-3 py-md-2 ${
                                 verifyNudge ? 'blocked-tap-attention' : ''
                              }`}
                              id="loan-verify-blocker"
                           >
                              <div className="flex items-start gap-1.5 text-md-b3 font-medium leading-[18px] text-[#92400e]">
                                 <TriangleAlert className="mt-[1px] size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                                 <span>
                                    {isPending
                                       ? verifyPendingNote
                                       : verifyAtSubmit
                                         ? "When you send this, you'll verify your ID (about 2 minutes). What you typed is kept."
                                         : lockedWhy}
                                 </span>
                              </div>
                              {verifyAtSubmit ? null : (
                                 <button
                                    className="w-fit rounded-[12px] bg-md-primary-1200 px-md-2 py-md-1 text-md-b2 font-semibold text-md-neutral-100 transition duration-150 ease-out hover:bg-[#5200c8] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2"
                                    onClick={isPending ? goToVerifyStatus : journey.go}
                                    type="button"
                                 >
                                    {isPending ? (
                                       verifyPendingCta
                                    ) : (
                                       <>
                                          {journey.cta}
                                          <span aria-hidden="true"> →</span>
                                       </>
                                    )}
                                 </button>
                              )}
                           </div>
                        ) : null}
                        {idNoRate ? (
                           <p className="text-center text-md-b3 font-medium text-md-red-500" id="loan-id-no-rate" role="status">
                              {isUsdIdrRateLoading
                                 ? idLang === 'id'
                                    ? 'Memuat kurs rupiah…'
                                    : 'Loading the rupiah rate…'
                                 : ID_NO_RATE_TEXT[idLang]}
                           </p>
                        ) : null}
                        {/* Deliberately not aria-disabled: the button *does* act — it explains why it
                            can't submit yet. Point screen readers at that explanation instead. */}
                        {/* Stays on the screen: on a small phone it was under the fold and nothing said so. Not while the keyboard is up. */}
                        <div
                           className="sticky -bottom-5 z-10 -mx-5 -mb-5 bg-md-neutral-100 px-5 pb-4 pt-3 [@media(max-height:430px)]:static"
                           data-testid="loan-form-main"
                        >
                        {sendsNow ? (
                           <SlideAcross
                              busy={working}
                              button="Send request"
                              doing="Sending your request…"
                              label="Slide to send your request"
                              onGo={() => submitHandlerRef.current?.({ preventDefault: () => {} } as FormEvent<HTMLFormElement>)}
                              onTry={(end) => trackLoanFormRule('loan_send_slide', { at: 'terms', end })}
                              testId="loan-send"
                           />
                        ) : (
                        <button
                           aria-describedby={idNoRate ? 'loan-id-no-rate' : isVerified ? undefined : 'loan-verify-blocker'}
                           className={`w-full rounded-md-lg px-md-4 py-md-3 text-md-b1 font-medium text-md-neutral-100 ${
                              (isVerified || verifyAtSubmit) && !idNoRate
                                 ? 'bg-md-primary-1200 transition duration-150 ease-out hover:bg-[#5200c8] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2'
                                 : 'bg-md-neutral-600'
                           } ${verifyNudge ? 'blocked-tap-shake' : ''}`}
                           type="submit"
                           aria-busy={working || undefined}
                           disabled={working || idNoRate}
                        >
                           {working ? (
                              <span className="flex items-center justify-center gap-2">
                                 <Loader2 aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" />
                                 <span>{isSubmitting ? 'Sending your request…' : 'Checking...'}</span>
                              </span>
                           ) : verifyAtSubmit && idCheckReached ? (
                              'Verify ID & send request'
                           ) : (
                              'Make Your Request'
                           )}
                        </button>
                        )}
                        </div>
                     </>
                  )}
               </form>
            )}
            {showStepProgress ? (
               <div className="shrink-0 border-t border-md-neutral-400 bg-md-neutral-100 px-md-3 py-md-2">
                  <StepDots steps={requestSteps} current={currentStep} />
               </div>
            ) : null}
            {covered ? <SendingCover doing={isSubmitting ? 'Sending your request…' : 'Getting your request ready…'} /> : null}
         </section>
         {isIdLoan ? null : (
            <RepayDaySheet
               bestDays={paydayDueDays}
               fieldId="repaymentDate"
               maxDay={pickMaxDate}
               minDay={pickMinDate}
               noDays={noDays}
               onClose={closeDateCalendar}
               onUse={pickDay}
               open={isCalendarOpen}
               paydays={paydayKnown ? paydays : []}
               selected={shownDay}
               todayDay={today}
            />
         )}
         {isIdLoan && isCalendarOpen ? (
            <div
               aria-label="Choose repayment date"
               aria-modal="true"
               className="fixed inset-0 z-[90] flex items-center justify-center bg-[#1f1b29]/20 px-[21px]"
               onClick={() => setIsCalendarOpen(false)}
               onClickCapture={(event) => {
                  if (Date.now() - calendarOpenedAt.current < CALENDAR_SETTLE_MS) event.stopPropagation();
               }}
               onMouseDown={(event) => event.stopPropagation()}
               role="dialog"
            >
               <div
                  className="w-[292px] rounded-md-input border border-md-neutral-600 bg-md-neutral-100 p-md-2 shadow-[0_12px_28px_rgba(20,18,24,0.18)]"
                  onClick={(event) => event.stopPropagation()}
                  onMouseDown={(event) => event.stopPropagation()}
               >
                  <div className="mb-md-1 flex items-center justify-between">
                     <button
                        aria-label="Previous month"
                        className="rounded-md-md p-md-0 text-md-neutral-1200 transition duration-150 ease-out hover:bg-md-primary-100 hover:text-md-primary-1200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900"
                        onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1))}
                        type="button"
                     >
                        <ChevronLeft aria-hidden="true" className="h-5 w-5" />
                     </button>
                     <p className="text-md-b2 font-medium text-md-heading">
                        {calendarMonth.toLocaleString(undefined, { month: 'long', year: 'numeric' })}
                     </p>
                     <button
                        aria-label="Next month"
                        className="rounded-md-md p-md-0 text-md-neutral-1200 transition duration-150 ease-out hover:bg-md-primary-100 hover:text-md-primary-1200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900"
                        onClick={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1))}
                        type="button"
                     >
                        <ChevronRight aria-hidden="true" className="h-5 w-5" />
                     </button>
                  </div>
                  <DayPicker
                     mode="single"
                     month={calendarMonth}
                     onMonthChange={setCalendarMonth}
                     selected={selectedCalendarDate}
                     onSelect={selectCalendarDate}
                     disabled={{ before: todayDate, after: maxLoanDate }}
                     fixedWeeks
                     showOutsideDays
                     components={{ Nav: EmptyCalendarNav }}
                     classNames={{
                        root: 'text-md-heading',
                        month_caption: 'hidden',
                        nav: 'hidden',
                        month_grid: 'w-full border-collapse',
                        weekdays: 'grid grid-cols-7',
                        weekday: 'py-md-0 text-center text-md-b4 font-normal text-md-neutral-1200',
                        week: 'grid grid-cols-7',
                        day: 'grid place-items-center p-[1px]',
                        day_button:
                           'grid h-9 w-9 place-items-center rounded-md-md text-md-b3 font-normal text-md-heading transition duration-150 ease-out hover:bg-md-primary-100 hover:text-md-primary-1200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900',
                        selected: '[&>button]:bg-md-primary-1200 [&>button]:text-md-neutral-100',
                        today: '[&>button]:border [&>button]:border-md-primary-900',
                        outside: '[&>button]:text-md-neutral-600',
                        disabled: '[&>button]:cursor-not-allowed [&>button]:text-md-neutral-600 [&>button]:opacity-40'
                     }}
                  />
               </div>
            </div>
         ) : null}
         {returnNudge ? (
            <div
               aria-modal="true"
               className="fixed inset-0 z-[70] flex items-center justify-center bg-[#12071f]/50 px-5 backdrop-blur-[2px]"
               onClick={() => setReturnNudge(null)}
               role="dialog"
            >
               <div
                  className="flex w-full max-w-[380px] flex-col gap-4 rounded-[20px] bg-white p-5 text-center"
                  onClick={(e) => e.stopPropagation()}
               >
                  <img alt="" aria-hidden="true" className="mx-auto size-20 object-contain" src="/hippos/thumb-up.webp" />
                  <div className="flex flex-col gap-2">
                     <p className="text-[19px] font-bold text-[#2d2438]">A little low for moo-lenders</p>
                     <p className="text-[15px] leading-[21px] text-[#594d65]">
                        {returnNudge.months <= 1
                           ? `For $${Number(loanAmount).toFixed(2)} over a month or less, moo-lenders usually look for at least`
                           : `For $${Number(loanAmount).toFixed(2)} over about ${Math.round(returnNudge.months * 10) / 10} months, moo-lenders usually look for at least`}{' '}
                        <b>${returnNudge.amount.toFixed(2)}</b>{' '}
                        <span>back — about 10% a month. Requests below that rarely get funded.</span>
                     </p>
                  </div>
                  <button
                     className="w-full rounded-full bg-[#6b55f7] px-4 py-3 text-[16px] font-semibold text-white"
                     onClick={() => {
                        setTotalRepaymentAmount(String(returnNudge.amount));
                        setReturnNudge(null);
                     }}
                     type="button"
                  >
                     {`Use $${returnNudge.amount.toFixed(2)}`}
                  </button>
                  <button
                     className="w-full rounded-full px-4 py-2 text-[15px] font-semibold text-[#6b55f7]"
                     onClick={() => {
                        returnAckRef.current = returnNudge.key;
                        setReturnNudge(null);
                        handleLoanFormSubmit({ preventDefault: () => {} } as FormEvent<HTMLFormElement>);
                     }}
                     type="button"
                  >
                     {`Keep $${Number(totalRepaymentAmount).toFixed(2)} and send`}
                  </button>
               </div>
            </div>
         ) : null}
         <AvatarUploadModal
            currentAvatar={user.avatarUrl}
            currentAvatarBackground={user.avatarBackground}
            isOpen={showBorrowerAvatarModal}
            isSaving={isSavingBorrowerAvatar}
            onClose={() => setShowBorrowerAvatarModal(false)}
            onSave={handleBorrowerAvatarSave}
         />
      </div>
   );
}
