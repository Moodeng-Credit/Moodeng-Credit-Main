import FirstLoanLine from '@/app/screen/deal/FirstLoanLine';
import EmmaLine from '@/app/screen/EmmaLine';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { type LoanLineAnswer, useLoanAnswerSoon, useLoanLineView, useSeenOnce } from '@/lib/firstLoanLine';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// A short "get ready" card before the first video answer (George, 2026-11-21): quiet place, face clear,
// good light. The picture (Gemini-made) shows it without words: a hippo filming itself on a phone on a
// tripod, ring light on, door closed, cat asleep.
// One screen tall on a small phone: many people never scrolled down to "I'm ready". So the picture is small,
// the tips are a few words each, and what a first loan usually is comes first (src/lib/firstLoanLine.ts).
export const READY_TIPS: Array<[string, string]> = [
   ['🤫', 'Quiet place'],
   ['💡', 'Face the light'],
   ['🙂', 'Whole face on screen'],
   ['📱', 'Phone at eye level']
];

type Props = {
   onReady: () => void;
   /** What a first loan usually is. Left out = no line. answer: undefined = still on its way, null = nothing to show. */
   firstLoan?: { answer: LoanLineAnswer };
   /** The longest this video may be, said in one short line. */
   maxSeconds?: number;
   /** Dev preview: nothing is counted. */
   quiet?: boolean;
};

export default function RecordReadyCard(props: Props) {
   const answer = props.firstLoan ? props.firstLoan.answer : null;
   // A moment for the answer, so a quick "no" draws the plain card and a quick "yes" the amount, with no empty room.
   const soon = useLoanAnswerSoon(Boolean(props.firstLoan), answer);
   if (!soon) return <div aria-busy="true" className="min-h-[240px]" data-testid="record-ready-wait" />;
   return <ReadyCard {...props} />;
}

function ReadyCard({ onReady, firstLoan, maxSeconds, quiet = false }: Props) {
   const deal = firstLoan ? firstLoan.answer : null;
   const view = useLoanLineView(deal);
   const amountShown = view === 'show';
   // Counted once, when the answer is settled (or at the tap, if that comes first): amount_shown is then final.
   const countSeen = useSeenOnce(!quiet, deal !== undefined, () => trackPrescreenStep('ready_card', { amount_shown: amountShown }));

   return (
      <div className="flex flex-col gap-2">
         <FirstLoanLine rate={deal?.rate ?? null} view={view} />
         <div className="flex items-center gap-3">
            <img
               alt="A hippo recording itself on a phone with a ring light in a quiet room"
               className="size-[44px] shrink-0 rounded-[12px] object-cover shadow-[0_3px_10px_rgba(91,68,230,0.15)]"
               decoding="async"
               src="/hippos/prescreen/ready-to-record.webp"
            />
            <div className="flex min-w-0 flex-col">
               <p className="text-[18px] font-bold leading-[24px] text-[#3b2f4a] dark:text-[#f5f0ff]">Before you record 🎥</p>
               {maxSeconds ? (
                  <p className="text-[14px] font-semibold leading-[19px] text-[#6b5c7c] dark:text-[#b9abcc]">{`Up to ${maxSeconds} seconds`}</p>
               ) : null}
            </div>
         </div>
         <ul className="flex flex-col gap-0.5 rounded-[14px] bg-[#f4f1fb] px-3.5 py-2 dark:bg-[#221a31]">
            {READY_TIPS.map(([icon, text]) => (
               <li
                  className="flex items-center gap-2.5 text-[15px] font-semibold leading-[19px] text-[#3b2f4a] dark:text-[#f5f0ff]"
                  key={text}
               >
                  <span aria-hidden="true" className="min-w-[1.5em] shrink-0 text-center text-[17px] leading-[19px]">
                     {icon}
                  </span>
                  <span className="min-w-0">{text}</span>
               </li>
            ))}
         </ul>
         {/* A person before the camera (owner, 2027-01-01): most who stop here never try to record. Right above the
             button, away from the small hippo picture: two pictures in a row read as clutter. */}
         <EmmaLine>Just be yourself. It doesn’t have to be perfect.</EmmaLine>
         <PrimaryButton
            data-testid="record-ready"
            onClick={() => {
               countSeen();
               if (!quiet) trackPrescreenStep('ready_tapped', { amount_shown: amountShown });
               onReady();
            }}
         >
            I’m ready
         </PrimaryButton>
      </div>
   );
}
