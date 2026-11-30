import { useRef } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import {
   BoostsBar,
   Cards2Card,
   MoodengPose,
   PaintedHeader,
   PathProgress,
   PurpleButton,
   QuietButton,
   usePlayOnce,
   WoodenSign
} from '@/components/cards2/primitives';

// A2 / B4 "There's more to unlock" (cards v2): at their OWN top (DashboardV2 `atCeiling`). Clouds drift in,
// the sun breaks through, the clouds part on painted taller steps far away (no amounts on them) and the
// headline turns from "You made it to your top!" to "There's more to unlock". Plays once when seen; reduced
// motion = the end state. The Boosts bar shows banked boosts only when the server sends more than 0.
// `steps` (A2): she stands on the yellow block; `flag` (B4): she holds a flag on the hilltop.

export default function AtTopCard({
   copy,
   variant,
   limit,
   banked,
   showIncome,
   onIncome,
   onLater,
   className = ''
}: {
   copy: Cards2Copy;
   variant: 'steps' | 'flag';
   /** Their limit = their top right now. */
   limit: number;
   /** Banked boosts from the server; 0 (or unknown) hides the bar. */
   banked: number;
   /** Offer "Show my income" (the same place today's card offers the proof link). */
   showIncome: boolean;
   onIncome: () => void;
   onLater: () => void;
   className?: string;
}) {
   const ref = useRef<HTMLElement | null>(null);
   const on = usePlayOnce(ref);
   const boosts = banked > 0 ? Math.floor(banked) : 0;
   return (
      <div className={className}>
         <Cards2Card
            cardRef={ref}
            theme="top"
            on={on}
            className={variant === 'steps' ? 'grow topper' : 'attop topper'}
            aria-label={copy.yourLimit}
            data-testid="cards2-at-top"
            data-variant={variant}
         >
            <PaintedHeader
               bg="bg-top"
               bubble={
                  <div className="say swap">
                     <span className="h1">
                        <b>{copy.reachedTop}</b>
                     </span>
                     <span className="h2">
                        <b>{copy.moreToUnlock}</b>
                     </span>
                     <small>{copy.forNow(limit)}</small>
                  </div>
               }
            >
               <span className="far" aria-hidden="true">
                  <img src="/cards2/far-steps.webp" alt="" draggable={false} />
               </span>
               <span className="dim" aria-hidden="true" />
               <span className="sun" aria-hidden="true" />
               <span className="cl cl1" aria-hidden="true" />
               <span className="cl cl2" aria-hidden="true" />
               <span className="cl cl3" aria-hidden="true" />
               {variant === 'steps' ? (
                  <div className="stage">
                     <img src="/cards2/blocks.webp" className="blocks" alt="" draggable={false} />
                     <div className="hopper" style={{ transform: 'translate(88px,-52px)', animation: 'none' }}>
                        <MoodengPose pose="hop-3" alt={copy.topAlt} className="" style={{ opacity: 1 }} />
                     </div>
                  </div>
               ) : (
                  <MoodengPose pose="h-top" alt={copy.topAlt} />
               )}
               <WoodenSign label={copy.yourLimit} to={limit} style={{ width: 138, right: 8, bottom: 4 }} />
            </PaintedHeader>
            <div className="body">
               <PathProgress
                  start={Math.min(10, limit)}
                  from={limit}
                  to={limit}
                  top={limit}
                  moved
                  topWord={copy.top}
                  ariaLabel={copy.pathAria(limit, limit)}
               />
               <BoostsBar
                  count={boosts}
                  label={copy.boosts}
                  savedText={copy.saved(boosts)}
                  ariaLabel={copy.boostsAria(Math.min(boosts, 5), 5)}
               />
               {boosts > 0 ? <p className="line sm bline">{copy.boostsLine}</p> : null}
               {showIncome ? <p className="line sm">{copy.showIncomeLine}</p> : null}
               <div className="ft">
                  {showIncome ? (
                     <>
                        <PurpleButton onClick={onIncome} data-testid="cards2-show-income">
                           {copy.showIncome}
                        </PurpleButton>
                        <QuietButton onClick={onLater}>{copy.later}</QuietButton>
                     </>
                  ) : (
                     <PurpleButton onClick={onLater} data-testid="cards2-nice">
                        {copy.nice}
                     </PurpleButton>
                  )}
               </div>
            </div>
         </Cards2Card>
      </div>
   );
}
