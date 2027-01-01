import '@/components/papersGuide/papersPill.css';

import type { PapersPill as Pill } from '@/lib/papersPill';
import { keepDates } from '@/lib/papersStep';

// The progress pill: one bar a paper, a small Moodeng where the filled part ends, the next thing in one line. It sits in the form's
// own top bar, next to the close button, so it is always there and covers nothing. What it shows: @/lib/papersPill.

const GAP = 4;
/** The head of the "Loading" film's still: most phones have it already. */
const HEAD = '/hippos/film/head-first.webp';
const SIZE = 26;

export default function PapersPill({ pill, skipTranslate, onTap }: { pill: Pill; skipTranslate: boolean; onTap: () => void }) {
   const n = pill.segments.length;
   const next = pill.segments.findIndex((s) => s.kind !== 'done' && s.kind !== 'with_us');
   // All of it is in, or with us: she is at the end.
   const at = next < 0 ? { i: n - 1, fill: 1 } : { i: next, fill: pill.segments[next].fill };
   const bar = `((100% - ${GAP * (n - 1)}px) / ${n})`;
   const x = `calc(${bar} * ${at.i + at.fill} + ${GAP * at.i}px)`;
   return (
      <button
         aria-label={pill.label}
         className={`block w-full min-w-0 touch-manipulation rounded-[18px] border-2 bg-white px-3 pb-1 pt-2.5 text-left outline-none transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-[#6b55f7] focus-visible:ring-offset-2 dark:bg-[#171024] ${
            pill.ready
               ? 'ppl-ready border-[#a9dcb9] bg-[#f4fcf6] dark:border-[#1f4a2c] dark:bg-[#10241a]'
               : 'border-[#e5ddf0] dark:border-[#3a2d4f]'
         }`}
         data-i18n-skip={skipTranslate ? true : undefined}
         // No shrinking while pressed (globals.css): on one this wide the edge moves away from the finger, and the tap is lost.
         data-no-press
         data-ready={pill.ready || undefined}
         data-testid="papers-pill"
         onClick={onTap}
         // The top bar drags the form away: a tap here is not the start of that.
         onPointerDown={(event) => event.stopPropagation()}
         type="button"
      >
         <span aria-hidden="true" className="relative mx-[7px] block">
            <span className="flex" style={{ gap: GAP }}>
               {pill.segments.map((s) => (
                  <span className="ppl-track" data-segment={s.id} key={s.id}>
                     <span
                        className="ppl-fill"
                        data-kind={s.kind}
                        style={{ transform: `translateX(${s.fill > 0 ? (s.fill - 1) * 100 : -110}%)` }}
                     />
                  </span>
               ))}
            </span>
            <span className="ppl-walk" data-testid="papers-pill-walk" style={{ transform: `translateX(${x})` }}>
               <img
                  alt=""
                  className="absolute max-w-none select-none"
                  decoding="async"
                  draggable={false}
                  height={SIZE}
                  src={HEAD}
                  style={{ left: -SIZE / 2, top: 5 - SIZE / 2 - 1, width: SIZE, height: SIZE }}
                  width={SIZE}
               />
            </span>
         </span>
         <span
            aria-hidden="true"
            className={`mx-[7px] mt-1.5 block text-balance text-[13px] font-semibold leading-[17px] ${
               pill.ready ? 'text-[#22693a] dark:text-[#7ee2a0]' : 'text-[#3b2f4a] dark:text-[#f5f0ff]'
            }`}
            data-testid="papers-pill-words"
         >
            {keepDates(pill.words)}
         </span>
      </button>
   );
}
