import { type ReactNode, useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDispatch } from 'react-redux';

import { useLimitCeilingState } from '@/hooks/useLimitCeiling';

import { useLocalization } from '@/i18n';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import {
   budgetWheelSlices,
   getSpinPromptState,
   getSpinView,
   getSpinWaitState,
   parseServerTime,
   shouldPollSpin,
   SPIN_WAIT_COPY,
   spinRowKind,
   spinUnlockLabel
} from '@/views/dashboard-v2/limitSpinDisplay';

// "You earned a spin!" (2026-11-27): shows the borrower's latest Limit Spin they haven't watched yet
// (public.my_unseen_limit_spin) — on the paid screen right after a repayment, or on home if the repayment
// was confirmed somewhere else. Paid before day 3 (2026-11-28), the spin waits: then it's a countdown
// ("Your spin unlocks Thu, Dec 4", public.my_next_limit_spin). Renders nothing when there's no spin.
// Review 2026-11-28: a failed read shows nothing (never a wrong countdown), a spin that is due is checked
// again every minute so the wheel appears by itself, and once watched the limit on screen is refreshed.
// Review 2026-11-29: checks only while due, in the server's hours, on a visible page, at most 30 per mount;
// `fallback` shows when there's nothing to show (the paid screen's "New limit"); a spin whose "seen" can't be
// saved twice in a row is hidden for this session instead of coming back on every visit.

type UnseenSpin = { id: string; drawn: number; from_limit: number; to_limit: number; bonus?: number; kind?: string | null };

export const UNSEEN_LIMIT_SPIN_KEY = ['my-unseen-limit-spin'] as const;
export const NEXT_LIMIT_SPIN_KEY = ['my-next-limit-spin'] as const;

// Spins hidden for this session after their "seen" failed to save twice. sessionStorage survives the hard
// navigation to /game; the in-memory set covers browsers where sessionStorage throws.
const hiddenSpins = new Set<string>();
const hiddenKey = (id: string) => `limit-spin-hidden:${id}`;
const isHiddenForSession = (id: string): boolean => {
   if (hiddenSpins.has(id)) return true;
   try {
      return window.sessionStorage.getItem(hiddenKey(id)) === '1';
   } catch {
      return false;
   }
};
const hideForSession = (id: string) => {
   hiddenSpins.add(id);
   try {
      window.sessionStorage.setItem(hiddenKey(id), '1');
   } catch {
      /* in memory only */
   }
};

const isPageVisible = () => typeof document === 'undefined' || document.visibilityState === 'visible';

export default function LimitSpinPrompt({
   enabled = true,
   className = '',
   fallback = null
}: {
   enabled?: boolean;
   className?: string;
   /** Shown once loading is done and there's nothing to show (or a read failed). Never while loading. */
   fallback?: ReactNode;
}) {
   const queryClient = useQueryClient();
   const dispatch = useDispatch<AppDispatch>();
   const { locale } = useLocalization();
   const t = SPIN_WAIT_COPY[locale === 'fil' ? 'fil' : 'en'];
   // Their own top of the ladder, for the badge and the "win +$1" offer: only once it is known.
   const { ceiling: ceilingRow, known: ceilingKnown } = useLimitCeilingState(enabled);
   const ceiling = ceilingRow?.ceiling ?? null;
   const onBudget = ceilingRow?.mode === 'budget';
   // `isFetchedAfterMount`: a "nothing" cached by another screen must not show the fallback before a fresh read.
   const {
      data: spin,
      isError: spinFailed,
      isFetchedAfterMount: spinFresh
   } = useQuery({
      queryKey: UNSEEN_LIMIT_SPIN_KEY,
      queryFn: async (): Promise<UnseenSpin | null> => {
         const { data, error } = await getSupabaseBrowserClient().rpc('my_unseen_limit_spin');
         // Thrown, so it retries and the card stays hidden: a failed read must not fall through to the countdown.
         if (error) throw error;
         if (!data || typeof data !== 'object') return null;
         return data as UnseenSpin;
      },
      enabled,
      // Always fresh: the paid screen mounts seconds after the server drew the spin.
      staleTime: 0,
      refetchOnMount: 'always'
   });
   const [, rerender] = useReducer((count: number) => count + 1, 0);
   const view = getSpinView(spin);
   // A spin hidden for this session counts as "nothing to watch" (it is not marked seen).
   const wheelShown = Boolean(spin) && view.show && !isHiddenForSession(spin?.id ?? '');
   const {
      data: next,
      isError: nextFailed,
      isFetchedAfterMount: nextFresh
   } = useQuery({
      queryKey: NEXT_LIMIT_SPIN_KEY,
      queryFn: async (): Promise<{ unlocks_at: string } | null> => {
         const { data, error } = await getSupabaseBrowserClient().rpc('my_next_limit_spin');
         if (error) throw error;
         if (!data || typeof data !== 'object' || !(data as { unlocks_at?: string }).unlocks_at) return null;
         return data as { unlocks_at: string };
      },
      // Only once we know there is no spin to watch (`spin` stays undefined while loading or failing).
      enabled: enabled && spin !== undefined && !wheelShown,
      staleTime: 0,
      refetchOnMount: 'always'
   });

   // A saved spin with nothing to show (no raise, or a broken row): mark it seen so it never loops.
   const deadSpinId = spin && !view.show ? spin.id : null;
   useEffect(() => {
      if (!deadSpinId) return;
      void getSupabaseBrowserClient()
         .rpc('mark_limit_spin_seen', { p_id: deadSpinId })
         .then(({ error }) => {
            // Marked: ask again, an older spin they haven't watched may be next.
            if (!error) void queryClient.invalidateQueries({ queryKey: UNSEEN_LIMIT_SPIN_KEY });
         });
   }, [deadSpinId, queryClient]);

   // While a spin waits: re-check the server every minute once it is due, only in the server's hours, on a
   // visible page, and at most MAX_SPIN_POLLS times per mount (shouldPollSpin), so the wheel shows up without
   // a reload. The text refreshes on the same tick. Hidden page: no timer; coming back re-checks at once.
   const [visible, setVisible] = useState(isPageVisible);
   useEffect(() => {
      const onVisibility = () => setVisible(isPageVisible());
      document.addEventListener('visibilitychange', onVisibility);
      return () => document.removeEventListener('visibilitychange', onVisibility);
   }, []);
   const polls = useRef(0);
   const unlocksAt = next ? parseServerTime(next.unlocks_at) : Number.NaN;
   const tick = useCallback(() => {
      if (shouldPollSpin({ unlocksAt, now: Date.now(), visible: isPageVisible(), wheelShown, polls: polls.current })) {
         polls.current += 1;
         void queryClient.invalidateQueries({ queryKey: UNSEEN_LIMIT_SPIN_KEY });
         void queryClient.invalidateQueries({ queryKey: NEXT_LIMIT_SPIN_KEY });
      }
      rerender();
   }, [unlocksAt, wheelShown, queryClient]);
   useEffect(() => {
      if (!Number.isFinite(unlocksAt) || wheelShown || !visible) return;
      const timer = window.setInterval(tick, 60_000);
      return () => window.clearInterval(timer);
   }, [unlocksAt, wheelShown, visible, tick]);
   const wasVisible = useRef(visible);
   useEffect(() => {
      if (visible && !wasVisible.current && Number.isFinite(unlocksAt) && !wheelShown) tick();
      wasVisible.current = visible;
   }, [visible, unlocksAt, wheelShown, tick]);

   const state = getSpinPromptState({ spin, spinFailed, spinFresh, spinShows: wheelShown, next, nextFailed, nextFresh });
   if (state === 'loading') return null;

   if (state === 'countdown' && next) {
      const wait = getSpinWaitState(unlocksAt, Date.now());
      const label = spinUnlockLabel(next.unlocks_at);
      return (
         <section
            className={`flex items-center gap-3 rounded-[20px] bg-white px-4 py-4 shadow-[var(--dv2-shadow)] dark:bg-dv2-card ${className}`}
            aria-label="Limit spin"
            data-testid="limit-spin-countdown"
         >
            <span className="text-[30px] leading-none" aria-hidden="true">
               🎡
            </span>
            <div className="flex flex-col items-start gap-1 text-left">
               <p className="text-[15px] font-semibold leading-5 text-[#040033] dark:text-[#F0EAFF]">
                  {wait !== 'countdown' ? (
                     <span>{wait === 'opens8' ? t.opens8 : t.almost}</span>
                  ) : label ? (
                     <>
                        <span>{t.unlocks}</span> <span className="text-[#6010D2] dark:text-[#C4B8FF]">{label}</span>
                     </>
                  ) : (
                     // The date couldn't be read: the sentence without a date, never an empty one.
                     <span>{t.unlocksSoon}</span>
                  )}
               </p>
               {/* The days they wait: something fun to do (2026-11-28). On a monthly budget the game is offered
                   without the "+$1 on your spin" promise: the bonus counts inside the month, so it may add nothing. */}
               <a href="/game" className="text-[14px] font-semibold text-[#6010D2] dark:text-[#C4B8FF]">
                  {onBudget || !ceilingKnown ? t.chompPlain : t.chomp}
               </a>
            </div>
         </section>
      );
   }

   if (state !== 'wheel' || !spin) return fallback;
   const spinId = spin.id;
   const kind = spinRowKind(spin);
   const budgetSpin = kind !== 'spin';

   // The wheel lands on the spin; Shark Chomp's bonus shows on top (both already in to_limit).
   const done = async (): Promise<boolean> => {
      const { error } = await getSupabaseBrowserClient().rpc('mark_limit_spin_seen', { p_id: spinId });
      // Not saved: the wheel says so and lets them tap again (a second failure hides it, `giveUp`).
      if (error) return false;
      // Ask again instead of clearing: an older spin they haven't watched shows next, else the countdown.
      await queryClient.invalidateQueries({ queryKey: UNSEEN_LIMIT_SPIN_KEY });
      void queryClient.invalidateQueries({ queryKey: NEXT_LIMIT_SPIN_KEY });
      void queryClient.invalidateQueries({ queryKey: ['my-limit-ceiling'] });
      // The spin raised their limit on the server: show the new limit everywhere.
      void dispatch(fetchUser());
      return true;
   };
   // "Seen" couldn't be saved twice in a row: hide it for this session (the server keeps it unseen).
   const giveUp = () => {
      hideForSession(spinId);
      // The spin already raised their limit on the server: show it.
      void dispatch(fetchUser());
      rerender();
   };

   return (
      <section
         className={`rounded-[20px] bg-white px-4 py-5 shadow-[var(--dv2-shadow)] dark:bg-dv2-card ${className}`}
         aria-label="Limit spin"
      >
         <LimitSpinWheel
            key={spinId}
            amount={view.amount}
            bonus={view.bonus}
            toLimit={view.toLimit}
            ceiling={ceiling}
            ceilingKnown={ceilingKnown}
            // A monthly-budget spin: its own slices; a 2nd-half repayment (the whole month) lands on the top one.
            // The server decided the amount; the wheel only shows it.
            sliceValues={budgetSpin ? budgetWheelSlices(ceilingRow?.budget) : null}
            landOnTop={kind === 'full'}
            sharkOffer={!(budgetSpin || onBudget)}
            onDone={done}
            onGiveUp={giveUp}
         />
      </section>
   );
}
