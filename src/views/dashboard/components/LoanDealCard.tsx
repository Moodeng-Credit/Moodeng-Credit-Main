import { useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import posthog from 'posthog-js';

import type { LocaleCode } from '@/i18n/translations';
import { LOAN_DEAL_KEY, type LoanDeal, loanDealWords, signLoanDeal } from '@/lib/loanDeal';
import ContractSheet from '@/views/dashboard-v2/components/ContractSheet';

/** "Sign your agreement", before the loan form, for the few who agreed to a small extra on their next loan (src/lib/loanDeal.ts). */
export default function LoanDealCard({ deal, locale, preview = false }: { deal: LoanDeal; locale: LocaleCode; preview?: boolean }) {
   const queryClient = useQueryClient();
   const [reading, setReading] = useState(false);
   const words = loanDealWords(locale);
   if (!deal.contract) return null;
   return (
      <section
         aria-labelledby="loan-deal-title"
         className="rounded-[20px] bg-white p-4 text-[#040033] shadow-[var(--dv2-shadow)] dark:bg-dv2-card dark:text-[#f5f0ff]"
         data-i18n-skip
         data-testid="loan-deal-sign"
      >
         <h2 className="text-balance text-[23px] font-bold leading-[1.14] tracking-[-0.015em]" id="loan-deal-title">
            {words.title}
         </h2>
         <p className="mt-2 text-[15px] leading-[21px] text-[#4d4359] dark:text-[#cfc6e0]">{words.why}</p>
         <button
            className="mt-4 flex h-12 w-full items-center justify-center rounded-2xl bg-[#6b55f7] px-4 text-[16px] font-semibold text-white shadow-[0_4px_0_#4a35c9] transition-transform duration-150 active:scale-[0.97]"
            onClick={() => setReading(true)}
            type="button"
         >
            {words.sign}
         </button>
         {reading ? (
            <ContractSheet
               initialLang={locale === 'fil' ? 'fil' : 'en'}
               onClose={() => setReading(false)}
               onSign={async (name, lang) => {
                  if (preview) return { ok: true };
                  const result = await signLoanDeal(name, lang);
                  if (!result.ok) return result;
                  posthog.capture('loan_deal_signed', { lang });
                  // Signed: this card goes and the loan form opens.
                  queryClient.setQueryData(LOAN_DEAL_KEY, result.deal);
                  return { ok: true };
               }}
               testId="loan-deal-contract"
               text={deal.contract}
            />
         ) : null}
      </section>
   );
}
