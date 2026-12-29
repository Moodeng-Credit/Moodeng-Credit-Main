import { useEffect, useState } from 'react';

import { usePreloadFilms } from '@/components/waiting/filmLoad';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';

import { playSuccess } from '@/lib/uiSounds';
import type { WalletSetupPhase } from '@/lib/web3/openfort';
import { ConfettiRain } from '@/views/dashboard/components/connectKit';

// The Instant Wallet being created, told as the hippo growing up: a baby with a coin (securing), a
// kid with a stack of coins (creating), a teen with a piggy bank (saving), then all grown up holding
// its new purple wallet (done) — so the few seconds of setup feel like progress, not a spinner.
//
// The real phases can jump (creating → done in a blink), so the picture steps up ONE stage at a
// time, at least STAGE_MS apart, until it catches up — every stage gets seen.
//
// Each stage is a film of its own: she does one small thing with her money, then waits in a tiny calm loop until the
// real phase moves on. She is drawn bigger at every age, and the scale on top of it glides.
const STAGES = [
   { film: WAIT_FILMS.walletBaby, scale: 0.84, alt: 'Baby hippo holding a coin' },
   { film: WAIT_FILMS.walletChild, scale: 0.9, alt: 'Young hippo holding a stack of coins' },
   { film: WAIT_FILMS.walletSaver, scale: 0.95, alt: 'Hippo saving a coin in a piggy bank' },
   { film: WAIT_FILMS.walletGrown, scale: 1, alt: 'Grown-up hippo holding its new wallet' }
] as const;
// All ages are on one sheet: fetched while they read the screen, before they press the button.
const FIRST_FILM = [WAIT_FILMS.walletBaby] as const;

const PHASE_STAGE: Record<WalletSetupPhase, number> = { securing: 0, creating: 1, saving: 2, done: 3 };
const STAGE_MS = 520;

export default function GrowingWalletHippo({ phase, idleSrc }: { phase: WalletSetupPhase | null; idleSrc: string }) {
   const target = phase ? PHASE_STAGE[phase] : -1;
   const [shown, setShown] = useState(-1);
   usePreloadFilms(FIRST_FILM, target === -1);

   // Back to idle (setup cancelled or failed): reset straight away.
   if (target === -1 && shown !== -1) setShown(-1);

   useEffect(() => {
      if (target <= shown) return undefined;
      const timer = window.setTimeout(() => setShown((current) => Math.min(target, current + 1)), shown === -1 ? 0 : STAGE_MS);
      return () => window.clearTimeout(timer);
   }, [target, shown]);

   const isGrown = shown === STAGES.length - 1;
   useEffect(() => {
      if (isGrown) playSuccess();
   }, [isGrown]);

   const stage = shown >= 0 ? STAGES[shown] : null;
   return (
      <div className="relative mb-md-3 flex h-36 w-full items-end justify-center">
         {isGrown ? <ConfettiRain /> : null}
         {stage ? (
            <div
               aria-label={stage.alt}
               className="relative h-full origin-bottom transition-transform duration-500 ease-out motion-reduce:transition-none"
               role="img"
               style={{ transform: `scale(${stage.scale})` }}
            >
               {/* The soft lilac glow. Not a drop shadow: on a moving film that shows its square edges in dark mode. */}
               <span
                  aria-hidden="true"
                  className="absolute -inset-x-16 -bottom-14 top-0 bg-[radial-gradient(closest-side,rgba(96,16,210,0.16),transparent)]"
               />
               <MoodengFilm box={{ height: '100%' }} scene={stage.film} />
            </div>
         ) : (
            <img
               alt="Moodeng wallet"
               className="h-28 w-auto max-w-[200px] object-contain drop-shadow-[0_18px_40px_rgba(96,16,210,0.22)]"
               src={idleSrc}
            />
         )}
      </div>
   );
}
