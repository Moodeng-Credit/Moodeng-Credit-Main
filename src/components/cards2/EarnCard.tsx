import { useEffect, useRef, useState } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import {
   Cards2Card,
   MoodengPose,
   PaintedHeader,
   prefersReducedMotion,
   PurpleButton,
   QuietButton,
   usePlayOnce
} from '@/components/cards2/primitives';
import type { ShareOutcome } from '@/components/cards2/shareInvite';

import type { PandesalInvite } from '@/views/referral/inviteRewardCopy';

// D1 "Earn with Moodeng" (cards v2; owner feedback 2026-11-30: no drag games). A short explainer that PLAYS
// BY ITSELF: 1) the paper plane flies from "You" to "Friend"; 2) the friend's calendar ticks ("Your friend
// borrows and pays on time"); 3) the stamp lands with the real amount. Each step plays once when shown, the
// dots / Next / back move between steps, a tap on the picture replays it; reduced motion shows the end
// frames. The ONE real action is "Share my link" (last step; "Share now" from the first steps): the device
// share sheet, else the link is copied ("Copied"). Nothing hints at an action that does nothing.
// Every amount is the server's (get_my_interest_refunds: rewardUsd, bonusEvery, bonusUsd, stamps).
// invite_reward = pandesal (20261201110000): `pandesal` gives the amounts in Pandesal; without it, unchanged.

type Step = 1 | 2 | 3 | 4;
const STEPS = 3;
/** A beat after a step shows before it plays. */
const PLAY_DELAY_MS = 350;

function StampCard({
   filled,
   every,
   bonusUsd,
   label,
   bonusLabel
}: {
   filled: number;
   every: number;
   bonusUsd: number;
   label: string;
   bonusLabel?: string;
}) {
   return (
      <ol className="stamps" aria-label={label}>
         {Array.from({ length: every }, (_, index) =>
            index === every - 1 ? (
               <li key={index} className={`gift${index < filled ? ' on' : ''}`}>
                  <img src="/cards2/gift.webp" alt="" draggable={false} />
                  <b>{bonusLabel ?? `+$${bonusUsd}`}</b>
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
   /** Their invite link; '' while the code loads (sharing waits for it). */
   link: string;
   /** Opens the share sheet (shareInvite). */
   onShare: () => Promise<ShareOutcome>;
   /** Called once the link is known, so the share picture is ready before the tap (shareInvite prepareShareImage). */
   onPrepare?: () => void;
   /** Starting step (previews / tests). */
   initialStep?: Step;
   /** invite_reward = pandesal: amounts in Pandesal; null = cash, unchanged. */
   pandesal?: PandesalInvite | null;
};

export default function EarnCard({
   copy,
   rewardUsd,
   bonusEvery,
   bonusUsd,
   stamps,
   link,
   onShare,
   onPrepare,
   initialStep = 1,
   pandesal = null
}: EarnCardProps) {
   const youGet = pandesal ? copy.youGetPdl(pandesal.perFriend) : copy.youGet(rewardUsd);
   const perFriend = pandesal ? copy.perFriendPdl(pandesal.perFriend) : copy.perFriend(rewardUsd);
   const giftLabel = pandesal ? `+${pandesal.bonus}` : undefined;
   const [step, setStep] = useState<Step>(initialStep);
   // `run` counts plays of the current step: a new step or a replay tap starts a new one.
   const [run, setRun] = useState(0);
   const [played, setPlayed] = useState(false);
   const [shareNote, setShareNote] = useState<string | null>(null);
   const [sharing, setSharing] = useState(false);
   const every = Math.max(2, Math.floor(bonusEvery) || 10);
   const filled = Math.max(0, Math.min(every, Math.floor(stamps) || 0));
   const fullCard = pandesal ? copy.fullCardPdl(every, pandesal.bonus) : copy.fullCard(every, bonusUsd);

   // The first step waits until the card is seen (below the fold on the paid screen it would play unseen).
   const cardRef = useRef<HTMLElement | null>(null);
   const seen = usePlayOnce(cardRef);
   useEffect(() => {
      setPlayed(false);
      if (!seen) return;
      if (prefersReducedMotion()) {
         setPlayed(true);
         return;
      }
      const timer = window.setTimeout(() => setPlayed(true), PLAY_DELAY_MS);
      return () => window.clearTimeout(timer);
   }, [step, run, seen]);

   useEffect(() => {
      if (link) onPrepare?.();
      // Once per link.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [link]);

   const go = (next: Step) => {
      setStep(next);
      setRun((n) => n + 1);
   };
   const replay = () => setRun((n) => n + 1);
   const share = async () => {
      if (!link || sharing) return;
      setSharing(true);
      setShareNote(null);
      const outcome = await onShare();
      setSharing(false);
      if (outcome === 'copied') setShareNote(copy.copied);
      // No share sheet and no clipboard (some in-app browsers): show the link to copy by hand, never nothing.
      if (outcome === 'failed') {
         setStep(4);
         setShareNote(copy.copyLinkAbove);
      }
   };

   const s1 = step === 1 && played;
   const s2 = step === 2 && played;
   const s3 = step === 3 && played;

   return (
      <Cards2Card
         cardRef={cardRef}
         theme="earn"
         className="earn auto"
         aria-label={copy.earnTitle}
         data-step={String(step)}
         data-played={played ? 'yes' : 'no'}
         data-testid="cards2-earn"
      >
         <PaintedHeader bg="bg-earn" title={step === 4 ? copy.linkTitle : copy.earnTitle}>
            <MoodengPose pose="h-plane" alt={copy.planeAlt} />
         </PaintedHeader>
         <div className="body">
            <div className="bar">
               {step > 1 ? (
                  <button type="button" className="bk" aria-label={copy.back} onClick={() => go((step - 1) as Step)}>
                     ‹
                  </button>
               ) : null}
               {step <= STEPS ? (
                  <div className="dots" role="group" aria-label={copy.stepAria(step, STEPS)}>
                     {[1, 2, 3].map((n) => (
                        <button
                           key={n}
                           type="button"
                           className={`dot${n <= step ? ' on' : ''}`}
                           aria-label={copy.stepAria(n, STEPS)}
                           aria-current={n === step ? 'step' : undefined}
                           onClick={() => go(n as Step)}
                        />
                     ))}
                  </div>
               ) : null}
            </div>

            {/* The pictures: a tap replays the step (the only thing a tap here does). */}
            <div className={`st s1${s1 ? ' sent' : ''}`}>
               <div className="stg" onClick={replay} data-testid="cards2-stage-1">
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
                  <span className="plane" aria-hidden="true">
                     <img src="/cards2/plane.webp" alt="" draggable={false} />
                  </span>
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

            <div className={`st s2${s2 ? ' paid' : ''}`}>
               <div className="stg" onClick={replay} data-testid="cards2-stage-2">
                  <span className="who fr">
                     <img src="/cards2/phone.webp" alt="" draggable={false} />
                     <small>{copy.friend}</small>
                  </span>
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

            <div className={`st s3${s3 ? ' stamped' : ''}`}>
               <div className="stg col" onClick={replay} data-testid="cards2-stage-3">
                  <StampCard filled={s3 ? 1 : 0} every={every} bonusUsd={bonusUsd} label={youGet} bonusLabel={giftLabel} />
                  <span className="stamper" aria-hidden="true">
                     <img src="/cards2/stamp.webp" alt="" draggable={false} />
                  </span>
                  <span className="plus2" aria-hidden="true">
                     {pandesal ? `+${pandesal.perFriend}` : `+$${rewardUsd}`}
                  </span>
               </div>
               <p className="cap">{youGet}</p>
            </div>

            <div className="st s4">
               <div className="linkbox">
                  <span className="url" data-testid="cards2-link">
                     {link}
                  </span>
               </div>
               <p className="line sm">{perFriend}</p>
               <StampCard filled={filled} every={every} bonusUsd={bonusUsd} label={fullCard} bonusLabel={giftLabel} />
               <p className="line sm">{fullCard}</p>
            </div>

            <div className="ft">
               {step <= STEPS ? (
                  <>
                     <PurpleButton onClick={() => go((step + 1) as Step)} data-testid="cards2-next">
                        {copy.next}
                     </PurpleButton>
                     <QuietButton onClick={() => void share()} disabled={!link || sharing} data-testid="cards2-share-now">
                        {copy.shareNow}
                     </QuietButton>
                  </>
               ) : (
                  <>
                     <PurpleButton onClick={() => void share()} disabled={!link || sharing} data-testid="cards2-share">
                        {copy.shareMyLink}
                     </PurpleButton>
                     <QuietButton onClick={() => go(1)}>{copy.watchAgain}</QuietButton>
                  </>
               )}
               {shareNote ? (
                  <p className="line sm" role="status" data-testid="cards2-share-note">
                     {shareNote}
                  </p>
               ) : null}
            </div>
         </div>
      </Cards2Card>
   );
}
