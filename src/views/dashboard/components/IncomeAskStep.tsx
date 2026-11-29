import { useEffect } from 'react';

import { Check } from 'lucide-react';
import posthog from 'posthog-js';

import { INCOME_ASK_COPY, type IncomeAskLanguage } from '@/lib/incomeAsk';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

// The loan form's "Before you send: show your income" step (2026-11-28), shown before a request goes out
// while the borrower has no income evidence on file (who: @/lib/incomeAsk). An invitation: "Not now"
// sends the request exactly as before. With `required` (INCOME_ASK_REQUIRED) the skip link is gone.

const track = (event: string) => {
   try {
      posthog.capture(event, { place: 'loan_request' });
   } catch {
      // Analytics unavailable: the step still works.
   }
};

export default function IncomeAskStep({
   language,
   required,
   onAdd,
   onSkip,
   fresh = false
}: {
   language: IncomeAskLanguage;
   required: boolean;
   /** Their proof is too old (proof freshness): "show your latest income". */
   fresh?: boolean;
   onAdd: () => void;
   onSkip: () => void;
}) {
   const copy = INCOME_ASK_COPY[language] ?? INCOME_ASK_COPY.en;
   useEffect(() => {
      track('income_ask_shown');
   }, []);

   return (
      <div
         className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-5 text-md-b2 text-md-heading"
         data-testid="income-ask-step"
      >
         <ConnectHero image={CONNECT_HIPPOS.hello} title={fresh ? copy.stepTitleFresh : copy.stepTitle} subtitle={copy.stepBody} />
         <ul className="flex flex-col gap-2">
            {copy.stepFacts.map((fact) => (
               <li
                  key={fact}
                  className="flex items-center gap-3 rounded-[16px] border-2 border-[#e5ddf0] px-4 py-3 text-[16px] font-semibold text-[#3b2f4a] dark:border-[#3a2d4f] dark:text-[#f5f0ff]"
               >
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#eefbf2] text-[#2f8a4a] dark:bg-[#17301f]">
                     <Check aria-hidden="true" size={15} strokeWidth={3} />
                  </span>
                  {fact}
               </li>
            ))}
         </ul>
         <div className="mt-auto flex flex-col gap-1 pt-1">
            {required ? <p className="text-center text-[14px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.stepRequiredNote}</p> : null}
            <PrimaryButton
               onClick={() => {
                  track('income_ask_tap');
                  onAdd();
               }}
            >
               {copy.stepButton}
            </PrimaryButton>
            {required ? null : (
               <button
                  type="button"
                  onClick={() => {
                     track('income_ask_skipped');
                     onSkip();
                  }}
                  className="min-h-[44px] w-full text-[15px] font-semibold text-[#8a7c9c] underline-offset-2 hover:underline dark:text-[#a99cbb]"
               >
                  {copy.stepSkip}
               </button>
            )}
         </div>
      </div>
   );
}
