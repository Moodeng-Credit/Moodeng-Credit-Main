import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import posthog from 'posthog-js';

import { PaperQuestionBox } from '@/components/PaperQuestionBox';

import { answerQuestion, fetchPaperQuestions, type PaperQuestions } from '@/lib/paperQuestions';
import { PAPERS_COPY } from '@/lib/papersStep';
import { fetchMySendLink } from '@/lib/sendLink';

// Home screen: what our AI wants to know about a paper they sent, whatever form it came from (George, 2026-12-17).
// Renders nothing when nothing is asked. The answers go to the team with a fresh AI read, as on /documents.

const COPY = {
   en: {
      title: 'Your papers aren’t complete yet',
      sub: (day: string | null) =>
         day ? `About the paper you sent ${day}. Answer to finish.` : 'About the paper you sent. Answer to finish.',
      thanks: 'Got it, thank you!'
   },
   // FIL: native check
   fil: {
      title: 'Hindi pa kumpleto ang papers mo',
      sub: (day: string | null) =>
         day ? `Tungkol sa papel na sinend mo noong ${day}. Sagutin para matapos.` : 'Tungkol sa papel na sinend mo. Sagutin para matapos.',
      thanks: 'Nakuha na namin, salamat!'
   }
};
const dayOf = (iso: string): string | null => {
   const at = new Date(iso);
   return Number.isNaN(at.getTime()) ? null : at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
};

export default function PaperQuestionsCard({
   language = 'en',
   preview,
   className = 'mx-5',
   otherwise = null
}: {
   language?: 'en' | 'fil';
   preview?: PaperQuestions;
   className?: string;
   /** Shown when we looked and nothing is asked (any more). */
   otherwise?: ReactNode;
}) {
   const [looked, setLooked] = useState(false);
   const [ask, setAsk] = useState<PaperQuestions | null>(preview ?? null);
   const [thanks, setThanks] = useState(false);
   const turn = useRef(0);
   const seen = useRef('');
   const load = useCallback(async () => {
      if (preview) return;
      const mine = ++turn.current;
      const next = await fetchPaperQuestions();
      if (mine !== turn.current || next === undefined) return;
      setAsk(next);
      setLooked(true);
   }, [preview]);
   useEffect(() => {
      void load();
      const onShow = () => {
         if (document.visibilityState === 'visible') void load();
      };
      document.addEventListener('visibilitychange', onShow);
      return () => {
         turn.current++;
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [load]);
   useEffect(() => {
      if (!ask || preview || seen.current === ask.doc) return;
      seen.current = ask.doc;
      posthog.capture('paper_questions_shown', { open: ask.open.length, form: Boolean(ask.paper) });
   }, [ask, preview]);

   const copy = COPY[language] ?? COPY.en;
   if (!ask) {
      return thanks ? (
         <p
            className={`${className} rounded-[20px] bg-white px-4 py-4 text-[16px] font-semibold text-[#2f8a3c] dark:bg-dv2-card dark:text-[#8fd39b]`}
            role="status"
         >
            ✓ {copy.thanks}
         </p>
      ) : looked ? (
         otherwise
      ) : null;
   }
   // For a row of the loan form the files must count for that row: its own send link. Anything else: /documents.
   const addFiles = async () => {
      if (preview) return;
      const link = ask.link ? `/proof/${ask.link}` : ask.paper ? await fetchMySendLink(ask.paper) : null;
      window.location.assign(link ?? '/documents?again=1');
   };
   const onAnswer = async (questionId: string, answer: string | File) => {
      const ok = preview ? true : await answerQuestion(ask, questionId, answer);
      posthog.capture('paper_questions_answer', { photo: typeof answer !== 'string', ok });
      if (!ok) return false;
      turn.current++;
      const open = ask.open.filter((q) => q.id !== questionId);
      setAsk(open.length ? { ...ask, open } : null);
      setThanks(!open.length);
      if (!open.length) void load();
      return true;
   };
   return (
      <section
         aria-label={copy.title}
         className={`${className} flex flex-col gap-3 rounded-[20px] bg-white px-4 py-4 shadow-[var(--dv2-shadow)] dark:bg-dv2-card`}
         data-testid="paper-questions-card"
      >
         <div>
            <p className="text-[19px] font-semibold leading-[24px] text-[#040033] dark:text-[#F0EAFF]">{copy.title}</p>
            <p className="mt-0.5 text-[14px] leading-[19px] text-[#70617F] dark:text-[#A89BB8]">{copy.sub(dayOf(ask.sentAt))}</p>
         </div>
         <PaperQuestionBox
            addFiles={{ onClick: () => void addFiles(), label: (PAPERS_COPY[language] ?? PAPERS_COPY.en).addFiles }}
            ask={ask}
            copy={PAPERS_COPY[language] ?? PAPERS_COPY.en}
            onAnswer={onAnswer}
            place="home_paper_question"
         />
      </section>
   );
}
