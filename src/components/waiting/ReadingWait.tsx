import { useEffect, useRef, useState } from 'react';

import { Gamepad2, Loader2 } from 'lucide-react';

import { CLOCK_MAX_MS, clockOf, sendingOf, STILL_AFTER_MS, WAIT_COPY, type WaitLang } from '@/lib/waiting/copy';
import { openWaitGame, startWait } from '@/lib/waiting/waitGame';

/** What a card's upload knows about its wait: files that arrived (while sending) and when it began. */
export type WaitInfo = { progress?: { done: number; total: number } | null; since?: number };

/**
 * The wait while papers are sent and read, the same on every upload screen: what is happening now, a clock that counts
 * up (how long it has been, never a made-up percentage), "no need to send again", and a game to play meanwhile.
 * The screen that shows it holds the send button off; this only tells them. `waitEnded(true)` when the read is good.
 */
export default function ReadingWait({
   lang,
   stage = 'reading',
   progress = null,
   since,
   video = false,
   note,
   game = true,
   light = false
}: {
   lang: WaitLang;
   stage?: 'sending' | 'reading';
   /** Files that arrived of the files picked, only while they are being sent. */
   progress?: { done: number; total: number } | null;
   /** When this wait began (a reload keeps counting); without it, from now. */
   since?: number | null;
   video?: boolean;
   /** Its own sentence where the wait is another length ("A few minutes…"). */
   note?: string;
   game?: boolean;
   /** On a screen that stays light in dark mode too (the interview and statement cards). */
   light?: boolean;
}) {
   const mounted = useRef(Date.now()).current;
   const [now, setNow] = useState(mounted);
   useEffect(() => {
      const timer = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(timer);
   }, []);
   useEffect(() => startWait(), []);
   const passed = now - Math.min(since ?? mounted, now);

   const title =
      stage === 'sending'
         ? progress && progress.total > 1 && progress.done < progress.total
            ? sendingOf(progress.done, progress.total, lang)
            : WAIT_COPY[video ? 'sendingVideo' : 'sending'][lang]
         : video
           ? WAIT_COPY.readingVideo[lang]
           : WAIT_COPY[passed >= STILL_AFTER_MS ? 'still' : 'reading'][lang];

   return (
      <div
         className={`flex w-full flex-col gap-3 rounded-[16px] bg-[#f4f1fb] px-4 py-4 text-[#594d65] ${
            light ? '' : 'dark:bg-[#221a31] dark:text-[#d9cfe8]'
         }`}
         data-testid="reading-wait"
      >
         <div className="flex items-center gap-2.5">
            <Loader2 aria-hidden="true" className="size-5 shrink-0 animate-spin text-[#7661f9] motion-reduce:animate-none" />
            <span aria-live="polite" className="min-w-0 flex-1 text-left text-[16px] font-bold leading-[21px]" role="status">
               {title}
            </span>
            {/* Not read out: a screen reader would say every second. */}
            {passed < CLOCK_MAX_MS ? (
               <span
                  aria-hidden="true"
                  className="shrink-0 text-[14px] font-semibold tabular-nums"
                  data-i18n-skip
                  data-testid="wait-clock"
               >
                  {clockOf(passed)}
               </span>
            ) : null}
         </div>
         <p className="m-0 text-left text-[14px] font-medium leading-[19px]">
            {note ? (
               <span>{note}</span>
            ) : (
               <>
                  <span>{WAIT_COPY.long[lang]}</span> <span>{WAIT_COPY.again[lang]}</span>
               </>
            )}
         </p>
         <p className="m-0 text-left text-[14px] font-medium leading-[19px]" data-testid="wait-ai">
            {WAIT_COPY.ai[lang]}
         </p>
         {game ? (
            <button
               className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border-2 border-[#7661f9] bg-white px-4 text-[16px] font-bold text-[#6b55f7] ${
                  light ? '' : 'dark:bg-transparent dark:text-[#c4b8ff]'
               }`}
               onClick={() => openWaitGame(lang)}
               type="button"
            >
               <Gamepad2 aria-hidden="true" className="size-5" />
               <span>{WAIT_COPY.play[lang]}</span>
            </button>
         ) : null}
      </div>
   );
}
