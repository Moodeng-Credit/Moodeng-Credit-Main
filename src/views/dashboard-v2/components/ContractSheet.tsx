import { useEffect } from 'react';

import { createPortal } from 'react-dom';

import AgreementCard from '@/app/screen/deal/AgreementCard';
import type { DealLang, DealSign } from '@/lib/firstLoanDeal';

// An agreement over the whole screen: they read it and type their full name (OldLoanContract, LoanDealCard, CantPayCard). The words
// are the server's, so what is saved is what they read.

const SIGN: Record<DealLang, string> = { en: 'I agree and sign', fil: 'Pumapayag ako at pumipirma' }; // FIL: native check

export default function ContractSheet({
   text,
   initialLang,
   testId,
   masked = false,
   onSign,
   onClose
}: {
   text: Record<DealLang, string>;
   initialLang: DealLang;
   testId: string;
   /** Left out of session recordings whole: it names their own loan. */
   masked?: boolean;
   onSign: (name: string, lang: DealLang) => Promise<DealSign>;
   /** Signed, or they went back. */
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
         className={`fixed inset-0 z-[1001] overflow-y-auto overscroll-contain bg-dv2-page${masked ? ' ph-no-capture' : ''}`}
         data-clarity-mask={masked ? 'true' : undefined}
         data-testid={testId}
         role="dialog"
      >
         <div className="mx-auto flex max-w-[440px] flex-col px-4 pb-16 pt-4">
            <AgreementCard button={SIGN} initialLang={initialLang} onBack={onClose} onSign={onSign} onSigned={onClose} text={text} />
         </div>
      </div>,
      document.body
   );
}
