// Income questions: the three end screens. "You're set" (first loan + the group's own growth line),
// "a person will look at this" (never a reason), and "Not yet" (kind, no amounts, no invite or earn offer: spec 6g).
import { useEffect, useState } from 'react';

import { langOf, UI } from '@/app/screen/intake/copy';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { requestIntakeReminder } from '@/lib/intake/api';
import type { IntakeResult } from '@/lib/intake/evaluate';
import { RESULT_LINE } from '@/lib/intake/evaluate';
import { ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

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
   result,
   locale,
   onDone,
   token
}: {
   result: IntakeResult;
   locale: string;
   onDone: () => void;
   /** Their pre-screening link: "Remind me later" stores the reminder date on that row. */
   token?: string | null;
}) {
   const lang = langOf(locale);
   const [reminding, setReminding] = useState(false);
   useEffect(() => {
      trackPrescreenStep(`intake_end:${result.outcome}`, { reason: result.notYetReason, group: result.group });
   }, [result.outcome, result.notYetReason, result.group]);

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
   if (result.outcome === 'held' || !result.group || !result.start) {
      return (
         <div className={card}>
            <ConnectHero image={INTAKE_ART.person} subtitle={UI.heldSub[lang]} title={UI.heldTitle[lang]} />
            <PrimaryButton onClick={onDone}>{UI.ok[lang]}</PrimaryButton>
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
            <span className="text-[15px] leading-snug text-[#594d65] dark:text-[#d9cfe8]">{RESULT_LINE[result.group][lang]}</span>
         </div>
         <PrimaryButton className="!bg-[#e7a614] !shadow-[0_4px_0_#b07c06]" onClick={onDone}>
            {UI.continue[lang]}
         </PrimaryButton>
      </div>
   );
}
