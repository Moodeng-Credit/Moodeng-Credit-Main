import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';

import Cards2Localized from '@/components/cards2/Cards2Localized';
import { useCardsV2Enabled } from '@/components/cards2/flag';
import WhichLoanCardV2 from '@/components/cards2/WhichLoanCardV2';
import type { WhichLoanChoice, WhichLoanOptionView, WhichLoanView } from '@/lib/whichLoan';

// "Which loan do you want?" (spec 6b; design cards3 E1–E3). Two options; each is chosen by sliding its
// handle to the end, or (for anyone who can't drag: keyboard, switch access, a shaky thumb) by pressing the
// handle twice: the first press arms it ("Tap again to choose"), the second chooses. Only the first
// option's handle is purple; the second is grey. No other button on the card. Words: src/lib/whichLoan.ts.

const KNOB = 40;
const PAD = 4;
/** How far along the track a drag must end to count as chosen. */
const DONE_AT = 0.85;

function SlideToChoose({
   option,
   armed,
   done,
   onArm,
   onChoose,
   labels
}: {
   option: WhichLoanOptionView;
   armed: boolean;
   done: boolean;
   onArm: () => void;
   onChoose: () => void;
   labels: Pick<WhichLoanView, 'slide' | 'tapAgain' | 'chosen'>;
}) {
   const trackRef = useRef<HTMLDivElement | null>(null);
   const drag = useRef<{ id: number; startX: number; moved: boolean } | null>(null);
   const suppressClick = useRef(false);
   const [x, setX] = useState(0);
   const [animate, setAnimate] = useState(true);

   const max = () => Math.max(1, (trackRef.current?.clientWidth ?? 0) - KNOB - PAD * 2);

   useEffect(() => {
      if (done) {
         setAnimate(true);
         setX(max());
      } else if (!drag.current) {
         setAnimate(true);
         setX(0);
      }
   }, [done, armed]);

   const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (done || drag.current || (event.pointerType === 'mouse' && event.button !== 0)) return;
      event.stopPropagation();
      drag.current = { id: event.pointerId, startX: event.clientX - x, moved: false };
      setAnimate(false);
      event.currentTarget.setPointerCapture(event.pointerId);
   };
   const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (!d || d.id !== event.pointerId) return;
      event.stopPropagation();
      const next = Math.min(Math.max(event.clientX - d.startX, 0), max());
      if (Math.abs(next) > 4) d.moved = true;
      setX(next);
   };
   const onPointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (!d || d.id !== event.pointerId) return;
      event.stopPropagation();
      drag.current = null;
      setAnimate(true);
      try {
         event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
         // Already released.
      }
      if (d.moved) {
         suppressClick.current = true;
         if (x >= max() * DONE_AT) onChoose();
         else setX(0);
      }
   };
   const onClick = () => {
      if (suppressClick.current) {
         suppressClick.current = false;
         return;
      }
      if (done) return;
      if (armed) onChoose();
      else onArm();
   };

   const hint = done ? labels.chosen : armed ? labels.tapAgain : labels.slide;
   const knobColor = option.main ? 'bg-[#6b55f7] shadow-[0_2px_0_#4a37c9]' : 'bg-[#7d7596] shadow-[0_2px_0_#5a536e]';
   const fillWidth = x > 0 ? x + KNOB + PAD * 2 : 0;

   return (
      <div
         ref={trackRef}
         className={`relative col-span-2 mt-0.5 h-12 touch-pan-y overflow-hidden rounded-full bg-[#f3efff] dark:bg-[#2a2140] ${
            armed && !done ? 'outline outline-[3px] -outline-offset-[3px] outline-[#6b55f7]' : ''
         }`}
         data-testid={`which-loan-slide-${option.choice}`}
      >
         <span
            aria-hidden="true"
            className={`absolute inset-y-0 left-0 rounded-full ${done ? 'bg-[#bfe9c6]' : 'bg-[#cfc6f7]'} ${animate ? 'transition-[width] duration-200' : ''}`}
            style={{ width: fillWidth }}
         />
         <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center pl-9 text-[13.5px] font-extrabold text-[#2a1453] dark:text-[#efe9ff]"
            style={{ opacity: done || armed ? 1 : Math.max(0, 1 - (x / max()) * 1.6) }}
         >
            {hint}
         </span>
         <button
            type="button"
            aria-label={`${option.title}: ${hint}`}
            aria-pressed={done}
            className={`absolute left-1 top-1 z-[2] grid size-10 cursor-grab touch-none place-items-center rounded-full border-0 p-0 ${knobColor} ${
               animate ? 'transition-transform duration-200' : ''
            } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6b55f7] focus-visible:ring-offset-2`}
            style={{ transform: `translateX(${x}px)` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onClick={onClick}
            onDragStart={(event) => event.preventDefault()}
         >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
               <path d="M9 5l7 7-7 7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
         </button>
      </div>
   );
}

export default function WhichLoanCard({ view, onChoose }: { view: WhichLoanView; onChoose: (choice: WhichLoanChoice) => void }) {
   const cardsV2 = useCardsV2Enabled();
   const [armed, setArmed] = useState<WhichLoanChoice | null>(null);
   const [done, setDone] = useState<WhichLoanChoice | null>(null);
   const timer = useRef<number | null>(null);

   useEffect(
      () => () => {
         if (timer.current != null) window.clearTimeout(timer.current);
      },
      []
   );

   const choose = (choice: WhichLoanChoice) => {
      if (done) return;
      setDone(choice);
      setArmed(null);
      // Let the handle land and "Chosen" show for a moment, then move on.
      const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      timer.current = window.setTimeout(() => onChoose(choice), still ? 0 : 450);
   };

   // cards v2 hook (switch cards_v2): the same view and the same handles, drawn as cards E1–E3. Off = below.
   if (cardsV2) {
      const slide = (option: WhichLoanOptionView) => (
         <SlideToChoose
            option={option}
            armed={armed === option.choice}
            done={done === option.choice}
            onArm={() => setArmed(option.choice)}
            onChoose={() => choose(option.choice)}
            labels={view}
         />
      );
      return <Cards2Localized render={(copy) => <WhichLoanCardV2 view={view} copy={copy} renderSlide={slide} />} />;
   }

   return (
      <section aria-labelledby="which-loan-title" className="flex flex-col gap-2" data-testid="which-loan-card">
         <div className="flex items-center gap-3">
            <img alt="" aria-hidden="true" className="h-[72px] w-[80px] shrink-0 object-contain" src="/hippos/thinking.png" />
            <h3 id="which-loan-title" className="text-[20px] font-extrabold leading-6 text-[#2a1453] dark:text-[#efe9ff]">
               {view.title}
            </h3>
         </div>
         {view.options.map((option) => (
            <div
               key={option.choice}
               className={`relative grid grid-cols-[44px_1fr] gap-x-2.5 gap-y-1 rounded-[18px] border-2 p-2.5 ${
                  option.main
                     ? 'border-[#6b55f7] bg-gradient-to-br from-white from-40% to-[#f1ecff] shadow-[0_3px_0_#cfc6f7] dark:from-[#1f1830] dark:to-[#2a2140]'
                     : 'border-[#e3dcfb] bg-gradient-to-br from-white from-40% to-[#fbeef2] dark:border-[#40354f] dark:from-[#1f1830] dark:to-[#2a1f2a]'
               }`}
            >
               <span aria-hidden="true" className="grid size-11 place-items-center">
                  <svg viewBox="0 0 24 24" className="size-6">
                     {option.choice === 'full' ? (
                        <path d="M12 20V5m0 0l-6 6m6-6l6 6" fill="none" stroke="#6b55f7" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
                     ) : (
                        <path d="M5 12h14" fill="none" stroke="#8a7fb0" strokeWidth="3.6" strokeLinecap="round" />
                     )}
                  </svg>
               </span>
               <div className="min-w-0">
                  {option.tag ? (
                     <i className="mb-0.5 inline-block rounded-full bg-[#f3efff] px-2 py-0.5 text-[10px] font-extrabold not-italic tracking-[0.03em] text-[#2a1453] dark:bg-[#2a2140] dark:text-[#efe9ff]">
                        {option.tag}
                     </i>
                  ) : null}
                  <b className="block text-[16.5px] font-extrabold text-[#2a1453] dark:text-[#efe9ff]">{option.title}</b>
                  <p className="mt-px text-[13px] font-semibold text-[#5c5670] dark:text-[#cfc6e6]">{option.body}</p>
               </div>
               <SlideToChoose
                  option={option}
                  armed={armed === option.choice}
                  done={done === option.choice}
                  onArm={() => setArmed(option.choice)}
                  onChoose={() => choose(option.choice)}
                  labels={view}
               />
            </div>
         ))}
      </section>
   );
}
