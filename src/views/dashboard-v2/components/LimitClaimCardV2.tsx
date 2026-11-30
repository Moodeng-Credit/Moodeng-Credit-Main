import { useState } from 'react';

import { cards2Copy } from '@/components/cards2/copy';
import LimitGrewCard from '@/components/cards2/LimitGrewCard';

import { useLimitCeilingState } from '@/hooks/useLimitCeiling';
import { useClaimLimitIncrease, useLimitClaims } from '@/hooks/useLimitClaims';

import { useLocalization } from '@/i18n';
import { getLimitClaimCardView } from '@/views/dashboard-v2/components/LimitClaimCard';

// Cards v2 (VITE_CARDS_V2) look of the limit claim card: the same data path as LimitClaimCard (the server's
// total waiting, ONE "Claim +$X" tap, the limit the server answered), drawn as card A1. The old number on
// the sign is the server's answer minus what it claimed; nothing is worked out here. Their own top (the path)
// only once their ceiling is known.

export default function LimitClaimCardV2({ enabled = true, className = '' }: { enabled?: boolean; className?: string }) {
   const { locale } = useLocalization();
   const { claims } = useLimitClaims(enabled);
   const claim = useClaimLimitIncrease();
   const { ceiling, known } = useLimitCeilingState(enabled);
   const [result, setResult] = useState<{ claimed: number; newLimit: number } | null>(null);
   const [closed, setClosed] = useState(false);

   const view = getLimitClaimCardView({
      total: claims.total,
      claimedLimit: result?.newLimit ?? null,
      busy: claim.isPending,
      failed: claim.isError,
      locale
   });
   if (view.kind === 'none' || (view.kind === 'claimed' && closed)) return null;
   const copy = cards2Copy(locale);

   const onClaim = () => {
      if (claim.isPending) return;
      claim.mutate(undefined, {
         // Nothing claimed (already claimed elsewhere): no celebration; the card just closes.
         onSuccess: (answer) => {
            if (answer) {
               setResult(answer);
               setClosed(false);
            }
         }
      });
   };

   const from = result && result.newLimit - result.claimed > 0 ? result.newLimit - result.claimed : null;
   return (
      <LimitGrewCard
         className={className}
         copy={copy}
         top={known && ceiling ? ceiling.ceiling : null}
         onClaim={onClaim}
         onNice={() => setClosed(true)}
         view={
            view.kind === 'claim'
               ? { kind: 'claim', amount: claims.total, title: view.title, button: view.button, busy: view.busy, error: view.error }
               : { kind: 'claimed', from, to: result?.newLimit ?? 0, line: view.line }
         }
      />
   );
}
