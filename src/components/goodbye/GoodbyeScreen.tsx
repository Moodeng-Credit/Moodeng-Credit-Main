import { useEffect, useState } from 'react';

import { Link, useNavigate } from 'react-router-dom';

import { GoodbyeStage } from '@/components/goodbye/GoodbyeStage';

import { useOldLoanPlan } from '@/hooks/useOldLoanPlan';

import { closedText, fetchClosedAccount } from '@/app/documents/closedAccount';
import { externalLinkTarget, messengerSupportLink } from '@/config/contactVerification';
import { EXTERNAL_LINKS } from '@/config/externalLinks';
import { useLocalization } from '@/i18n';
import type { OldLoanPlan } from '@/lib/oldLoanPlan';
import OldLoanCard from '@/views/dashboard-v2/components/OldLoanCard';
import { GoldButton } from '@/views/indonesia/ui';

import type { ClosedKind } from '../../../supabase/functions/_shared/closedWords';

/** No answer about their loans after this long: the careful words, true for everyone. */
const READ_LIMIT_MS = 5000;

const LINK = 'inline-flex min-h-[44px] items-center px-2 text-[14px] leading-5 underline underline-offset-4';

/** Which of the agreed words fit them. Null while reading; once shown, the words never change in front of them. */
function useClosedKind(previewKind?: ClosedKind): ClosedKind | null {
   const [kind, setKind] = useState<ClosedKind | null>(previewKind ?? null);
   useEffect(() => {
      if (previewKind) return undefined;
      let settled = false;
      const settle = (next: ClosedKind) => {
         if (settled) return;
         settled = true;
         setKind(next);
      };
      const timer = window.setTimeout(() => settle('unknown'), READ_LIMIT_MS);
      void fetchClosedAccount().then((closed) => settle(closed?.kind ?? 'unknown'));
      return () => {
         settled = true;
         window.clearTimeout(timer);
      };
   }, [previewKind]);
   return kind;
}

/**
 * All that is left of the app for someone we turned down for good (lib/goodbyeGate): a thank-you, the answer, a kind
 * wish. Nothing here leads back into the app. Whoever still owes, or whose loans we could not read, keeps the way to pay.
 */
export default function GoodbyeScreen({ previewKind, previewPlan }: { previewKind?: ClosedKind; previewPlan?: OldLoanPlan }) {
   const navigate = useNavigate();
   const { locale } = useLocalization();
   const kind = useClosedKind(previewKind);
   const readPlan = useOldLoanPlan(!previewKind && kind === 'old_loan');
   const plan = previewPlan ?? readPlan;
   const words = kind ? closedText({ kind, retryAt: null }) : null;
   const canPay = kind === 'owing' || kind === 'unknown';
   // They owe us: their papers are needed until that is settled, so the way to delete them is not put in front of them.
   const canDelete = kind === 'applied' || kind === 'repaid';
   const messenger = messengerSupportLink(EXTERNAL_LINKS.support.messengerNewUserPause);

   return (
      <main
         className="flex min-h-[100dvh] flex-col items-center bg-gradient-to-b from-[#faf7ff] to-white px-5 pb-3 pt-4 text-center dark:from-[#171024] dark:to-[#100d17]"
         data-testid="goodbye"
      >
         <div className="flex w-full max-w-[380px] flex-1 flex-col">
            <GoodbyeStage play={Boolean(words)} small={kind !== null && kind !== 'applied'} />
            {words ? (
               <>
                  <h1 className="mt-5 text-balance text-[24px] font-bold leading-[30px] tracking-[-0.01em] text-[#2a1f3d] dark:text-[#f4eefc]">
                     {words.title}
                  </h1>
                  <p className="mt-3 text-pretty text-[17px] leading-[25px] text-[#594d65] dark:text-[#d9cfe8]">{words.answer}</p>
                  <p className="mt-2.5 text-pretty text-[17px] leading-[25px] text-[#594d65] dark:text-[#d9cfe8]">{words.next}</p>
                  {kind === 'old_loan' && plan ? (
                     <OldLoanCard
                        className="mt-4 !bg-[#f4f1fb] dark:!bg-[#241a3d]"
                        closed
                        locale={locale}
                        onStarted={() => undefined}
                        plan={plan}
                     />
                  ) : null}
                  <p className="mt-4 text-[17px] font-semibold leading-[25px] text-[#6b46c1] dark:text-[#c9b6ff]">Take care of yourself.</p>
               </>
            ) : (
               <div aria-busy="true" className="mt-6 flex flex-col items-center gap-3">
                  <span className="h-7 w-4/5 animate-pulse rounded-full bg-[#ece9f1] dark:bg-[#241a3d]" />
                  <span className="h-5 w-full animate-pulse rounded-full bg-[#ece9f1] dark:bg-[#241a3d]" />
                  <span className="h-5 w-2/3 animate-pulse rounded-full bg-[#ece9f1] dark:bg-[#241a3d]" />
               </div>
            )}
            <div className="mt-auto pt-5">
               {canPay ? <GoldButton onClick={() => navigate('/repay')}>Repay my loan</GoldButton> : null}
               <nav className="mt-2 flex flex-wrap items-center justify-center gap-x-3 text-[#74688a] dark:text-[#a597bd]">
                  <a className={LINK} href={messenger} rel="noreferrer" target={externalLinkTarget(messenger)}>
                     Contact us
                  </a>
                  {canDelete ? (
                     <Link className={LINK} to="/data-deletion">
                        Delete my account
                     </Link>
                  ) : null}
                  <Link className={LINK} to="/sign-out">
                     Sign out
                  </Link>
               </nav>
            </div>
         </div>
      </main>
   );
}
