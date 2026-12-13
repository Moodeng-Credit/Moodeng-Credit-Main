import { type ChangeEvent, useRef, useState } from 'react';

import { toLocalDateString } from '@/utils/dateFormatters';

import LoanRequestModal from '@/views/dashboard/components/LoanRequestModal';
import SuccessModal from '@/views/dashboard/components/SuccessModal';
import type { LoanFlow } from '@/hooks/useLoanFlow';
import type { LoanAccessStatus, User } from '@/types/authTypes';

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

export default function LoanRequestPreview() {
   const clickOutsideRef = useRef<HTMLDivElement>(null);
   const successRef = useRef<HTMLDivElement>(null);
   const [loanAmount, setLoanAmount] = useState('');
   const [totalRepaymentAmount, setTotalRepaymentAmount] = useState('');
   const [reason, setReason] = useState('');
   const [days, setDays] = useState('');
   const [salaryDay, setSalaryDay] = useState('');
   // ?parts turns on "In 2 parts" (loans over $60).
   const [payInParts, setPayInParts] = useState(() => new URLSearchParams(window.location.search).has('parts'));
   // ?sent opens straight on the "Request sent" popup.
   const [submitted, setSubmitted] = useState(() => new URLSearchParams(window.location.search).has('sent'));
   const today = toLocalDateString();
   const params = new URLSearchParams(window.location.search);
   // ?unverified renders the not-yet-verified state (verify blocker + inert submit button).
   const showVerify = params.has('unverified');
   // ?flow=open|call|approval picks the borrower flow (default open). In call/approval,
   // ?access=none|pending|rejected renders the Connect gate (PART 1 / the "reviewing" card) — a
   // gated flow defaults to 'none', i.e. a brand-new borrower. ?referral adds the referral card.
   const flow = (params.get('flow') as LoanFlow | null) ?? 'open';
   const access = (params.get('access') as LoanAccessStatus | null) ?? (flow === 'open' ? 'approved' : 'none');
   const withReferral = params.has('referral');
   // ?linked: Messenger + WhatsApp already on the account, so the flow skips the contacts step (it needs live keys).
   const linked = params.has('linked');
   const previewUser: User = {
      ...PREVIEW_BORROWER,
      loanAccessStatus: access,
      ...(linked ? { hasMessengerLink: true, whatsappVerified: true } : {})
   };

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
               handleSubmit={() => setSubmitted(true)}
               isSubmitting={false}
               availableCreditLimit={15}
               canUseReferralBoost={withReferral}
               requireBorrowerContextStep
               startOnReferralStep={withReferral}
               loanFlow={flow}
            />
         ) : null}
         {/* Shows the real post-submit success screen so the preview demonstrates the full flow. */}
         <SuccessModal clickOutsideRef={successRef} isOpen={submitted} onClose={() => setSubmitted(false)} />
      </div>
   );
}
