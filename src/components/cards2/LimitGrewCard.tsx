import { type CSSProperties, useEffect, useRef, useState } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import {
   Cards2Card,
   MoodengPose,
   PaintedHeader,
   prefersReducedMotion,
   PriceTag,
   PurpleButton,
   QuietButton
} from '@/components/cards2/primitives';
import GrowingLimitDial from '@/components/limitDial/GrowingLimitDial';
import { dialUsd } from '@/components/limitDial/limitDialMath';

// A1 "Your limit grew" (cards v2). Two states, both from the claim card's own data (LimitClaimCard view):
//   claim    a raise waits: "You earned a limit increase", ONE purple "Claim". Moodeng waits on the pink
//            block with "+$?" on the price tag (how much is only shown after the tap), and the line under her is
//            full at the limit they have.
//   claimed  after the tap, from the server's answer (claim_limit_increase): she hops onto the yellow block, the tag
//            says how much, and the line moves back to where the old limit sits and forward to its end, which is the new
//            limit; the number counts with it (design "credit line dial", 2026-12-22). Never how high it can go. Confetti
//            falls once. Then ONE step: "Request a new loan" (onRequest: they can ask right now; the loan form itself
//            asks for any missing papers), with a quiet "Later". When they can't ask right now (a loan is open),
//            "Nice" closes the card as before.
// The design's "Loan paid back!" headline is not used: a raise can also come from a spin or the game.

export type LimitGrewView =
   | { kind: 'claim'; title: string; button: string; busy: boolean; error: string | null }
   | { kind: 'claimed'; from: number | null; to: number; line: string };

const CONFETTI = ['#6b55f7', '#ffd34d', '#34a853', '#ff8fb8', '#4492f1'];
/** The confetti waits until the line has nearly reached its end. */
const CONFETTI_WAIT_S = 0.9;

export default function LimitGrewCard({
   view,
   current = null,
   copy,
   onClaim,
   onNice,
   onRequest = null,
   className = ''
}: {
   view: LimitGrewView;
   /** The limit they have before the tap; null = not known, the line shows without a number. */
   current?: number | null;
   copy: Cards2Copy;
   onClaim: () => void;
   onNice: () => void;
   /** Opens the loan form; null = they can't request right now, so the card only closes. */
   onRequest?: (() => void) | null;
   className?: string;
}) {
   const claimed = view.kind === 'claimed';
   // The moment plays once, right after the claim answered: the end state at once with reduced motion, or when the
   // card is opened already claimed.
   const still = useRef(claimed || prefersReducedMotion()).current;
   const [on, setOn] = useState(claimed);
   const timer = useRef(0);
   useEffect(() => {
      if (!claimed) return;
      if (still) {
         setOn(true);
         return;
      }
      timer.current = window.setTimeout(() => setOn(true), 60);
      return () => window.clearTimeout(timer.current);
   }, [claimed, still]);
   const raise = view.kind === 'claimed' && view.from !== null ? `+${dialUsd(view.to - view.from)}` : null;

   return (
      <div className={className}>
         <Cards2Card
            theme="steps"
            on={claimed && on}
            className={still ? 'grow still' : 'grow'}
            aria-label={copy.yourLimit}
            data-testid={claimed ? 'limit-claim-done' : 'limit-claim-card'}
            data-state={claimed ? (on ? 'after' : 'claimed') : 'claim'}
         >
            {claimed ? (
               <div className="confetti" aria-hidden="true">
                  {Array.from({ length: 18 }, (_, index) => (
                     <i
                        key={index}
                        style={
                           {
                              ['--x' as string]: `${(index * 53) % 100}%`,
                              ['--c' as string]: CONFETTI[index % CONFETTI.length],
                              ['--r' as string]: `${(index * 37) % 180}deg`,
                              ['--d' as string]: `${(CONFETTI_WAIT_S + (index % 6) * 0.08).toFixed(2)}s`
                           } as CSSProperties
                        }
                     />
                  ))}
               </div>
            ) : null}
            <PaintedHeader bg="bg-steps" title={claimed ? copy.limitGrew : view.title}>
               <div className="stage">
                  <img src="/cards2/blocks.webp" className="blocks" alt="" draggable={false} />
                  <div className="hopper">
                     <MoodengPose pose="hop-1" alt={copy.hopAlt} className="f1" />
                     <MoodengPose pose="hop-2" className="f2" />
                     <MoodengPose pose="hop-3" className="f3" />
                  </div>
               </div>
               {claimed && raise === null ? null : (
                  // The tag swings its number in when the raise lands (a new key, so the change fades in once).
                  <div className="growtag" key={raise ?? 'waiting'}>
                     <PriceTag big={raise ?? '+$?'} className="tag small" />
                  </div>
               )}
            </PaintedHeader>
            <div className="body">
               <GrowingLimitDial
                  label={copy.yourLimit}
                  doneLabel={copy.limitIs}
                  current={current}
                  from={view.kind === 'claimed' ? view.from : null}
                  to={view.kind === 'claimed' ? view.to : null}
                  play={claimed && on}
                  still={still}
               />
               {view.kind === 'claimed' ? (
                  <>
                     <p className="sr-only" role="status">
                        {view.line}
                     </p>
                     <p className="line">{copy.limitNow}</p>
                     <div className="ft">
                        {onRequest ? (
                           <>
                              <PurpleButton onClick={onRequest} data-testid="limit-claim-request">
                                 {copy.requestLoan}
                              </PurpleButton>
                              <QuietButton onClick={onNice} data-testid="cards2-nice">
                                 {copy.later}
                              </QuietButton>
                           </>
                        ) : (
                           <PurpleButton onClick={onNice} data-testid="cards2-nice">
                              {copy.nice}
                           </PurpleButton>
                        )}
                     </div>
                  </>
               ) : (
                  <>
                     <div className="ft">
                        <PurpleButton disabled={view.busy} onClick={onClaim} data-testid="limit-claim-button">
                           {view.button}
                        </PurpleButton>
                     </div>
                     {view.error ? (
                        <p role="alert" className="line sm">
                           {view.error}
                        </p>
                     ) : null}
                  </>
               )}
            </div>
         </Cards2Card>
      </div>
   );
}
