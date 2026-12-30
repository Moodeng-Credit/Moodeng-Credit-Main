import { type ReactNode, useRef } from 'react';

import { ChevronRight } from 'lucide-react';

import '@/components/slide/slide.css';
import type { SlideEnd } from '@/components/slide/slideMath';
import { usePushUp } from '@/components/slide/usePushUp';
import { useSlideGo } from '@/components/slide/useSlideGo';
import { useSlides } from '@/components/slide/useSlides';

import { PrimaryButton } from '@/views/dashboard/components/connectKit';

const PAPER = { left: 22, width: 60 } as const;
const FOLDER = { right: 18, width: 92 } as const;
/** How far the paper may stray up or down while it is dragged. */
const STRAY = 46;
/** This close to the middle of the folder, letting go drops it in. */
const CATCH = 52;

/**
 * Sending papers (George, 2026-12-30): drag the paper into the folder and let go. It goes in, the folder closes on it, and
 * the words say what we are doing; nothing here can be sent a second time. The same rules as the slides (SlideAcross): a
 * tap shows the way, and the plain button is there on a computer, with motion off, for keyboards and screen readers, and
 * for everyone after 3 tries that did not send.
 */
export default function DropToSend({
   busy = false,
   button,
   count = 1,
   doing,
   label,
   onGo,
   onTry
}: {
   busy?: boolean;
   /** The words of the plain button: "Send 2 photos". */
   button: ReactNode;
   /** How many files go: up to three sheets are drawn. */
   count?: number;
   /** What we are doing now: "Sending your papers…". */
   doing: ReactNode;
   /** "Drag your papers into the folder". */
   label: ReactNode;
   onGo: () => unknown;
   onTry?: (end: SlideEnd) => void;
}) {
   const slides = useSlides();
   const frame = useRef<HTMLDivElement>(null);
   const box = useRef<HTMLDivElement>(null);
   /** From the paper's place to the middle of the folder. */
   const way = () => Math.max(1, (box.current?.clientWidth ?? 0) - FOLDER.right - FOLDER.width / 2 - (PAPER.left + PAPER.width / 2));
   const { dragging, go, hold, inside, near, off, phase, showButton, tapBeside, thing } = useSlideGo({
      busy,
      follow: (dx, dy) => {
         const x = Math.min(way() + 16, Math.max(-12, dx));
         return { x, y: Math.min(STRAY, Math.max(-STRAY, dy)), near: Math.abs(way() - x) < CATCH && Math.abs(dy) < STRAY * 1.6 };
      },
      onGo,
      onTry
   });

   usePushUp(frame, dragging, showButton);

   const plain = (
      <PrimaryButton aria-busy={inside} busy={inside} disabled={off} onClick={() => go()}>
         {inside ? doing : button}
      </PrimaryButton>
   );
   if (!slides) return plain;

   const open = near || inside;
   return (
      <div className="relative flex w-full flex-col gap-3" data-testid="drop-to-send" ref={frame}>
         <div
            aria-hidden="true"
            className={`relative h-[132px] w-full select-none rounded-[20px] border-2 transition-colors duration-150 ${
               open
                  ? 'border-[#6b55f7] bg-[#efebff] dark:bg-[#2a1f4d]'
                  : 'border-[#cfc6fb] bg-[#f6f3ff] dark:border-[#4a3d80] dark:bg-[#231a3d]'
            }`}
            data-near={near || undefined}
            onClick={(event) => {
               // The paper counts its own taps.
               if (!thing.current?.contains(event.target as Node)) tapBeside();
            }}
            ref={box}
         >
            {inside ? null : (
               <span className="absolute left-[92px] right-[120px] top-[42px] flex justify-center -space-x-[8px]">
                  {[0, 1, 2].map((n) => (
                     <ChevronRight className="money-slide-hint size-[22px] text-[#6b55f7]" key={n} strokeWidth={3} />
                  ))}
               </span>
            )}
            <Folder open={open} part="back" />
            {inside ? (
               <span className="drop-paper-in absolute top-[14px]" style={{ right: FOLDER.right + (FOLDER.width - PAPER.width) / 2 }}>
                  <Sheets count={count} />
               </span>
            ) : (
               <div
                  className="money-slide-coin drop-paper absolute top-[12px] z-10"
                  data-phase={phase}
                  data-testid="drop-paper"
                  {...hold}
                  ref={thing}
                  style={{ left: PAPER.left }}
               >
                  <span className={`block transition-transform duration-150 ${phase === 'drag' ? '-rotate-3 scale-[1.06]' : ''}`}>
                     <Sheets count={count} />
                  </span>
               </div>
            )}
            <Folder open={open} part="front" />
            <p className="absolute inset-x-3 bottom-[9px] text-center text-[16px] font-bold leading-[20px] text-[#3c2a9e] dark:text-[#d6ccff]">
               {inside ? doing : label}
            </p>
         </div>
         <span aria-live="polite" className="sr-only">
            {inside ? doing : null}
         </span>
         {showButton && !inside ? plain : <span className="sr-only focus-within:not-sr-only focus-within:w-full">{plain}</span>}
      </div>
   );
}

/** Plain sheets with lines on them: never their own picture (screens can be recorded). */
function Sheets({ count }: { count: number }) {
   const more = Math.min(3, Math.max(1, count)) - 1;
   return (
      <svg className="pointer-events-none block" fill="none" height="78" strokeLinejoin="round" viewBox="0 0 60 78" width={PAPER.width}>
         {more > 1 ? (
            <rect fill="#e4dcfb" height="62" rx="5" stroke="#9b83bd" strokeWidth="2" transform="rotate(7 32 40)" width="46" x="10" y="8" />
         ) : null}
         {more > 0 ? (
            <rect fill="#efe9fe" height="62" rx="5" stroke="#9b83bd" strokeWidth="2" transform="rotate(-5 28 40)" width="46" x="6" y="8" />
         ) : null}
         <path d="M12 7h27l12 12v46a5 5 0 0 1-5 5H12a5 5 0 0 1-5-5V12a5 5 0 0 1 5-5Z" fill="#fff" stroke="#7a63b0" strokeWidth="2" />
         <path d="M39 7v8a4 4 0 0 0 4 4h8" fill="#e4dcfb" stroke="#7a63b0" strokeWidth="2" />
         <path d="M15 30h27M15 39h27M15 48h18" stroke="#b9a9e0" strokeLinecap="round" strokeWidth="3" />
         <path d="M15 59h11" stroke="#6b55f7" strokeLinecap="round" strokeWidth="4" />
      </svg>
   );
}

/** Drawn in two halves with the paper between them, so it really goes in. The front leans open when the paper is near. */
function Folder({ open, part }: { open: boolean; part: 'back' | 'front' }) {
   return (
      <svg
         className={`pointer-events-none absolute top-[14px] ${part === 'front' ? 'z-20' : ''}`}
         fill="none"
         height="78"
         strokeLinejoin="round"
         strokeWidth="2"
         style={{ right: FOLDER.right }}
         viewBox="0 0 92 78"
         width={FOLDER.width}
      >
         {part === 'back' ? (
            <path d="M6 14a5 5 0 0 1 5-5h22l8 8h40a5 5 0 0 1 5 5v47a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5Z" fill="#8f7bd8" stroke="#5b45b8" />
         ) : (
            <path
               className="drop-folder-front"
               d="M6 32h80v37a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5Z"
               fill="#b7a5f3"
               stroke="#5b45b8"
               style={{ transform: open ? 'skewX(-9deg) scaleY(0.9)' : undefined }}
            />
         )}
      </svg>
   );
}
