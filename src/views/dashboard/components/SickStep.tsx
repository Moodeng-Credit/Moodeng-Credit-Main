import { useState } from 'react';

import { nextSickQuestion, SICK_QUESTIONS, SICK_SUBTITLE, type SickAnswers, type SickQuestionKey, sickTitle } from '@/lib/sickReason';
import { GhostButton } from '@/views/dashboard/components/connectKit';

// "Someone is sick": up to four one-tap questions, shown when the loan reason mentions illness (see @/lib/sickReason).
// One question per screen, the tap goes on to the next; "No one is sick" ends it. Nothing is typed.
// Never recorded: ph-no-capture keeps the taps and the card out of PostHog, data-clarity-mask out of Clarity.
const EMPTY: SickAnswers = { who: '', severity: null, more_costs: null, payer: null };

export default function SickStep({ onDone, onBack }: { onDone: (answers: SickAnswers) => void; onBack: () => void }) {
   const [answers, setAnswers] = useState<SickAnswers>(EMPTY);
   const [at, setAt] = useState<SickQuestionKey>('who');
   const index = SICK_QUESTIONS.findIndex((q) => q.key === at);
   const question = SICK_QUESTIONS[index];
   const title = sickTitle(at, answers.who);

   const pick = (value: string) => {
      const next: SickAnswers = at === 'who' && value === 'nobody' ? { ...EMPTY, who: value } : { ...answers, [at]: value };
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
               const on = answers[at] === o.value;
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
         <GhostButton onClick={() => (index === 0 ? onBack() : setAt(SICK_QUESTIONS[index - 1].key))}>Back</GhostButton>
      </div>
   );
}
