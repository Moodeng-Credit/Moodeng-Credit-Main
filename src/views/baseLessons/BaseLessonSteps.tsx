// The first-timer steps in front of a flow (lazy chunk): lesson + check, pinball, basket, one after the other.
// Each step is one attempt row on the server. After 60 s a "Skip for now" link appears under a GAME; it records
// `abandoned` and moves on. The quiz (lesson) has no skip: it has to be passed (wrong answers can be retried).

import { useEffect, useState } from 'react';

import BaseLesson from '@/views/baseLessons/BaseLesson';
import BasketGame from '@/views/baseLessons/BasketGame';
import type { BaseApp } from '@/views/baseLessons/networks';
import PinballGame from '@/views/baseLessons/PinballGame';
import type { BaseStep, BaseWhere } from '@/views/baseLessons/placement';
import { useRecorder } from '@/views/baseLessons/recorder';
import { useBaseCopy } from '@/views/baseLessons/ui';

export const SKIP_AFTER_MS = 60_000;

function Step({ step, where, app, onEnd }: { step: BaseStep; where: BaseWhere; app: BaseApp | null; onEnd: () => void }) {
   const c = useBaseCopy();
   const kind = step === 'lesson' ? 'lesson' : step === 'pinball' ? 'pinball' : 'basket';
   const rec = useRecorder({ kind, where, app, lang: c.lang });
   const [canSkip, setCanSkip] = useState(false);
   useEffect(() => {
      // The quiz has no skip (owner 2026-12-02): it is the part that teaches "plain USDC is not Base".
      if (step === 'lesson') return;
      const t = setTimeout(() => setCanSkip(true), SKIP_AFTER_MS);
      return () => clearTimeout(t);
   }, [step]);
   const done = () => {
      rec.finish();
      onEnd();
   };
   return (
      <>
         {step === 'lesson' ? (
            <BaseLesson app={app} rec={rec} onDone={done} />
         ) : step === 'pinball' ? (
            <PinballGame
               app={app}
               rec={rec}
               onDone={done}
               kick={where === 'repay' ? c.beforePayBack : undefined}
               doneLabel={where === 'repay' ? c.continue : undefined}
            />
         ) : (
            <BasketGame app={app} rec={rec} onDone={done} />
         )}
         {canSkip ? (
            <button
               type="button"
               className="bl-skip"
               onClick={() => {
                  rec.abandon();
                  onEnd();
               }}
            >
               {c.skipForNow}
            </button>
         ) : null}
      </>
   );
}

export default function BaseLessonSteps({
   steps,
   where,
   app,
   onReady,
   onAllDone
}: {
   steps: BaseStep[];
   where: BaseWhere;
   app: BaseApp | null;
   onReady?: () => void;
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
         <Step key={`${steps[i]}-${i}`} step={steps[i]} where={where} app={app} onEnd={() => setI((n) => n + 1)} />
      </div>
   );
}
