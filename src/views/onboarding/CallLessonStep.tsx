import { useEffect, useRef } from 'react';

import posthog from 'posthog-js';

import { useLessonEvents } from '@/hooks/useLessonEvents';
import { useLocalization } from '@/i18n';
import { callLessonLang, callLessonSrc, markCallLesson } from '@/lib/callLesson';

// "3 things to know before your call" (switch call_lesson, src/lib/callLesson.ts), full screen: the static lesson
// page in an iframe under one quiet bar with "Skip for now". The lesson's own finish (its 'lessons_done' event)
// saves it as done and hands back to the flow; Skip saves a skip. Every lesson event goes on to PostHog with
// `where`, so registration, the call-message link and the hub can be told apart.

export type CallLessonWhere = 'registration' | 'page' | 'hub';

type Props = {
   userId: string | null | undefined;
   where: CallLessonWhere;
   /** false = their limit does not grow (call_lesson_context): no growth zones in "When to pay". */
   grows?: boolean;
   onDone: () => void;
   onSkip: () => void;
   /** The quiet link's words: "Skip for now" before the booking, "Close" elsewhere. */
   skipLabel?: string;
};

export default function CallLessonStep({ userId, where, grows = true, onDone, onSkip, skipLabel = 'Skip for now' }: Props) {
   const iframeRef = useRef<HTMLIFrameElement>(null);
   const { locale } = useLocalization();
   const finished = useRef(false);

   useEffect(() => {
      if (where === 'registration') void markCallLesson(userId, 'shown');
      try {
         posthog.capture('call_lesson_opened', { where });
      } catch {
         // analytics must never block the flow
      }
   }, [userId, where]);

   useLessonEvents(iframeRef, (event, props) => {
      try {
         posthog.capture(event, { ...props, where });
      } catch {
         // analytics must never block the flow
      }
      if (event === 'lessons_done' && !finished.current) {
         finished.current = true;
         void markCallLesson(userId, 'done');
         onDone();
      }
   });

   const skip = () => {
      // After the lesson's own finish, the link only closes (nothing more is saved).
      if (!finished.current) {
         finished.current = true;
         try {
            posthog.capture('call_lesson_skipped', { where });
         } catch {
            // analytics must never block the flow
         }
         if (where === 'registration') void markCallLesson(userId, 'skipped');
      }
      onSkip();
   };

   return (
      <div className="flex h-[100dvh] w-full flex-col bg-[#ece8f3]" data-testid="call-lesson">
         <div className="flex min-h-[44px] shrink-0 items-center justify-between gap-3 border-b border-[#e5ddf0] bg-white px-4">
            <p className="truncate text-[13px] font-bold text-[#7b6b8c]">Before your call</p>
            <button
               className="min-h-[40px] shrink-0 px-1 text-[14px] font-bold text-[#594d65] underline underline-offset-[3px]"
               data-testid="call-lesson-skip"
               onClick={skip}
               type="button"
            >
               {skipLabel}
            </button>
         </div>
         <iframe
            ref={iframeRef}
            className="block min-h-0 w-full flex-1 border-0"
            src={callLessonSrc({ lang: callLessonLang(locale), grows })}
            title="3 things to know before your call"
         />
      </div>
   );
}
