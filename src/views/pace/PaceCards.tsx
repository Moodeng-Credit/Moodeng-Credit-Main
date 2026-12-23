import {
   CHOMP_QUEST_HREF,
   formatManilaDayTime,
   type PaceCompleteResult,
   type PaceLanguage,
   type PaceQuest,
   paceCopy,
   paceResultView,
   QUIZ_QUEST_HREF,
   requestFormHref
} from '@/lib/pace';

// The pace engine's two borrower cards (spec 6f): the quest ("Do one thing, earn a higher limit") and the
// result after it. Same card look as the dashboard's other cards (white, rounded, shadow), the app's own
// hippo art, ONE purple button, nothing gold or red. Wording: only "earn more" (src/lib/pace.ts PACE_COPY).

const CARD =
   'flex items-center gap-3 rounded-[20px] bg-white px-4 py-4 text-left shadow-[var(--dv2-shadow)] dark:bg-dv2-card';
const PURPLE_BUTTON =
   'inline-flex min-h-[40px] items-center justify-center rounded-full bg-[#6b55f7] px-5 text-[15px] font-bold text-white transition-transform duration-150 active:scale-[0.97] disabled:opacity-60';

const questHref = (quest: PaceQuest) => (quest.kind === 'chomp' ? CHOMP_QUEST_HREF : QUIZ_QUEST_HREF);

/** Nothing when there is no quest. Not open yet: when it opens (Manila time), no button. */
export function PaceQuestCard({
   quest,
   language,
   className = '',
   onStart
}: {
   quest: PaceQuest | null;
   language: PaceLanguage;
   className?: string;
   /** Default: go to the game / quiz page. */
   onStart?: (quest: PaceQuest) => void;
}) {
   if (!quest) return null;
   const t = paceCopy(language);
   const when = quest.available ? null : formatManilaDayTime(quest.opensAt, language);
   return (
      <section className={`${CARD} ${className}`} aria-label={t.questTitle} data-testid="pace-quest-card">
         <img alt="" aria-hidden="true" className="h-[64px] w-[72px] shrink-0 object-contain" src="/hippos/welcome.webp" width={330} height={288} />
         <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
            <p className="text-[16px] font-semibold leading-5 text-[#040033] dark:text-[#F0EAFF]">{t.questTitle}</p>
            {quest.available ? (
               <>
                  <p className="text-[14px] leading-[18px] text-[#45556c] dark:text-[#8f819e]">
                     {quest.kind === 'chomp' ? t.questChomp : t.questQuiz}
                  </p>
                  <button
                     type="button"
                     className={PURPLE_BUTTON}
                     onClick={() => (onStart ? onStart(quest) : window.location.assign(questHref(quest)))}
                  >
                     {t.start}
                  </button>
               </>
            ) : (
               <p className="text-[14px] leading-[18px] text-[#45556c] dark:text-[#8f819e]">
                  {when ? t.nextOpens(when) : t.nextOpensSoon}
               </p>
            )}
         </div>
      </section>
   );
}

/** After a quest: what they earned and ONE button: "Request $X", "OK" (home) or "Try again". */
export function PaceResultCard({
   result,
   language,
   available,
   onRetry,
   onRequest,
   onOk,
   className = ''
}: {
   result: PaceCompleteResult;
   language: PaceLanguage;
   /** What is free to borrow now (new limit minus credit in use). Unknown or 0 = "OK" instead of "Request". */
   available?: number | null;
   /** No handler = no "Try again" button. */
   onRetry?: () => void;
   /** Default: open the request form with the amount filled in. */
   onRequest?: (amount: number) => void;
   /** Default: back to the dashboard. */
   onOk?: () => void;
   className?: string;
}) {
   const view = paceResultView(result, language, available);
   const button = view.button;
   return (
      <section className={`${CARD} ${className}`} aria-live="polite" data-testid="pace-result-card">
         <img alt="" aria-hidden="true" className="h-[64px] w-[64px] shrink-0 object-contain" src="/hippos/thumb-up-right.png" />
         <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            <p className="text-[17px] font-semibold leading-6 text-[#040033] dark:text-[#F0EAFF]">{view.title}</p>
            {button.kind === 'retry' && !onRetry ? null : (
               <button
                  type="button"
                  className={PURPLE_BUTTON}
                  onClick={() => {
                     if (button.kind === 'request') {
                        if (onRequest) onRequest(button.amount);
                        else window.location.assign(requestFormHref(button.amount));
                     } else if (button.kind === 'retry') {
                        onRetry?.();
                     } else if (onOk) {
                        onOk();
                     } else {
                        window.location.assign('/dashboard');
                     }
                  }}
               >
                  {button.label}
               </button>
            )}
         </div>
      </section>
   );
}
