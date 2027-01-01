import FirstLoanLine from '@/app/screen/deal/FirstLoanLine';
import EmmaLine from '@/app/screen/EmmaLine';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { type LoanLineAnswer, useLoanLineView, useSeenOnce } from '@/lib/firstLoanLine';

// On the record screen, until their first tap on Record: what a first loan usually is, how to sit for the video, and one line
// from Emma. Until 2027-01-02 this was a card of its own before it ("Before you record", with "I'm ready").
// One look is enough: four small pictures of Moodeng in one row, a few words under each.
export const READY_TIPS: Array<[string, string]> = [
   ['/hippos/prescreen/tip-quiet.webp', 'Quiet place'],
   ['/hippos/prescreen/tip-light.webp', 'Face the light'],
   ['/hippos/prescreen/tip-face.webp', 'Whole face on screen'],
   ['/hippos/prescreen/tip-eyes.webp', 'Phone at eye level']
];

export default function RecordTips({
   answer,
   quiet = false
}: {
   /** What a first loan usually is: undefined = still on its way, null = nothing to show. */
   answer: LoanLineAnswer;
   /** Dev preview: nothing is counted. */
   quiet?: boolean;
}) {
   const view = useLoanLineView(answer);
   // Counted once, when the answer is settled: amount_shown is then final. Both names of the old card go on, so the numbers can be
   // compared: seeing the tips is being on the record screen now.
   useSeenOnce(!quiet, answer !== undefined, () => {
      const seen = { amount_shown: view === 'show' };
      trackPrescreenStep('ready_card', seen);
      trackPrescreenStep('ready_tapped', seen);
   });

   return (
      <div className="flex flex-col gap-2.5" data-testid="record-tips">
         <FirstLoanLine rate={answer?.rate ?? null} view={view} />
         <ul className="-mx-1.5 flex flex-wrap justify-center gap-x-1 gap-y-2">
            {READY_TIPS.map(([picture, text]) => (
               // A very small phone: two and two, the words beside the picture (large text does not fit under it).
               <li
                  className="flex min-w-min flex-1 basis-[22%] flex-col items-center gap-1 text-center [@media(max-width:340px)]:basis-[45%] [@media(max-width:340px)]:flex-row [@media(max-width:340px)]:text-left"
                  key={text}
               >
                  <img alt="" aria-hidden="true" className="h-[48px] w-auto shrink-0 select-none object-contain" decoding="async" draggable={false} src={picture} />
                  <span className="min-w-0 text-balance text-[13px] font-semibold leading-[16px] text-[#3b2f4a] dark:text-[#f5f0ff]">{text}</span>
               </li>
            ))}
         </ul>
         {/* A person before the camera (owner, 2027-01-01): most who stop here never try to record. */}
         <EmmaLine>Just be yourself. It doesn’t have to be perfect.</EmmaLine>
      </div>
   );
}
