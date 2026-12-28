import { useEffect, useRef, useState } from 'react';

import { fetchLimitChoice, type LimitChoiceState, NO_LIMIT_CHOICE } from '@/lib/limitChoice';

// "Keep my limit or go for a new one?" comes before the loan form, once each time it opens. As with the raise
// (useClaimFirst.ts): decided at the start, so the form is never taken away from someone filling it in.

/** Slower than this: the form opens as it always did (the papers page offers it again). */
export const CHOICE_WAIT_MS = 3000;

export type LimitChoiceStepName = 'wait' | 'ask' | 'form';

export function useLimitChoice({
   on,
   opened,
   skip
}: {
   /** A borrower's own form. Off = the form, always. */
   on: boolean;
   /** The form was asked for, and nothing else comes before it. */
   opened: boolean;
   /** Back into a request they had started: they chose already. */
   skip: boolean;
}): { step: LimitChoiceStepName; choice: LimitChoiceState; done: () => void } {
   const [step, setStep] = useState<LimitChoiceStepName>('wait');
   const [choice, setChoice] = useState<LimitChoiceState>(NO_LIMIT_CHOICE);
   const skipRef = useRef(skip);
   skipRef.current = skip;

   let now = step;
   if (!opened) now = 'wait';
   else if (step === 'wait' && (!on || skip)) now = 'form';
   if (now !== step) setStep(now);

   const asking = opened && now === 'wait';
   useEffect(() => {
      if (!asking) return undefined;
      let live = true;
      const go = (next: LimitChoiceState) => {
         if (!live) return;
         live = false;
         setChoice(next);
         setStep(next.usd !== null && !skipRef.current ? 'ask' : 'form');
      };
      void fetchLimitChoice().then(go);
      const timer = window.setTimeout(() => go(NO_LIMIT_CHOICE), CHOICE_WAIT_MS);
      return () => {
         live = false;
         window.clearTimeout(timer);
      };
   }, [asking]);

   return { step: now, choice, done: () => setStep('form') };
}
