import { useEffect } from 'react';

import clsx from 'clsx';
import { Check } from 'lucide-react';
import posthog from 'posthog-js';

import { useSwipeIndex } from '@/hooks/useSwipeIndex';

import { earlySpinKind, type EarlySpinKind } from '@/lib/earlyRepayPlay';
import type { LimitGrowth } from '@/lib/limitGrowth';
import { isRaiseAmountHidden, useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import EarlyRepayPlayCard from '@/views/dashboard-v2/components/EarlyRepayPlayCard';
import { RepayStreakCelebration, useRepayStreakCelebrationVisible } from '@/views/dashboard-v2/components/RepayStreak';
import { useTodayState } from '@/views/pandesal/TodayCard';

// "+$1 per on-time repayment" (spec design-plus-one §2.3, George's "Streak + spin"): on the paid screen, one
// swipeable card at a time, dots under it: the every-3rd limit extra, the Pandesal streak (unchanged), today's
// spin. A slide with nothing to show is left out; one slide = no dots; none = nothing. No Next button, no
// auto-advance. Paid screen only, and only while the rule is on.

export const PAID_CAROUSEL_COPY = {
   en: {
      streakTitle: (n: number, e: number) => `On time: ${n} of ${e}`,
      streakToGo: (n: number) => `${n} more on time: +$1 extra`,
      hStreakToGo: (n: number) => `${n} more on time: an extra limit increase`,
      streakDone: (e: number) => `${e} on time: you earned extra 🎉`,
      spinTitle: 'Spin today 🎡',
      spinBody: 'Win Pandesal for the bakery.'
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      streakTitle: (n: number, e: number) => `On time: ${n} sa ${e}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      streakToGo: (n: number) => `${n} pa na on time: dagdag na +$1`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      hStreakToGo: (n: number) => `${n} pa na on time: extra na dagdag sa limit mo`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      streakDone: (e: number) => `${e} on time: may extra ka 🎉`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      spinTitle: 'Mag-spin ngayon 🎡',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      spinBody: 'Manalo ng Pandesal para sa bakery.'
   }
};

export type PaidSlide = 'limitStreak' | 'pandesalStreak' | 'spin';

export type LimitStreakView = {
   title: string;
   /** One per on-time repayment of the round; the last is the +$ pill. */
   dots: { done: boolean }[];
   /** The last dot while it is not earned: "+$1", or 🎁 while the amounts are hidden. */
   prize: string;
   /** "1 more on time: +$1 extra"; null when this payment completed the round. */
   line: string | null;
   done: boolean;
};

/** The every-3rd limit extra (pure). Null when the server sent no streak (or an unreadable one). */
export const getLimitStreakView = (
   growth: LimitGrowth | null | undefined,
   locale?: string,
   hideAmount: boolean = isRaiseAmountHidden()
): LimitStreakView | null => {
   const streak = growth?.on ? growth.streak : null;
   if (!streak || streak.count === null || streak.every === null || streak.amount === null) return null;
   if (!(streak.every >= 1) || streak.count < 0) return null;
   const t = PAID_CAROUSEL_COPY[locale === 'fil' ? 'fil' : 'en'];
   const every = Math.round(streak.every);
   const count = Math.floor(streak.count);
   const done = count > 0 && count % every === 0;
   const n = done ? every : count % every;
   return {
      title: done ? t.streakDone(every) : t.streakTitle(n, every),
      dots: Array.from({ length: every }, (_, index) => ({ done: index < n })),
      prize: hideAmount ? '🎁' : `+$${streak.amount}`,
      line: done ? null : hideAmount ? t.hStreakToGo(every - n) : t.streakToGo(every - n),
      done
   };
};

/**
 * Today's spin button kind for the carousel (pure): the server's (earlySpinKind) or the preview's; never the
 * "+$1" label when nothing is left of the month (spec §2.3).
 */
export const paidSpinKind = (kind: EarlySpinKind, left: number | null | undefined): EarlySpinKind =>
   kind === null ? null : left === 0 ? 'plain' : kind;

/** The slides, in order, each only when it has something to show (pure). */
export const paidCarouselSlides = ({
   limitStreak,
   pandesalStreak,
   spin
}: {
   limitStreak: boolean;
   pandesalStreak: boolean;
   spin: EarlySpinKind;
}): PaidSlide[] => [
   ...(limitStreak ? (['limitStreak'] as const) : []),
   ...(pandesalStreak ? (['pandesalStreak'] as const) : []),
   ...(spin ? (['spin'] as const) : [])
];

/** The carousel's data: the parent needs the slides too (one gold button: the spin slide makes the bottom one quiet). */
export function usePaidCarousel({
   growth,
   enabled,
   monthUsed = false,
   preview,
   locale
}: {
   growth: LimitGrowth | null;
   enabled: boolean;
   /** This month's growth is used up: no "1 more on time: an extra limit increase" next to the thank you. */
   monthUsed?: boolean;
   /** Sample screens: today's spin kind (no reads). Undefined = read public.today_state. */
   preview?: { spin: EarlySpinKind };
   locale?: string;
}) {
   const today = useTodayState(enabled && !preview && Boolean(growth));
   const streakVisible = useRepayStreakCelebrationVisible({ isPreview: !enabled || Boolean(preview), enabled: Boolean(growth) });
   const hideAmount = useRaiseAmountHidden();
   const limitStreak = monthUsed ? null : getLimitStreakView(growth, locale, hideAmount);
   const spin = growth ? paidSpinKind(preview ? preview.spin : earlySpinKind(today), growth.left) : null;
   const slides = growth ? paidCarouselSlides({ limitStreak: Boolean(limitStreak), pandesalStreak: streakVisible, spin }) : [];
   return { slides, limitStreak, spin };
}

const track = (properties: Record<string, unknown>) => {
   try {
      posthog.capture('paid_carousel_slide', properties);
   } catch {
      // Analytics unavailable: the carousel still works.
   }
};

function LimitStreakSlide({ view }: { view: LimitStreakView }) {
   return (
      <section
         className="flex w-full flex-col gap-3 rounded-[16px] px-4 py-4 text-left"
         style={{ backgroundImage: 'linear-gradient(90deg, #fff3a3 0%, #ffe27a 100%)' }}
         aria-label={view.title}
         data-testid="paid-limit-streak"
      >
         <p className="text-[20px] font-black italic leading-6 text-[#3c8248]">{view.title}</p>
         <ol className="flex items-center">
            {view.dots.map((dot, index) => {
               const last = index === view.dots.length - 1;
               return (
                  <li key={index} className={clsx('flex items-center', index > 0 && 'flex-1')}>
                     {index > 0 ? <span className={clsx('h-[3px] flex-1', dot.done ? 'bg-[#4aa256]' : 'bg-[#e6dfa3]')} /> : null}
                     {last ? (
                        <span
                           className={clsx(
                              'inline-flex h-8 shrink-0 items-center justify-center rounded-full text-[14px] font-extrabold',
                              dot.done ? 'w-8 bg-[#4aa256] text-white' : 'border-2 border-[#b07800] bg-white px-2.5 text-[#8a5a00]'
                           )}
                        >
                           {/* Earned, so it waits for the Claim tap: a tick, not how much. */}
                           {dot.done ? <Check className="h-4 w-4" aria-hidden="true" /> : view.prize}
                        </span>
                     ) : (
                        <span
                           className={clsx(
                              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[14px] font-bold',
                              dot.done ? 'bg-[#4aa256] text-white' : 'border-2 border-[#d9cf7a] bg-white/70 text-[#8a7d2c]'
                           )}
                        >
                           {dot.done ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}
                        </span>
                     )}
                  </li>
               );
            })}
         </ol>
         {view.line ? <p className="text-[14px] font-medium leading-[18px] text-[#6f7d1d]">{view.line}</p> : null}
      </section>
   );
}

export default function PaidCarousel({
   slides,
   limitStreak,
   spin,
   isPreview,
   locale
}: {
   slides: PaidSlide[];
   limitStreak: LimitStreakView | null;
   spin: EarlySpinKind;
   isPreview: boolean;
   locale: string;
}) {
   const t = PAID_CAROUSEL_COPY[locale === 'fil' ? 'fil' : 'en'];
   const swipe = useSwipeIndex(slides.length, (next) => track({ slide: slides[next], index: next + 1, of: slides.length }));
   const index = Math.min(swipe.index, Math.max(0, slides.length - 1));
   const slide = slides[index];
   useEffect(() => {
      if (slides.length > 0) track({ slide: slides[0], index: 1, of: slides.length, shown: true });
      // Once per paid screen.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);
   if (!slide) return null;

   return (
      <div className="flex w-full flex-col items-center gap-3" data-testid="paid-carousel" data-slide={slide}>
         <div
            className="w-full touch-pan-y select-none"
            style={{ transform: `translateX(${swipe.dragX * 0.4}px)`, transition: swipe.dragging ? 'none' : 'transform 200ms ease' }}
            {...swipe.handlers}
         >
            {slide === 'limitStreak' && limitStreak ? <LimitStreakSlide view={limitStreak} /> : null}
            {slide === 'pandesalStreak' ? <RepayStreakCelebration isPreview={isPreview} /> : null}
            {slide === 'spin' && spin ? (
               <EarlyRepayPlayCard language={locale} enabled={!isPreview} spinOnly={{ title: t.spinTitle, body: t.spinBody, kind: spin }} />
            ) : null}
         </div>
         {slides.length > 1 ? (
            <div className="flex gap-2" role="tablist" aria-label="Cards">
               {slides.map((name, dot) => (
                  <button
                     key={name}
                     type="button"
                     role="tab"
                     aria-selected={dot === index}
                     aria-label={`${dot + 1} / ${slides.length}`}
                     onClick={() => swipe.goTo(dot)}
                     className={`h-2 rounded-full transition-all ${dot === index ? 'w-6 bg-[#6b55f7]' : 'w-2 bg-[#d6d0e3] dark:bg-[#40354f]'}`}
                  />
               ))}
            </div>
         ) : null}
      </div>
   );
}
