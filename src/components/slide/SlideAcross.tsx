import { type ReactNode, useRef } from 'react';

import { ChevronRight, Loader2, SendHorizontal } from 'lucide-react';

import '@/components/slide/slide.css';
import { SLIDE, type SlideEnd, slideOffset, willDrop } from '@/components/slide/slideMath';
import { useSlideGo } from '@/components/slide/useSlideGo';
import { useSlides } from '@/components/slide/useSlides';

import { PrimaryButton } from '@/views/dashboard/components/connectKit';

/** The key you push, and the room around it inside the track. Pixels. */
const KEY = 54;
const ROOM = 4;

/**
 * A send that must happen once (George, 2026-12-30: people tap a send button again and again while we work): push the key
 * from left to right. In the same moment the track closes and says what we are doing, and nothing on it can be tapped.
 * A tap makes the key show the way. A computer, a phone with motion off, a keyboard and a screen reader get the plain
 * button, and so does everyone after 3 tries that did not send. Purple: money keeps its gold slide (SlideToSend).
 */
export default function SlideAcross({
   busy = false,
   disabled = false,
   button,
   doing,
   label,
   onGo,
   onTry,
   testId
}: {
   /** The work is running: closed, with `doing` on it. */
   busy?: boolean;
   disabled?: boolean;
   /** The words of the plain button: "Send request". */
   button: ReactNode;
   /** What we are doing now: "Sending your request…". */
   doing: ReactNode;
   /** What sliding does: "Slide to send your request". */
   label: ReactNode;
   /** Sends. The lock opens again when this is over and the screen is still here. */
   onGo: () => unknown;
   /** For counting: did they push it over, tap it, or let go early. */
   onTry?: (end: SlideEnd) => void;
   testId?: string;
}) {
   const slides = useSlides();
   const track = useRef<HTMLDivElement>(null);
   const fill = useRef<HTMLSpanElement>(null);
   const travel = () => Math.max(1, (track.current?.clientWidth ?? 0) - KEY - 2 * ROOM);
   const { go, hold, inside, near, off, phase, showButton, tapBeside, thing } = useSlideGo({
      busy,
      disabled,
      // Only to the right. Far above or below the track is no longer this slide.
      follow: (dx, dy) => {
         const x = slideOffset(0, dx, travel());
         if (fill.current) fill.current.style.width = `${x + KEY + 2 * ROOM}px`;
         return { x, y: 0, near: willDrop(x, travel()), lost: Math.abs(dy) > SLIDE.sideways };
      },
      onGo,
      onTry
   });

   const plain = (
      <PrimaryButton aria-busy={inside} busy={inside} data-testid={testId} disabled={off} onClick={() => go()}>
         {inside ? doing : button}
      </PrimaryButton>
   );
   if (!slides) return plain;

   return (
      <div className="relative flex w-full flex-col gap-3" data-testid="slide-across">
         <div
            aria-hidden="true"
            className={`relative z-20 flex min-h-[66px] w-full items-center overflow-hidden rounded-[20px] border-2 transition-colors duration-150 ${
               inside
                  ? 'border-[#6b55f7] bg-[#6b55f7]'
                  : near
                    ? 'border-[#6b55f7] bg-[#efebff] dark:bg-[#2a1f4d]'
                    : 'border-[#cfc6fb] bg-[#efebff] dark:border-[#4a3d80] dark:bg-[#231a3d]'
            } ${disabled && !busy ? 'opacity-50' : ''}`}
            data-near={near || undefined}
            onClick={(event) => {
               // The key counts its own taps.
               if (!thing.current?.contains(event.target as Node)) tapBeside();
            }}
            ref={track}
         >
            {inside ? (
               <span className="flex w-full items-center justify-center gap-2.5 px-4 text-[17px] font-bold leading-[21px] text-white">
                  <Loader2 className="size-5 shrink-0 animate-spin motion-reduce:animate-none" strokeWidth={2.6} />
                  <span>{doing}</span>
               </span>
            ) : (
               <>
                  {phase === 'drag' ? (
                     <span
                        className="absolute inset-y-0 left-0 rounded-[18px] bg-[#cdc3fd] dark:bg-[#4a3a96]"
                        ref={fill}
                        style={{ width: KEY + 2 * ROOM }}
                     />
                  ) : null}
                  <span className="relative flex flex-1 items-center justify-center gap-1.5 py-2 pl-[70px] pr-3 text-center text-[17px] font-bold leading-[21px] text-[#3c2a9e] dark:text-[#d6ccff]">
                     <span>{label}</span>
                     {off ? null : (
                        <span className="flex shrink-0 -space-x-[9px]">
                           {[0, 1, 2].map((n) => (
                              <ChevronRight className="money-slide-hint size-[18px]" key={n} strokeWidth={3.2} />
                           ))}
                        </span>
                     )}
                  </span>
                  <div
                     className="money-slide-coin slide-across-key absolute left-[4px] top-1/2 -mt-[27px] grid size-[54px] place-items-center rounded-[16px] bg-[#6b55f7] text-white shadow-[inset_0_-4px_0_#4a35c9]"
                     data-phase={phase}
                     data-testid="slide-across-key"
                     {...hold}
                     ref={thing}
                  >
                     <SendHorizontal className="pointer-events-none size-6" strokeWidth={2.4} />
                  </div>
               </>
            )}
         </div>
         <span aria-live="polite" className="sr-only">
            {inside ? doing : null}
         </span>
         {showButton && !inside ? plain : <span className="sr-only focus-within:not-sr-only focus-within:w-full">{plain}</span>}
      </div>
   );
}
