// The standard AI-question card: a dialogue box with Moodeng's name tag and the line typed letter by letter
// (designer handoff). The whole line is laid out first, invisible, and revealed, so words never jump rows;
// aria-label carries the full sentence from the first frame; a tap finishes the line; reduced motion shows
// it at once.
import { useEffect, useMemo, useRef, useState } from 'react';

import { typedCount, typeSchedule } from '@/lib/intake/typewriter';

const reducedMotion = () =>
   typeof window !== 'undefined' &&
   typeof window.matchMedia === 'function' &&
   window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function DialogueBox({
   name,
   line,
   sub,
   onTyped
}: {
   name: string;
   line: string;
   sub?: string | null;
   onTyped?: () => void;
}) {
   const chars = useMemo(() => Array.from(line), [line]);
   const schedule = useMemo(() => typeSchedule(line), [line]);
   const [shown, setShown] = useState(() => (reducedMotion() ? chars.length : 0));
   const done = shown >= chars.length;
   const told = useRef(false);

   useEffect(() => {
      told.current = false;
      if (reducedMotion()) return setShown(chars.length);
      setShown(0);
      const start = performance.now();
      let frame = 0;
      const tick = () => {
         const n = typedCount(schedule, performance.now() - start);
         setShown((was) => Math.max(was, n));
         if (n < chars.length) frame = window.requestAnimationFrame(tick);
      };
      frame = window.requestAnimationFrame(tick);
      return () => window.cancelAnimationFrame(frame);
   }, [chars.length, schedule]);
   useEffect(() => {
      if (done && !told.current) {
         told.current = true;
         onTyped?.();
      }
   }, [done, onTyped]);

   return (
      <div
         className="rounded-[16px] border-2 border-[#e2dcee] bg-[#faf8fe] px-4 py-3 dark:border-[#3a2d4f] dark:bg-[#1b1526]"
         onClick={() => setShown(chars.length)}
         role="presentation"
      >
         <span className="mb-1 inline-block rounded-full bg-[#6b55f7] px-2.5 py-0.5 text-[12px] font-bold text-white">{name}</span>
         <p aria-label={line} className="text-[17px] font-semibold leading-snug text-[#3b2f4a] dark:text-[#f5f0ff]">
            {/* The letters never reorder: position is their identity. */}
            {chars.map((ch, i) => (
               // eslint-disable-next-line react/no-array-index-key
               <span aria-hidden="true" key={i} style={{ visibility: i < shown ? 'visible' : 'hidden' }}>
                  {ch}
               </span>
            ))}
            <span aria-hidden="true" className={`ml-1 text-[#8a7f99] ${done ? 'motion-safe:animate-pulse' : 'opacity-40'}`}>
               ▸
            </span>
         </p>
         {sub && done ? <p className="mt-1 text-[14px] text-[#594d65] dark:text-[#d9cfe8]">{sub}</p> : null}
      </div>
   );
}
