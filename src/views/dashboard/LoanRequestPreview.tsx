import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';

import type { LoanFlow } from '@/hooks/useLoanFlow';

import { toLocalDateString } from '@/utils/dateFormatters';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { loanDealSample } from '@/lib/loanDeal';
import { oldLoanSample } from '@/lib/oldLoanPlan';
import { openLoanFirst } from '@/lib/openLoanFirst';
import type { RequestCard } from '@/lib/requestStatus';
import type { LoanAccessStatus, User } from '@/types/authTypes';
import { LoanStatus, RepaymentStatus } from '@/types/loanTypes';
import { useBadPhone } from '@/views/dashboard-v2/badPhone';
import OldLoanCard from '@/views/dashboard-v2/components/OldLoanCard';
import LoanDealCard from '@/views/dashboard/components/LoanDealCard';
import LoanRequestModal, { type LoanRequestResume } from '@/views/dashboard/components/LoanRequestModal';
import OpenLoanFirstCard, { OldLoanFirst } from '@/views/dashboard/components/OpenLoanFirstCard';
import RequestAlreadyInCard from '@/views/dashboard/components/RequestAlreadyInCard';
import SuccessModal from '@/views/dashboard/components/SuccessModal';

// DEV-only screenshot harness for the loan-request flow (terms → bio page 1 → bio page 2).
// Mounts LoanRequestModal with a mock verified borrower that has no saved bio context, so the
// full multi-step flow (and the 3-dot progress rail) renders. Never registered in production.
const PREVIEW_BORROWER: User = {
   id: 'loan-request-preview',
   username: 'preview-borrower',
   email: 'loan-request-preview@moodeng.local',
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

// ?owe=half|full|two: the card shown instead of the form while funded loans use the whole limit.
const PREVIEW_LOAN = {
   id: 'preview-loan',
   dueDate: '2027-01-21T00:00:00.000Z',
   loanStatus: LoanStatus.LENT,
   repaidAmount: 0,
   repaymentStatus: RepaymentStatus.UNPAID,
   totalRepaymentAmount: 115,
   repaymentSchedule: [
      { due: '2026-12-21', amount: 57.5 },
      { due: '2027-01-21', amount: 57.5 }
   ]
};
const PREVIEW_OWED: Record<string, Parameters<typeof openLoanFirst>[0]> = {
   half: [{ ...PREVIEW_LOAN, repaidAmount: 57.5, repaymentStatus: RepaymentStatus.PARTIAL }],
   full: [PREVIEW_LOAN],
   two: [
      { ...PREVIEW_LOAN, totalRepaymentAmount: 16.5, repaymentSchedule: undefined },
      { ...PREVIEW_LOAN, id: 'preview-loan-2', dueDate: '2027-01-06T00:00:00.000Z', totalRepaymentAmount: 22, repaymentSchedule: undefined }
   ]
};

// ?in=team|needs|board|call|day|two: the card shown while a waiting request uses the whole limit; anything else, its place isn't known.
const PREVIEW_STATUS: Record<string, RequestCard> = {
   team: { key: 'team', now: 1, items: [] },
   needs: { key: 'needs_you', now: 0, items: [{ kind: 'paper', label: 'Payslip' }] },
   board: { key: 'on_board', now: 3, items: [] },
   call: { key: 'call', now: 1, items: [] },
   two: { key: 'team', now: 1, items: [] }
};

const previewResume = (isOver: boolean): LoanRequestResume => ({
   flow: {
      showReferralStep: false,
      showBorrowerContextStep: false,
      bioPage: 1,
      showContactsStep: false,
      showVideoCallStep: false,
      contactsStepDone: true,
      videoCallStepDone: false,
      borrowerContextPromptSeen: true,
      showPapersStep: false
   },
   referral: null,
   borrowerContext: { incomeSetup: '', paydayWindow: '', cashGaps: [] },
   profileName: '',
   check: { date: true, ...(isOver ? { amount: true } : {}) }
});

export default function LoanRequestPreview() {
   useBadPhone();
   const clickOutsideRef = useRef<HTMLDivElement>(null);
   const successRef = useRef<HTMLDivElement>(null);
   const [loanAmount, setLoanAmount] = useState(() => (new URLSearchParams(window.location.search).has('oldday') ? '15' : ''));
   const [totalRepaymentAmount, setTotalRepaymentAmount] = useState('');
   const [reason, setReason] = useState('');
   // ?oldday: back from the "Your request" card with a pay-back day that has passed (&left=10: over the limit too).
   const backWithOldDay = new URLSearchParams(window.location.search).has('oldday');
   // One object for good: the form applies each resume once.
   const resume = useRef(backWithOldDay ? previewResume(new URLSearchParams(window.location.search).has('left')) : null).current;
   const [days, setDays] = useState(backWithOldDay ? '2026-12-20' : '');
   const [salaryDay, setSalaryDay] = useState('');
   // ?parts turns on "In 2 parts" (loans over $60).
   const [payInParts, setPayInParts] = useState(() => new URLSearchParams(window.location.search).has('parts'));
   // ?sent opens straight on the "Request sent" popup.
   const [submitted, setSubmitted] = useState(() => new URLSearchParams(window.location.search).has('sent'));
   // ?slow: the send takes 5 seconds, so what the form shows meanwhile can be looked at.
   const [sending, setSending] = useState(false);
   const send = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!new URLSearchParams(window.location.search).has('slow')) return setSubmitted(true);
      setSending(true);
      window.setTimeout(() => {
         setSending(false);
         setSubmitted(true);
      }, 5000);
   };
   const today = toLocalDateString();
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const params = new URLSearchParams(window.location.search);
   // ?unverified renders the not-yet-verified state (verify blocker + inert submit button).
   const showVerify = params.has('unverified') || params.has('locked');
   // ?flow=open|call|approval picks the borrower flow (default open). In call/approval,
   // ?access=none|pending|rejected renders the Connect gate (PART 1 / the "reviewing" card) — a
   // gated flow defaults to 'none', i.e. a brand-new borrower. ?referral adds the referral card.
   const flow = (params.get('flow') as LoanFlow | null) ?? 'open';
   const access = (params.get('access') as LoanAccessStatus | null) ?? (flow === 'open' ? 'approved' : 'none');
   const withReferral = params.has('referral');
   // ?linked: Messenger + WhatsApp already on the account, so the flow skips the contacts step (it needs live keys).
   const linked = params.has('linked');
   // ?second: "Which do you use most?" (WhatsApp or Viber) before the request goes out. Nothing is saved here.
   const second = params.has('second');
   // ?locked: still setting up (no wallet yet), so the form shows but can't be filled in.
   const locked = params.has('locked');
   const previewUser: User = {
      ...PREVIEW_BORROWER,
      ...(locked ? { isWorldId: 'INACTIVE', walletAddress: undefined } : {}),
      loanAccessStatus: access,
      ...(linked ? { hasMessengerLink: true, whatsappVerified: true } : {}),
      ...(params.has('short') ? { profession: 'Cashier' } : {})
   };

   const owed = openLoanFirst(PREVIEW_OWED[params.get('owe') ?? ''] ?? []);
   // ?oldloan: $1 for their old loan on top; with ?owe, the offer to close that loan.
   const oldLoan = params.has('oldloan');
   // ?deal: a small extra they agreed to; ?deal=sign, its agreement before the form.
   const deal = params.has('deal') ? loanDealSample(params.get('deal')) : null;
   if (owed) {
      const offer = oldLoan ? <OldLoanCard locale={locale} onStarted={() => {}} plan={oldLoanSample('offered')} preview /> : null;
      return <OpenLoanFirstCard offer={offer} onClose={() => {}} onRepay={() => {}} open={owed} />;
   }

   const waiting = params.get('in');
   if (waiting !== null) {
      const count = waiting === 'two' ? 2 : 1;
      return (
         <RequestAlreadyInCard
            onSee={() => {}}
            request={{ loanId: 'preview-request', count, amount: 15 * count, isDayOver: waiting === 'day' }}
            status={PREVIEW_STATUS[waiting] ?? null}
         />
      );
   }

   if (deal?.contract) {
      return (
         <OldLoanFirst onClose={() => {}}>
            <LoanDealCard deal={deal} locale={locale} preview />
         </OldLoanFirst>
      );
   }

   return (
      <div className="min-h-screen bg-md-neutral-300">
         {!submitted ? (
            <LoanRequestModal
               clickOutsideRef={clickOutsideRef}
               isOpen
               onClose={() => {}}
               salaryDay={salaryDay}
               setSalaryDay={setSalaryDay}
               payInParts={payInParts}
               setPayInParts={setPayInParts}
               showVerify={showVerify}
               user={previewUser}
               loanAmount={loanAmount}
               setLoanAmount={setLoanAmount}
               totalRepaymentAmount={totalRepaymentAmount}
               setTotalRepaymentAmount={setTotalRepaymentAmount}
               reason={reason}
               setReason={setReason}
               days={days}
               today={today}
               handleDays={(e: ChangeEvent<HTMLInputElement>) => setDays(e.target.value)}
               handleSubmit={send}
               isSubmitting={sending}
               availableCreditLimit={Number(params.get('left') ?? 15)}
               extraAgreed={deal !== null}
               oldLoanExtra={oldLoan ? 1 : (deal?.extra ?? 0)}
               creditInUse={params.has('left')}
               canUseReferralBoost={withReferral}
               // ?short: nothing is asked after the terms, so the terms send the request.
               requireBorrowerContextStep={!params.has('short')}
               startOnReferralStep={withReferral}
               previewSecondContact={second}
               resume={resume}
               // ?changed: the request was changed on another phone before it could send itself.
               changedElsewhere={params.has('changed')}
               loanFlow={flow}
            />
         ) : null}
         {/* Shows the real post-submit success screen so the preview demonstrates the full flow. */}
         <SuccessModal clickOutsideRef={successRef} isOpen={submitted} onClose={() => setSubmitted(false)} />
      </div>
   );
}
