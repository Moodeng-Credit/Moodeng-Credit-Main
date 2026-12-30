// The follow-up interview could not be loaded (a weak connection), or is still loading. A failed call is not the
// same as "the interview is off": nothing is skipped by itself, their answers stay, and they can try again.
import { Loader2 } from 'lucide-react';

import { CARD_STRINGS, type CardKey } from '@/app/screen/intake/interviewCards/strings';
import type { ILang } from '@/lib/intake/interview';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

/** Failed this many times (each with two calls): the way on without it shows too, so nobody is locked in. */
export const GO_ON_AFTER = 3;

export default function InterviewStartCard({
   lang,
   fails,
   busy,
   onRetry,
   onGoOn
}: {
   lang: ILang;
   fails: number;
   busy: boolean;
   onRetry: () => void;
   /** Missing (the page a Messenger link opens): there is nothing to go on to. */
   onGoOn?: () => void;
}) {
   const L = (k: CardKey) => CARD_STRINGS[k][lang];
   return (
      <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card" data-testid="interview-start">
         {fails > 0 ? (
            <>
               <div role="alert">
                  <ConnectHero image={CONNECT_HIPPOS.waiting} subtitle={L('startSaved')} title={L('startFail')} />
               </div>
               <PrimaryButton busy={busy} disabled={busy} onClick={onRetry}>
                  {busy ? <Loader2 aria-label={L('checking')} className="mx-auto size-5 animate-spin" /> : L('vAgain')}
               </PrimaryButton>
               {onGoOn && fails >= GO_ON_AFTER && !busy ? <GhostButton onClick={onGoOn}>{L('startGoOn')}</GhostButton> : null}
            </>
         ) : (
            <div className="flex flex-col items-center gap-3 py-10" role="status">
               <Loader2 aria-hidden="true" className="size-7 animate-spin text-[#7661f9]" />
               <p className="text-[15px] font-semibold text-[#594d65] dark:text-[#d9cfe8]">{L('checking')}</p>
            </div>
         )}
      </div>
   );
}
