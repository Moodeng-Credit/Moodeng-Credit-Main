import { type CSSProperties, useEffect, useRef, useState } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import {
   Cards2Card,
   MoodengPose,
   PaintedHeader,
   PathProgress,
   prefersReducedMotion,
   PriceTag,
   PurpleButton,
   QuietButton,
   WoodenSign
} from '@/components/cards2/primitives';

// A1 "Your limit grew" (cards v2). Two states, both from the claim card's own data (LimitClaimCard view):
//   claim    a raise waits: "You earned a limit increase", ONE purple "Claim". Moodeng waits on the pink
//            block with "+$?" on the price tag (how much is only shown after the tap).
//   claimed  after the tap, from the server's answer (claim_limit_increase): she hops onto the yellow block
//            and the old number on the wooden sign is pushed out by the new one, once. The dotted path walks
//            to the new number when their own top is known. Confetti falls once. Then ONE step: "Request a new
//            loan" (onRequest: they can ask right now; the loan form itself asks for any missing papers), with a
//            quiet "Later". When they can't ask right now (a loan is open), "Nice" closes the card as before.
// The design's "Loan paid back!" headline is not used: a raise can also come from a spin or the game.

export type LimitGrewView =
   | { kind: 'claim'; title: string; button: string; busy: boolean; error: string | null }
   | { kind: 'claimed'; from: number | null; to: number; line: string };

/** The lowest limit anyone holds: where the path starts. */
const PATH_START = 10;

const CONFETTI = ['#6b55f7', '#ffd34d', '#34a853', '#ff8fb8', '#4492f1'];

export default function LimitGrewCard({
   view,
   top,
   copy,
   onClaim,
   onNice,
   onRequest = null,
   className = ''
}: {
   view: LimitGrewView;
   /** Their OWN top (ceiling), only when known; null = no path. */
   top: number | null;
   copy: Cards2Copy;
   onClaim: () => void;
   onNice: () => void;
   /** Opens the loan form; null = they can't request right now, so the card only closes. */
   onRequest?: (() => void) | null;
   className?: string;
}) {
   const claimed = view.kind === 'claimed';
   // The hop and the push play once, right after the claim answered (end state at once with reduced motion).
   const [on, setOn] = useState(false);
   const timer = useRef(0);
   useEffect(() => {
      if (!claimed) return;
      if (prefersReducedMotion()) {
         setOn(true);
         return;
      }
      timer.current = window.setTimeout(() => setOn(true), 60);
      return () => window.clearTimeout(timer.current);
   }, [claimed]);

   return (
      <div className={className}>
         <Cards2Card
            theme="steps"
            on={claimed && on}
            className="grow"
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
                              ['--d' as string]: `${(index % 6) * 0.08}s`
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
               {view.kind === 'claimed' ? (
                  <WoodenSign label={copy.yourLimit} from={view.from} to={view.to} style={{ width: 138, right: 6, bottom: 4 }} />
               ) : (
                  <div style={{ position: 'absolute', right: 2, bottom: 26, zIndex: 4 }}>
                     <PriceTag big="+$?" className="tag small" />
                  </div>
               )}
            </PaintedHeader>
            <div className="body">
               {view.kind === 'claimed' ? (
                  <>
                     <p className="sr-only">{view.line}</p>
                     {view.from != null ? (
                        <PathProgress
                           start={Math.min(PATH_START, view.from)}
                           from={view.from}
                           to={view.to}
                           top={top}
                           moved={on}
                           topWord={copy.top}
                           ariaLabel={copy.pathAria(view.to, top ?? view.to)}
                        />
                     ) : null}
                     <p className="line">{copy.growsAgain}</p>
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
