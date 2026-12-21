import { useState } from 'react';

import { cards2Copy } from '@/components/cards2/copy';
import LimitGrewCard from '@/components/cards2/LimitGrewCard';

import { useBorrowAgain } from '@/hooks/useBorrowAgain';
import { useLimitCeilingState } from '@/hooks/useLimitCeiling';
import { useClaimLimitIncrease, useLimitClaims } from '@/hooks/useLimitClaims';

import { useLocalization } from '@/i18n';
import {
   afterClaimAnswer,
   getLimitClaimCardView,
   LimitClaimProof,
   type LimitClaimWait,
   LimitClaimWaiting
} from '@/views/dashboard-v2/components/LimitClaimCard';
import ShareWinButton, { ShareWinCard } from '@/views/shareWins/ShareWinButton';

// Cards v2 (switch cards_v2) look of the limit claim card: the same data path as LimitClaimCard (the server's
// total waiting, ONE "Claim" tap, the limit the server answered), drawn as card A1. The old number on
// the sign is the server's answer minus what it claimed; nothing is worked out here. Their own top (the path)
// only once their ceiling is known.
// After the tap: "Request a new loan" when a request would be taken right now (public.my_borrow_again). Any missing
// papers are asked by the loan form itself (papers step), never here (George, 2026-12-17).

/** The loan form, opened on the request board with fresh numbers (a full load: the new limit is read again). */
const LOAN_FORM_HREF = '/request-board?applyLoan=1';

export default function LimitClaimCardV2({
   enabled = true,
   className = '',
   shareCard = false
}: {
   enabled?: boolean;
   className?: string;
   /** +$1 rule (spec design-plus-one §4): the share block instead of the quiet link once claimed. */
   shareCard?: boolean;
}) {
   const { locale } = useLocalization();
   const { claims } = useLimitClaims(enabled);
   const claim = useClaimLimitIncrease();
   const { ceiling, known } = useLimitCeilingState(enabled);
   const [result, setResult] = useState<{ claimed: number; newLimit: number } | null>(null);
   const [answer, setAnswer] = useState<{ claimedLimit: number | null; wait: LimitClaimWait | null }>({ claimedLimit: null, wait: null });
   const [closed, setClosed] = useState(false);

   const view = getLimitClaimCardView({
      total: claims.total,
      claimedLimit: result?.newLimit ?? null,
      wait: answer.wait,
      proof: claims.proof ?? null,
      parts: claims.parts ?? null,
      busy: claim.isPending,
      failed: claim.isError,
      locale
   });
   // Asked while the raise still waits, so the button is right the moment the card turns (a claim only adds room).
   const canRequest =
      useBorrowAgain({ enabled: enabled && (view.kind === 'claim' || view.kind === 'claimed'), loanId: 'claim-card' }) !== null;
   if (view.kind === 'none' || (view.kind === 'claimed' && closed)) return null;
   // The raise waits (overdue, paused, the ceiling…): the same plain words as the card above (no v2 drawing for it).
   if (view.kind === 'waiting') return <LimitClaimWaiting className={className} line={view.line} title={view.title} />;
   // No income proof on file: the same plain card with its one button to /documents.
   if (view.kind === 'proof') return <LimitClaimProof className={className} view={view} />;
   const copy = cards2Copy(locale);

   const onClaim = () => {
      if (claim.isPending) return;
      claim.mutate(undefined, {
         // Nothing claimed (already claimed elsewhere, or it waits): no celebration (the card closes, or says why it waits).
         onSuccess: (got) => {
            const next = afterClaimAnswer(answer, got);
            setAnswer(next);
            if (got && got.claimed > 0 && got.newLimit !== null) {
               setResult({ claimed: got.claimed, newLimit: got.newLimit });
               setClosed(false);
            }
         }
      });
   };

   const from = result && result.newLimit - result.claimed > 0 ? result.newLimit - result.claimed : null;
   return (
      <>
         <LimitGrewCard
            className={className}
            copy={copy}
            top={known && ceiling ? ceiling.ceiling : null}
            onClaim={onClaim}
            onNice={() => setClosed(true)}
            onRequest={canRequest ? () => window.location.assign(LOAN_FORM_HREF) : null}
            view={
               view.kind === 'claim'
                  ? { kind: 'claim', title: view.title, button: view.button, busy: view.busy, error: view.error }
                  : { kind: 'claimed', from, to: result?.newLimit ?? 0, line: view.line }
            }
         />
         {/* share_wins: "Share my win" (Moodeng grew) under the card once claimed; nothing when the switch is off. */}
         {view.kind === 'claimed' ? (
            shareCard ? (
               <ShareWinCard enabled={enabled} className={className} />
            ) : (
               <ShareWinButton moment={{ kind: 'grew' }} enabled={enabled} />
            )
         ) : null}
      </>
   );
}
