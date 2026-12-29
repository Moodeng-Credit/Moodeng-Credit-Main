import { Component, type ComponentType, type ReactNode, useEffect, useRef, useState } from 'react';

import { ArrowLeft, Check, Loader2 } from 'lucide-react';
import { createPortal } from 'react-dom';

import { clarityEvent } from '@/lib/analytics/clarity';
import { loadWithRetry } from '@/lib/lazyPage';
import { WAIT_COPY, type WaitLang } from '@/lib/waiting/copy';
import { closeWaitGame, useWaitGame, waitGameNow, type WaitStage } from '@/lib/waiting/waitGame';

// The "Play while you wait" window: Shark Chomp over the page, while their papers are read underneath. Mounted once
// (main.tsx), outside every page, so the page below can go on by itself and the round is never cut off.

type Game = ComponentType<{ embedded?: boolean }>;
let game: Game | null = null;
/** Never the page loader: that one may reload the page for a new version, and a reload here would drop their upload. */
const loadGame = async (): Promise<Game> => {
   game ??= (await loadWithRetry(() => import('@/app/chomp/page'))).default;
   return game;
};

const historyMark = () => (window.history.state as { waitGame?: unknown } | null)?.waitGame === true;

/** The phone's Back closes the game and nothing else: the page below never hears of it (sign-up would go a card back). */
function useBackClosesGame(open: boolean) {
   const ours = useRef(false);
   const openedAt = useRef('');
   // The page below went to another address meanwhile (it does that by itself after a good read): then Back is its own.
   const moved = useRef(false);
   useEffect(() => {
      const onPop = (event: PopStateEvent) => {
         if (ours.current) {
            ours.current = false;
            event.stopImmediatePropagation();
            return;
         }
         if (!waitGameNow().open) return;
         if (!moved.current && window.location.href === openedAt.current && !historyMark()) event.stopImmediatePropagation();
         closeWaitGame();
      };
      window.addEventListener('popstate', onPop, true);
      return () => window.removeEventListener('popstate', onPop, true);
   }, []);
   useEffect(() => {
      if (!open) return undefined;
      openedAt.current = window.location.href;
      window.history.pushState({ ...(window.history.state as object | null), waitGame: true }, '');
      moved.current = false;
      const look = window.setInterval(() => (moved.current ||= !historyMark()), 300);
      return () => {
         window.clearInterval(look);
         // Closed with the button: take our own history entry away again, unseen. (Closed with Back: it is gone already.)
         if (!historyMark()) return;
         ours.current = true;
         window.setTimeout(() => (ours.current = false), 1000);
         window.history.back();
      };
   }, [open]);
}

class GameBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
   state = { failed: false };
   static getDerivedStateFromError() {
      return { failed: true };
   }
   render() {
      return this.state.failed ? this.props.fallback : this.props.children;
   }
}

function WaitGameWindow({ stage, lang }: { stage: WaitStage; lang: WaitLang }) {
   const box = useRef<HTMLDivElement>(null);
   const [shown, setShown] = useState<Game | null>(() => game);
   const Shown = shown;
   const [failed, setFailed] = useState(false);

   useEffect(() => {
      clarityEvent('wait_game_open');
      let gone = false;
      loadGame().then(
         (loaded) => !gone && setShown(() => loaded),
         () => !gone && setFailed(true)
      );
      return () => {
         gone = true;
      };
   }, []);

   // The page below cannot be tapped or tabbed into while the game is on top; focus comes back to it after.
   useEffect(() => {
      const mine = box.current;
      const before = document.activeElement as HTMLElement | null;
      const others = Array.from(document.body.children).filter((el) => el !== mine && !el.hasAttribute('inert'));
      others.forEach((el) => el.setAttribute('inert', ''));
      mine?.focus({ preventScroll: true });
      const onKey = (event: KeyboardEvent) => {
         if (event.key !== 'Escape') return;
         // Only the game closes, never the form below it.
         event.preventDefault();
         event.stopImmediatePropagation();
         closeWaitGame();
      };
      window.addEventListener('keydown', onKey, true);
      return () => {
         window.removeEventListener('keydown', onKey, true);
         others.forEach((el) => el.removeAttribute('inert'));
         if (before?.isConnected) before.focus({ preventScroll: true });
      };
   }, []);

   const noGame = <p className="m-auto px-6 text-center text-[17px] font-semibold text-[#594d65]">{WAIT_COPY.noGame[lang]}</p>;
   return createPortal(
      <div
         aria-label={WAIT_COPY.play[lang]}
         aria-modal="true"
         className="pointer-events-auto fixed inset-0 z-[1200] flex flex-col bg-[#f8f1ff] text-[#594d65] outline-none"
         data-testid="wait-game"
         ref={box}
         role="dialog"
         tabIndex={-1}
      >
         {/* Always the same height, so nothing in the round moves when the read ends. */}
         <div
            className="flex shrink-0 items-center gap-2 bg-white px-3 pb-2 shadow-sm"
            style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}
         >
            {stage === 'reading' ? (
               <>
                  <button
                     className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-full px-3 text-[15px] font-bold text-[#6b55f7]"
                     onClick={closeWaitGame}
                     type="button"
                  >
                     <ArrowLeft aria-hidden="true" className="size-5" />
                     <span>{WAIT_COPY.close[lang]}</span>
                  </button>
                  <span className="flex min-w-0 flex-1 items-center justify-end gap-2 text-[14px] font-semibold leading-[18px]">
                     <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-[#7661f9] motion-reduce:animate-none" />
                     <span aria-hidden="true">{WAIT_COPY.still[lang]}</span>
                  </span>
               </>
            ) : (
               <button
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#7661f9] px-4 text-[16px] font-bold text-white"
                  onClick={closeWaitGame}
                  type="button"
               >
                  {stage === 'ready' ? (
                     <Check aria-hidden="true" className="size-5" strokeWidth={3} />
                  ) : (
                     <ArrowLeft aria-hidden="true" className="size-5" />
                  )}
                  <span>{WAIT_COPY[stage][lang]}</span>
               </button>
            )}
            <span aria-live="polite" className="sr-only" role="status">
               {WAIT_COPY[stage === 'reading' ? 'still' : stage][lang]}
            </span>
         </div>
         <div className="relative flex min-h-0 flex-1">
            {failed ? (
               noGame
            ) : Shown ? (
               <GameBoundary fallback={noGame}>
                  <Shown embedded />
               </GameBoundary>
            ) : (
               <p className="m-auto px-6 text-center text-[17px] font-semibold" role="status">
                  {WAIT_COPY.opening[lang]}
               </p>
            )}
         </div>
      </div>,
      document.body
   );
}

export default function WaitGameHost() {
   const { open, stage, lang } = useWaitGame();
   useBackClosesGame(open);
   return open ? <WaitGameWindow lang={lang} stage={stage} /> : null;
}
