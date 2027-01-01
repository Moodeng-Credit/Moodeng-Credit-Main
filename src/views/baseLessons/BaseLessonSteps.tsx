// The first-timer steps in front of a flow (lazy chunk): lesson + check, aim game (stored as 'pinball'), basket, one after the other.
// Each step is one attempt row on the server. No "Skip for now" (owner 2026-12-02): the quiz has to be passed
// (wrong answers can be retried) and the games won (each has a tap version). A game that fails to LOAD still
// falls back to the flow (BaseLessonGate), so a broken chunk never locks anyone out of their money.

import { useEffect, useMemo, useState } from 'react';

import AimGame from '@/views/baseLessons/AimGame';
import BaseLesson from '@/views/baseLessons/BaseLesson';
import BasketGame from '@/views/baseLessons/BasketGame';
import { cardsFor, readLessonSpot } from '@/views/baseLessons/lessonSpot';
import type { BaseApp } from '@/views/baseLessons/networks';
import type { BaseStep, BaseWhere } from '@/views/baseLessons/placement';
import { useRecorder } from '@/views/baseLessons/recorder';
import { useBaseCopy } from '@/views/baseLessons/ui';

function Step({ step, where, app, onEnd }: { step: BaseStep; where: BaseWhere; app: BaseApp | null; onEnd: () => void }) {
   const c = useBaseCopy();
   const kind = step === 'lesson' ? 'lesson' : step === 'pinball' ? 'pinball' : 'basket';
   // back after the phone dropped the page: the same attempt goes on
   const resume = useMemo(() => (step === 'lesson' ? readLessonSpot(where, app, cardsFor(app))?.attempt : undefined), [step, where, app]);
   const rec = useRecorder({ kind, where, app, lang: c.lang, resume });
   const done = () => {
      rec.finish();
      onEnd();
   };
   if (step === 'lesson') return <BaseLesson app={app} where={where} rec={rec} onDone={done} />;
   if (step === 'pinball')
      return (
         <AimGame
            app={app}
            rec={rec}
            onDone={done}
            kick={where === 'repay' ? c.beforePayBack : undefined}
            doneLabel={where === 'repay' ? c.continue : undefined}
         />
      );
   return <BasketGame app={app} rec={rec} onDone={done} />;
}

export default function BaseLessonSteps({
   steps,
   where,
   app,
   onReady,
   onStepDone,
   onAllDone
}: {
   steps: BaseStep[];
   where: BaseWhere;
   app: BaseApp | null;
   onReady?: () => void;
   /** One step finished (the gate remembers it for this browser session). */
   onStepDone?: (step: BaseStep) => void;
   onAllDone: () => void;
}) {
   const [i, setI] = useState(0);
   useEffect(() => {
      onReady?.();
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);
   useEffect(() => {
      if (i >= steps.length) onAllDone();
      else if (typeof window !== 'undefined') window.scrollTo?.({ top: 0 });
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [i]);
   if (i >= steps.length) return null;
   return (
      <div className="bl" data-i18n-skip="" data-testid="base-lesson-steps">
         <Step key={`${steps[i]}-${i}`} step={steps[i]} where={where} app={app} onEnd={() => {
               onStepDone?.(steps[i]);
               setI((n) => n + 1);
            }}
         />
      </div>
   );
}
