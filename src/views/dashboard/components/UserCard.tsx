import { type MouseEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { describeSchedule } from '@/lib/repaymentSchedule';
import type { RequestCard } from '@/lib/requestStatus';
import { useConnectModal } from '@rainbow-me/rainbowkit';
import { format, parseISO } from 'date-fns';
import { BadgeCheck, ChevronRight, Clock, ExternalLink, Send, Pencil, Share2, Sparkles, Trash2 } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { useAccount, useSwitchChain } from 'wagmi';
import { getAccount } from 'wagmi/actions';

import { clearFundResume, type FundLoanTarget, readFundResume } from '@/components/funding/fundResume';
import IndonesiaBadge, { INDONESIA_CARD_ACCENT } from '@/components/IndonesiaBadge';
import PaymentProgressRing from '@/components/loading/PaymentProgressRing';
import { FlipFace, useFloatingParticles, useReplayClass, useTapFlip } from '@/components/motion/TapDelight';
import { openLenderFundedPopup } from '@/components/funding/LenderFundedPopupHost';
import { TOAST_TYPES } from '@/components/ToastSystem/config/toastConfig';
import { useToast } from '@/components/ToastSystem/hooks/useToast';

import { useIsFundingAdmin } from '@/hooks/useIsFundingAdmin';
import { lazyPage } from '@/lib/lazyPage';
import { trackPaymentStep } from '@/lib/analytics/paymentSteps';
import { holdAtFull, type PaymentStage, useStagedProgress } from '@/hooks/useStagedProgress';
import useWallet, { type PaymentMethod, toSettlementMethod, useActivePaymentMethod } from '@/hooks/useWallet';

import { formatCurrency, formatNumber } from '@/utils/decimalHelpers';

import { config } from '@/config/wagmiConfig';
import { clearPendingBasePayment, hasPendingPaymentForLoan, registerPendingBasePayment } from '@/lib/basePayReconciliation';
import {
   type BorrowerContextProfileData,
   type BorrowerContextResult,
   buildBorrowerContextFit,
   normalizeBorrowerContextProfile
} from '@/lib/borrowerContextFit';
import { formatBoardExpiryLabel } from '@/lib/boardExpiryLabel';
import {
   getRequestBoardExpiry,
   isExpiredUnfundedRequest,
   isRequestPastItsDueDay,
   SILENT_TEAM_HOLD,
   type RequestBoardExpiry
} from '@/lib/borrowerCreditUsage';
import { ensureAllowedChain } from '@/lib/ensureAllowedChain';
import { isUserVerified } from '@/lib/isUserVerified';
import { isIndonesianLoan } from '@/lib/loanMarket';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { VISITOR_BORROWER_NAME } from '@/lib/visitor';
import { isBaseWalletProvider, isOpenfortWalletProvider } from '@/lib/walletProvider';
import { computePointsDelta, formatPointsMajor } from '@/shared/points';
import { fetchUserProfiles } from '@/store/slices/authSlice';
import { confirmLoanPayment, fetchLoans, type LoanSideEffectError } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import { ERROR_CODES } from '@/types/errorCodes';
import { getToastKeyFromErrorCode } from '@/types/errorToastMapping';
import { canEditLoanRequest } from '@/lib/editLoanRequest';
import { borrowerPaidTotal } from '@/lib/feeDiscount';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { RequestByWord } from '@/i18n/SentenceLabels';
import { type LocaleCode, resolveLocaleCode } from '@/i18n/translations';
import type { Loan } from '@/types/loanTypes';
import LendChecklistModal from '@/views/dashboard/components/LendChecklistModal';
import ParkedForInfo from '@/views/dashboard/components/ParkedForInfo';
import SentRequestStatus from '@/views/dashboard/components/SentRequestStatus';
import VideoCallStep from '@/views/dashboard/components/VideoCallStep';

// Toasts that wrap a name or the server's own message: the page translator matches whole sentences, so each
// language words the full sentence here. Read from <html lang> because the toast is shown after a payment.
type FundToastWords = {
   funded: (amount: string, name: string) => string;
   teamKnows: string;
   notRecorded: (message: string) => string;
};
const FUND_TOAST_WORDS: Record<LocaleCode, FundToastWords> = {
   en: {
      funded: (amount, name) => `You successfully funded ${amount} to ${name}.`,
      teamKnows: 'Our team has been notified.',
      notRecorded: (message) =>
         `Your payment went through but we could not record the loan yet (${message}). We will keep retrying automatically — contact support if it doesn't update.`
   },
   fil: {
      funded: (amount, name) => `Napondohan mo na ng ${amount} si ${name}.`,
      teamKnows: 'Nasabihan na ang team namin.',
      notRecorded: (message) =>
         `Pumasok ang bayad mo pero hindi pa namin na-record ang loan (${message}). Awtomatiko naming susubukan ulit — i-contact ang support kung hindi ito mag-update.`
   },
   id: {
      funded: (amount, name) => `Kamu berhasil mendanai ${name} sebesar ${amount}.`,
      teamKnows: 'Tim kami sudah diberi tahu.',
      notRecorded: (message) =>
         `Pembayaranmu sudah masuk, tapi pinjamannya belum bisa kami catat (${message}). Kami akan terus mencoba otomatis — hubungi dukungan kalau tidak diperbarui.`
   },
   th: {
      funded: (amount, name) => `คุณปล่อยกู้ ${amount} ให้ ${name} สำเร็จแล้ว`,
      teamKnows: 'เราแจ้งทีมของเราแล้ว',
      notRecorded: (message) =>
         `การชำระเงินของคุณผ่านแล้ว แต่เรายังบันทึกเงินกู้ไม่ได้ (${message}) เราจะลองใหม่ให้อัตโนมัติ ติดต่อฝ่ายช่วยเหลือหากยังไม่อัปเดต`
   },
   vi: {
      funded: (amount, name) => `Bạn đã cấp vốn ${amount} cho ${name} thành công.`,
      teamKnows: 'Đội ngũ của chúng tôi đã được thông báo.',
      notRecorded: (message) =>
         `Khoản thanh toán của bạn đã thành công nhưng chúng tôi chưa ghi nhận được khoản vay (${message}). Chúng tôi sẽ tự động thử lại — hãy liên hệ hỗ trợ nếu không thấy cập nhật.`
   }
};
const fundToastWords = () => FUND_TOAST_WORDS[resolveLocaleCode(document.documentElement.lang) ?? 'en'];

// Team only (about 90 KB with what it brings, before compression): never part of what a borrower downloads for the board.
const FundingMethodModal = lazyPage(() => import('@/components/funding/FundingMethodModal'));

type UserCardProps = Loan & {
   currentUserId?: string;
   isBorrower?: boolean;
   isAuthenticated?: boolean;
   isHighlighted?: boolean;
   isPreviewRequest?: boolean;
   /** The board is still fetching the borrowers' names for every card. */
   areNamesLoading?: boolean;
   isDeletingOwnRequest?: boolean;
   onDeleteOwnRequest?: (loan: Loan) => void;
   /** Opens the edit sheet for your own pending request (Philippines only; see EditLoanRequestModal). */
   onEditOwnRequest?: (loan: Loan) => void;
   forceTourBorrowerLink?: boolean;
   tourBorrowerUsername?: string;
   borrowerContextProfile?: BorrowerContextProfileData;
   // When true, a lender card mounts already expanded (used when arriving via a shared link so
   // the request opens fully instead of collapsed behind "View Request").
   openByDefault?: boolean;
   /** Your own request: where it is and whose move it is (@/lib/requestStatus). Null = the plain bar, as before. */
   requestStatus?: RequestCard | null;
   onRequestStatusChanged?: () => void;
   statusLanguage?: 'en' | 'fil';
};

const getSafeProfileText = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

// The borrower's prior-loan count isn't available to lenders (their loan list is RLS-limited to
// their own loans), so the first/2nd/3rd-loan bonus can't be known here — show only the base.
type LenderIouInfo = { loanAmount: number };

function BorrowerContextPanel({
   context,
   lenderIouInfo,
   boardExpiry
}: {
   context: BorrowerContextResult;
   lenderIouInfo?: LenderIouInfo;
   boardExpiry?: RequestBoardExpiry | null;
}) {
   const iouData = lenderIouInfo
      ? (() => {
           const base = formatPointsMajor(computePointsDelta(lenderIouInfo.loanAmount));
           return { base };
        })()
      : null;
   const [profileSummary = context.paragraphText, trustSummary = ''] = context.paragraphText.split(/\n+/);
   const timingChips = context.chips.filter((chip) => ['pay', 'date', 'delta'].includes(chip.type)).slice(0, 3);

   return (
      <section className="rounded-[20px] border border-[#e7d8ff] bg-[#f8f4fc] p-4 dark:border-[#3a2f58] dark:bg-[#1e1830]">
         <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-[#ede2ff] text-md-primary-1200 dark:bg-[#34244d] dark:text-[#c4a0ff]">
               <Clock className="size-[18px]" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
               <p className="text-[12px] font-[590] leading-[18px] tracking-[-0.24px] text-md-primary-1200 dark:text-[#c4a0ff]">
                  Timing and borrower context
               </p>
               <p className="mt-1 text-[14px] font-normal leading-[22px] tracking-[-0.28px] text-md-heading dark:text-md-neutral-200">
                  {profileSummary}
               </p>
               {trustSummary ? (
                  <p className="mt-2 text-[13px] font-normal leading-5 text-md-neutral-1200 dark:text-md-neutral-400">{trustSummary}</p>
               ) : null}
            </div>
         </div>
         {timingChips.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
               {timingChips.map((chip) => (
                  <span
                     key={chip.id}
                     className="inline-flex min-h-7 items-center rounded-full border border-[#ded2ef] bg-white px-2.5 py-1 text-[11px] font-[590] leading-4 text-md-neutral-1400 dark:border-[#4b3e62] dark:bg-[#251c39] dark:text-md-neutral-300"
                  >
                     {chip.label}
                  </span>
               ))}
            </div>
         ) : null}
         {boardExpiry ? (
            <p className="mt-4 flex items-center gap-1.5 border-t border-[#e7d8ff] pt-3 text-[12px] font-[590] leading-[18px] text-md-primary-1200 dark:border-[#3a2f58] dark:text-[#c4a0ff]">
               <Clock className="size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
               {formatBoardExpiryLabel(boardExpiry)}
            </p>
         ) : null}
         {iouData && (
            <div className="mt-4 flex items-start gap-3 border-t border-[#e7d8ff] pt-4 dark:border-[#3a2f58]">
               <span
                  className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-[#fff8e1] text-[18px] dark:bg-[#3a2d18]"
                  aria-hidden="true"
               >
                  🪙
               </span>
               <div className="min-w-0">
                  <p className="text-[12px] font-[590] leading-[18px] text-[#8a5a00] dark:text-[#f5cb69]">Moo-lender reward</p>
                  <p className="text-[16px] font-[590] leading-6 tracking-[-0.32px] text-md-heading dark:text-md-neutral-100">
                     {iouData.base} IOU Points
                  </p>
                  <p className="mt-0.5 text-[12px] font-normal leading-[18px] text-md-neutral-1200 dark:text-md-neutral-400">
                     For funding this loan. Newer borrowers can add a bonus on top.
                  </p>
               </div>
            </div>
         )}
      </section>
   );
}

export default function UserCard(loan: UserCardProps) {
   const {
      currentUserId,
      isBorrower = true,
      isAuthenticated = true,
      isHighlighted = false,
      isPreviewRequest = false,
      areNamesLoading = false,
      isDeletingOwnRequest = false,
      onDeleteOwnRequest,
      onEditOwnRequest,
      forceTourBorrowerLink = false,
      tourBorrowerUsername,
      borrowerContextProfile,
      openByDefault = false,
      requestStatus = null,
      onRequestStatusChanged,
      statusLanguage = 'en',
      ...loanData
   } = loan;
   const borrowerUserId = loanData.borrowerUser || '';

   const dispatch = useDispatch<AppDispatch>();
   const { payUsdc } = useWallet();
   // 'openfort' when the lender's wallet is their Instant Wallet (no wagmi connection).
   const activePaymentMethod = useActivePaymentMethod();
   const account = useAccount();
   const { isConnected } = account;
   const { switchChainAsync } = useSwitchChain();
   const { openConnectModal } = useConnectModal();
   // Moodeng funding admins (George/Emma) get the internal two-option modal on "Send Your
   // Help"; everyone else falls through to the normal lend flow, byte-for-byte unchanged.
   const isFundingAdmin = useIsFundingAdmin();
   const [showFundingModal, setShowFundingModal] = useState(false);
   // The window is its own file; fetched now so the tap opens it at once.
   useEffect(() => {
      if (isFundingAdmin) void FundingMethodModal.preload();
   }, [isFundingAdmin]);
   // Reopen it if the card remounted while the admin was connecting a wallet inside it.
   useEffect(() => {
      if (isFundingAdmin && readFundResume(loanData.id) !== null) setShowFundingModal(true);
   }, [isFundingAdmin, loanData.id]);
   // Borrower's own request on hold (missed video call): book a new call right from the card.
   const [showRebook, setShowRebook] = useState(false);
   const [showWalletChecklist, setShowWalletChecklist] = useState(false);
   const [isProcessing, setIsProcessing] = useState(false);
   // The on-chain transfer hash, set the moment Transfer resolves. Drives the "Sending" →
   // "Confirming" copy on the in-card processing overlay and the explorer link, mirroring
   // the repay flow's pattern so lenders get the same on-chain-progress feedback.
   const [pendingTxHash, setPendingTxHash] = useState<string | null>(null);
   // Real stage of the payment (wallet approval → sent → recorded), driving the percent ring.
   const [fundStage, setFundStage] = useState<PaymentStage | null>(null);
   const fundPercent = useStagedProgress(isProcessing ? fundStage : null);
   // Set when the lender taps "Cancel" on the pre-broadcast overlay. The in-flight payUsdc
   // promise can't be aborted, so this lets executeLend bail out of the success UI if it
   // resolves after the user has already backed out. (A broadcast that still lands is left
   // to the reconciler — the money moved, so we never silently drop it.)
   const cancelledRef = useRef(false);
   // Set synchronously on the first tap: isProcessing is React state and only flips after the awaits
   // below, so a quick double-tap could otherwise start two payments.
   const lendInFlightRef = useRef(false);
   // Flips true after a few seconds stuck on the pre-broadcast "Approve in your wallet"
   // overlay, so we can surface guidance + a reconnect action instead of a bare spinner
   // when a wallet isn't answering on this device.
   const [processingSlow, setProcessingSlow] = useState(false);
   // Which payment is in flight, so the waiting overlay can point at the Coinbase window for Base Pay.
   const [processingMethod, setProcessingMethod] = useState<PaymentMethod | null>(null);
   const [showDetails, setShowDetails] = useState(openByDefault);

   // Open the request fully when arriving via a shared link (the prop flips true once the board
   // resolves the shared loan, which can happen after this card has already mounted).
   useEffect(() => {
      if (openByDefault) setShowDetails(true);
   }, [openByDefault]);
   const { showToast, showToastByConfig } = useToast();
   const storeUserId = useSelector((state: RootState) => state.auth.user.id);
   const savedWalletAddress = useSelector((state: RootState) => state.auth.user.walletAddress);
   const savedWalletProvider = useSelector((state: RootState) => state.auth.user.walletProvider);
   const savedWalletNeedsReconnect =
      Boolean(savedWalletAddress) && !isBaseWalletProvider(savedWalletProvider) && !isOpenfortWalletProvider(savedWalletProvider);
   const userId = currentUserId || storeUserId;
   const userProfiles = useSelector((state: RootState) => state.auth.userProfiles);
   const borrowerProfile = borrowerUserId ? userProfiles[borrowerUserId] : undefined;
   // The board loads profiles after the loan list; if that fetch missed (or a request arrived in
   // between), this card showed "Unknown user" until the next 60s refresh. Fetch its own, twice at most.
   const [profileTries, setProfileTries] = useState(0);
   useEffect(() => {
      // The board is fetching everyone's names right now: wait for that one instead of asking per card.
      if (areNamesLoading) return;
      if (!borrowerUserId || borrowerProfile || tourBorrowerUsername || profileTries >= 2) return;
      const timer = window.setTimeout(() => {
         setProfileTries((n) => n + 1);
         void dispatch(fetchUserProfiles([borrowerUserId]));
      }, profileTries === 0 ? 300 : 3000);
      return () => window.clearTimeout(timer);
   }, [areNamesLoading, borrowerUserId, borrowerProfile, tourBorrowerUsername, profileTries, dispatch]);
   // Unknown on the lender side: the loan list here is RLS-limited to the viewer's own loans, so
   // counting it made repeat borrowers look like first-timers. No server source exposes these yet.
   const borrowerFundedLoanCount: number | undefined = undefined;
   const borrowerRepaidLoanCount: number | undefined = undefined;
   const borrowerGoodStanding = borrowerProfile ? (borrowerProfile.cs ?? 0) > 0 : undefined;
   const borrowerIsVerified = borrowerProfile ? isUserVerified(borrowerProfile) : undefined;
   const borrowerUsername = getSafeProfileText(borrowerProfile?.username) ?? getSafeProfileText(tourBorrowerUsername) ?? '';
   // A sample (tour/preview) card has no real account behind it, so its "View Details" must open
   // the demo profile. Linking to /user/<sample handle> looked up a user that doesn't exist and
   // showed "User profile not found" to borrowers exploring the board.
   const borrowerDetailsHref =
      tourBorrowerUsername && (import.meta.env.DEV || isPreviewRequest || forceTourBorrowerLink || !borrowerProfile)
         ? `/user/${borrowerUsername}?demo=rich&lenderTourPreview=1&tourPreview=1`
         : `/user/${borrowerUsername}`;
   // A visitor with no account gets requests without the borrower (no id, so no name to look up).
   const borrowerDisplayName =
      getSafeProfileText(borrowerProfile?.displayName) ||
      borrowerUsername ||
      (!borrowerUserId ? VISITOR_BORROWER_NAME : profileTries < 2 ? '…' : 'Unknown user');
   // Their name is still on its way: a bar about as wide as one, so the line keeps its size when it lands.
   const isNamePending = Boolean(borrowerUserId) && !borrowerProfile && !borrowerUsername && profileTries < 2;
   const due = parseISO(loanData.dueDate);

   const handleFetch = async () => {
      await dispatch(fetchLoans())
         .unwrap()
         .then(() => console.log('Loan fetched successfully'))
         .catch((error: Error) => console.error('Error fetching loan:', error.message || error));
   };

   // Lets a lender back out of the "Approve in your wallet" overlay (e.g. they closed the
   // Base popup) instead of being stranded on the spinner. Only wired to the pre-broadcast
   // phase; the underlying wallet promise can't be aborted, so cancelledRef guards the
   // success UI if it resolves late, and any payment that did broadcast is left to the reconciler.
   const handleCancelProcessing = () => {
      trackPaymentStep('cancelled', { flow: 'lend', loan_id: loanData.id, had_tx: Boolean(pendingTxHash) });
      cancelledRef.current = true;
      setIsProcessing(false);
      setPendingTxHash(null);
      setFundStage(null);
   };

   // While we're still pre-broadcast (no hash yet) and waiting on the wallet, arm a short
   // timer. If the wallet hasn't responded in a few seconds, reveal "not seeing a prompt?"
   // help + a reconnect action so a lender whose wallet is asleep or on another device isn't
   // left staring at a spinner. Resets the moment processing ends or the tx broadcasts.
   useEffect(() => {
      if (!isProcessing || pendingTxHash) {
         setProcessingSlow(false);
         return;
      }
      const timer = setTimeout(() => setProcessingSlow(true), 8000);
      return () => clearTimeout(timer);
   }, [isProcessing, pendingTxHash]);

   const executeLend = useCallback(
      async (method: PaymentMethod) => {
         if (lendInFlightRef.current || isProcessing || loanData.loanStatus === 'Lent') return;
         // Indonesia loans are paid to the borrower's Walt by Moodeng (admin), never funded on Base.
         if (loanData.market === 'ID') return;
         lendInFlightRef.current = true;
         const stepProps = { flow: 'lend', method, loan_id: loanData.id };
         trackPaymentStep('tapped', stepProps);
         try {

         if (loanData.borrowerUser === userId) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.LOAN_SELF_LENDING_NOT_ALLOWED));
            return;
         }

         // A guest session gets requests without the borrower (no name, no wallet): nothing to send money to yet.
         if (!loanData.borrowerUser && !loanData.borrowerWallet) {
            showToast(TOAST_TYPES.INFO, 'Confirm your email first', 'You can fund a request once your email is confirmed.');
            return;
         }

         // Re-check the live request right before any money moves: the USDC goes out before the server
         // confirms, so this is where a request put on hold (borrower missed their call) or already
         // funded has to be caught. If the check itself fails, carry on: the server still verifies.
         // A payment already approved for this request but not yet recorded (e.g. Base Pay still
         // confirming): a second tap would send the money twice.
         if (hasPendingPaymentForLoan(loanData.id)) {
            showToast(TOAST_TYPES.INFO, 'Payment still confirming', 'Your last payment for this loan is still confirming. It will update here shortly. Please don’t pay again.');
            return;
         }
         const { data: liveLoan, error: liveLoanError } = await getSupabaseBrowserClient()
            .from('loans')
            .select('loan_status, lender_user_id, on_hold_since, created_at, due_date, due_timezone')
            .eq('id', loanData.id)
            .maybeSingle();
         // The read worked but returned nothing: lenders can't see a request once someone else funded
         // it (or the borrower deleted it), so it's gone. Stop here rather than skip every check and pay.
         if (!liveLoanError && !liveLoan) {
            showToast(TOAST_TYPES.WARNING, 'No longer available', 'This request was just funded or removed.');
            void dispatch(fetchLoans());
            return;
         }
         // Requests expire after 7 days; the board only refreshes every minute, so check right now.
         if (liveLoan?.created_at && isExpiredUnfundedRequest({ createdAt: liveLoan.created_at, loanStatus: liveLoan.loan_status })) {
            showToast(TOAST_TYPES.WARNING, 'This request has expired', 'The borrower needs to post a new request.');
            void dispatch(fetchLoans());
            return;
         }
         // Its repayment day is already over: funding now would start the loan overdue.
         if (
            liveLoan &&
            isRequestPastItsDueDay({ dueDate: liveLoan.due_date ?? undefined, dueTimezone: liveLoan.due_timezone ?? undefined, loanStatus: liveLoan.loan_status })
         ) {
            showToast(TOAST_TYPES.WARNING, 'This request is past its due date', 'The borrower needs to post a new request.');
            void dispatch(fetchLoans());
            return;
         }
         if (liveLoan?.on_hold_since) {
            showToast(TOAST_TYPES.WARNING, 'This request is paused', 'It can’t be funded until the borrower finishes a step with our team.');
            void dispatch(fetchLoans());
            return;
         }
         if (liveLoan && (liveLoan.loan_status !== 'Requested' || liveLoan.lender_user_id)) {
            showToast(TOAST_TYPES.WARNING, 'Already funded', 'Someone else just funded this request.');
            void dispatch(fetchLoans());
            return;
         }

         const borrowerWallet = loanData.borrowerWallet?.trim();
         if (!borrowerWallet) {
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.WALLET_MISSING));
            return;
         }

         // The wagmi path sends from the already-connected wallet, so it needs a wallet and must
         // be on Base first. Base Pay needs neither: it brings its own Base Account and switches
         // the chain inside its single popup, so the pre-checks below don't apply to it.
         const liveAccount = getAccount(config);
         if (method === 'wallet') {
            // Require a LIVE wallet connection in THIS browser — not just a wallet address
            // remembered from an earlier session on another device. The old guard fell back
            // to the persisted `wallet` address, so it would happily start a lend with no
            // usable provider here and then hang on "Approve in your wallet" forever (the
            // cross-device MetaMask case). If there's no live wallet, guide them to reconnect.
            const liveConnected = (liveAccount.isConnected && Boolean(liveAccount.address)) || (isConnected && Boolean(account.address));
            if (!liveConnected) {
               showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.WALLET_UNREACHABLE));
               openConnectModal?.();
               return;
            }
            if (!(await ensureAllowedChain(liveAccount.chainId ?? account.chainId, switchChainAsync))) {
               showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.NETWORK_REQUIRED));
               return;
            }
         }

         const transferCoin = loanData.coin?.trim() || 'USDC';
         cancelledRef.current = false;
         setIsProcessing(true);
         setProcessingMethod(method);
         setPendingTxHash(null);
         setFundStage('signing');
         trackPaymentStep('started', stepProps);

         try {
            const outcome = await payUsdc({
               method,
               to: borrowerWallet,
               usdAmount: formatNumber(loanData.loanAmount),
               loanId: loanData.id,
               coin: transferCoin,
               // Fired the instant Base Pay is approved (before confirmation): flip the overlay to
               // "Confirming" and arm reconciliation so an approved-but-unconfirmed fund still gets
               // marked Lent later instead of stranding the money.
               onSubmitted: (id) => {
                  trackPaymentStep('approved', stepProps);
                  setPendingTxHash(id);
                  setFundStage('sent');
                  registerPendingBasePayment({ kind: 'fund', id, loanId: loanData.id, userId });
               },
               // Approved in the wallet after we stopped waiting: still record the funding.
               onLateWalletHash: (hash) => {
                  registerPendingBasePayment({ kind: 'fund', id: hash, loanId: loanData.id, userId, method: 'wallet' });
               }
            });

            if (outcome) {
               // Surface the hash so the overlay flips from "Sending" to "Confirming".
               setPendingTxHash(outcome.hash);
               // Base Pay only resolves once the payment is confirmed on-chain; a wallet/Instant Wallet
               // hash is just broadcast, and the server confirm below waits for it to land.
               setFundStage(method === 'base' ? 'recording' : 'sent');

               // The wagmi path has no onSubmitted: the money is in flight from here, so arm
               // reconciliation now — a DB confirm that fails below gets retried instead of
               // stranding a funded loan that still reads Requested.
               // Openfort settles on-chain like a wallet transfer.
               if (method === 'wallet' || method === 'openfort') {
                  registerPendingBasePayment({
                     kind: 'fund',
                     id: outcome.hash,
                     loanId: loanData.id,
                     userId,
                     method: toSettlementMethod(method)
                  });
               }

               // Server verifies the on-chain transfer before marking the loan Lent; it derives the
               // lender wallet from the actual payer and the lender id from the authenticated caller,
               // so we no longer send those from the client.
               const updateResult = await dispatch(
                  confirmLoanPayment({
                     loanId: loanData.id,
                     hash: outcome.hash,
                     method: toSettlementMethod(method),
                     action: 'fund'
                  })
               );

               if (confirmLoanPayment.fulfilled.match(updateResult)) {
                  // DB write landed — the reconciler has nothing left to finish for this payment.
                  clearPendingBasePayment(outcome.hash);
                  trackPaymentStep('recorded', stepProps);
                  const sideEffectErrors = updateResult.meta.sideEffectErrors ?? [];
                  // Recorded: let the ring reach 100% for a beat before the success screen.
                  if (!cancelledRef.current) {
                     setFundStage('done');
                     await holdAtFull();
                  }
                  // If they cancelled the overlay and moved on, don't slam a full-screen success
                  // modal over the request board — the toast below still confirms it went through.
                  const showSuccessPopup = !cancelledRef.current;
                  if (showSuccessPopup) {
                     openLenderFundedPopup({
                        userId,
                        borrowerName: borrowerDisplayName,
                        totalRepayment: Number(loanData.totalRepaymentAmount ?? 0),
                        dueDate: loanData.dueDate
                     });
                  }

                  // The money moved and the loan is Lent. A failed non-critical follow-up (awarding
                  // IOU points, sending the funded notification) is NOT the lender's problem and must
                  // not be dressed up as a warning that reads like the payment broke — log it for us
                  // and keep the lender's confirmation an unambiguous success.
                  if (sideEffectErrors.length > 0) {
                     const errorDetails = sideEffectErrors
                        .map((error: LoanSideEffectError) =>
                           error.type === 'award_points'
                              ? `awarding points failed (${error.message})`
                              : `sending funded notification failed (${error.message})`
                        )
                        .join('; ');
                     console.warn(`[fund] loan ${loanData.id} funded, but follow-ups failed: ${errorDetails}`);
                  }

                  // On desktop the centered popup is the confirmation; a second one in the corner is
                  // noise. Phones keep the toast too (it sits where the thumb is).
                  if (!showSuccessPopup || !window.matchMedia?.('(min-width: 768px)').matches) {
                     showToast(
                        TOAST_TYPES.SUCCESS,
                        'Thank You!',
                        fundToastWords().funded(`$${formatCurrency(loanData.loanAmount)}`, borrowerDisplayName)
                     );
                  }

                  // The loan is now Lent, but the request board is a client-side list refreshed
                  // only by an explicit fetch or the 60s poll (loans aren't realtime). Re-pull now
                  // so this funded request drops off the funder's board immediately instead of
                  // lingering behind the success modal until the next poll.
                  void dispatch(fetchLoans());
               } else if (updateResult.error?.name === 'PaymentNotConfirmedError') {
                  trackPaymentStep('still_confirming', stepProps);
                  // Payment sent but not yet confirmed on-chain — the reconciler (armed in
                  // onSubmitted) finishes the DB write once it settles. Not a failure.
                  showToast(
                     TOAST_TYPES.INFO,
                     'Still confirming',
                     'Your payment was sent and is taking a moment to confirm. This will update automatically.'
                  );
                  // The reconciler flips the loan to Lent a few seconds after the tx settles on
                  // Base. Re-pull the board on a short ladder so the funded request disappears
                  // within seconds of settling, rather than waiting up to 60s for the auto-refresh.
                  [6000, 15000, 30000].forEach((ms) => window.setTimeout(() => void dispatch(fetchLoans()), ms));
               } else {
                  const errorMessage = updateResult.error?.message ?? 'Unknown error';
                  console.error('[CRITICAL] Lending transaction succeeded but database update failed:', errorMessage);
                  trackPaymentStep('record_failed', { ...stepProps, error: errorMessage.slice(0, 300) });
                  if (/contact support for a refund/i.test(errorMessage)) {
                     // Someone else funded it first (or it expired): retrying won't help, and the team
                     // has already been alerted to refund this payment.
                     showToast(TOAST_TYPES.ERROR, 'Payment not applied', `${errorMessage} ${fundToastWords().teamKnows}`);
                     return;
                  }
                  // The payment itself went through; the pending entry registered above keeps
                  // retrying the DB write, so don't tell the lender their funding "failed".
                  showToast(
                     TOAST_TYPES.WARNING,
                     'Payment Sent, Still Recording',
                     fundToastWords().notRecorded(errorMessage)
                  );
               }
            } else {
               // No payment came back: payUsdc logged why (failed / stale build reload), or the
               // person cancelled the overlay first.
               trackPaymentStep('stopped', { ...stepProps, cancelled: cancelledRef.current });
            }
         } catch (transferError: unknown) {
            const errorMessage = transferError instanceof Error ? transferError.message : 'Unknown error';
            console.error('Transfer failed:', errorMessage);
            trackPaymentStep('failed', { ...stepProps, error: errorMessage.slice(0, 300) });
            showToastByConfig(getToastKeyFromErrorCode(ERROR_CODES.TRANSACTION_FAILED));
         } finally {
            setIsProcessing(false);
            setPendingTxHash(null);
            setFundStage(null);
         }
         } finally {
            lendInFlightRef.current = false;
         }
      },
      [
         isProcessing,
         loanData.market,
         loanData.loanStatus,
         loanData.borrowerUser,
         loanData.borrowerWallet,
         loanData.coin,
         loanData.loanAmount,
         loanData.totalRepaymentAmount,
         loanData.dueDate,
         loanData.id,
         borrowerDisplayName,
         userId,
         account.address,
         account.chainId,
         isConnected,
         openConnectModal,
         switchChainAsync,
         payUsdc,
         dispatch,
         showToast,
         showToastByConfig
      ]
   );

   // Runs the normal lend flow (used by non-admins, and by admins who pick "Direct Lend" in
   // the funding modal). Already connected a wallet → pay straight from it (one signature
   // popup, no connect step). Not connected → Base Pay: a single popup that fuses Base Account
   // sign-in and the USDC send, so even a cold lender funds in one tap. Lenders who
   // specifically want a non-Base wallet use "Use a different wallet" below.
   // An Instant Wallet lender sends straight from it (gasless, no popup), like Instant Wallet repayments.
   const runDirectLend = useCallback(async () => {
      // A lender whose saved wallet isn't connected right now should reconnect that wallet, not be
      // sent through Coinbase: Base Pay would pay from a different wallet (their Base Account), and
      // repayments would land there too. Base Pay stays the default for Base Account wallets and for
      // lenders with no wallet saved yet.
      if (activePaymentMethod !== 'openfort' && !isConnected && savedWalletNeedsReconnect) {
         setShowWalletChecklist(true);
         return;
      }
      await executeLend(activePaymentMethod === 'openfort' ? 'openfort' : isConnected ? 'wallet' : 'base');
   }, [activePaymentMethod, executeLend, isConnected, savedWalletNeedsReconnect]);

   const handleLend = async (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      // Indonesia: only Moodeng's funding accounts can fund (Vault Lend → bridge → their Walt).
      if (isIndonesianLoan(loanData) && !isFundingAdmin) return;
      // Internal accounts get to choose Direct Lend vs Smart Contract Lend (Liquidity Relay).
      if (isFundingAdmin) {
         setShowFundingModal(true);
         return;
      }
      await runDirectLend();
   };

   // "Use a different wallet" opens a guided two-step checklist (connect → send) instead of the
   // bare connect modal. Step 2 is a real tap inside the checklist — never auto-fired on connect —
   // which is what keeps the signing popup on a live gesture (no "Try again").
   const handleConfirmFromChecklist = async () => {
      await executeLend('wallet');
      setShowWalletChecklist(false);
   };

   const loanReason = loanData.reason?.trim() ? loanData.reason.trim() : 'Unknown Reason';
   const dueFormatted = format(due, 'MMM dd yyyy');
   const isOwnLoan = loanData.borrowerUser === userId;
   const isLent = loanData.loanStatus === 'Lent';
   // A request Moodeng is paying out (Indonesia: payout claimed / marked sent) can't be deleted; the server refuses too.
   const isBeingPaidOut = loanData.onHoldReason === 'id_payout_in_progress';
   const canDeleteOwnRequest = Boolean(
      isAuthenticated && isOwnLoan && loanData.loanStatus === 'Requested' && onDeleteOwnRequest && !isBeingPaidOut
   );
   const borrowerContextProfileData = useMemo(
      () => borrowerContextProfile ?? normalizeBorrowerContextProfile(borrowerProfile),
      [borrowerContextProfile, borrowerProfile]
   );
   const pageLocale = useOptionalLocalization()?.locale ?? 'en';
   const borrowerContext = useMemo(() => {
      if (!borrowerContextProfileData) return null;

      return buildBorrowerContextFit({
         borrowerName: borrowerDisplayName,
         requestDate: new Date(loanData.createdAt),
         dueDate: due,
         amount: loanData.loanAmount,
         reason: loanReason,
         fundedLoanCount: borrowerFundedLoanCount,
         repaidLoanCount: borrowerRepaidLoanCount,
         goodStanding: borrowerGoodStanding,
         isVerified: borrowerIsVerified,
         ...borrowerContextProfileData
      }, pageLocale);
   }, [
      borrowerContextProfileData,
      borrowerDisplayName,
      borrowerFundedLoanCount,
      borrowerRepaidLoanCount,
      borrowerGoodStanding,
      borrowerIsVerified,
      due,
      loanData.createdAt,
      loanData.loanAmount,
      loanReason,
      pageLocale
   ]);
   const boardExpiry = useMemo(
      () => getRequestBoardExpiry({ createdAt: loanData.createdAt, loanStatus: loanData.loanStatus }),
      [loanData.createdAt, loanData.loanStatus]
   );
   const explorerBaseUrl = account.chain?.blockExplorers?.default?.url;
   const explorerTxUrl = pendingTxHash && explorerBaseUrl ? `${explorerBaseUrl}/tx/${pendingTxHash}` : null;
   const isLenderCard = Boolean(isAuthenticated && !isBorrower && !isOwnLoan && !isLent && !isPreviewRequest);
   const showBorrowerContext = Boolean(borrowerContext && !isBorrower && (!isLenderCard || showDetails));
   // Indonesia-track request ($5/$10, short term): thin red top edge + 🇮🇩 pill by the borrower name.
   const isIndoLoan = isIndonesianLoan(loanData);
   const cardClassName = [
      'relative flex flex-col gap-4 rounded-[24px] border border-[#f0f0f0] bg-white p-md-4 shadow-[0px_11px_24px_0px_rgba(0,0,0,0.02)] transition-[border-color,box-shadow,transform] duration-300',
      isIndoLoan ? INDONESIA_CARD_ACCENT : '',
      isHighlighted ? 'request-board-focus-highlight' : ''
   ]
      .filter(Boolean)
      .join(' ');

   const canEditOwnRequest = Boolean(canDeleteOwnRequest && onEditOwnRequest && canEditLoanRequest(loanData));
   // The Share notch (team only) pushes Edit/Delete left, so the title has to make more room.
   const showShare = isFundingAdmin && !isPreviewRequest;
   const titleRoom = canEditOwnRequest ? (showShare ? 'pr-[112px]' : 'pr-20') : canDeleteOwnRequest ? (showShare ? 'pr-[72px]' : 'pr-10') : '';
   const handleEditOwnRequest = (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      onEditOwnRequest?.(loanData);
   };

   const handleDeleteOwnRequest = (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      onDeleteOwnRequest?.(loanData);
   };

   // Deep-links to this exact request on the board (card scrolled-to + highlighted), so a lender
   // who opens the shared link lands on the loan they were sent and can fund it directly.
   const shareRequestUrl = typeof window !== 'undefined' ? `${window.location.origin}/request-board?highlight=${loanData.id}` : '';
   const handleShareRequest = async (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      // Native share sheet on mobile (WhatsApp/Telegram/etc.); clipboard copy everywhere else.
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
         try {
            await navigator.share({
               title: 'Moodeng loan request',
               text: `Help fund ${borrowerDisplayName}'s loan on Moodeng`,
               url: shareRequestUrl
            });
            return;
         } catch (shareError) {
            // AbortError = the user closed the share sheet on purpose; don't fall back to copy.
            if ((shareError as Error)?.name === 'AbortError') return;
         }
      }
      try {
         await navigator.clipboard.writeText(shareRequestUrl);
         showToast(TOAST_TYPES.SUCCESS, 'Link copied', 'Send it to a moo-lender so they can fund this request.');
      } catch {
         showToast(TOAST_TYPES.ERROR, 'Could not copy link', shareRequestUrl);
      }
   };

   return (
      <>
         <div
            className={cardClassName}
            data-tour-target="lender-request-card"
            data-highlighted-request={isHighlighted ? 'true' : undefined}
         >
            {isProcessing ? (
               <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 rounded-[24px] bg-white/90 px-6 text-center backdrop-blur-sm dark:bg-[#1b1525]/90">
                  <PaymentProgressRing percent={fundPercent} label={pendingTxHash ? 'Confirming' : 'Sending your help'} />
                  <div>
                     <p className="text-md-b1 font-semibold text-md-heading">
                        {fundStage === 'done' ? 'Funded!' : pendingTxHash ? 'Confirming…' : 'Sending your help…'}
                     </p>
                     <p className="mt-1 text-md-b3 text-md-neutral-1200">
                        {pendingTxHash
                           ? 'Recording your funding — hang tight.'
                           : processingMethod === 'base'
                             ? 'Approve in the Coinbase window. It may be behind this one.'
                             : 'Approve the transaction in your wallet.'}
                     </p>
                  </div>
                  {explorerTxUrl ? (
                     <a
                        href={explorerTxUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-md-b3 font-semibold text-md-primary-1200 underline"
                     >
                        View transaction
                     </a>
                  ) : null}
                  {/* Cancel is only offered before broadcast (no hash yet). Once it's confirming
                      on-chain the money has left the wallet and can't be recalled from here.
                      If the wallet hasn't answered after a few seconds, we also surface why
                      and a way to reconnect, so a stuck lender is never left on a bare spinner. */}
                  {!pendingTxHash ? (
                     <div className="mt-1 flex flex-col items-center gap-2">
                        {processingSlow && processingMethod !== 'base' ? (
                           <>
                              <p className="text-md-b3 text-md-neutral-1200">
                                 Not seeing a prompt? Make sure your wallet app is open on this device — or reconnect it here.
                              </p>
                              <button
                                 type="button"
                                 onClick={() => openConnectModal?.()}
                                 className="text-md-b3 font-semibold text-md-primary-1200 underline underline-offset-2"
                              >
                                 Reconnect wallet
                              </button>
                           </>
                        ) : null}
                        <button
                           type="button"
                           onClick={handleCancelProcessing}
                           className="text-md-b3 font-semibold text-md-neutral-1200 underline underline-offset-2"
                        >
                           Cancel
                        </button>
                     </div>
                  ) : null}
               </div>
            ) : null}
            {/* Top-right actions: Share (funding admins only — normal users never share, they just
                open the link) as a corner notch, plus Edit + Delete on your own open request. The notch
                follows the card's rounded corner; delete shifts left when the notch is present. */}
            {(() => {
               if (!canDeleteOwnRequest && !showShare) return null;
               return (
                  <>
                     {showShare ? (
                        <button
                           type="button"
                           onClick={handleShareRequest}
                           aria-label="Share this request"
                           title="Share this request"
                           className="absolute right-0 top-0 z-10 flex h-[34px] w-10 items-center justify-center rounded-bl-[14px] rounded-tr-[24px] bg-[#faf8ff] pb-0.5 pl-1 text-md-primary-1200 transition hover:brightness-95 active:scale-[0.96] dark:bg-[#241b38] dark:text-[#c4a0ff]"
                        >
                           <Share2 className="size-[15px]" strokeWidth={2} />
                        </button>
                     ) : null}
                     {canEditOwnRequest ? (
                        <button
                           type="button"
                           onClick={handleEditOwnRequest}
                           disabled={isDeletingOwnRequest}
                           aria-label="Edit your loan request"
                           title="Edit request"
                           className={`absolute top-3 z-10 inline-flex size-8 items-center justify-center rounded-full border border-md-primary-900/30 bg-md-primary-100 text-md-primary-1200 shadow-[0_1px_3px_rgba(0,0,0,0.12)] transition active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 ${showShare ? 'right-[88px]' : 'right-12'}`}
                        >
                           <Pencil className="size-4" strokeWidth={2} />
                        </button>
                     ) : null}
                     {canDeleteOwnRequest ? (
                        <button
                           type="button"
                           onClick={handleDeleteOwnRequest}
                           disabled={isDeletingOwnRequest}
                           aria-label="Delete your loan request"
                           title="Delete request"
                           className={`absolute top-3 z-10 inline-flex size-8 items-center justify-center rounded-full border border-md-red-500/30 bg-md-red-500/15 text-md-red-300 shadow-[0_1px_3px_rgba(0,0,0,0.12)] transition active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 ${showShare ? 'right-12' : 'right-3'}`}
                        >
                           <Trash2 className="size-4" strokeWidth={2} />
                        </button>
                     ) : null}
                  </>
               );
            })()}
            {/* Top: Loan Info + Amount Card. On your own request the Edit/Delete buttons sit beside the title, so
                only the title makes room for them and the amounts go underneath, full width. */}
            <div
               className={`flex gap-4 ${canDeleteOwnRequest ? 'flex-col' : 'items-center'} ${isLenderCard && showDetails ? 'cursor-pointer' : ''}`}
               onClick={isLenderCard && showDetails ? () => setShowDetails(false) : undefined}
            >
               {/* Left: Loan Details */}
               <div className="flex-1 flex flex-col gap-2 min-w-0">
                  {/* Their own words are never translated. A sample card's reason and the fallback are ours, so those are. */}
                  <p
                     className={`break-words text-md-h5 font-semibold text-md-heading ${titleRoom}`}
                     data-i18n-skip={(Boolean(loanData.reason?.trim()) && !tourBorrowerUsername) || undefined}
                  >
                     {loanReason}
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                     <p className="text-md-b3 text-md-neutral-700">
                        {/* Its word is already in the reader's language; the page-wide "by" means "no later than". */}
                        <span data-i18n-skip>
                           <RequestByWord />{' '}
                        </span>
                        {borrowerUsername ? (
                           isAuthenticated ? (
                              <Link to={borrowerDetailsHref} className="text-[#d0588b] underline" data-i18n-skip>
                                 {borrowerDisplayName}
                              </Link>
                           ) : (
                              <span className="text-[#d0588b]" data-i18n-skip>
                                 {borrowerDisplayName}
                              </span>
                           )
                        ) : isNamePending ? (
                           <span
                              className="inline-block h-[0.8em] w-24 animate-pulse rounded-full bg-md-neutral-300 align-baseline"
                              data-testid="borrower-name-pending"
                           />
                        ) : (
                           <span className="text-md-neutral-700">{borrowerDisplayName}</span>
                        )}
                     </p>
                     <GoodStandingBadge isVerified={borrowerIsVerified === true} />
                     {isIndoLoan ? <IndonesiaBadge /> : null}
                  </div>
                  <div className={`flex gap-2 ${canDeleteOwnRequest ? 'items-center' : 'flex-col'}`}>
                     {/* Network Badge */}
                     <img src="/icons/base-account.svg" alt="Base" className="w-6 h-6 rounded-[3.4px]" />
                     {/* Due Date */}
                     <div className="flex items-center gap-1 text-md-b2 font-semibold">
                        <span className="text-[#585858]">{loanData.repaymentSchedule ? 'Last payment' : 'Due On'}</span>
                        <span className="text-md-red-600">{dueFormatted}</span>
                     </div>
                  </div>
                  {loanData.repaymentSchedule ? (
                     <p className="text-md-b3 font-medium text-[#585858]">
                        <span>{`Paid back in ${loanData.repaymentSchedule.length} parts:`}</span>{' '}
                        <span data-i18n-skip>{describeSchedule(loanData.repaymentSchedule)}</span>
                     </p>
                  ) : null}
               </div>

               {/* Right (underneath on your own request): Amount Card */}
               <div
                  className={`shrink-0 bg-white border border-[#f0f0f0] rounded-[12px] p-3 ${canDeleteOwnRequest ? 'grid grid-cols-2 items-end gap-3' : 'flex w-[134px] flex-col gap-5 self-stretch justify-center'}`}
               >
                  <div className="flex flex-col gap-1">
                     <p className="text-md-b3 font-medium text-[#585858]">Borrowing USDC</p>
                     <p className="text-[20px] leading-[1.2] tracking-[-0.04em] font-semibold text-md-heading">
                        ${formatCurrency(loanData.loanAmount)}
                     </p>
                  </div>
                  {isOwnLoan ? (
                     // Their own request: what THEY pay back (less an attached fee discount, like the delete sheet), never the lender's "Get back" or profit.
                     <div className="flex flex-col gap-1">
                        <p className="text-md-b3 font-medium text-[#585858]">Pay back USDC</p>
                        <p className="text-[20px] leading-[1.2] tracking-[-0.04em] font-semibold text-md-heading">
                           ${formatCurrency(borrowerPaidTotal(loanData))}
                        </p>
                     </div>
                  ) : (
                     <GetBackAmount loanAmount={loanData.loanAmount} totalRepaymentAmount={loanData.totalRepaymentAmount} />
                  )}
               </div>
            </div>

            {isLenderCard && showDetails ? (
               <button
                  type="button"
                  onClick={() => setShowDetails(false)}
                  className="flex items-center gap-1 text-md-b3 font-medium text-md-neutral-800 hover:text-md-neutral-1200 transition-colors self-start -mt-2"
               >
                  <ChevronRight className="w-4 h-4 rotate-180" />
                  Back
               </button>
            ) : null}
            {showBorrowerContext && borrowerContext ? (
               <BorrowerContextPanel
                  context={borrowerContext}
                  lenderIouInfo={
                     !isBorrower && !isOwnLoan && !isLent && (showDetails || isPreviewRequest)
                        ? { loanAmount: loanData.loanAmount }
                        : undefined
                  }
                  boardExpiry={!isBorrower && !isOwnLoan && !isLent && (showDetails || isPreviewRequest) ? boardExpiry : undefined}
               />
            ) : null}

            {/* CTA + Borrower Link */}
            <div className="flex flex-col gap-4">
               {isFundingAdmin && !isOwnLoan && loanData.onHoldReason === 'over_cap' && loanData.loanStatus === 'Requested' ? (
                  // Team only: lenders can't see this request. Fund → Override → reason.
                  <p className="rounded-md-lg border border-[#f5c56b] bg-[#fff6e0] px-md-3 py-2 text-md-b3 font-semibold text-[#8a5300]">
                     🚧 Over this borrower&apos;s cap · hidden from lenders
                  </p>
               ) : null}
               {!isAuthenticated ? (
                  <Link
                     to="/sign-in"
                     className="w-full border border-md-primary-1200 text-md-primary-1200 text-md-b1 font-semibold py-md-3 rounded-md-lg flex items-center justify-center gap-2 transition-all duration-150 hover:bg-md-primary-100 active:scale-[0.98] active:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary-900"
                  >
                     View Request
                     <ChevronRight className="w-5 h-5" />
                  </Link>
               ) : isOwnLoan && requestStatus && loanData.loanStatus === 'Requested' ? (
                  <SentRequestStatus
                     card={requestStatus}
                     language={statusLanguage}
                     onCall={() => setShowRebook(true)}
                     onChanged={onRequestStatusChanged}
                  />
               ) : isOwnLoan && loanData.onHoldSince && loanData.onHoldReason !== SILENT_TEAM_HOLD && loanData.loanStatus === 'Requested' ? (
                  // Hidden from lenders until they rebook; booking a new call puts it straight back.
                  <div className="flex flex-col gap-md-2 rounded-md-lg border border-[#f5c56b] bg-[#fff6e0] p-md-3">
                     {loanData.onHoldReason === 'over_cap' ? (
                        <>
                           <p className="text-md-b2 font-semibold text-[#8a5300]">Our team is checking this amount</p>
                           <p className="text-md-b3 text-[#8a5300]">We&apos;ll message you soon.</p>
                        </>
                     ) : loanData.onHoldReason === 'team_check' ? (
                        // A person looks at it first (20261223100000_small_betting_hold). Never why.
                        <>
                           <p className="text-md-b2 font-semibold text-[#8a5300]">Our team is checking this request</p>
                           <p className="text-md-b3 text-[#8a5300]">We&apos;ll message you soon.</p>
                        </>
                     ) : loanData.onHoldReason === 'awaiting_proof' ? (
                        <ParkedForInfo />
                     ) : loanData.onHoldReason === 'not_sent' ? (
                        // The request check (20261221100000_request_decline) stopped it; it is removed in a moment and the
                        // borrower gets a message with why. Kind words only, never the reason here.
                        <>
                           <p className="text-md-b2 font-semibold text-[#8a5300]">We can&apos;t send this request</p>
                           <p className="text-md-b3 text-[#8a5300]">We&apos;re sending you a message about it now.</p>
                        </>
                     ) : loanData.onHoldReason === 'awaiting_call' ? (
                        <>
                           <p className="text-md-b2 font-semibold text-[#8a5300]">Waiting for your video call</p>
                           <p className="text-md-b3 text-[#8a5300]">
                              Moo-lenders will see this request after your short video call with us. Haven&apos;t booked yet, or need a new time?
                           </p>
                        </>
                     ) : (
                        <>
                           <p className="text-md-b2 font-semibold text-[#8a5300]">On hold: book a new call to put it back</p>
                           <p className="text-md-b3 text-[#8a5300]">
                              We missed you on your video call, so moo-lenders can&apos;t see this request for now. It goes straight back on the board
                              once you&apos;ve booked.
                           </p>
                        </>
                     )}
                     {loanData.onHoldReason === 'over_cap' || loanData.onHoldReason === 'team_check' || loanData.onHoldReason === 'awaiting_proof' || loanData.onHoldReason === 'not_sent' ? null : (
                        <button
                           type="button"
                           onClick={() => setShowRebook(true)}
                           className="w-full rounded-md-lg bg-md-primary-1200 py-md-3 text-md-b1 font-semibold text-md-neutral-100 transition-all duration-150 hover:brightness-110 active:scale-[0.98]"
                        >
                           {loanData.onHoldReason === 'awaiting_call' ? 'Book or change your call' : 'Book a new call'}
                        </button>
                     )}
                  </div>
               ) : isOwnLoan ? (
                  <div className="bg-md-neutral-500 text-md-neutral-1200 text-md-b1 font-semibold py-md-3 rounded-md-lg text-center cursor-not-allowed">
                     Your Loan Request
                  </div>
               ) : isPreviewRequest ? (
                  <Link
                     to={borrowerDetailsHref}
                     className="w-full bg-md-primary-1200 text-md-neutral-100 text-md-b1 font-semibold py-md-3 rounded-md-lg flex items-center justify-center gap-2 transition-all duration-150 hover:brightness-110 active:scale-[0.98] active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary-900"
                  >
                     View Request
                     <ChevronRight className="w-5 h-5" />
                  </Link>
               ) : isLent ? (
                  <div className="bg-md-neutral-500 text-md-neutral-1200 text-md-b1 font-semibold py-md-3 rounded-md-lg text-center cursor-not-allowed">
                     Help Received
                  </div>
               ) : isBorrower ? (
                  <Link
                     to={isOwnLoan ? `/loan/${loanData.id}` : borrowerDetailsHref}
                     className="w-full border border-md-primary-1200 text-md-primary-1200 text-md-b1 font-semibold py-md-3 rounded-md-lg flex items-center justify-center gap-2 transition-all duration-150 hover:bg-md-primary-100 active:scale-[0.98] active:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary-900"
                  >
                     View Details
                     <ExternalLink className="w-5 h-5" />
                  </Link>
               ) : isIndoLoan && !isOwnLoan && !isFundingAdmin ? (
                  // Indonesia requests are paid to the borrower's Walt by Moodeng, never by a lender on Base.
                  // Moodeng's funding accounts get the normal buttons below; Send Your Help opens Vault Lend.
                  <div className="w-full rounded-md-lg bg-md-neutral-500 py-md-3 text-center text-md-b2 font-semibold text-md-neutral-1200">
                     Dibayar oleh Moodeng · Paid by Moodeng
                  </div>
               ) : isLenderCard && !showDetails ? (
                  <button
                     type="button"
                     onClick={() => setShowDetails(true)}
                     className="w-full bg-md-primary-1200 text-md-neutral-100 text-md-b1 font-semibold py-md-3 rounded-md-lg flex items-center justify-center gap-2 transition-all duration-150 hover:brightness-110 active:scale-[0.98] active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary-900"
                  >
                     View Request
                     <ChevronRight className="w-5 h-5" />
                  </button>
               ) : (
                  <button
                     onClick={handleLend}
                     disabled={isProcessing}
                     type="button"
                     data-tour-target="lender-send-help-button"
                     className="w-full bg-md-primary-1200 text-md-neutral-100 text-md-b1 font-semibold py-md-3 rounded-md-lg flex items-center justify-center gap-2 transition-all duration-150 hover:brightness-110 active:scale-[0.98] active:brightness-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100 disabled:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-md-primary-900"
                  >
                     {isProcessing ? 'Processing...' : 'Send Your Help'}
                     {!isProcessing && <Send className="w-5 h-5" />}
                  </button>
               )}

               {/* Base Pay is the one-tap default; give non-Base lenders an explicit way in. */}
               {isLenderCard && showDetails && !isLent && !isOwnLoan && !isProcessing && !isConnected && !isIndoLoan ? (
                  <button
                     type="button"
                     onClick={() => setShowWalletChecklist(true)}
                     className="flex items-center justify-center gap-2 text-md-b2 font-semibold text-md-neutral-800 transition-colors hover:text-md-primary-1200"
                  >
                     Use a different wallet
                  </button>
               ) : null}

               {/* View Borrower Details — hidden for logged-out users and borrowers viewing others */}
               {isAuthenticated && (!isBorrower || isOwnLoan) ? (
                  borrowerUsername ? (
                     <Link
                        to={borrowerDetailsHref}
                        data-tour-target="lender-borrower-details-link"
                        className="flex items-center justify-center gap-2 text-md-b2 font-semibold text-[#2154e8]"
                     >
                        View Borrower Details
                        <ExternalLink className="w-5 h-5" />
                     </Link>
                  ) : (
                     <span className="flex items-center justify-center gap-2 text-md-b2 font-semibold text-md-neutral-800 cursor-not-allowed">
                        View Borrower Details
                        <ExternalLink className="w-5 h-5" />
                     </span>
                  )
               ) : null}
            </div>
         </div>

         {showWalletChecklist ? (
            <LendChecklistModal
               amountLabel={`$${formatCurrency(loanData.loanAmount)}`}
               borrowerName={borrowerDisplayName}
               connected={isConnected}
               connectedAddress={account.address}
               isProcessing={isProcessing}
               onConnect={() => openConnectModal?.()}
               onConfirm={handleConfirmFromChecklist}
               onClose={() => setShowWalletChecklist(false)}
            />
         ) : null}

         {/* Borrower's own request on hold: book a new call without leaving the board. */}
         {showRebook && userId ? (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true">
               <div className="max-h-[92vh] w-full max-w-modal overflow-hidden rounded-t-[24px] bg-white sm:rounded-[24px]">
                  <VideoCallStep
                     userId={userId}
                     requireUpcoming
                     intro={
                        loanData.onHoldReason === 'awaiting_call'
                           ? 'Pick a time for your call. Your request goes on the board once we’ve met.'
                           : 'Book a new call and your request goes straight back on the board.'
                     }
                     continueLabel="Done"
                     onBack={() => setShowRebook(false)}
                     onContinue={() => setShowRebook(false)}
                     onBooked={() => {
                        // The booking clears the hold on the server; refresh so the card updates.
                        window.setTimeout(() => void dispatch(fetchLoans()), 4000);
                     }}
                  />
               </div>
            </div>
         ) : null}

         {/* Internal funding fork (George/Emma only): Direct Lend vs Smart Contract Lend */}
         {showFundingModal ? (
            <Suspense fallback={null}>
               <FundingMethodModal
                  target={
                     {
                        loanId: loanData.id,
                        borrowerUserId: loanData.borrowerUser ?? null,
                        borrowerWallet: loanData.borrowerWallet ?? null,
                        borrowerName: borrowerDisplayName,
                        principal: Number(loanData.loanAmount ?? 0),
                        totalOwed: Number(loanData.totalRepaymentAmount ?? 0),
                        dueDate: loanData.dueDate ?? '',
                        market: isIndoLoan ? 'ID' : null,
                        repaymentSchedule: loanData.repaymentSchedule ?? null
                     } satisfies FundLoanTarget
                  }
                  onClose={() => {
                     clearFundResume();
                     setShowFundingModal(false);
                  }}
                  onDirectLend={runDirectLend}
                  onFunded={handleFetch}
               />
            </Suspense>
         ) : null}

      </>
   );
}

/**
 * Lenders tapped "Good Standing" (4 people) with nothing happening. It now sparkles, and for a
 * verified borrower flips in place to "ID verified" for 3s. No extra text stays on the card.
 */
function GoodStandingBadge({ isVerified }: { isVerified: boolean }) {
   const { flipped, flip } = useTapFlip(3000);
   const { ref, play } = useReplayClass<HTMLButtonElement>();
   const { burst, layer } = useFloatingParticles();

   const handleTap = (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      play('tap-wiggle');
      burst(() => <Sparkles className="size-4 text-[#f5b301]" strokeWidth={2} />, { count: 3, spreadX: 50, rise: 34, originY: '20%' });
      if (isVerified) flip();
   };

   return (
      <button
         ref={ref}
         type="button"
         onClick={handleTap}
         className="relative inline-flex items-center justify-center px-md-1 py-md-0 rounded-[30px] border border-md-green-600 bg-[rgba(0,134,36,0.05)] text-md-b4 [perspective:300px]"
      >
         <FlipFace
            flipped={flipped}
            front={<span className="text-md-b4 font-semibold text-md-green-600">Good Standing</span>}
            back={
               <span className="inline-flex items-center gap-0.5 text-md-b4 font-semibold text-md-green-600">
                  <BadgeCheck className="size-3.5" strokeWidth={2.25} aria-hidden="true" />
                  ID verified
               </span>
            }
         />
         {layer}
      </button>
   );
}

/** "Get back USDC" flips in place to the lender's profit for 3s, then back (2 people tapped it). */
function GetBackAmount({ loanAmount, totalRepaymentAmount }: { loanAmount: number; totalRepaymentAmount: number }) {
   const { flipped, flip } = useTapFlip(3000);
   const profit = Math.max(totalRepaymentAmount - loanAmount, 0);
   const percent = loanAmount > 0 ? Math.round((profit / loanAmount) * 100) : 0;

   return (
      <button
         type="button"
         onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            flip();
         }}
         className="flex flex-col gap-1 text-left [perspective:300px]"
      >
         <FlipFace
            flipped={flipped}
            front={
               <span className="flex flex-col gap-1">
                  <span className="text-md-b3 font-medium text-[#585858]">Get back USDC</span>
                  <span className="text-[20px] leading-[1.2] tracking-[-0.04em] font-semibold text-md-green-600">
                     ${formatCurrency(totalRepaymentAmount)}
                  </span>
               </span>
            }
            back={
               <span className="flex flex-col gap-1">
                  <span className="text-md-b3 font-medium text-[#585858]">Your profit {percent}%</span>
                  <span className="text-[20px] leading-[1.2] tracking-[-0.04em] font-semibold text-md-green-600">
                     +${formatCurrency(profit)}
                  </span>
               </span>
            }
         />
      </button>
   );
}
