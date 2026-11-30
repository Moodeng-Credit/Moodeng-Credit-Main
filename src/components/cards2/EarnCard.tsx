import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import { Cards2Card, MoodengPose, PaintedHeader, PurpleButton, QuietButton } from '@/components/cards2/primitives';

// D1 "Earn with Moodeng" (cards v2): three steps done with a finger (each also works with a tap), then the
// link. 1) drag the paper plane from your phone to your friend's; 2) tap your friend's phone: the due day
// turns paid; 3) press the stamp onto the card: "+$X". 4) Your link, Copy, your REAL stamp card, Share.
// Every amount is the server's (get_my_interest_refunds: rewardUsd, bonusEvery, bonusUsd, stamps); step 3's
// card is an empty example card, step 4 shows theirs. No faces: phones stand in for people.

type Drag = { id: number; x: number; y: number; moved: boolean };

/** Drag a thing with a finger; a plain press counts as a tap. */
function useDragTap(onDrop: (dx: number, dy: number) => void, onTap: () => void) {
   const drag = useRef<Drag | null>(null);
   const eatClick = useRef(false);
   const [offset, setOffset] = useState<{ dx: number; dy: number } | null>(null);
   return {
      offset,
      handlers: {
         onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
            if (drag.current || (event.pointerType === 'mouse' && event.button !== 0)) return;
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
            try {
               event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
               // Synthetic events can't be captured: moves still arrive here.
            }
         },
         onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
            const d = drag.current;
            if (!d || d.id !== event.pointerId) return;
            const dx = event.clientX - d.x;
            const dy = event.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 6) d.moved = true;
            if (d.moved) setOffset({ dx, dy });
         },
         onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
            const d = drag.current;
            if (!d || d.id !== event.pointerId) return;
            drag.current = null;
            setOffset(null);
            if (d.moved) {
               eatClick.current = true;
               window.setTimeout(() => (eatClick.current = false), 300);
               if (event.type === 'pointerup') onDrop(event.clientX - d.x, event.clientY - d.y);
            }
         },
         onClick: () => {
            if (eatClick.current) {
               eatClick.current = false;
               return;
            }
            onTap();
         },
         onDragStart: (event: { preventDefault: () => void }) => event.preventDefault()
      }
   };
}

function StampCard({ filled, every, bonusUsd, label }: { filled: number; every: number; bonusUsd: number; label: string }) {
   return (
      <ol className="stamps" aria-label={label}>
         {Array.from({ length: every }, (_, index) =>
            index === every - 1 ? (
               <li key={index} className={`gift${index < filled ? ' on' : ''}`}>
                  <img src="/cards2/gift.webp" alt="" draggable={false} />
                  <b>+${bonusUsd}</b>
               </li>
            ) : (
               <li key={index} className={index < filled ? 'on' : undefined}>
                  <img src="/cards2/stamp.webp" alt="" draggable={false} />
               </li>
            )
         )}
      </ol>
   );
}

export type EarnCardProps = {
   copy: Cards2Copy;
   rewardUsd: number;
   bonusEvery: number;
   bonusUsd: number;
   /** Stamps on their current card (stampMath cardProgress().filled: one per friend who paid on time). */
   stamps: number;
   /** Their invite link; '' while the code loads. */
   link: string;
   onShare: () => void;
   /** Starting step (previews / tests). */
   initialStep?: 1 | 2 | 3 | 4;
};

export default function EarnCard({ copy, rewardUsd, bonusEvery, bonusUsd, stamps, link, onShare, initialStep = 1 }: EarnCardProps) {
   const [step, setStep] = useState<1 | 2 | 3 | 4>(initialStep);
   const [sent, setSent] = useState(false);
   const [paid, setPaid] = useState(false);
   const [stamped, setStamped] = useState(false);
   const [copied, setCopied] = useState(false);
   const every = Math.max(2, Math.floor(bonusEvery) || 10);
   const filled = Math.max(0, Math.min(every, Math.floor(stamps) || 0));

   const plane = useDragTap(
      (dx) => {
         if (dx > 60) setSent(true);
      },
      () => setSent(true)
   );
   const stamper = useDragTap(
      (dx, dy) => {
         if (dx < -30 || dy > 20) setStamped(true);
      },
      () => setStamped(true)
   );

   const next = () => setStep((current) => (current < 4 ? ((current + 1) as 2 | 3 | 4) : current));
   const back = () => setStep((current) => (current > 1 ? ((current - 1) as 1 | 2 | 3) : current));
   const copyLink = () => {
      if (!link) return;
      void navigator.clipboard
         ?.writeText(link)
         .then(() => setCopied(true))
         .catch(() => undefined);
   };

   return (
      <Cards2Card theme="earn" className="earn" aria-label={copy.earnTitle} data-step={String(step)} data-testid="cards2-earn">
         <PaintedHeader bg="bg-earn" title={step === 4 ? copy.linkTitle : copy.earnTitle}>
            <MoodengPose pose="h-plane" alt={copy.planeAlt} />
         </PaintedHeader>
         <div className="body">
            <div className="bar">
               <button type="button" className="bk" aria-label={copy.back} onClick={back}>
                  ‹
               </button>
               {step < 4 ? (
                  <div className="dots" role="img" aria-label={copy.stepAria(step, 3)}>
                     <i />
                     <i />
                     <i />
                  </div>
               ) : null}
            </div>

            <div className={`st s1${sent ? ' sent' : ''}`}>
               <div className="stg">
                  <span className="who me">
                     <img src="/cards2/phone.webp" alt="" draggable={false} />
                     <small>{copy.you}</small>
                  </span>
                  <svg className="arc" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true">
                     <path
                        d="M8 50C60 0 140 0 192 50"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeDasharray="2 9"
                        strokeLinecap="round"
                     />
                  </svg>
                  <button
                     type="button"
                     className={`plane${sent && !plane.offset ? ' fly' : ''}`}
                     aria-label={copy.sendLink}
                     data-testid="cards2-plane"
                     style={
                        plane.offset
                           ? { transform: `translate(${plane.offset.dx}px,${plane.offset.dy}px)` }
                           : sent
                             ? { transform: 'translate(170px,-6px)' }
                             : undefined
                     }
                     {...plane.handlers}
                  >
                     <img src="/cards2/plane.webp" alt="" draggable={false} />
                  </button>
                  <span className="who fr">
                     <img src="/cards2/phone.webp" alt="" draggable={false} />
                     <i className="heart" aria-hidden="true">
                        ♥
                     </i>
                     <small>{copy.friend}</small>
                  </span>
               </div>
               <p className="cap">{copy.sendLink}</p>
            </div>

            <div className={`st s2${paid ? ' paid' : ''}`}>
               <div className="stg">
                  <button
                     type="button"
                     className="who fr tapme"
                     aria-label={copy.friendPays}
                     onClick={() => setPaid(true)}
                     data-testid="cards2-friend-pays"
                  >
                     <img src="/cards2/phone.webp" alt="" draggable={false} />
                     <small>{copy.friend}</small>
                  </button>
                  <span className="fly" aria-hidden="true">
                     ✓
                  </span>
                  <span className="cal" aria-hidden="true">
                     {Array.from({ length: 7 }, (_, index) => (
                        <i key={index} />
                     ))}
                     <i className="due" />
                  </span>
               </div>
               <p className="cap">{copy.friendPays}</p>
            </div>

            <div className={`st s3${stamped ? ' stamped' : ''}`}>
               <div className="stg col">
                  <StampCard filled={stamped ? 1 : 0} every={every} bonusUsd={bonusUsd} label={copy.youGet(rewardUsd)} />
                  <button
                     type="button"
                     className="stamper"
                     aria-label={copy.youGet(rewardUsd)}
                     data-testid="cards2-stamper"
                     style={
                        stamper.offset
                           ? { transform: `translate(${stamper.offset.dx}px,${stamper.offset.dy}px) rotate(-12deg)` }
                           : undefined
                     }
                     {...stamper.handlers}
                  >
                     <img src="/cards2/stamp.webp" alt="" draggable={false} />
                  </button>
                  <span className="plus2" aria-hidden="true">
                     +${rewardUsd}
                  </span>
               </div>
               <p className="cap">{copy.youGet(rewardUsd)}</p>
            </div>

            <div className="st s4">
               <div className="linkbox">
                  <span className="url" data-testid="cards2-link">
                     {link}
                  </span>
                  <button type="button" className={`copy${copied ? ' done' : ''}`} onClick={copyLink} disabled={!link}>
                     {copied ? copy.copied : copy.copy}
                  </button>
               </div>
               <p className="line sm">{copy.perFriend(rewardUsd)}</p>
               <StampCard filled={filled} every={every} bonusUsd={bonusUsd} label={copy.fullCard(every, bonusUsd)} />
               <p className="line sm">{copy.fullCard(every, bonusUsd)}</p>
            </div>

            <div className="ft">
               {step < 3 ? (
                  <PurpleButton onClick={next}>{copy.next}</PurpleButton>
               ) : step === 3 ? (
                  <PurpleButton onClick={next}>{copy.getLink}</PurpleButton>
               ) : (
                  <>
                     <PurpleButton onClick={onShare} disabled={!link} data-testid="cards2-share">
                        {copy.share}
                     </PurpleButton>
                     <QuietButton onClick={() => setStep(1)}>{copy.done}</QuietButton>
                  </>
               )}
            </div>
         </div>
      </Cards2Card>
   );
}
