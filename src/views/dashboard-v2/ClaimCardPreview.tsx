import { useState } from 'react';

import { cards2Copy } from '@/components/cards2/copy';
import LimitGrewCard from '@/components/cards2/LimitGrewCard';

import { useLocalization } from '@/i18n';
import { getLimitClaimCardView } from '@/views/dashboard-v2/components/LimitClaimCard';

// Sample claim card for the team's preview only (?claim=1 before the tap, ?claim=done after it): made-up numbers, $15 to $20,
// no server. It draws the live card (LimitGrewCard) with the live words.
const FROM = 15;
const TO = 20;

export default function ClaimCardPreview({ done, className }: { done: boolean; className?: string }) {
   const { locale } = useLocalization();
   const [claimed, setClaimed] = useState(done);
   const [closed, setClosed] = useState(false);
   const view = getLimitClaimCardView({
      total: claimed ? 0 : TO - FROM,
      claimedLimit: claimed ? TO : null,
      wait: null,
      proof: null,
      parts: null,
      busy: false,
      failed: false,
      locale
   });
   if (closed || (view.kind !== 'claim' && view.kind !== 'claimed')) return null;
   return (
      <LimitGrewCard
         className={className}
         copy={cards2Copy(locale)}
         current={FROM}
         onClaim={() => setClaimed(true)}
         onNice={() => setClosed(true)}
         onRequest={() => setClosed(true)}
         view={
            view.kind === 'claim'
               ? { kind: 'claim', title: view.title, button: view.button, busy: view.busy, error: view.error }
               : { kind: 'claimed', from: FROM, to: TO, line: view.line }
         }
      />
   );
}
