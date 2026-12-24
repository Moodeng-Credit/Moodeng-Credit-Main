import { useEffect } from 'react';

import posthog from 'posthog-js';
import { createPortal } from 'react-dom';

import AgreementCard from '@/app/screen/deal/AgreementCard';
import type { DealLang } from '@/lib/firstLoanDeal';
import { type OldLoanPlan, signOldLoanContract } from '@/lib/oldLoanPlan';

// The old loan agreement, over the whole screen: they read it and type their full name. Opened by OldLoanCard, on Home,
// on the late loan page and before the loan form. The words are the server's, so what is saved is what they read.

const SIGN: Record<DealLang, string> = { en: 'I agree and sign', fil: 'Pumapayag ako at pumipirma' }; // FIL: native check

export default function OldLoanContract({
   text,
   initialLang,
   preview = false,
   onSigned,
   onClose
}: {
   text: Record<DealLang, string>;
   initialLang: DealLang;
   preview?: boolean;
   /** Signed and saved, with their plan as it is now. */
   onSigned: (plan: OldLoanPlan | null) => void;
   onClose: () => void;
}) {
   // The page under it stays where it is.
   useEffect(() => {
      const before = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
         document.body.style.overflow = before;
      };
   }, []);
   return createPortal(
      <div
         aria-modal="true"
         className="fixed inset-0 z-[1001] overflow-y-auto overscroll-contain bg-dv2-page"
         data-testid="old-loan-contract"
         role="dialog"
      >
         <div className="mx-auto flex max-w-[440px] flex-col px-4 pb-16 pt-4">
            <AgreementCard
               button={SIGN}
               initialLang={initialLang}
               onBack={onClose}
               onSign={async (name, lang) => {
                  if (preview) return { ok: true };
                  const result = await signOldLoanContract(name, lang);
                  if (!result.ok) return result;
                  posthog.capture('old_loan_contract_signed', { lang });
                  onSigned(result.plan);
                  return { ok: true };
               }}
               onSigned={onClose}
               text={text}
            />
         </div>
      </div>,
      document.body
   );
}
