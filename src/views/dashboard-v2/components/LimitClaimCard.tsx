import { useState } from 'react';

import { useClaimLimitIncrease, useLimitClaims } from '@/hooks/useLimitClaims';

import { isCardsV2Enabled } from '@/components/cards2/flag';

import { useLocalization } from '@/i18n';
import LimitClaimCardV2 from '@/views/dashboard-v2/components/LimitClaimCardV2';
import { LIMIT_CLAIM_COPY } from '@/views/dashboard-v2/limitSpinDisplay';

// "You earned +$X" with ONE purple button, "Claim +$X" (spec 6p, 2026-11-30). A raise is earned on the
// server and waits; the limit only moves on this tap. X is the server's total of everything waiting. After
// the tap the card turns into "New limit: $N" (the limit the server answered). Nothing waiting, a failed
// read, or claims switched off on the server: renders nothing, and every screen shows what it showed before.
// Minimal on purpose: the look gets its own design pass.

/** What the card shows, as plain data (pure, so it can be tested without a browser). */
export type LimitClaimCardView =
   | { kind: 'none' }
   | { kind: 'claim'; title: string; button: string; busy: boolean; error: string | null }
   | { kind: 'claimed'; line: string };

export const getLimitClaimCardView = ({
   total,
   claimedLimit,
   busy,
   failed,
   locale
}: {
   /** The server's total waiting (useLimitClaims); 0 = nothing. */
   total: number;
   /** The new limit a claim just answered in this card, or null. */
   claimedLimit: number | null;
   busy: boolean;
   failed: boolean;
   locale?: string;
}): LimitClaimCardView => {
   const t = LIMIT_CLAIM_COPY[locale === 'fil' ? 'fil' : 'en'];
   // Something new was earned after a claim: the button comes back for it.
   if (Number.isFinite(total) && total > 0) {
      return { kind: 'claim', title: t.earned(total), button: busy ? t.claiming : t.claim(total), busy, error: failed ? t.failed : null };
   }
   if (claimedLimit !== null && Number.isFinite(claimedLimit) && claimedLimit > 0)
      return { kind: 'claimed', line: t.newLimit(claimedLimit) };
   return { kind: 'none' };
};

function LimitClaimCardV1({ enabled = true, className = '' }: { enabled?: boolean; className?: string }) {
   const { locale } = useLocalization();
   const { claims } = useLimitClaims(enabled);
   const claim = useClaimLimitIncrease();
   const [claimedLimit, setClaimedLimit] = useState<number | null>(null);

   const view = getLimitClaimCardView({
      total: claims.total,
      claimedLimit,
      busy: claim.isPending,
      failed: claim.isError,
      locale
   });
   if (view.kind === 'none') return null;

   const shell = `flex flex-col gap-3 rounded-[20px] bg-white px-4 py-4 text-left shadow-[var(--dv2-shadow)] dark:bg-dv2-card ${className}`;

   if (view.kind === 'claimed') {
      return (
         <section className={shell} aria-label="Limit" data-testid="limit-claim-done">
            <p className="text-[17px] font-bold leading-6 text-[#040033] dark:text-[#F0EAFF]">{view.line}</p>
         </section>
      );
   }

   const onClaim = () => {
      if (claim.isPending) return;
      claim.mutate(undefined, {
         // Nothing claimed (already claimed elsewhere): no new "new limit" line; the card just closes.
         onSuccess: (result) => {
            if (result) setClaimedLimit(result.newLimit);
         }
      });
   };

   return (
      <section className={shell} aria-label="Limit" data-testid="limit-claim-card">
         <p className="text-[19px] font-extrabold leading-6 text-[#040033] dark:text-[#F0EAFF]">{view.title}</p>
         <button
            type="button"
            disabled={view.busy}
            onClick={onClaim}
            className="h-[52px] w-full rounded-2xl bg-[linear-gradient(180deg,#7a2cf0,#5a0fc8)] text-[17px] font-extrabold text-white shadow-[0_5px_0_#3d0890,0_10px_20px_rgba(96,16,210,0.3)] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_#3d0890] disabled:opacity-70"
            data-testid="limit-claim-button"
         >
            {view.button}
         </button>
         {view.error ? (
            <p role="alert" className="text-[13px] font-semibold text-[#D14B4B]">
               {view.error}
            </p>
         ) : null}
      </section>
   );
}

// cards v2 hook (VITE_CARDS_V2): the same data, drawn as card A1. Off = the card above, unchanged.
export default function LimitClaimCard(props: { enabled?: boolean; className?: string }) {
   return isCardsV2Enabled() ? <LimitClaimCardV2 {...props} /> : <LimitClaimCardV1 {...props} />;
}
