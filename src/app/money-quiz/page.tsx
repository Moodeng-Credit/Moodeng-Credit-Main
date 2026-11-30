import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

import { PACE_QUERY_KEY } from '@/hooks/usePace';

import { useLocalization } from '@/i18n';
import { answerQuiz, freeAfterQuest, paceCopy, QUIZ_INITIAL, quizReducer, requestFormHref, startQuiz } from '@/lib/pace';
import { PaceResultCard } from '@/views/pace/PaceCards';

// moodeng.app/money-quiz: the pace engine's 'quiz' quest (spec 6f). Three questions, one per screen, big
// tap options; the answers go to the server together (pace_quiz_answer), which checks them and says what
// was earned. The questions come from the server (public.pace_quiz_questions, English only for now).

export default function MoneyQuizPage() {
   const navigate = useNavigate();
   const queryClient = useQueryClient();
   const { locale } = useLocalization();
   const language = locale === 'fil' ? 'fil' : 'en';
   const t = paceCopy(language);
   const [state, dispatch] = useReducer(quizReducer, QUIZ_INITIAL);
   // What is free to borrow after a quest that earned something (new limit minus credit in use).
   const [free, setFree] = useState<number | null>(null);

   // Each start uses one of the day's tries on the server, and each attempt can be answered once: refs (not
   // effect cleanups) make sure a re-run effect (React StrictMode mounts twice) never sends either twice.
   // The reducer ignores a late or repeated answer.
   const starting = useRef(false);
   const sentAttempt = useRef<string | null>(null);
   useEffect(() => {
      if (state.step !== 'loading' || starting.current) return;
      starting.current = true;
      // A reload gets the same open attempt back from the server: it starts again at question 1 with the
      // same questions, and may be answered (once), so it must not count as "already sent".
      sentAttempt.current = null;
      setFree(null);
      void startQuiz().then((start) => {
         starting.current = false;
         dispatch({ type: 'started', start });
      });
   }, [state.step]);

   const attempt = state.step === 'sending' ? state.attempt : null;
   const answers = state.step === 'sending' ? state.answers : null;
   useEffect(() => {
      if (!attempt || !answers || sentAttempt.current === attempt) return;
      sentAttempt.current = attempt;
      void answerQuiz(attempt, answers).then(async (result) => {
         // The limit on every screen comes from my_pace: ask it again now.
         if (result.ok) void queryClient.invalidateQueries({ queryKey: PACE_QUERY_KEY });
         if (result.ok && result.earned > 0) setFree(await freeAfterQuest(result));
         dispatch({ type: 'answered', result });
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sent attempt
   }, [attempt]);

   const restart = useCallback(() => dispatch({ type: 'restart' }), []);

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex min-h-screen max-w-[440px] flex-col gap-5 px-5 pb-10 pt-8">
            {state.step === 'loading' || state.step === 'sending' ? (
               <p className="mt-20 text-center text-[16px] font-semibold text-[#594d65] dark:text-[#d9cfe6]" aria-busy="true">
                  {state.step === 'loading' ? t.loading : t.checking}
               </p>
            ) : null}

            {state.step === 'question' ? (
               <>
                  <div className="flex items-center justify-between">
                     <button
                        type="button"
                        className="text-[15px] font-semibold text-[#6b55f7] disabled:opacity-0"
                        disabled={state.index === 0}
                        onClick={() => dispatch({ type: 'back' })}
                     >
                        ‹ {t.back}
                     </button>
                     <span className="text-[14px] font-semibold text-[#7b6b8c] dark:text-[#8f819e]">
                        {t.questionOf(state.index + 1, state.questions.length)}
                     </span>
                  </div>
                  <img alt="" aria-hidden="true" className="mx-auto h-[110px] w-auto object-contain" src="/hippos/thinking.png" />
                  <h1 className="text-[22px] font-bold leading-7 text-[#040033] dark:text-[#F0EAFF]">{state.questions[state.index].question}</h1>
                  <div className="flex flex-col gap-3" role="list">
                     {state.questions[state.index].options.map((option, i) => (
                        <button
                           key={`${state.questions[state.index].id}-${i}`}
                           type="button"
                           role="listitem"
                           className="min-h-[60px] w-full rounded-[18px] border-2 border-[#e4ddf3] bg-white px-4 py-3 text-left text-[17px] font-semibold leading-6 text-[#040033] shadow-[var(--dv2-shadow)] transition-transform duration-150 active:scale-[0.98] active:border-[#6b55f7] dark:border-dv2-tab dark:bg-dv2-card dark:text-[#F0EAFF]"
                           onClick={() => dispatch({ type: 'pick', option: i })}
                        >
                           {option}
                        </button>
                     ))}
                  </div>
               </>
            ) : null}

            {state.step === 'result' ? (
               <div className="mt-10 flex flex-col gap-4">
                  <PaceResultCard
                     result={state.result}
                     language={language}
                     available={free}
                     onRetry={restart}
                     onRequest={(amount) => navigate(requestFormHref(amount))}
                     onOk={() => navigate('/dashboard')}
                  />
                  <button type="button" className="text-center text-[15px] font-semibold text-[#6b55f7]" onClick={() => navigate('/dashboard')}>
                     {t.home}
                  </button>
               </div>
            ) : null}
         </div>
      </div>
   );
}
