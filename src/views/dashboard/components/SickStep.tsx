
import { useKept } from '@/lib/keptField';
import {
   nextSickQuestion,
   SICK_QUESTIONS,
   SICK_SUBTITLE,
   type SickAnswers,
   type SickQuestionKey,
   sickTitle,
   WHAT_HAPPENED
} from '@/lib/sickReason';
import { GhostButton } from '@/views/dashboard/components/connectKit';

// "Someone is sick": up to four one-tap questions, shown when the loan reason mentions illness (see @/lib/sickReason).
// One question per screen, the tap goes on to the next; "No one is sick" ends it. Nothing is typed.
// askWhatHappened (the reason is only "emergency"): "What happened?" first; "Someone is sick or hurt" goes on to the
// four questions, any other answer ends it.
// Never recorded: ph-no-capture keeps the taps and the card out of PostHog, data-clarity-mask out of Clarity.
const EMPTY: SickAnswers = { who: '', severity: null, more_costs: null, payer: null };

type StepKey = SickQuestionKey | 'what_happened';

export default function SickStep({
   onDone,
   onBack,
   askWhatHappened = false
}: {
   onDone: (answers: SickAnswers) => void;
   onBack: () => void;
   askWhatHappened?: boolean;
}) {
   const [answers, setAnswers] = useKept<SickAnswers>(`loan:sick:${askWhatHappened}`, EMPTY);
   const [at, setAt] = useKept<StepKey>(`loan:sick-at:${askWhatHappened}`, askWhatHappened ? 'what_happened' : 'who');
   const index = SICK_QUESTIONS.findIndex((q) => q.key === at);
   const question = at === 'what_happened' ? WHAT_HAPPENED : SICK_QUESTIONS[index];
   const title = at === 'what_happened' ? WHAT_HAPPENED.title : sickTitle(at, answers.who);
   const chosen = at === 'what_happened' ? answers.what_happened : answers[at];

   const pick = (value: string) => {
      if (at === 'what_happened') {
         const next: SickAnswers = { ...EMPTY, who: null, what_happened: value };
         setAnswers(next);
         if (value === 'sick') setAt('who');
         else onDone(next);
         return;
      }
      const base = askWhatHappened ? { what_happened: 'sick' } : {};
      const next: SickAnswers = at === 'who' && value === 'nobody' ? { ...EMPTY, ...base, who: value } : { ...answers, [at]: value };
      setAnswers(next);
      // Went back and changed one: carry on with the question after it, not the first empty one.
      const after = value === 'nobody' ? null : (SICK_QUESTIONS[index + 1]?.key ?? null);
      if (after) setAt(after);
      else if (nextSickQuestion(next) === null) onDone(next);
   };

   return (
      <div
         className="ph-no-capture flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain px-5 py-3 text-md-b2 text-md-heading"
         data-clarity-mask="True"
         data-step="sick"
         data-testid="loan-sick-step"
      >
         <div>
            <h3 className="text-[20px] font-[590] leading-[24px] tracking-[-0.4px] text-md-heading">{title}</h3>
            <p className="mt-1 text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{SICK_SUBTITLE}</p>
         </div>
         <div aria-label={title} className="flex flex-col gap-1.5" key={at} role="radiogroup">
            {question.options.map((o) => {
               const on = chosen === o.value;
               return (
                  <button
                     aria-checked={on}
                     className={`flex min-h-[44px] items-center rounded-[14px] border-2 px-4 text-left text-[16px] font-semibold text-[#3b2f4a] transition duration-100 active:border-[#6b55f7] active:bg-[#f3efff] dark:text-[#f5f0ff] ${
                        on
                           ? 'border-[#6b55f7] bg-[#f3efff] dark:bg-[#2a2142]'
                           : 'border-[#e2dcee] bg-white dark:border-[#3a2d4f] dark:bg-[#1b1526]'
                     }`}
                     key={o.value}
                     onClick={() => pick(o.value)}
                     role="radio"
                     type="button"
                  >
                     {o.label}
                  </button>
               );
            })}
         </div>
         <GhostButton
            onClick={() =>
               at === 'what_happened' || (index === 0 && !askWhatHappened)
                  ? onBack()
                  : setAt(index === 0 ? 'what_happened' : SICK_QUESTIONS[index - 1].key)
            }
         >
            Back
         </GhostButton>
      </div>
   );
}
