import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AlertCircle, ChevronLeft, Clock3, Gift, Pencil, Trash2, X } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAccount } from 'wagmi';

import { useToast } from '@/components/ToastSystem/hooks/useToast';
import { TOAST_TYPES } from '@/components/ToastSystem/types';
import UserAvatar from '@/components/UserAvatar';
import LoadFilm from '@/components/waiting/LoadFilm';

import { useClickOutside } from '@/hooks/useClickOutside';
import useWallet, { type PaymentMethod } from '@/hooks/useWallet';

import type { LocaleCode } from '@/i18n';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import {
   clearPendingBasePayment,
   isPaymentHeld,
   markPendingBasePaymentHeld,
   paymentErrorMessage,
   registerPendingBasePayment
} from '@/lib/basePayReconciliation';
import { getLoanRequestCooldownMessage } from '@/lib/loanRequestRepostStatus';
import { fetchUserProfiles } from '@/store/slices/authSlice';
import { confirmLoanPayment, deleteLoan, fetchLoanRequestRepostStatus, getUserLoans } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import { borrowerPaidTotal, borrowerRemaining, borrowerRepaidSoFar, returnableInterest, shortDollars, shownFeeDiscount } from '@/lib/feeDiscount';
import type { Loan } from '@/types/loanTypes';
import { isOffPlatformSettledRefund, LoanStatus as LoanStatusValue, RepaymentStatus } from '@/types/loanTypes';
import { canEditLoanRequest } from '@/lib/editLoanRequest';
import DeleteLoanRequestModal from '@/views/dashboard/components/DeleteLoanRequestModal';
import EditLoanRequestModal from '@/views/dashboard/components/EditLoanRequestModal';
import { getTransactionLoanStatus, type TransactionLoanStatus } from '@/views/transactions/transactionHistoryFilters';
import { currentDateLocale } from '@/utils/dateFormatters';

function buildPreviewLoan(): Loan {
   return {
      id: 'preview-active-loan',
      trackingId: 'preview-active-loan',
      borrowerUser: 'preview-borrower',
      lenderUser: '',
      borrowerWallet: '0x71c...9d42',
      lenderWallet: '0x8a4...19b0',
      loanAmount: 12,
      repaidAmount: 0,
      totalRepaymentAmount: 13.5,
      reason: 'Test loan: phone repair and daily expenses',
      loanStatus: LoanStatusValue.LENT,
      repaymentStatus: RepaymentStatus.UNPAID,
      dueDate: '2026-06-18T00:00:00.000Z',
      coin: 'USDC',
      hash: [],
      createdAt: '2026-05-05T00:00:00.000Z',
      updatedAt: '2026-05-05T00:00:00.000Z',
      fundedAt: '2026-05-05T00:00:00.000Z'
   };
}

// Dev-only: the borrower's own unfunded request (?mockData=rich&status=pending), to review the delete button.
function buildPreviewPendingLoan(): Loan {
   return {
      ...buildPreviewLoan(),
      id: 'preview-pending-request',
      trackingId: 'preview-pending-request',
      lenderWallet: '',
      loanStatus: LoanStatusValue.REQUESTED,
      dueDate: '2026-11-14T00:00:00.000Z',
      createdAt: '2026-10-14T03:29:56.000Z',
      updatedAt: '2026-10-14T03:29:56.000Z',
      fundedAt: undefined
   };
}

// Dev-only: a fully-repaid loan seen from the lender's side, with made-up wallet addresses and a
// made-up repayment tx hash, so the "Repayment destination" card (incl. explorer link + the
// connected-wallet-mismatch note) can be reviewed in the preview harness. Not used in production.
function buildPreviewLenderLoan(): Loan {
   return {
      id: 'preview-lender-repaid',
      trackingId: 'preview-lender-repaid',
      borrowerUser: 'preview-borrower',
      lenderUser: 'preview-lender',
      borrowerWallet: '0xfB16E78562aB58Fdcb52E263fB63688c35B72037',
      lenderWallet: '0x61F03301c95C131B184fFb7c797BDb91881266e3',
      loanAmount: 20,
      repaidAmount: 23,
      totalRepaymentAmount: 23,
      reason: 'Emergency bill payment until salary is credited',
      loanStatus: LoanStatusValue.LENT,
      repaymentStatus: RepaymentStatus.PAID,
      dueDate: '2026-07-31T00:00:00.000Z',
      coin: 'USDC',
      hash: ['0xfde02670b100792f17106b0c70a35a577d67d1d4481a4c238b2c0a901fb896c3'],
      createdAt: '2026-07-22T00:00:00.000Z',
      updatedAt: '2026-07-27T04:00:00.000Z',
      fundedAt: '2026-07-22T12:00:00.000Z',
      repaidAt: '2026-07-27T04:00:00.000Z'
   };
}

function formatCurrency(amount: number): string {
   return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
   }).format(amount);
}

function formatDate(dateStr: string | undefined | null): string {
   if (!dateStr) return '—';
   return new Date(dateStr).toLocaleDateString(currentDateLocale(), { month: 'short', day: '2-digit', year: 'numeric' });
}

/** A due date is a calendar date saved as midnight UTC: read in UTC, or a lender in America sees the day before. */
const formatDueDate = (dateStr: string | undefined | null): string =>
   dateStr
      ? new Date(dateStr).toLocaleDateString(currentDateLocale(), { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC' })
      : '—';

// Lines with a name and an amount in the middle: the page translation can't reorder those, so each language has its own.
// `on` is the date, or '' when there is none.
type GiftLines = {
   returned: (sum: string, name: string) => string;
   lender: (sum: string, name: string, on: string) => string;
   borrower: (sum: string, name: string, on: string) => string;
};
const GIFT_LINES: Record<LocaleCode, GiftLines> = {
   en: {
      returned: (sum, name) => `You returned ${sum} to ${name}. That was kind of you.`,
      lender: (sum, name, on) => `${sum} was sent back to ${name}${on && ` on ${on}`}.`,
      borrower: (sum, name, on) => `${name} sent back ${sum}${on && ` on ${on}`}.`
   },
   fil: {
      returned: (sum, name) => `Ibinalik mo ang ${sum} kay ${name}. Ang bait mo.`,
      lender: (sum, name, on) => `Naibalik ang ${sum} kay ${name}${on && ` noong ${on}`}.`,
      borrower: (sum, name, on) => `Ibinalik ni ${name} ang ${sum}${on && ` noong ${on}`}.`
   },
   id: {
      returned: (sum, name) => `Kamu mengembalikan ${sum} kepada ${name}. Baik sekali kamu.`,
      lender: (sum, name, on) => `${sum} sudah dikembalikan kepada ${name}${on && ` pada ${on}`}.`,
      borrower: (sum, name, on) => `${name} mengembalikan ${sum}${on && ` pada ${on}`}.`
   },
   th: {
      returned: (sum, name) => `คุณคืน ${sum} ให้ ${name} แล้ว ใจดีมากเลย`,
      lender: (sum, name, on) => `คืน ${sum} ให้ ${name} แล้ว${on && `เมื่อ ${on}`}`,
      borrower: (sum, name, on) => `${name} คืน ${sum} แล้ว${on && `เมื่อ ${on}`}`
   },
   vi: {
      returned: (sum, name) => `Bạn đã gửi lại ${sum} cho ${name}. Bạn thật tốt bụng.`,
      lender: (sum, name, on) => `Đã gửi lại ${sum} cho ${name}${on && ` vào ${on}`}.`,
      borrower: (sum, name, on) => `${name} đã gửi lại ${sum}${on && ` vào ${on}`}.`
   }
};
const useGiftLines = () => GIFT_LINES[useOptionalLocalization()?.locale ?? 'en'];

function StatusChip({ status }: { status: TransactionLoanStatus }) {
   const map: Record<TransactionLoanStatus, { label: string; className: string; icon: React.ReactNode }> = {
      REPAID: {
         label: 'REPAID',
         className: 'border-md-green-700 text-md-green-700 bg-transparent',
         icon: (
            <span className="w-3 h-3 rounded-full bg-md-green-700 flex items-center justify-center shrink-0">
               <span className="text-white text-[8px] font-bold leading-none">&#10003;</span>
            </span>
         )
      },
      REFUNDED: {
         label: 'REFUNDED',
         className: 'border-md-primary-900 text-md-primary-900 bg-transparent',
         icon: (
            <span className="w-3 h-3 rounded-full bg-md-primary-900 flex items-center justify-center shrink-0">
               <span className="text-white text-[8px] font-bold leading-none">&#8617;</span>
            </span>
         )
      },
      ACTIVE: {
         label: 'ACTIVE',
         className: 'border-md-blue-500 text-md-blue-500 bg-transparent',
         icon: <AlertCircle className="w-3 h-3 shrink-0" strokeWidth={2.5} />
      },
      DEFAULT: {
         label: 'DEFAULT',
         className: 'border-md-red-500 text-md-red-500 bg-transparent',
         icon: <AlertCircle className="w-3 h-3 shrink-0" strokeWidth={2.5} />
      },
      PENDING: {
         label: 'PENDING',
         className: 'border-[#e65100] text-[#e65100] bg-transparent',
         icon: (
            <span className="w-3 h-3 rounded-full border-[1.5px] border-[#e65100] flex items-center justify-center shrink-0">
               <span className="text-[8px] font-bold leading-none">!</span>
            </span>
         )
      },
      PARTIAL: {
         label: 'PARTIAL',
         className: 'border-md-yellow-700 text-md-yellow-700 bg-md-yellow-700/15',
         icon: null
      }
   };
   const { label, className, icon } = map[status];
   return (
      <span className={`inline-flex items-center gap-1 px-md-1 py-md-0 rounded-[24px] border ${className}`}>
         {icon}
         <span className="text-md-b4 font-semibold">{label}</span>
      </span>
   );
}

type StepState = 'done' | 'active' | 'due' | 'pending';

interface TimelineStep {
   key: 'requested' | 'funded' | 'partial_repayment' | 'repaid' | 'interest_returned';
   label: string;
   description?: React.ReactNode;
   state: StepState;
}

function getActiveStepKey(loan: Loan): TimelineStep['key'] | null {
   if (loan.loanStatus === 'Requested') return 'funded';
   if (loan.repaymentStatus === 'Paid' && loan.interestReturnedAt) return null;
   if (loan.repaymentStatus === 'Paid') return null;
   return 'repaid';
}

function buildTimeline(loan: Loan): TimelineStep[] {
   const activeKey = getActiveStepKey(loan);
   const showPartial = activeKey === 'partial_repayment' || (activeKey === 'repaid' && loan.repaymentStatus === 'Partial');
   const interestAmount = loan.totalRepaymentAmount - loan.loanAmount;
   const showInterestReturned = loan.repaymentStatus === 'Paid' && interestAmount > 0.005 && !!loan.interestReturnedAt;

   const order: TimelineStep['key'][] = [
      'requested',
      'funded',
      ...(showPartial ? (['partial_repayment'] as TimelineStep['key'][]) : []),
      'repaid',
      ...(showInterestReturned ? (['interest_returned'] as TimelineStep['key'][]) : [])
   ];
   const activeIdx = activeKey ? order.indexOf(activeKey) : order.length;

   const stateFor = (key: TimelineStep['key'], idx: number): StepState => {
      if (idx < activeIdx) return 'done';
      if (idx === activeIdx) return key === 'repaid' ? 'due' : 'active';
      return 'pending';
   };

   const descriptionFor = (key: TimelineStep['key'], state: StepState): React.ReactNode => {
      if (key === 'requested') return formatDate(loan.createdAt);
      if (key === 'funded') {
         if (state === 'done') return formatDate(loan.fundedAt ?? loan.updatedAt);
         if (state === 'active') return 'Not funded yet';
         return undefined;
      }
      if (key === 'partial_repayment') {
         if (state === 'done') return formatDate(loan.updatedAt);
         return 'If applicable';
      }
      if (key === 'repaid') {
         if (state === 'done') return formatDate(loan.repaidAt ?? loan.updatedAt);
         if (loan.loanStatus === 'Requested') return 'Available after funding';
         return <>Due {formatDueDate(loan.dueDate)}</>;
      }
      if (key === 'interest_returned') {
         return formatDate(loan.interestReturnedAt);
      }
      return undefined;
   };

   const labelFor = (key: TimelineStep['key'], state: StepState): string => {
      if (key === 'repaid' && loan.refundedAt) return isOffPlatformSettledRefund(loan) ? 'Repaid' : 'Refunded';
      if (key === 'funded' && state === 'active') return 'Waiting for moo-lender';
      if (key === 'repaid' && loan.loanStatus === 'Requested') return 'Repayment schedule';
      if (key === 'repaid' && state !== 'done') return 'Repayment due';
      const labels: Record<TimelineStep['key'], string> = {
         requested: 'Requested',
         funded: 'Funded',
         partial_repayment: 'Partial repayment',
         repaid: 'Repaid',
         interest_returned: 'Interest returned'
      };
      return labels[key];
   };

   return order.map((key, idx) => {
      const state = stateFor(key, idx);
      return {
         key,
         label: labelFor(key, state),
         description: descriptionFor(key, state),
         state
      };
   });
}

function StepDot({ state }: { state: StepState }) {
   if (state === 'done') {
      return (
         <span className="w-6 h-6 rounded-full bg-md-timeline-active flex items-center justify-center shrink-0">
            <span className="text-white text-[12px] font-bold leading-none">&#10003;</span>
         </span>
      );
   }
   if (state === 'active') {
      return (
         <span className="relative w-7 h-7 shrink-0 flex items-center justify-center" aria-hidden="true">
            <span className="absolute inset-[-3px] rounded-full border border-[#e65100]/20 bg-[#fff5ec]" />
            <span className="absolute inset-[1px] rounded-full border border-dashed border-md-timeline-border" />
            <span className="relative w-6 h-6 rounded-full bg-white border-2 border-[#e65100] flex items-center justify-center">
               <span className="w-[7px] h-[7px] rounded-full bg-[#e65100]" />
            </span>
         </span>
      );
   }
   if (state === 'due') {
      return (
         <span className="relative w-7 h-7 shrink-0 flex items-center justify-center" aria-hidden="true">
            <span className="absolute inset-[-5px] rounded-full border border-md-primary-300 bg-md-primary-100/40 motion-safe:animate-pulse" />
            <span className="relative w-7 h-7 rounded-full bg-white border-2 border-md-primary-900 shadow-[0_0_0_4px_rgba(131,54,240,0.14)] flex items-center justify-center">
               <span className="w-3 h-3 rounded-full bg-md-primary-900" />
            </span>
         </span>
      );
   }
   return <span className="w-6 h-6 rounded-full bg-md-timeline-bg border-2 border-md-timeline-border shrink-0" />;
}

function StepConnector({ nextState }: { nextState: StepState }) {
   if (nextState === 'done') {
      return <span className="w-0.5 flex-1 min-h-10 bg-md-timeline-active" />;
   }
   return <span className="flex-1 min-h-10 border-l-2 border-dashed border-md-timeline-border" />;
}

function Timeline({ loan }: { loan: Loan }) {
   const steps = buildTimeline(loan);
   const isPendingFunding = loan.loanStatus === 'Requested';
   return (
      <div className="flex flex-col">
         {steps.map((step, i) => {
            const isLast = i === steps.length - 1;
            const nextStep = steps[i + 1];
            const labelColor =
               step.state === 'active'
                  ? 'text-[#a24a00]'
                  : step.state === 'pending' || (isPendingFunding && step.key === 'repaid')
                    ? 'text-md-timeline-text'
                    : 'text-md-primary-2000';
            return (
               <div key={step.key} className="flex gap-md-3">
                  <div className="flex flex-col items-center">
                     <StepDot state={step.state} />
                     {!isLast && nextStep ? <StepConnector nextState={nextStep.state} /> : null}
                  </div>
                  <div className={`flex-1 flex flex-col gap-1 ${isLast ? '' : 'pb-md-3'}`}>
                     <span className="flex items-center gap-2">
                        <span className={`text-md-b1 font-semibold ${labelColor}`}>{step.label}</span>
                        {step.state === 'due' ? (
                           <span className="rounded-full bg-md-primary-100 px-2.5 py-1 text-md-b4 font-semibold text-md-primary-900 border border-md-primary-300">
                              Due
                           </span>
                        ) : null}
                        {step.state === 'active' ? (
                           <span className="rounded-full bg-[#fff5ec] px-2.5 py-1 text-md-b4 font-semibold text-[#a24a00] border border-[#ffd7b8]">
                              Pending
                           </span>
                        ) : null}
                     </span>
                     {step.description ? <span className="text-md-b3 text-md-timeline-text">{step.description}</span> : null}
                  </div>
               </div>
            );
         })}
      </div>
   );
}

interface ReturnInterestCardProps {
   name: string;
   avatarUrl?: string;
   amount: number;
   coin: string;
   onOpen: () => void;
}

function ReturnInterestCard({ name, avatarUrl, amount, coin, onOpen }: ReturnInterestCardProps) {
   return (
      <div className="overflow-hidden rounded-md-xl shadow-md-card">
         <div className="bg-md-green-900 px-md-4 py-3 flex items-center gap-2">
            <Gift className="h-4 w-4 text-white/70" aria-hidden="true" />
            <span className="text-md-b4 font-semibold tracking-widest text-white/90 uppercase">Optional Gift</span>
         </div>
         <div className="bg-white px-md-4 py-md-4 flex flex-col gap-md-4">
            <div className="flex items-center gap-md-3">
               <UserAvatar src={avatarUrl} alt={name} size={40} />
               <div className="flex flex-col gap-0.5 min-w-0">
                  <p className="text-md-b1 font-semibold text-md-primary-2000 truncate">
                     <span data-i18n-skip="">{name}</span> paid back in full
                  </p>
                  <p className="text-md-b3 text-md-neutral-1000">Would you like to return the interest as a gift?</p>
               </div>
            </div>
            <div className="rounded-[12px] bg-md-green-100 px-md-4 py-md-3 flex items-center justify-between">
               <span className="text-md-b3 text-md-green-900/80">Interest to return</span>
               <span className="text-md-b1 font-semibold text-md-green-900">
                  {amount.toFixed(2)} {coin}
               </span>
            </div>
            <button
               type="button"
               onClick={onOpen}
               className="w-full inline-flex min-h-[56px] items-center justify-center gap-2 rounded-[16px] bg-md-green-900 px-md-4 py-md-3 text-md-b1 font-semibold text-white active:scale-[0.99]"
            >
               <Gift className="h-4 w-4" aria-hidden="true" />
               Return {amount.toFixed(2)} {coin}
            </button>
         </div>
      </div>
   );
}

interface ReturnInterestSheetProps {
   open: boolean;
   name: string;
   amount: number;
   coin: string;
   /** Set once the payment is submitted (userOp/tx hash) — flips "Sending" copy to "Confirming". */
   pendingHash?: string | null;
   /** Chain explorer base URL, for a "View transaction" link once the hash is known. */
   explorerBaseUrl?: string;
   onConfirm: () => Promise<boolean>;
   onClose: () => void;
}

function ReturnInterestSheet({ open, name, amount, coin, pendingHash, explorerBaseUrl, onConfirm, onClose }: ReturnInterestSheetProps) {
   const [step, setStep] = useState<'confirm' | 'sending' | 'success'>('confirm');
   const lines = useGiftLines();
   const explorerTxUrl = pendingHash && explorerBaseUrl ? `${explorerBaseUrl}/tx/${pendingHash}` : null;

   useEffect(() => {
      if (open) setStep('confirm');
   }, [open]);

   const handleSend = async () => {
      setStep('sending');
      const ok = await onConfirm();
      if (ok) {
         setStep('success');
      } else {
         setStep('confirm');
      }
   };

   if (!open) return null;

   return (
      <>
         <style>{`@keyframes returnSheetUp { from { transform: translateY(100%); } to { transform: translateY(0); } }`}</style>
         <div className="fixed inset-0 z-[60] bg-black/40" onClick={onClose} aria-hidden="true" />
         <div
            className="fixed bottom-0 left-0 right-0 z-[70] flex justify-center"
            style={{ animation: 'returnSheetUp 0.28s cubic-bezier(0.32,0.72,0,1) both' }}
         >
            <div className="w-full max-w-[440px] bg-white rounded-t-[24px] pt-3 pb-10">
               <div className="flex justify-center mb-2">
                  <div className="h-1 w-10 rounded-full bg-md-neutral-300" />
               </div>

               {step === 'confirm' && (
                  <div className="flex flex-col gap-md-4">
                     <div className="flex items-center justify-between px-md-4">
                        <h3 className="text-md-h5 font-semibold text-md-primary-2000">Return interest?</h3>
                        <button
                           type="button"
                           onClick={onClose}
                           aria-label="Close"
                           className="flex h-8 w-8 items-center justify-center rounded-full text-md-neutral-1000 hover:bg-md-neutral-200 active:bg-md-neutral-300"
                        >
                           <X className="h-4 w-4" />
                        </button>
                     </div>
                     <div className="mx-md-4 rounded-[16px] bg-md-green-100 px-md-4 py-5 flex flex-col items-center gap-1">
                        <span className="text-md-b3 text-md-green-900/70">
                           Returning to <span data-i18n-skip="">{name}</span>
                        </span>
                        <span className="text-[32px] font-semibold leading-tight tracking-tight text-md-green-900">
                           {amount.toFixed(2)} {coin}
                        </span>
                     </div>
                     <p className="px-md-4 text-md-b3 text-md-neutral-1000 text-center">
                        This is a voluntary gift — once sent, it can't be reversed.
                     </p>
                     <div className="px-md-4 flex flex-col gap-md-2">
                        <button
                           type="button"
                           onClick={() => {
                              void handleSend();
                           }}
                           className="w-full inline-flex min-h-[56px] items-center justify-center gap-2 rounded-[16px] bg-md-green-900 px-md-4 py-md-3 text-md-b1 font-semibold text-white active:scale-[0.99]"
                        >
                           <Gift className="h-4 w-4" aria-hidden="true" />
                           Send {amount.toFixed(2)} {coin}
                        </button>
                        <button type="button" onClick={onClose} className="w-full py-md-3 text-md-b1 font-semibold text-md-neutral-1200">
                           Cancel
                        </button>
                     </div>
                  </div>
               )}

               {step === 'sending' && (
                  <div className="flex flex-col items-center gap-md-4 px-md-4 py-10">
                     <div className="h-16 w-16 animate-spin rounded-full border-[3px] border-md-green-100 border-t-md-green-900" />
                     <div className="flex flex-col gap-1 items-center">
                        <p className="text-md-b1 font-semibold text-md-primary-2000">{pendingHash ? 'Confirming on Base…' : 'Sending…'}</p>
                        <p className="text-md-b3 text-md-neutral-1000 text-center">
                           {pendingHash ? 'Recording your gift — hang tight.' : 'Approve the transaction in your wallet.'}
                        </p>
                     </div>
                     {explorerTxUrl ? (
                        <a
                           href={explorerTxUrl}
                           target="_blank"
                           rel="noopener noreferrer"
                           className="text-md-b3 font-semibold text-md-green-900 underline"
                        >
                           View transaction
                        </a>
                     ) : null}
                     {/* Never trap the user on this screen: closing is safe — the payment keeps
                         settling and reconciliation finishes the record if this tab goes away. */}
                     <button type="button" onClick={onClose} className="w-full py-md-2 text-md-b3 font-semibold text-md-neutral-1200">
                        Hide — this keeps going on its own
                     </button>
                  </div>
               )}

               {step === 'success' && (
                  <div className="flex flex-col items-center gap-md-5 px-md-4 py-8">
                     <div className="flex h-20 w-20 items-center justify-center rounded-full bg-md-green-100">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-md-green-900">
                           <span className="text-white text-[22px] font-bold leading-none">&#10003;</span>
                        </div>
                     </div>
                     <div className="flex flex-col gap-2 items-center text-center">
                        <h3 className="text-md-h4 font-semibold text-md-primary-2000">Sent successfully!</h3>
                        <p className="text-md-b2 text-md-neutral-1000" data-i18n-skip="">
                           {lines.returned(`${amount.toFixed(2)} ${coin}`, name)}
                        </p>
                     </div>
                     <button
                        type="button"
                        onClick={onClose}
                        className="w-full inline-flex min-h-[56px] items-center justify-center rounded-[16px] bg-md-primary-1200 px-md-4 py-md-3 text-md-b1 font-semibold text-md-neutral-100 active:scale-[0.99]"
                     >
                        Done
                     </button>
                  </div>
               )}
            </div>
         </div>
      </>
   );
}

interface InterestBannerProps {
   amount: number;
   coin: string;
   name: string;
   date: string;
   variant: 'lender' | 'borrower';
}

function InterestBanner({ amount, coin, name, date, variant }: InterestBannerProps) {
   const header = variant === 'lender' ? 'Interest returned' : 'Gift from your moo-lender';
   const title = variant === 'lender' ? 'You returned the interest' : 'Interest returned!';
   const body = useGiftLines()[variant](`${amount.toFixed(2)} ${coin}`, name, date !== '—' ? date : '');

   return (
      <div className="overflow-hidden rounded-md-xl shadow-md-card">
         <div className="bg-md-green-900 px-md-4 py-3 flex items-center gap-2">
            <Gift className="h-4 w-4 text-white/70" aria-hidden="true" />
            <span className="text-md-b4 font-semibold tracking-widest text-white/90 uppercase">{header}</span>
         </div>
         <div className="bg-md-green-100/40 px-md-4 py-md-4 flex items-start gap-md-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-md-green-900/10 text-md-green-900">
               <Gift className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-1">
               <p className="text-md-b1 font-semibold text-md-green-900">{title}</p>
               <p className="text-md-b3 text-md-green-900/80" data-i18n-skip="">
                  {body}
               </p>
            </div>
         </div>
      </div>
   );
}

export default function TransactionDetail() {
   const { loanId } = useParams<{ loanId: string }>();
   const navigate = useNavigate();
   const [searchParams] = useSearchParams();
   const dispatch = useDispatch<AppDispatch>();
   const user = useSelector((state: RootState) => state.auth.user);
   const gloans = useSelector((state: RootState) => state.loans.loans.gloans);
   const userProfiles = useSelector((state: RootState) => state.auth.userProfiles);
   const isLoansLoading = useSelector((state: RootState) => state.loans.isLoading);
   const isPreview = import.meta.env.DEV && searchParams.get('mockData') === 'rich';
   const previewAsLender = isPreview && searchParams.get('role') === 'lender';
   const previewPending = isPreview && searchParams.get('status') === 'pending';
   // Opened by its address (or refreshed): the loans have not been asked for yet, so "not found" means nothing.
   const [loansAsked, setLoansAsked] = useState(false);
   const [modalOpen, setModalOpen] = useState(false);
   const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
   const [showEdit, setShowEdit] = useState(false);
   const [isDeletingRequest, setIsDeletingRequest] = useState(false);
   const [returnedTxHash, setReturnedTxHash] = useState<string | null>(null);
   // Sent, but the team checks it first: no "you returned the interest" yet, and no second send.
   const [returnHeld, setReturnHeld] = useState(false);
   const returnInFlightRef = useRef(false);
   const { payUsdc } = useWallet();
   const { showToast } = useToast();
   const account = useAccount();

   const loan = useMemo(() => {
      const foundLoan = gloans.find((l) => l.id === loanId);
      if (foundLoan) return foundLoan;
      if (previewAsLender) return buildPreviewLenderLoan();
      if (previewPending) return buildPreviewPendingLoan();
      return isPreview ? buildPreviewLoan() : undefined;
   }, [gloans, isPreview, previewAsLender, previewPending, loanId]);

   useEffect(() => {
      if (!user?.id || isPreview) return;
      // Always refetch on mount — not only when the loan is missing from the
      // store. A cached loan can be stale (e.g. a lender funded it since the
      // last fetch), and without this the detail view would keep showing the
      // old "Pending" status until a full page reload.
      dispatch(getUserLoans({ userId: user.id }))
         .unwrap()
         .catch((err: Error) => console.error('Error loading loan:', err.message))
         .finally(() => setLoansAsked(true));
   }, [dispatch, user?.id, isPreview]);

   useEffect(() => {
      if (!loan || !user?.id) return;
      const cpId = loan.lenderUser === user.id ? loan.borrowerUser : loan.lenderUser;
      if (cpId && !userProfiles[cpId]) {
         dispatch(fetchUserProfiles([cpId])).catch((err: Error) => console.error('Error fetching counterparty profile:', err.message));
      }
   }, [dispatch, loan, user?.id, userProfiles]);

   const handleReturnInterest = useCallback(async (): Promise<boolean> => {
      if (!loan || returnInFlightRef.current) return false;

      if (!loan.borrowerWallet) {
         showToast(TOAST_TYPES.ERROR, 'Cannot return interest', 'Borrower wallet address is unavailable.', undefined, undefined);
         return false;
      }

      // Preview/demo: never open a real Base Pay popup — just show the returned state.
      if (isPreview) {
         setReturnedTxHash('0xpreview');
         return true;
      }

      // Connected → pay from that wallet in one signature; otherwise Base Pay's single popup
      // (sign-in + send). Lenders aren't wallet-locked, so either source is fine.
      const method: PaymentMethod = account.isConnected ? 'wallet' : 'base';

      returnInFlightRef.current = true;
      let sentHash: string | null = null;

      try {
         // The fee the borrower paid (on a loan closed with a fee discount the reserve's part does not go to them).
         const interest = returnableInterest(loan);
         const transferCoin = loan.coin?.trim() || 'USDC';
         const outcome = await payUsdc({
            method,
            to: loan.borrowerWallet,
            usdAmount: interest.toString(),
            loanId: loan.id,
            coin: transferCoin,
            // On Base Pay approval: hide the card early and arm reconciliation so an
            // approved-but-unconfirmed interest return still records later.
            onSubmitted: (id) => {
               setReturnedTxHash(id);
               registerPendingBasePayment({ kind: 'interest', id, loanId: loan.id, userId: user.id });
            }
         });

         if (!outcome) return false;

         // The wagmi path has no onSubmitted: the money is in flight from here, so arm
         // reconciliation now — a DB confirm that fails below gets retried later.
         if (method === 'wallet') {
            registerPendingBasePayment({ kind: 'interest', id: outcome.hash, loanId: loan.id, method, userId: user.id });
         }

         // Hide the card the moment money is on its way — before the DB write —
         // so a failed DB write can't leave the button visible and trigger a double-send.
         setReturnedTxHash(outcome.hash);
         sentHash = outcome.hash;

         await dispatch(confirmLoanPayment({ loanId: loan.id, hash: outcome.hash, method, action: 'return-interest' })).unwrap();
         clearPendingBasePayment(outcome.hash);
         return true;
      } catch (error) {
         if (isPaymentHeld(error)) {
            if (sentHash) markPendingBasePaymentHeld(sentHash);
            setReturnHeld(true);
            setModalOpen(false);
            showToast(TOAST_TYPES.INFO, 'Payment sent', paymentErrorMessage(error));
         }
         return false;
      } finally {
         returnInFlightRef.current = false;
      }
   }, [loan, account.isConnected, isPreview, payUsdc, dispatch, showToast]);

   const editRef = useClickOutside<HTMLDivElement>(() => setShowEdit(false), showEdit) as RefObject<HTMLDivElement>;
   const deleteConfirmRef = useClickOutside<HTMLDivElement>(() => {
      if (!isDeletingRequest) setShowDeleteConfirm(false);
   }, showDeleteConfirm) as RefObject<HTMLDivElement>;

   // Borrowers look for "cancel" here (History → their PENDING request), not on the Request Board card,
   // so the delete lives on this page too. Same rules as the board: own request, still unfunded.
   const handleConfirmDeleteRequest = useCallback(async () => {
      if (!loan || isDeletingRequest) return;

      if (isPreview) {
         setShowDeleteConfirm(false);
         showToast(TOAST_TYPES.SUCCESS, 'Request deleted', 'Moo-lenders will no longer see this request on the board.');
         return;
      }

      setIsDeletingRequest(true);
      try {
         await dispatch(deleteLoan(loan.id)).unwrap();
         setShowDeleteConfirm(false);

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
         navigate('/history', { replace: true });
      } catch (error) {
         console.error('Error deleting loan request:', (error as Error).message || error);
         setShowDeleteConfirm(false);
         showToast(
            TOAST_TYPES.ERROR,
            "Request wasn't deleted",
            'It may already be funded or unavailable. Refreshing now.',
            'OK',
            'acknowledge'
         );
         if (user?.id) {
            dispatch(getUserLoans({ userId: user.id }))
               .unwrap()
               .catch((err: Error) => console.error('Error refreshing loan after delete failure:', err.message));
         }
      } finally {
         setIsDeletingRequest(false);
      }
   }, [dispatch, isDeletingRequest, isPreview, loan, navigate, showToast, user?.id]);

   if (!loan && (isLoansLoading || !loansAsked)) {
      return (
         <div className="min-h-screen bg-md-neutral-200 flex justify-center items-center">
            <LoadFilm film="receipt" label="Loading" />
         </div>
      );
   }

   if (!loan) {
      return <Navigate to="/history" replace />;
   }

   const status = getTransactionLoanStatus(loan, new Date());
   const isPendingFunding = status === 'PENDING';
   const isLender = previewAsLender || (!!user?.id && loan.lenderUser === user.id);
   const canDeleteRequest =
      loan.loanStatus === LoanStatusValue.REQUESTED && (previewPending || (!!user?.id && loan.borrowerUser === user.id));
   const counterpartyId = isLender ? loan.borrowerUser : loan.lenderUser;
   const counterpartyProfile = counterpartyId ? userProfiles[counterpartyId] : undefined;
   const counterpartyName = counterpartyProfile?.username ?? 'Unknown';
   // Fee discount (src/lib/feeDiscount.ts): the borrower sees what THEY pay; the lender sees the full total.
   const outstanding = isLender ? Math.max(0, loan.totalRepaymentAmount - loan.repaidAmount) : borrowerRemaining(loan);
   const feeDiscountShown = isLender ? 0 : shownFeeDiscount(loan);
   const interestAmount = returnableInterest(loan);
   const canReturnInterest = isLender && status === 'REPAID' && interestAmount > 0.005 && !loan.interestReturnedAt && !returnedTxHash;
   const didReturnInterest = isLender && status === 'REPAID' && interestAmount > 0.005 && (!!loan.interestReturnedAt || (!!returnedTxHash && !returnHeld));

   // Repayment-destination transparency for lenders. Repayments always return to the wallet that FUNDED
   // this loan (loans.lender_wallet) — which may differ from whatever wallet the lender has connected
   // now. Surfacing the destination (plus a verifiable explorer link) is what stops "I never got paid"
   // tickets when a lender switched wallets after funding.
   const shortAddr = (addr?: string | null) => {
      const v = (addr ?? '').trim();
      return /^0x[0-9a-fA-F]{40}$/.test(v) ? `${v.slice(0, 6)}…${v.slice(-4)}` : '';
   };
   const repaymentWallet = loan.lenderWallet ?? '';
   // In the lender preview, stand in a different connected wallet so the mismatch note is visible.
   const connectedWallet = previewAsLender
      ? '0xeAF38051c74Eab81ef1C80D30A88DD2341F22417'
      : (account.address ?? user?.walletAddress ?? '');
   const walletMismatch =
      !!repaymentWallet && !!connectedWallet && repaymentWallet.toLowerCase() !== connectedWallet.toLowerCase();
   const explorerBase = (account.chain?.blockExplorers?.default?.url ?? 'https://basescan.org').replace(/\/$/, '');
   // The last valid 32-byte tx hash in the log is the most recent (repayment) transfer; userOp hashes and
   // other non-tx entries are skipped since they 404 on the explorer.
   const repaymentTxHash = [...(loan.hash ?? [])].reverse().find((h) => /^0x[0-9a-fA-F]{64}$/.test((h ?? '').trim()));
   const showRepaymentDestination = isLender && !isPendingFunding && !!repaymentWallet;

   return (
      <div className="min-h-screen bg-md-neutral-200">
         <div className="max-w-[440px] mx-auto pb-28 flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between px-md-5 py-md-3">
               <div className="flex items-center gap-4">
                  <button onClick={() => navigate(-1)} className="shrink-0 w-6 h-6 flex items-center justify-center" aria-label="Go back">
                     <ChevronLeft className="w-6 h-6 text-md-primary-2000" strokeWidth={2} />
                  </button>
                  <h1 className="text-md-h3 font-semibold text-md-primary-2000">Loan Details</h1>
               </div>
               <StatusChip status={status} />
            </div>

            <div className="flex flex-col gap-md-4 p-md-4">
               {/* Summary card */}
               <div className="bg-white rounded-md-lg shadow-md-card p-md-4 flex flex-col gap-md-3">
                  <div className="flex items-start gap-md-3">
                     <UserAvatar src={counterpartyProfile?.avatarUrl} alt={counterpartyName} size={48} />
                     <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <p className="text-md-b1 font-semibold text-md-primary-2000 line-clamp-2">{loan.reason || 'Loan'}</p>
                        <span className="text-md-b3 text-md-neutral-1200">
                           {isPendingFunding && !isLender ? (
                              'Moo-lender has not accepted yet'
                           ) : (
                              <>
                                 <span>{isLender ? 'Borrowed by' : 'Lent by'}</span> <span data-i18n-skip="">{counterpartyName}</span>
                              </>
                           )}
                        </span>
                     </div>
                  </div>

                  <div className="h-px bg-md-neutral-300" />

                  {isPendingFunding ? (
                     // New-dashboard (Figma) look: lavender card + the "waiting" Moodeng, a few words.
                     <div className="flex items-center gap-md-3 rounded-[16px] bg-[#f8f1ff] py-2 pl-2 pr-md-4">
                        <img src="/dashboard-v2/moodeng-rookie-1.webp" width={328} height={328} alt="" className="h-[72px] w-[72px] shrink-0 object-contain" />
                        <div className="flex min-w-0 flex-col gap-0.5">
                           <span className="text-[17px] font-black italic leading-6 text-[#735dfa]">Waiting for a moo-lender</span>
                           <span className="text-[14px] leading-5 text-[#6e6680]">Nothing to pay until it’s funded.</span>
                        </div>
                     </div>
                  ) : null}

                  <div className="grid grid-cols-2 gap-md-3">
                     <div className="flex flex-col gap-1">
                        <span className="text-md-b3 text-md-neutral-1000">Loan Amount</span>
                        <span className="text-md-b1 font-semibold text-md-primary-2000">{formatCurrency(loan.loanAmount)}</span>
                     </div>
                     <div className="flex flex-col gap-1">
                        <span className="text-md-b3 text-md-neutral-1000">Payback Amount</span>
                        <span className="text-md-b1 font-semibold text-md-primary-2000">
                           {formatCurrency(isLender ? loan.totalRepaymentAmount : borrowerPaidTotal(loan))}
                        </span>
                        {feeDiscountShown > 0 ? (
                           <span className="text-md-b3 font-semibold text-md-green-800" data-testid="fee-discount-history-line">
                              −{shortDollars(feeDiscountShown)} discount
                           </span>
                        ) : null}
                     </div>
                     <div className="flex flex-col gap-1">
                        <span className="text-md-b3 text-md-neutral-1000">
                           {loan.refundedAt && !isOffPlatformSettledRefund(loan) ? 'Refunded' : 'Repaid'}
                        </span>
                        <span className={`text-md-b1 font-semibold ${loan.refundedAt || loan.repaidAmount > 0 ? 'text-md-green-800' : 'text-md-neutral-600'}`}>
                           {formatCurrency(
                              loan.refundedAt && !isOffPlatformSettledRefund(loan) ? loan.loanAmount : isLender ? loan.repaidAmount : borrowerRepaidSoFar(loan)
                           )}
                        </span>
                     </div>
                     <div className="flex flex-col gap-1">
                        <span className="text-md-b3 text-md-neutral-1000">Outstanding</span>
                        <span className={`text-md-b1 font-semibold ${isPendingFunding || outstanding < 0.005 ? 'text-md-neutral-600' : 'text-md-red-500'}`}>
                           {isPendingFunding ? 'Not active' : formatCurrency(outstanding)}
                        </span>
                     </div>
                     <div className="flex flex-col gap-1 col-span-2">
                        <span className="text-md-b3 text-md-neutral-1000">{isPendingFunding ? 'Requested on' : 'Due Date'}</span>
                        <span className="text-md-b1 font-semibold text-md-primary-2000">
                           {isPendingFunding ? formatDate(loan.createdAt) : formatDueDate(loan.dueDate)}
                        </span>
                     </div>
                  </div>
               </div>

               {canDeleteRequest ? (
                  <div className="flex flex-col gap-md-2">
                     {!isPreview && canEditLoanRequest(loan) ? (
                        <button
                           type="button"
                           onClick={() => setShowEdit(true)}
                           className="w-full inline-flex items-center justify-center gap-2 rounded-md-lg border border-md-primary-900/50 bg-white py-md-3 text-md-b1 font-semibold text-md-primary-1200 active:scale-[0.99] active:bg-md-primary-100"
                        >
                           <Pencil className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                           Edit request
                        </button>
                     ) : null}
                     <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(true)}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-md-lg border border-md-red-500/40 bg-white py-md-3 text-md-b1 font-semibold text-md-red-500 active:scale-[0.99] active:bg-md-red-500/5"
                     >
                        <Trash2 className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                        Delete request
                     </button>
                     <p className="text-center text-md-b4 text-md-neutral-1000">You can edit or delete this request any time before a moo-lender funds it.</p>
                  </div>
               ) : null}

               {/* Repayment destination card — lender-facing transparency about where money returns */}
               {showRepaymentDestination ? (
                  <div className="bg-white rounded-md-lg shadow-md-card p-md-4 flex flex-col gap-md-2">
                     <h2 className="text-md-h5 font-semibold text-md-heading">Repayment destination</h2>
                     <p className="text-md-b3 text-md-neutral-1000">
                        {status === 'REPAID'
                           ? 'This repayment was sent to the wallet you funded this loan from:'
                           : 'When repaid, funds return to the wallet you funded this loan from:'}
                     </p>
                     <div className="flex items-center justify-between rounded-md-md bg-md-neutral-200 px-md-3 py-md-2">
                        <span className="text-md-b2 font-semibold text-md-primary-2000">{shortAddr(repaymentWallet) || repaymentWallet}</span>
                        {repaymentTxHash ? (
                           <a
                              href={`${explorerBase}/tx/${repaymentTxHash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-md-b3 font-semibold text-md-primary-900 underline"
                           >
                              View on explorer
                           </a>
                        ) : null}
                     </div>
                     {walletMismatch ? (
                        <div className="flex gap-md-2 rounded-md-md border border-md-yellow-700/40 bg-md-yellow-700/10 px-md-3 py-md-2">
                           <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-md-yellow-700" strokeWidth={2.3} />
                           <span className="text-md-b4 text-md-neutral-1000">
                              This money went to {shortAddr(repaymentWallet)}, the wallet that funded this loan.
                           </span>
                        </div>
                     ) : null}
                  </div>
               ) : null}

               {/* Timeline card */}
               <div className="bg-white rounded-md-lg shadow-md-card p-md-4 flex flex-col gap-md-3">
                  <h2 className="text-md-h5 font-semibold text-md-heading">Timeline</h2>
                  <Timeline loan={loan} />
               </div>

               {/* Repay CTA for borrower on active/partial/default */}
               {!isLender && (status === 'ACTIVE' || status === 'PARTIAL' || status === 'DEFAULT') ? (
                  <button
                     type="button"
                     onClick={() => navigate('/repay')}
                     className="w-full bg-md-primary-1200 text-md-neutral-100 text-md-b1 font-semibold py-md-3 rounded-md-lg"
                  >
                     Repay Loan
                  </button>
               ) : null}

               {/* Return interest card — lender prompt after full repayment */}
               {canReturnInterest ? (
                  <ReturnInterestCard
                     name={counterpartyName}
                     avatarUrl={counterpartyProfile?.avatarUrl}
                     amount={interestAmount}
                     coin={loan.coin || 'USDC'}
                     onOpen={() => setModalOpen(true)}
                  />
               ) : null}

               {/* Lender banner after interest is returned */}
               {didReturnInterest ? (
                  <InterestBanner
                     variant="lender"
                     amount={interestAmount}
                     coin={loan.coin || 'USDC'}
                     name={counterpartyName}
                     date={formatDate(loan.interestReturnedAt)}
                  />
               ) : null}

               {/* Borrower banner when lender has returned their interest */}
               {!isLender && loan.interestReturnedAt && interestAmount > 0.005 ? (
                  <InterestBanner
                     variant="borrower"
                     amount={interestAmount}
                     coin={loan.coin || 'USDC'}
                     name={counterpartyName}
                     date={formatDate(loan.interestReturnedAt)}
                  />
               ) : null}
            </div>
         </div>

         <EditLoanRequestModal
            loan={showEdit ? loan : null}
            clickOutsideRef={editRef}
            onClose={() => setShowEdit(false)}
            onSaved={async () => {
               setShowEdit(false);
               showToast(TOAST_TYPES.SUCCESS, 'Request updated', 'Moo-lenders now see your new request.');
               if (user?.id) await dispatch(getUserLoans({ userId: user.id })).catch(() => undefined);
            }}
         />
         <DeleteLoanRequestModal
            loan={showDeleteConfirm ? loan : null}
            clickOutsideRef={deleteConfirmRef}
            isDeleting={isDeletingRequest}
            onClose={() => {
               if (!isDeletingRequest) setShowDeleteConfirm(false);
            }}
            onConfirm={handleConfirmDeleteRequest}
         />
         <ReturnInterestSheet
            open={modalOpen}
            name={counterpartyName}
            amount={interestAmount}
            coin={loan.coin || 'USDC'}
            pendingHash={returnedTxHash}
            explorerBaseUrl={account.chain?.blockExplorers?.default?.url}
            onConfirm={handleReturnInterest}
            onClose={() => setModalOpen(false)}
         />
      </div>
   );
}
