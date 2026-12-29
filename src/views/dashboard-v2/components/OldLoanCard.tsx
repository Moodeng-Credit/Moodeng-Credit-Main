import { useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import posthog from 'posthog-js';

import type { LocaleCode } from '@/i18n/translations';
import { acceptOldLoanPlan, OLD_LOAN_PLAN_KEY, type OldLoanPlan, oldLoanWords } from '@/lib/oldLoanPlan';
import OldLoanContract from '@/views/dashboard-v2/components/OldLoanContract';

// "Let's close your old loan" on the home screen: one card, one button. After their yes it says what they can borrow and
// pay back; while a new loan is open only a thin line stays, with what is left. Not a payment, so the button is purple.
// They also sign a contract (OldLoanContract): their yes opens it, and signing it is the yes. Somebody the team started
// gets "Sign your agreement" first, also before the loan form.
// Previews: /dashboard-v2-preview?oldloan=offered|high|active|sign.

const CARD = 'rounded-[20px] bg-white text-[#040033] shadow-[var(--dv2-shadow)] dark:bg-dv2-card dark:text-[#f5f0ff]';
const BUTTON =
   'mt-4 flex h-12 w-full items-center justify-center rounded-2xl bg-[#6b55f7] px-4 text-[16px] font-semibold text-white shadow-[0_4px_0_#4a35c9] transition-transform duration-150 active:scale-[0.97] disabled:opacity-60';
const EXAMPLE = 'mt-3 rounded-[14px] bg-[#f4f1fb] px-3.5 py-3 text-center text-[16px] font-bold leading-[21px] dark:bg-[#221a31]';

export default function OldLoanCard({
   plan,
   locale,
   preview = false,
   canBorrow = false,
   closed = false,
   onStarted,
   className = ''
}: {
   plan: OldLoanPlan;
   locale: LocaleCode;
   preview?: boolean;
   /** "Request a loan" is on the page now. */
   canBorrow?: boolean;
   /** We can't lend to them: only what is left, nothing about a next loan and nothing to sign. */
   closed?: boolean;
   /** The old loan is closed: the page reads its loans again. */
   onStarted: () => void;
   className?: string;
}) {
   const queryClient = useQueryClient();
   const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
   const [reading, setReading] = useState(false);
   const words = oldLoanWords(locale, plan);
   if (plan.status === 'done') return null;
   if (closed) {
      return (
         <section className={`${CARD} px-4 py-3.5 ${className}`} data-i18n-skip data-testid="old-loan-closed">
            <p className="text-[16px] font-bold leading-5">{words.left}</p>
         </section>
      );
   }

   const saved = (next: OldLoanPlan | null) => {
      queryClient.setQueryData(OLD_LOAN_PLAN_KEY, next);
      // The limit, the dues and "Request a loan" all change with the old loan closed.
      void queryClient.invalidateQueries();
      onStarted();
   };
   const contract =
      reading && plan.contract ? (
         <OldLoanContract
            initialLang={locale === 'fil' ? 'fil' : 'en'}
            onClose={() => setReading(false)}
            onSigned={saved}
            preview={preview}
            text={plan.contract}
         />
      ) : null;

   if (plan.status === 'active' && plan.contract) {
      return (
         <section aria-labelledby="old-loan-title" className={`${CARD} p-4 ${className}`} data-i18n-skip data-testid="old-loan-sign">
            <h2 className="text-balance text-[23px] font-bold leading-[1.14] tracking-[-0.015em]" id="old-loan-title">
               {words.signTitle}
            </h2>
            <p className="mt-2 text-[15px] leading-[21px] text-[#4d4359] dark:text-[#cfc6e0]">{words.signWhy}</p>
            <button className={BUTTON} onClick={() => setReading(true)} type="button">
               {words.sign}
            </button>
            {contract}
         </section>
      );
   }

   if (plan.status === 'active') {
      const bar = (
         <div aria-hidden="true" className="mt-2.5 h-2 overflow-hidden rounded-full bg-[#ece9f1] dark:bg-[#2a2140]">
            <div
               className="h-full rounded-full bg-[#6b55f7]"
               style={{ width: `${plan.owed > 0 ? Math.min(100, (plan.paid / plan.owed) * 100) : 0}%` }}
            />
         </div>
      );
      if (canBorrow && words.example) {
         return (
            <section aria-labelledby="old-loan-title" className={`${CARD} p-4 ${className}`} data-i18n-skip data-testid="old-loan-borrow">
               <h2 className="text-balance text-[19px] font-bold leading-6 tracking-[-0.01em]" id="old-loan-title">
                  {words.closed}
               </h2>
               <p className={EXAMPLE}>{words.example}</p>
               <p className="mt-3 text-[14px] leading-5 text-[#4d4359] dark:text-[#cfc6e0]">{words.why}</p>
               {bar}
               <p className="mt-1.5 text-[14px] font-semibold leading-5">{words.left}</p>
            </section>
         );
      }
      return (
         <section className={`${CARD} px-4 py-3.5 ${className}`} data-i18n-skip data-testid="old-loan-active">
            <p className="text-[16px] font-bold leading-5">{words.left}</p>
            {bar}
            <p className="mt-2 text-[14px] leading-5 text-[#4d4359] dark:text-[#cfc6e0]">{words.each}</p>
         </section>
      );
   }

   const accept = async () => {
      if (plan.contract) {
         setReading(true);
         return;
      }
      if (state === 'busy' || preview) return;
      setState('busy');
      try {
         const next = await acceptOldLoanPlan();
         posthog.capture('old_loan_plan_accepted');
         saved(next);
      } catch {
         setState('failed');
      }
   };

   return (
      <section aria-labelledby="old-loan-title" className={`${CARD} p-4 ${className}`} data-i18n-skip data-testid="old-loan-offer">
         <h2 className="text-balance text-[23px] font-bold leading-[1.14] tracking-[-0.015em]" id="old-loan-title">
            {words.title}
         </h2>
         <p className="mt-2 text-[15px] leading-[21px] text-[#4d4359] dark:text-[#cfc6e0]">{words.body}</p>
         {words.example ? <p className={EXAMPLE}>{words.example}</p> : null}
         {words.restart ? <p className="mt-3 text-[15px] leading-[21px] text-[#4d4359] dark:text-[#cfc6e0]">{words.restart}</p> : null}
         <button type="button" onClick={() => void accept()} disabled={state === 'busy'} className={BUTTON}>
            {state === 'busy' ? words.busy : words.yes}
         </button>
         {state === 'failed' ? (
            <p className="mt-3 text-center text-[14px] font-semibold text-[#b60413] dark:text-[#ffb4a3]" role="alert">
               {words.failed}
            </p>
         ) : null}
         {contract}
      </section>
   );
}
