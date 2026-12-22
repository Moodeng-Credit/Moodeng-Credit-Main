import { useEffect, useState } from 'react';

import clsx from 'clsx';

import LimitDial from '@/components/limitDial/LimitDial';
import { dialUsd, growFrame } from '@/components/limitDial/limitDialMath';

/**
 * The small dial of a win (the claim card, a won spin). Before: the full line and the limit they have. Once `play` turns
 * on, one frame loop moves the line, its end dot and the number together: back to where the old limit sits, then forward
 * to the end, which is the limit they just got. `still` (reduced motion, or a win already seen) shows the end at once.
 */
export default function GrowingLimitDial({
   label,
   doneLabel,
   current,
   from,
   to,
   play,
   still = false,
   lightPaper = false
}: {
   /** "Your limit". */
   label: string;
   /** "Your limit: $20", read out once it has stopped. */
   doneLabel: (amount: string) => string;
   /** The limit they have before the win; null = not known, the line shows without a number. */
   current: number | null;
   /** The limit before this win, as the server's answer gives it; null = no movement. */
   from: number | null;
   /** The limit after it; null while nothing is won yet. Never pass it before the tap. */
   to: number | null;
   play: boolean;
   still?: boolean;
   /** The card behind it stays light in dark mode. */
   lightPaper?: boolean;
}) {
   const moves = to !== null && from !== null && !still;
   const [frame, setFrame] = useState<ReturnType<typeof growFrame> | null>(null);
   useEffect(() => {
      if (!play || !moves) return;
      let id = 0;
      let startedAt: number | null = null;
      const tick = (now: number) => {
         startedAt ??= now;
         const next = growFrame(now - startedAt, from, to);
         setFrame(next);
         if (!next.done) id = window.requestAnimationFrame(tick);
      };
      id = window.requestAnimationFrame(tick);
      return () => window.cancelAnimationFrame(id);
   }, [play, moves, from, to]);

   const done = to !== null && (!moves || Boolean(frame?.done));
   const amount = to === null ? current : done ? to : (frame?.amount ?? from);
   return (
      <div aria-hidden={to !== null && !done ? true : undefined} className="flex w-full justify-center" data-testid="growing-dial">
         <LimitDial
            size="small"
            tone="claim"
            lightPaper={lightPaper}
            fraction={done || !frame ? 1 : frame.fraction}
            pulse={moves && done}
            label={amount !== null && (to === null || done) ? doneLabel(dialUsd(amount)) : undefined}
         >
            <span
               className={clsx('text-[13px] font-bold leading-[18px] text-[#5c5670]', !lightPaper && 'dark:text-[#a99cb8]')}
               aria-hidden="true"
            >
               {label}
            </span>
            {amount !== null ? (
               <span
                  className="text-[32px] font-black leading-9 tracking-[-0.04em] tabular-nums"
                  aria-hidden="true"
                  data-testid="growing-dial-number"
               >
                  {dialUsd(amount)}
               </span>
            ) : null}
         </LimitDial>
      </div>
   );
}
