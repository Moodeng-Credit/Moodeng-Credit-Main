import { Suspense, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import posthog from 'posthog-js';

import { companyLine, fetchMyAgency, loanLine, MY_AGENCY_QUERY_KEY, type MyAgency, WORKER_COPY } from '@/lib/agency/worker';
import { lazyPage } from '@/lib/lazyPage';

// "Pay from your pay" on the home screen (agency flow; George + Emma, 2026-12-20, built 2026-12-22).
// Her company takes each repayment from her pay on pay day and sends it to Moodeng. Faces of one card:
//   no company yet   one question, one button: "Enter staff code" (opens the sheet: code, then the exact words)
//   asked            "Waiting for your company": nothing changes until they confirm
//   confirmed        each open loan says when it comes out of her pay, or that she pays it herself
// It never promises a bigger limit or fewer checks: her papers and video are asked exactly as before.
//
// Switch: 'agency_flow' (off by default). While it is off public.my_agency() answers {on:false} and this card
// renders nothing. Not a money action, so the button is purple. English only for now (data-i18n-skip).
// Previews: /dashboard-v2-preview?agency=none|asked|on|dollars|limit|waiting|empty|moved|nottaken|self|declined.

const PayFromPaySheet = lazyPage(() => import('@/views/dashboard-v2/components/PayFromPaySheet'));

const purple =
   'mt-4 flex h-12 w-full items-center justify-center rounded-2xl bg-[#6b55f7] px-4 text-[16px] font-semibold text-white shadow-[0_4px_0_#4a35c9] transition-transform duration-150 active:scale-[0.97]';
const quiet =
   '-mb-2 mt-2 flex min-h-[44px] items-center text-[13px] font-bold text-[#6010d2] underline underline-offset-4 dark:text-[#b4a6ff]';
const body = 'mt-2 text-[14px] leading-5 text-[#4d4359] dark:text-[#cfc6e0]';
const lineBox = 'mt-3 rounded-[14px] bg-[#f4f1fb] px-3.5 py-3 text-[15px] font-semibold leading-[21px] dark:bg-[#221a31]';
const warnBox =
   'mt-3 rounded-[14px] bg-[#fff8e1] px-3.5 py-3 text-[14px] font-semibold leading-5 text-[#6b3200] dark:bg-[#2a2210] dark:text-[#e8d9a8]';

export default function PayFromPayCard({ className = '', preview }: { className?: string; preview?: MyAgency }) {
   const real = preview === undefined;
   const queryClient = useQueryClient();
   const { data } = useQuery({ queryKey: MY_AGENCY_QUERY_KEY, queryFn: fetchMyAgency, enabled: real, staleTime: 5 * 60_000 });
   const [sample, setSample] = useState<MyAgency | undefined>(preview);
   const [sheet, setSheet] = useState<'join' | 'off' | null>(null);

   const mine = real ? (data ?? null) : (sample ?? null);
   if (!mine) return null;

   const open = (which: 'join' | 'off') => {
      if (real) posthog.capture('agency_sheet_opened', { sheet: which, state: mine.state });
      setSheet(which);
   };
   const done = (next?: Partial<MyAgency>) => {
      setSheet(null);
      if (real) void queryClient.invalidateQueries({ queryKey: MY_AGENCY_QUERY_KEY });
      else if (next) setSample((current) => (current ? { ...current, ...next } : current));
   };

   const linked = mine.state === 'asked' || mine.state === 'confirmed';
   const title =
      mine.state === 'confirmed'
         ? WORKER_COPY.onTitle
         : mine.state === 'asked'
           ? WORKER_COPY.waitingTitle
           : 'Got a staff code from your company?';

   return (
      <section
         className={`rounded-[20px] bg-white p-4 text-[#040033] shadow-[var(--dv2-shadow)] dark:bg-dv2-card dark:text-[#f5f0ff] ${className}`}
         aria-labelledby="pay-from-pay-title"
         data-i18n-skip
         data-testid="pay-from-pay-card"
      >
         <h2 id="pay-from-pay-title" className="text-[13px] font-bold leading-5 text-[#70617f] dark:text-[#cfc6e0]">
            {WORKER_COPY.title}
         </h2>
         <p className="mt-2 text-balance text-[21px] font-bold leading-[1.16] tracking-[-0.015em]">{title}</p>

         {mine.state === 'declined' && mine.company ? (
            <p className={body} data-testid="pay-from-pay-declined">
               {mine.company} {WORKER_COPY.declined}
            </p>
         ) : null}

         {mine.state === 'asked' ? (
            <p className={body}>
               {mine.company ? <b className="block font-bold text-[#040033] dark:text-[#f5f0ff]">{mine.company}</b> : null}
               {WORKER_COPY.waitingBody}
            </p>
         ) : null}

         {mine.state === 'confirmed' ? (
            <>
               <p className="mt-1 text-[13.5px] font-semibold text-[#70617f] dark:text-[#cfc6e0]">{companyLine(mine)}</p>
               {mine.loans.length === 0 ? <p className={lineBox}>{WORKER_COPY.noLoans}</p> : null}
               {mine.loans.map((loan) => {
                  const line = loanLine(loan, mine.company);
                  return (
                     <p className={line.warn ? warnBox : lineBox} data-testid={`pay-from-pay-loan-${loan.state}`} key={loan.loanId}>
                        {line.text}
                     </p>
                  );
               })}
               <p className="mt-3 text-[12.5px] font-semibold leading-[18px] text-[#70617f] dark:text-[#cfc6e0]">
                  {WORKER_COPY.stillYours}
               </p>
            </>
         ) : null}

         {linked ? (
            <button type="button" className={quiet} onClick={() => open('off')} data-testid="pay-from-pay-off">
               {mine.state === 'asked' ? WORKER_COPY.cancelAsk : WORKER_COPY.turnOff}
            </button>
         ) : (
            <button type="button" className={purple} onClick={() => open('join')} data-testid="pay-from-pay-enter">
               {WORKER_COPY.enterCode}
            </button>
         )}

         {sheet ? (
            <Suspense fallback={null}>
               <PayFromPaySheet mine={mine} mode={sheet} preview={!real} onClose={() => setSheet(null)} onDone={done} />
            </Suspense>
         ) : null}
      </section>
   );
}
