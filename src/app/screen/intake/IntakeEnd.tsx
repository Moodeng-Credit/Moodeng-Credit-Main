// Income questions: the three end screens. "You're set" (their first loan, and nothing about how a limit grows), "a person will look at
// this" (never a reason), and "Not yet" (kind, no amounts, no invite or earn offer: spec 6g).
// The end is worked out on the SERVER from the saved answers (fetchIntakeEnd → check-loan-input
// prescreen_intake_end): the phone never holds a band → tier map, a start amount by tier or a team note
// (review 2026-11-30, S9). Only "Not yet" is known here at once (it follows from the answers alone).
// While the server answers: a short wait; if it never does: the neutral "a person will look" ending.
import { useEffect, useState } from 'react';

import { langOf, UI } from '@/app/screen/intake/copy';
import '@/components/nextStep.css';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { fetchIntakeEnd, type IntakeEndView, type IntakeFinish, requestIntakeReminder } from '@/lib/intake/api';
import { nextStepWords } from '@/lib/nextStepCopy';
import { nextStepJustSent } from '@/lib/nextStepModel';
import { ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';
import { RequestHelp } from '@/views/dashboard/components/RequestStatusCard';

const card = 'flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card';
const INTAKE_ART = {
   result10: '/hippos/intake/result-10.webp',
   result15: '/hippos/intake/result-15.webp',
   person: '/hippos/intake/person-checks.webp',
   notYet: '/hippos/intake/not-yet.webp'
} as const;
/** The free money lessons (public page). */
const LESSONS_URL = '/academy/money';

export default function IntakeEnd({
   finish,
   locale,
   onDone,
   token,
   view: given
}: {
   finish: IntakeFinish;
   locale: string;
   onDone: () => void;
   /** Their pre-screening link: "Remind me later" stores the reminder date on that row; the server's end is read for it. */
   token?: string | null;
   /** Tests / previews: the server's answer, given (no call is made). */
   view?: IntakeEndView;
}) {
   const lang = langOf(locale);
   const [reminding, setReminding] = useState(false);
   const [fetched, setFetched] = useState<IntakeEndView | null>(null);
   useEffect(() => {
      if (finish.notYet || given) return;
      let live = true;
      void fetchIntakeEnd(token).then((v) => {
         if (live) setFetched(v);
      });
      return () => {
         live = false;
      };
   }, [finish.notYet, given, token]);
   const view: IntakeEndView | null = finish.notYet
      ? { outcome: 'not_yet', start: null, notYetReason: finish.notYetReason }
      : (given ?? fetched);
   const result = view ?? { outcome: 'held' as const, start: null, notYetReason: null };
   useEffect(() => {
      if (view) trackPrescreenStep(`intake_end:${view.outcome}`, { reason: view.notYetReason });
   }, [view?.outcome, view?.notYetReason]); // eslint-disable-line react-hooks/exhaustive-deps -- once per outcome

   // Spec 6g: no "earn with us", no money and no invite code here — only verified / repaying people are paid.
   if (result.outcome === 'not_yet') {
      return (
         <div className={card}>
            <ConnectHero image={INTAKE_ART.notYet} subtitle={UI.notYetComeBack[lang]} title={UI.notYetTitle[lang]} />
            <PrimaryButton
               disabled={reminding}
               onClick={() => {
                  if (reminding) return;
                  setReminding(true);
                  // Stored first (one Messenger reminder in 30 days), then on: leaving the page would cut the
                  // call short. A failed or slow save never keeps them here.
                  void requestIntakeReminder(token).then((saved) => {
                     trackPrescreenStep('intake_remind_later', { reason: result.notYetReason, saved });
                     onDone();
                  });
               }}
            >
               {UI.remindLater[lang]}
            </PrimaryButton>
            <a
               className="text-center text-[14px] font-semibold text-[#7661f9] underline"
               href={LESSONS_URL}
               onClick={() => trackPrescreenStep('intake_lessons_tap', { reason: result.notYetReason })}
            >
               {UI.freeLessons[lang]}
            </a>
         </div>
      );
   }
   if (!view) {
      // The server is working it out (a moment; never longer than END_TIMEOUT_MS).
      return (
         <div aria-busy="true" className={card}>
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-[#e2dcee] border-t-[#7661f9]" />
         </div>
      );
   }
   if (result.outcome === 'held' || !result.start) {
      // The same words as the screen that follows and the card on home (nextStepCopy): with us, nothing to do. No
      // reason, and no "within a day" here: the next screen says how long it usually takes, as measured.
      const waiting = nextStepWords(nextStepJustSent(), lang);
      return (
         <div className={`ns-scope ${card}`}>
            <ConnectHero image={INTAKE_ART.person} subtitle={waiting.line} title={waiting.title} />
            <PrimaryButton onClick={onDone}>{UI.ok[lang]}</PrimaryButton>
            <RequestHelp language={lang} source="intake_end_held" />
         </div>
      );
   }
   return (
      <div className={card}>
         <ConnectHero
            image={result.start === 10 ? INTAKE_ART.result10 : INTAKE_ART.result15}
            subtitle={UI.resultSub[lang]}
            title={UI.resultTitle[lang]}
         />
         <div className="flex flex-col items-center gap-1 rounded-[18px] bg-[#f4f1fb] px-4 py-5 text-center dark:bg-[#221a31]">
            <span className="text-[14px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">{UI.firstLoan[lang]}</span>
            <span className="text-[44px] font-black leading-none text-[#3b2f4a] dark:text-[#f5f0ff]">${result.start}</span>
         </div>
         <PrimaryButton className="!bg-[#e7a614] !shadow-[0_4px_0_#b07c06]" onClick={onDone}>
            {UI.continue[lang]}
         </PrimaryButton>
      </div>
   );
}
