import { type MouseEvent, type ReactNode, useRef, useState } from 'react';

import { Lock } from 'lucide-react';

/** Room kept above and below the answer, and about how tall it is. Pixels. */
const EDGE = 8;
const TALL = 132;

/** Where the answer goes: under the thumb, but always whole and always on the part of the form they can see. */
export const lockedTapTop = (tapY: number, seenTop: number, seenBottom: number): number =>
   Math.round(Math.max(seenTop + EDGE, Math.min(tapY - 36, seenBottom - TALL - EDGE)));

/**
 * The lid on a form that is still locked (setting up is not finished). A tap on it used to scroll up to a card and light
 * its edge for a second: people tapped on, up to 5 times in 5 seconds. Now the answer is where the thumb is: why nothing
 * opens, and the button to the step that opens it. It stays until they go. A second tap moves it there and shakes it.
 */
export default function LockedFormTap({ children, onTap, why }: { children: ReactNode; onTap?: () => void; why: ReactNode }) {
   const lid = useRef<HTMLButtonElement>(null);
   const [at, setAt] = useState<{ n: number; top: number } | null>(null);

   const answer = (event: MouseEvent<HTMLButtonElement>) => {
      const box = lid.current?.getBoundingClientRect();
      if (!box) return;
      const seen = lid.current?.closest('form')?.getBoundingClientRect() ?? box;
      const seenTop = Math.max(0, seen.top - box.top);
      const seenBottom = Math.min(box.height, seen.bottom - box.top);
      // From a keyboard there is no point: the top of what they see.
      const y = event.detail === 0 ? seenTop : event.clientY - box.top;
      setAt((had) => ({ n: (had?.n ?? 0) + 1, top: lockedTapTop(y, seenTop, seenBottom) }));
      onTap?.();
   };

   return (
      <>
         <button
            aria-label="Finish setting up first to request a loan"
            className="absolute inset-0 z-10 cursor-not-allowed rounded-md-lg"
            onClick={answer}
            ref={lid}
            type="button"
         />
         <div aria-live="polite">
            {at ? (
               <div
                  className="absolute inset-x-2 z-20 flex flex-col gap-md-2 rounded-md-lg border border-[#f0c98a] bg-[#fff6d0] px-md-3 py-md-2 shadow-[0_8px_20px_rgba(74,42,0,0.16)]"
                  data-testid="locked-form-answer"
                  // A quick second tap lands on the answer itself: it answers too. The button inside is left alone.
                  onClick={(event) => {
                     if (!(event.target as Element).closest('button')) setAt((had) => had && { ...had, n: had.n + 1 });
                  }}
                  style={{ top: at.top }}
               >
                  <div className={`flex items-start gap-2 text-[15px] font-semibold leading-[20px] text-[#7a3a0c] ${at.n > 1 ? 'blocked-tap-shake' : ''}`} key={at.n}>
                     <Lock aria-hidden="true" className="mt-[1px] size-[18px] shrink-0" strokeWidth={2.2} />
                     <span>{why}</span>
                  </div>
                  {children}
               </div>
            ) : null}
         </div>
      </>
   );
}
