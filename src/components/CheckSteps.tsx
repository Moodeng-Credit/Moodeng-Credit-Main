import { Check } from 'lucide-react';

import '@/components/nextStep.css';

import '@/views/dashboard/components/requestStatus.css';

const STEPS = ['Sent', 'Reading', 'Deciding'] as const;

/** Sent → Reading → Deciding, in the clothes of the request card's steps. `now`: @/lib/checkProgress, never a guess. */
export default function CheckSteps({ now, className = '' }: { now: 1 | 2; className?: string }) {
   return (
      <ol className={`rs-steps first three ${className}`} data-testid="check-steps">
         {STEPS.map((name, i) => {
            const state = i < now ? 'done' : i === now ? 'now' : 'todo';
            return (
               <li
                  aria-current={state === 'now' ? 'step' : undefined}
                  className={`rs-step ${state}${i > 0 && i <= now ? ' reached' : ''}`}
                  key={name}
               >
                  <span aria-hidden="true" className="rs-node">
                     {state === 'done' ? <Check strokeWidth={3} /> : i + 1}
                  </span>
                  <span className="rs-label">{name}</span>
                  {state === 'done' ? <span className="sr-only">Done</span> : null}
               </li>
            );
         })}
      </ol>
   );
}
