import { type ReactNode, useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDispatch } from 'react-redux';

import { cards2Copy } from '@/components/cards2/copy';
import { useCardsV2Enabled } from '@/components/cards2/flag';
import SpinRestingCard from '@/components/cards2/SpinRestingCard';

import { LIMIT_CEILING_QUERY_KEY, useLimitCeilingState } from '@/hooks/useLimitCeiling';
import { useLimitGrowth } from '@/hooks/useLimitGrowth';
import { LIMIT_CLAIMS_QUERY_KEY, useLimitClaims } from '@/hooks/useLimitClaims';

import { type LocaleCode, useLocalization } from '@/i18n';
import { isRaiseAmountHidden, useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import LimitClaimCard from '@/views/dashboard-v2/components/LimitClaimCard';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import {
   getLostSpinView,
   getSpinPromptState,
   getSpinView,
   getSpinWaitState,
   parseServerTime,
   shouldPollSpin,
   SPIN_WAIT_COPY,
   spinRaiseWaits,
   spinRowKind,
   spinUnlockLabel,
   tierWheelSlices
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
// 2026-11-30: a spin of the borrower's rule since the switch is drawn by the server and usually adds nothing.
// That lost spin is a row too (drawn 0): the wheel turns and lands on "Try again next time" (the bar to a
// sure +$1 is gone since 2026-12-06). Its slices are the borrower's own list from the server (never anyone else's). And a raise now
// waits to be claimed (spec 6p): the claim card (ONE purple button) shows here whenever no wheel is up, so
// the two never show together.

type UnseenSpin = { id: string; drawn: number; from_limit: number; to_limit: number; bonus?: number; kind?: string | null };

/** How long a spin of their own rule waits for their own slice list before it shows without it. */
const SLICES_WAIT_MS = 4000;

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

/** +$1 rule (spec design-plus-one §2.2): the early spin's words. h* = the same while raises are hidden (raise_amount_hidden). */
export const PLUS_ONE_SPIN_COPY = {
   en: {
      floorTitle: '+$1 for you',
      line: '+$1 for sure. Maybe +$2.',
      hFloorTitle: 'A limit boost for you',
      hLine: 'You get a boost for sure.'
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      floorTitle: "+$1 para sa'yo",
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      line: 'Sigurado ang +$1. Baka +$2 pa.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
      hFloorTitle: "Dagdag sa limit para sa'yo",
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
      hLine: 'Siguradong may dagdag ka.'
   },
   // id, th, vi: NEEDS A NATIVE SPEAKER CHECK (2026-12-25)
   id: {
      floorTitle: '+$1 untukmu',
      line: 'Pasti +$1. Mungkin +$2.',
      hFloorTitle: 'Tambahan limit untukmu',
      hLine: 'Limitmu pasti bertambah.'
   },
   th: {
      floorTitle: '+$1 สำหรับคุณ',
      line: 'ได้ +$1 แน่นอน อาจได้ +$2',
      hFloorTitle: 'วงเงินเพิ่มสำหรับคุณ',
      hLine: 'คุณได้วงเงินเพิ่มแน่นอน'
   },
   vi: {
      floorTitle: '+$1 cho bạn',
      line: 'Chắc chắn +$1. Có thể +$2.',
      hFloorTitle: 'Tăng hạn mức cho bạn',
      hLine: 'Bạn chắc chắn được tăng.'
   }
};

/**
 * The wheel while the +$1 rule is on (pure): the server's own slices (spin_slices, never built from prizes), the
 * floor's title when the spin gave the floor, the "for sure" line for tier 2 only. Null = the rule is off.
 */
export const plusOneSpinView = ({
   on,
   tier,
   slices,
   amount,
   bonus,
   lost,
   locale,
   hideAmount = isRaiseAmountHidden()
}: {
   on: boolean;
   tier: number | null;
   slices: number[] | null;
   amount: number;
   bonus: number;
   lost: boolean;
   locale?: string;
   hideAmount?: boolean;
}): { sliceValues: number[] | null; plusOne: { line: string | null; floorTitle: string | null; noWheel: boolean } } | null => {
   if (!on) return null;
   const t = PLUS_ONE_SPIN_COPY[locale as LocaleCode] ?? PLUS_ONE_SPIN_COPY.en;
   const floor = slices && slices.length > 0 ? Math.min(...slices) : 1;
   return {
      sliceValues: slices && slices.length >= 4 ? slices : null,
      plusOne: {
         line: tier === 2 ? (hideAmount ? t.hLine : t.line) : null,
         floorTitle: !lost && bonus <= 0 && amount > 0 && amount <= floor ? (hideAmount ? t.hFloorTitle : t.floorTitle) : null,
         noWheel: !(slices && slices.length >= 4)
      }
   };
};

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
   const cardsV2 = useCardsV2Enabled();
   const t = SPIN_WAIT_COPY[locale === 'fil' ? 'fil' : 'en'];
   const hideAmount = useRaiseAmountHidden();
   // Their own top of the ladder, for the badge and the "win +$1" offer: only once it is known.
   const { ceiling: ceilingRow, known: ceilingKnown } = useLimitCeilingState(enabled);
   const ceiling = ceilingRow?.ceiling ?? null;
   const onBudget = ceilingRow?.mode === 'budget';
   // What is waiting to be claimed: a won spin of their rule must not read "New limit" while it waits.
   const { claims, known: claimsKnown } = useLimitClaims(enabled);
   // +$1 rule (spec design-plus-one §2.2): the early spin's real slices and words. Null (off) = as before.
   const growth = useLimitGrowth({ enabled });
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

   // A spin of their rule since the switch (the server drew it): its wheel is their own slice list.
   const ownRuleSpin = wheelShown && spinRowKind(spin) !== 'spin';
   // The list comes with the ceiling answer. Wait for it a moment (both reads start together), never forever.
   const [waitedForSlices, setWaitedForSlices] = useState(false);
   const waitingForSlices = ownRuleSpin && !ceilingKnown && !waitedForSlices;
   useEffect(() => {
      if (!waitingForSlices) return;
      const timer = window.setTimeout(() => setWaitedForSlices(true), SLICES_WAIT_MS);
      return () => window.clearTimeout(timer);
   }, [waitingForSlices]);
   // This spin changed what the server says about them: a won one may have left a raise waiting to be claimed
   // (any kind of spin: a first-spin-ladder one too, for a borrower on the rule since the switch). Read both
   // again, and use only that fresh answer for "does the raise wait?". The cached answers are from before this spin.
   const shownSpinId = wheelShown ? (spin?.id ?? null) : null;
   const [freshFor, setFreshFor] = useState<string | null>(null);
   useEffect(() => {
      if (!shownSpinId) return;
      let alive = true;
      void Promise.all([
         queryClient.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY }),
         queryClient.invalidateQueries({ queryKey: LIMIT_CLAIMS_QUERY_KEY })
      ])
         .then(() => {
            if (alive) setFreshFor(shownSpinId);
         })
         .catch(() => {
            // No fresh answer: a won spin shows without "New limit".
         });
      return () => {
         alive = false;
      };
   }, [shownSpinId, queryClient]);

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
   if (state === 'loading' || waitingForSlices) return null;
   // An earned raise waiting to be claimed. Never beside the wheel: one purple button at a time.
   const claimCard = <LimitClaimCard enabled={enabled} className={className} shareCard={Boolean(growth)} />;

   if (state === 'countdown' && next) {
      const wait = getSpinWaitState(unlocksAt, Date.now());
      const label = spinUnlockLabel(next.unlocks_at, locale);
      // cards v2 hook (switch cards_v2): the same wait state, date and game line, drawn as card B3.
      if (cardsV2) {
         return (
            <>
               {claimCard}
               <SpinRestingCard
                  className={className}
                  copy={cards2Copy(locale)}
                  wait={wait}
                  label={label || null}
                  bonus={!(onBudget || !ceilingKnown)}
                  onPlay={() => (window.location.href = '/game')}
               />
            </>
         );
      }
      return (
         <>
            {claimCard}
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
                  {/* The days they wait: something fun to do (2026-11-28). On their rule since the switch the game is
                   offered without the "+$1 on your spin" promise: that bonus is not added to those spins. */}
                  <a href="/game" className="text-[14px] font-semibold text-[#6010D2] dark:text-[#C4B8FF]">
                     {onBudget || !ceilingKnown ? t.chompPlain : hideAmount ? t.hChomp : t.chomp}
                  </a>
               </div>
            </section>
         </>
      );
   }

   if (state !== 'wheel' || !spin) {
      return (
         <>
            {claimCard}
            {fallback}
         </>
      );
   }
   const spinId = spin.id;
   // Their own slices (the server's list for them, and "try again"); a won spin with no list shows its amount.
   const ownSlices = ownRuleSpin ? tierWheelSlices(ceilingRow?.prizes, view.amount) : null;
   const fresh = freshFor === spinId;
   const lost = view.lost ? getLostSpinView({ locale }) : null;
   const plusOneSpin =
      growth && ownRuleSpin
         ? plusOneSpinView({
              on: true,
              tier: growth.tier,
              slices: growth.spinSlices,
              amount: view.amount,
              bonus: view.bonus,
              lost: view.lost,
              locale,
              hideAmount
           })
         : null;

   // The wheel lands on the spin; Shark Chomp's bonus shows on top (both already in to_limit).
   const done = async (): Promise<boolean> => {
      const { error } = await getSupabaseBrowserClient().rpc('mark_limit_spin_seen', { p_id: spinId });
      // Not saved: the wheel says so and lets them tap again (a second failure hides it, `giveUp`).
      if (error) return false;
      // Ask again instead of clearing: an older spin they haven't watched shows next, else the countdown.
      await queryClient.invalidateQueries({ queryKey: UNSEEN_LIMIT_SPIN_KEY });
      void queryClient.invalidateQueries({ queryKey: NEXT_LIMIT_SPIN_KEY });
      void queryClient.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY });
      // What the spin earned may be waiting to be claimed: the claim card shows next.
      void queryClient.invalidateQueries({ queryKey: LIMIT_CLAIMS_QUERY_KEY });
      // The spin may have raised their limit on the server: show the limit they have everywhere.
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

   // cards v2 hook (switch cards_v2): the painted spin card is a card of its own, so no white frame around it.
   return (
      <section
         className={cardsV2 ? className : `rounded-[20px] bg-white px-4 py-5 shadow-[var(--dv2-shadow)] dark:bg-dv2-card ${className}`}
         aria-label={cardsV2 ? undefined : 'Limit spin'}
      >
         <LimitSpinWheel
            key={spinId}
            amount={view.amount}
            bonus={view.bonus}
            toLimit={view.toLimit}
            ceiling={ceiling}
            ceilingKnown={ceilingKnown}
            // A spin of their rule since the switch: their own slices, no extra "spin again" turn (a spin can
            // really land on "try again"). The server decided the result; the wheel only shows it.
            sliceValues={plusOneSpin ? (cardsV2 ? (plusOneSpin.sliceValues ?? ownSlices) : plusOneSpin.sliceValues) : ownSlices}
            plusOne={plusOneSpin?.plusOne ?? null}
            teaser={!ownRuleSpin}
            lost={lost}
            // Their raise waits for the Claim tap (or we can't tell yet): no "New limit" on the wheel.
            claimWaits={spinRaiseWaits({
               lost: view.lost,
               fresh,
               claimsKnown,
               claimsTotal: claims.total,
               onOwnRule: ownRuleSpin || onBudget
            })}
            sharkOffer={!(ownRuleSpin || onBudget)}
            onDone={done}
            onGiveUp={giveUp}
         />
      </section>
   );
}
