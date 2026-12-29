import { type MouseEvent, type PointerEvent, useEffect, useRef, useState } from 'react';

import { ChevronRight, X } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';

import { useNextStepShown } from '@/components/NextStepCard';
import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';
import { TOAST_TYPES } from '@/components/ToastSystem/config/toastConfig';
import { useToast } from '@/components/ToastSystem/hooks/useToast';

import { useNextStep, useNextStepOnScreen } from '@/hooks/useNextStep';
import { PRE_KYC_CONNECT_PATH } from '@/hooks/usePreKycGate';
import { useVerificationJourney } from '@/hooks/useVerificationJourney';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { trackNextStepTap } from '@/lib/analytics/nextStepEvents';
import { takeFocusRefresh } from '@/lib/focusRefresh';
import { ID_PATHS } from '@/lib/idTrack';
import { nextStepLocale, nextStepWords } from '@/lib/nextStepCopy';
import { nextStepCard } from '@/lib/nextStepModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch, RootState } from '@/store/store';

// Keeps an unfinished borrower on track (onboarding: wallet → Messenger → bio → book call → ✅,
// src/lib/verificationJourney.ts). Real users were leaving onboarding within seconds and wandering
// the app with nothing pulling them back. Two things:
//   1. A slim bar above the bottom menu with their next step, in the words of the "next step" card ("Your turn · Pick a time
//      for your call ›"), on every screen that has the menu (except the request board and Repay, whose own card says the same
//      thing, and home while that card is up). Nothing for a closed account. The older "Step 2 of 3" words only when the card is off.
//   2. Once a day, opening the app on the dashboard / request board takes them to their next step.
//      They can still leave from there ("Look around first"); it just doesn't happen by accident.
//   3. While they wait on the team's ✅ after the call, it watches for the approval on every screen
//      and, the moment it lands, takes them to the request board's glowing "You're approved 🎉"
//      Apply card — so nobody sits on "See you on the call" after being approved.

// How often to look for the approval while waiting (plus whenever the app comes back into view).
const APPROVAL_POLL_MS = 15_000;
// Coming back fires up to three events at once: one reload is enough. The poll and the live channel don't wait for this.
const APPROVAL_FOCUS_GAP_MS = 5_000;

const RESUME_PAGES = new Set(['/', '/dashboard', '/request-board']);

// The bar can sit on top of buttons near the bottom of a page (Log out on Account, 2026-10-11), so
// it can be dragged up or down out of the way. A drag doesn't count as a tap. The spot is kept for
// this visit only.
const DRAG_THRESHOLD_PX = 6;
const OFFSET_KEY = 'moodeng-journey-nudge-offset';
// The little ✕ hides the bar for this visit; it's back after a sign-out or the next app open.
const HIDDEN_KEY = 'moodeng-journey-nudge-hidden';
const readHidden = () => {
   try {
      return window.sessionStorage.getItem(HIDDEN_KEY) === '1';
   } catch {
      return false;
   }
};
const readOffset = () => {
   try {
      return Number(window.sessionStorage.getItem(OFFSET_KEY)) || 0;
   } catch {
      return 0;
   }
};
const saveOffset = (offset: number) => {
   try {
      window.sessionStorage.setItem(OFFSET_KEY, String(offset));
   } catch {
      // ignore
   }
};
// Up to near the top of the screen, or down over the bottom menu.
const clampOffset = (offset: number) => Math.min(80, Math.max(-(window.innerHeight - 260), offset));

const resumeKey = (userId: string) => `moodeng-journey-resume:${userId}`;
const today = () => new Date().toISOString().slice(0, 10);

const resumedToday = (userId: string) => {
   try {
      return window.localStorage.getItem(resumeKey(userId)) === today();
   } catch {
      return true; // storage unavailable — don't redirect at all rather than on every load
   }
};

const markResumed = (userId: string) => {
   try {
      window.localStorage.setItem(resumeKey(userId), today());
   } catch {
      // ignore
   }
};

export function JourneyNudge({ bottomNavVisible }: { bottomNavVisible: boolean }) {
   const user = useSelector((state: RootState) => state.auth.user);
   const dispatch = useDispatch<AppDispatch>();
   const location = useLocation();
   const navigate = useNavigate();
   const { showToast } = useToast();
   const journey = useVerificationJourney();
   const checkedRef = useRef(false);
   const [offset, setOffset] = useState(readOffset);
   const [hidden, setHidden] = useState(readHidden);
   const nextStepOnScreen = useNextStepOnScreen();
   const dragRef = useRef<{ startY: number; startOffset: number; moved: boolean } | null>(null);
   const suppressClickRef = useRef(false);

   const isBorrower = user?.userRole === 'borrower';
   const loanAccessStatus = user?.loanAccessStatus;
   const isWaitingOnApproval = isBorrower && loanAccessStatus === 'pending';

   // The instant the team taps ✅ (admin panel, Telegram or the call sheet all write
   // users.loan_access_status), the database pushes the change here (Supabase Realtime, own row only
   // via RLS) and the screen moves on within a second. The poll below is the backup if the socket drops.
   const userId = user?.id;
   useEffect(() => {
      if (!isWaitingOnApproval || !userId) return undefined;
      const client = getSupabaseBrowserClient();
      const channel = client
         .channel(`loan-access-live:${userId}`)
         .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${userId}` }, (payload) => {
            const row = payload.new as { loan_access_status?: string | null };
            if (row.loan_access_status && row.loan_access_status !== 'pending') void dispatch(fetchUser());
         })
         .subscribe();
      return () => {
         void client.removeChannel(channel);
      };
   }, [dispatch, isWaitingOnApproval, userId]);

   // iPhone Safari rarely fires window focus on an app switch, so also listen for visibility and
   // pageshow (back-forward cache), and poll while the screen stays open.
   useEffect(() => {
      if (!isWaitingOnApproval) return undefined;
      const refresh = () => {
         if (document.visibilityState === 'visible') void dispatch(fetchUser());
      };
      const refreshOnReturn = () => {
         if (document.visibilityState === 'visible' && takeFocusRefresh(APPROVAL_FOCUS_GAP_MS)) refresh();
      };
      const timer = window.setInterval(refresh, APPROVAL_POLL_MS);
      document.addEventListener('visibilitychange', refreshOnReturn);
      window.addEventListener('pageshow', refreshOnReturn);
      window.addEventListener('focus', refreshOnReturn);
      return () => {
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', refreshOnReturn);
         window.removeEventListener('pageshow', refreshOnReturn);
         window.removeEventListener('focus', refreshOnReturn);
      };
   }, [dispatch, isWaitingOnApproval]);

   const previousStatusRef = useRef(loanAccessStatus);
   useEffect(() => {
      const previous = previousStatusRef.current;
      previousStatusRef.current = loanAccessStatus;
      if (!isBorrower || previous !== 'pending' || loanAccessStatus !== 'approved') return;
      showToast(TOAST_TYPES.SUCCESS, 'You’re approved 🎉', 'The team approved you — apply for your loan now.');
      // The onboarding screen sends them on to the loan form itself (ConnectBeforeKyc).
      if (location.pathname === PRE_KYC_CONNECT_PATH || location.pathname === ID_PATHS.onboarding) return;
      navigate('/request-board', { state: { justApproved: true } });
   }, [isBorrower, loanAccessStatus, location.pathname, navigate, showToast]);
   const active = isBorrower && !journey.isLoading && journey.onboarding;
   // Indonesia track: their own 8 steps at /id/onboarding instead of the 3-step bar.
   const isIdTrack = journey.stage === 'id_track';

   // 1x a day: a plain app open (no deep-link state / query) on a home screen → their next step.
   useEffect(() => {
      if (checkedRef.current || !active || !user?.id) return;
      checkedRef.current = true;
      const plainOpen = RESUME_PAGES.has(location.pathname) && !location.search && !location.state;
      if (!plainOpen || resumedToday(user.id)) return;
      markResumed(user.id);
      journey.go();
   }, [active, user?.id, location.pathname, location.search, location.state, journey]);

   // Visiting their next step themselves counts as today's resume.
   useEffect(() => {
      if (!user?.id) return;
      if (
         location.pathname === PRE_KYC_CONNECT_PATH ||
         location.pathname.startsWith('/onboarding/wallet') ||
         location.pathname.startsWith(ID_PATHS.onboarding)
      )
         markResumed(user.id);
   }, [location.pathname, user?.id]);

   const barHere =
      active && !hidden && !nextStepOnScreen && bottomNavVisible && location.pathname !== '/request-board' && Boolean(journey.step || isIdTrack);
   const next = useNextStep(barHere && !isIdTrack ? userId : null);
   const card = nextStepCard(next.read);
   const appLocale = useOptionalLocalization()?.locale;
   const language = appLocale === 'fil' ? 'fil' : 'en';
   const words = card ? nextStepWords(card, language, undefined, nextStepLocale(language, appLocale)) : null;
   // Closed: there is no next step, so no bar. Still being asked: no older words that change a moment later.
   // Repay draws the card itself, from the same answer.
   const barShown = barHere && next.settled && card?.turn !== 'none' && !(card && location.pathname === '/repay');
   useNextStepShown(barShown ? card : null, 'bar');

   const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
      dragRef.current = { startY: e.clientY, startOffset: offset, moved: false };
      suppressClickRef.current = false;
   };
   const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.abs(dy) < DRAG_THRESHOLD_PX) return;
      if (!drag.moved) {
         drag.moved = true;
         e.currentTarget.setPointerCapture(e.pointerId);
      }
      setOffset(clampOffset(drag.startOffset + dy));
   };
   const onPointerUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag?.moved) return;
      suppressClickRef.current = true;
      setOffset((current) => {
         saveOffset(current);
         return current;
      });
   };
   const onClick = (e: MouseEvent<HTMLButtonElement>) => {
      if (suppressClickRef.current) {
         suppressClickRef.current = false;
         return;
      }
      if (card) trackNextStepTap(card, 'bar');
      // Their turn: where the card's own button goes. Our turn: the screen that says where they are.
      if (card?.link === 'messenger') {
         const chat = messengerSupportLinkProps(`next_step_${card.step}`);
         chat.onClick(e as unknown as MouseEvent<HTMLAnchorElement>);
         if (!e.defaultPrevented) window.location.assign(chat.href);
         return;
      }
      if (card?.link) {
         window.location.assign(card.link);
         return;
      }
      journey.go();
   };

   // Signing out brings the bar back for the next sign-in.
   useEffect(() => {
      if (user) return;
      setHidden(false);
      try {
         window.sessionStorage.removeItem(HIDDEN_KEY);
      } catch {
         // ignore
      }
   }, [user]);

   const hide = () => {
      setHidden(true);
      try {
         window.sessionStorage.setItem(HIDDEN_KEY, '1');
      } catch {
         // ignore
      }
   };

   if (!barShown) return null;

   return (
      <div
         className="fixed left-1/2 z-40 w-[calc(100%-40px)] max-w-[400px] -translate-x-1/2"
         style={{ bottom: `calc(env(safe-area-inset-bottom, 0px) + ${118 - offset}px)` }}
      >
         <button
            className="relative flex w-full touch-none select-none items-center gap-3 rounded-[18px] bg-[#6b55f7] py-3 pl-9 pr-4 text-left text-white shadow-[0_6px_18px_rgba(107,85,247,0.35)] active:scale-[0.99]"
            onClick={onClick}
            onPointerCancel={onPointerUp}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            title="Drag to move"
            type="button"
         >
            <span aria-hidden="true" className="absolute left-1/2 top-1 h-1 w-8 -translate-x-1/2 rounded-full bg-white/40" />
            <span className="flex min-w-0 flex-1 flex-col">
               <span
                  className="text-[12px] font-semibold uppercase tracking-wide text-white/80"
                  data-i18n-skip={isIdTrack ? true : undefined}
               >
                  {isIdTrack ? journey.body : words ? words.turn : `Step ${journey.step} of 3 to your first loan`}
               </span>
               <span
                  className={words ? 'line-clamp-2 text-[16px] font-bold leading-5' : 'truncate text-[16px] font-bold'}
                  data-i18n-skip={isIdTrack ? true : undefined}
               >
                  {words ? words.title : journey.cta}
               </span>
            </span>
            <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
         </button>
         <button
            aria-label="Hide"
            className="absolute left-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-white/80 hover:bg-white/15"
            onClick={hide}
            type="button"
         >
            <X aria-hidden="true" className="size-4" strokeWidth={2.5} />
         </button>
      </div>
   );
}
