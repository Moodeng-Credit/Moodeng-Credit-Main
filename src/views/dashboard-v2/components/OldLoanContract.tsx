import posthog from 'posthog-js';

import type { DealLang } from '@/lib/firstLoanDeal';
import { type OldLoanPlan, signOldLoanContract } from '@/lib/oldLoanPlan';
import ContractSheet from '@/views/dashboard-v2/components/ContractSheet';

/** The old loan agreement. Opened by OldLoanCard, on Home, on the late loan page and before the loan form. */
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
   return (
      <ContractSheet
         initialLang={initialLang}
         onClose={onClose}
         onSign={async (name, lang) => {
            if (preview) return { ok: true };
            const result = await signOldLoanContract(name, lang);
            if (!result.ok) return result;
            posthog.capture('old_loan_contract_signed', { lang });
            onSigned(result.plan);
            return { ok: true };
         }}
         testId="old-loan-contract"
         text={text}
      />
   );
}
