import { type ReactNode, useEffect, useRef } from 'react';

import '@/components/slide/slide.css';
import { SLIDE, type SlideEnd, slideOffset, willDrop } from '@/components/slide/slideMath';
import { useSlideGo } from '@/components/slide/useSlideGo';

import { GOLD_GRADIENT } from '@/views/indonesia/idFlow';
import { SoftButton } from '@/views/indonesia/ui';

/** Only down, and only while the thumb stays near the track. */
const down = (dx: number, dy: number) => {
   const y = slideOffset(0, dy);
   return { x: 0, y, near: willDrop(y), lost: Math.abs(dx) > SLIDE.sideways };
};

/**
 * The two moments that send real money (cash out, paying back): drag the gold coin down into the envelope or the money box
 * and let go (George, 2026-12-29: "u drag it down and drop", like Thai bank apps). Let go early = the coin goes back and
 * nothing happens. Dropped = locked in the same moment, one send only, however often they tap.
 * Never a dead end: a real button with the same words is there for keyboards and screen readers, and it shows up for
 * everyone after a few tries that did not send. Computers keep the plain button (useMoneySlide.ts).
 */
export default function SlideToSend({
   busy = false,
   disabled = false,
   into,
   label,
   onGo,
   onTry
}: {
   /** The send is running: the coin stays in. */
   busy?: boolean;
   disabled?: boolean;
   /** What the coin goes into: the envelope (cash out) or the money box (paying back). */
   into: 'envelope' | 'box';
   /** The words of the button: who gets how much. */
   label: ReactNode;
   /** Sends. The lock opens again when this is over and the screen is still here (it failed, or they said no). */
   onGo: () => unknown;
   /** For counting: did they drop it, tap it, or let go early. */
   onTry?: (end: SlideEnd) => void;
}) {
   const frame = useRef<HTMLDivElement>(null);
   const {
      dragging,
      go,
      hold,
      inside,
      near,
      off,
      phase,
      showButton,
      thing: coin
   } = useSlideGo({ busy, disabled, follow: down, onGo, onTry });
   const isDragging = useRef(dragging);
   isDragging.current = dragging;

   // Someone who comes to it with half of it under the edge of the screen can't see where the coin goes: a small push up,
   // once the page has settled, and again when the button joins it. Far below (they still choose the amount), or already
   // dragging: nothing moves.
   useEffect(() => {
      const timer = window.setTimeout(() => {
         const el = frame.current;
         if (!el || isDragging.current()) return;
         // Repay has the floating bar at the bottom: clear of that one too.
         const bar = document.querySelector('.bottom-nav-shell')?.getBoundingClientRect();
         const covered = (bar?.height ? window.innerHeight - bar.top : 0) + SLIDE.clearBottom;
         const hidden = el.getBoundingClientRect().bottom + covered - window.innerHeight;
         if (hidden <= 0 || hidden > SLIDE.pushAtMost) return;
         el.style.scrollMarginBottom = `${covered}px`;
         const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
         el.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'end' });
      }, 350);
      return () => window.clearTimeout(timer);
   }, [showButton]);

   const button = (
      <SoftButton aria-busy={busy} disabled={off} onClick={go}>
         {label}
      </SoftButton>
   );

   return (
      <div className="relative flex w-full flex-col gap-3" data-testid="money-slide" ref={frame}>
         {/* The gold of the old button, so it is still "the" button: the words left, the track right. */}
         <div
            aria-hidden="true"
            className={`flex w-full items-center gap-3 rounded-[24px] py-[8px] pl-5 pr-[8px] shadow-[0_4px_0_#d99a00,0_10px_22px_rgba(255,190,26,0.35)] ${
               disabled && !busy ? 'opacity-50' : ''
            }`}
            style={{ backgroundImage: GOLD_GRADIENT, color: '#4a2a00' }}
         >
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
               <p className="text-[20px] font-extrabold leading-[25px] tracking-[-0.01em]">{label}</p>
               {off || inside ? null : (
                  <p className="text-[15px] font-bold leading-[19px] text-[#7a5200]">
                     {into === 'envelope' ? 'Slide down to send' : 'Slide down to pay'}
                  </p>
               )}
            </div>
            <div
               className={`relative h-[154px] w-[76px] shrink-0 rounded-[38px] border-2 bg-[#fffaf0] shadow-[inset_0_2px_6px_rgba(122,82,0,0.18)] transition-colors ${
                  near && !inside ? 'border-[#c98a00]' : 'border-[#f0d58a]'
               }`}
               data-near={near || undefined}
            >
               {inside || off ? null : (
                  <span className="absolute inset-x-0 top-[62px] flex flex-col items-center gap-[1px]">
                     {[0, 1, 2].map((n) => (
                        <svg className="money-slide-hint" height="8" key={n} viewBox="0 0 18 9" width="16">
                           <path
                              d="M2 2l7 5 7-5"
                              fill="none"
                              stroke="#c98a00"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="3"
                           />
                        </svg>
                     ))}
                  </span>
               )}
               <Target into={into} near={near || inside} part="back" />
               <div
                  className="money-slide-coin absolute left-[8px] top-[5px] size-[56px]"
                  data-phase={phase}
                  data-testid="money-slide-coin"
                  {...hold}
                  ref={coin}
                  style={inside ? { opacity: 0, transform: `translateY(${SLIDE.travel + 18}px)` } : undefined}
               >
                  <img
                     alt=""
                     className={`pointer-events-none size-full transition-transform ${phase === 'drag' ? 'scale-[1.06]' : ''}`}
                     draggable={false}
                     src="/hippos/film/coin-first.webp"
                  />
               </div>
               <Target into={into} near={near || inside} part="front" />
            </div>
         </div>
         {showButton ? button : <span className="sr-only focus-within:not-sr-only focus-within:w-full">{button}</span>}
      </div>
   );
}

/** Drawn in two halves with the coin between them, so it really goes in. */
function Target({ into, near, part }: { into: 'envelope' | 'box'; near: boolean; part: 'back' | 'front' }) {
   const edge = near ? '#e0a92a' : '#9b83bd';
   return (
      <svg
         className="pointer-events-none absolute bottom-[7px] left-[7px]"
         fill="none"
         height="58"
         stroke={edge}
         strokeLinejoin="round"
         strokeWidth="2"
         viewBox="0 0 62 62"
         width="58"
      >
         {into === 'envelope' ? (
            part === 'back' ? (
               <path d="M4 24 31 4l27 20v32a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z" fill="#a78fca" />
            ) : (
               <>
                  <path d="M4 25v31a4 4 0 0 0 4 4h46a4 4 0 0 0 4-4V25L31 45Z" fill="#c9b6e4" />
                  <path d="M6 58.500 25 41M56 58.500 37 41" strokeLinecap="round" />
               </>
            )
         ) : part === 'back' ? (
            <path d="M10 20h42a6 6 0 0 1 6 6v6H4v-6a6 6 0 0 1 6-6Z" fill="#8d74b3" />
         ) : (
            <>
               <path d="M4 29h54v24a7 7 0 0 1-7 7H11a7 7 0 0 1-7-7Z" fill="#c9b6e4" />
               <path d="M31 51c-6-4-9-7-9-10a4.500 4.500 0 0 1 9-1 4.500 4.500 0 0 1 9 1c0 3-3 6-9 10Z" fill="#f2c94c" stroke="none" />
            </>
         )}
      </svg>
   );
}
