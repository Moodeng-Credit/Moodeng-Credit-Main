import { useState } from 'react';

import { useClaimLimitIncrease, useLimitClaims } from '@/hooks/useLimitClaims';
import { usePace } from '@/hooks/usePace';

import { useLocalization } from '@/i18n';
import { capUsableLimit } from '@/lib/pace';
import { type ClaimResult, type ClaimWaitReason, LIMIT_CLAIM_COPY } from '@/views/dashboard-v2/limitSpinDisplay';

// "You earned +$X" with ONE purple button, "Claim +$X" (spec 6p, 2026-11-30). A raise is earned on the
// server and waits; the limit only moves on this tap. X is the server's total of everything waiting. After
// the tap the card turns into "New limit: $N" (the limit the server answered). Nothing waiting, a failed
// read, or claims switched off on the server: renders nothing, and every screen shows what it showed before.
// The server may answer "not now" (public.claim_limit_increase "waiting"): the raise stays on the card with
// one calm line instead of the button. Never an error, and nothing is lost.
// "New limit: $N" is the USABLE limit, the same number the rest of the dashboard shows: when the pace engine
// holds their usable limit lower (public.my_pace), that lower number, never the stored one (review S10).
// Minimal on purpose: the look gets its own design pass.

/** The server's "not now" for what still waits, kept by the card (the fresh read only brings back the total). */
export type LimitClaimWait = { reason: ClaimWaitReason; remaining: number };

/** What the card shows, as plain data (pure, so it can be tested without a browser). */
export type LimitClaimCardView =
   | { kind: 'none' }
   | { kind: 'claim'; title: string; button: string; busy: boolean; error: string | null }
   /** Refused for now: the raise and one line, no button (a second tap would get the same answer). */
   | { kind: 'waiting'; title: string; line: string }
   /** `rest`: only part fitted today; what still waits. */
   | { kind: 'claimed'; line: string; rest: string | null };

export const getLimitClaimCardView = ({
   total,
   claimedLimit,
   wait = null,
   limitKnown = true,
   busy,
   failed,
   locale
}: {
   /** The server's total waiting (useLimitClaims); 0 = nothing. */
   total: number;
   /** The new limit to show after a claim in this card (the usable one, see usableClaimedLimit), or null. */
   claimedLimit: number | null;
   /** False while the usable limit is still being read: no number is shown until it is known. */
   limitKnown?: boolean;
   /** The server's last "not now" in this card, or null. */
   wait?: LimitClaimWait | null;
   busy: boolean;
   failed: boolean;
   locale?: string;
}): LimitClaimCardView => {
   const t = LIMIT_CLAIM_COPY[locale === 'fil' ? 'fil' : 'en'];
   const hasClaimed = claimedLimit !== null && Number.isFinite(claimedLimit) && claimedLimit > 0;
   if (Number.isFinite(total) && total > 0) {
      // The "not now" still stands while exactly what it left is what waits. Anything else (something new was
      // earned, or part of it is gone): the button comes back.
      if (wait && wait.remaining === total && !busy) {
         if (hasClaimed) return { kind: 'claimed', line: limitKnown ? t.newLimit(claimedLimit) : t.claiming, rest: t.waitRest(total) };
         return { kind: 'waiting', title: t.earned(total), line: wait.reason === 'overdue' ? t.waitOverdue : t.waitNeutral };
      }
      // Something new was earned after a claim: the button comes back for it.
      return { kind: 'claim', title: t.earned(total), button: busy ? t.claiming : t.claim(total), busy, error: failed ? t.failed : null };
   }
   if (hasClaimed) return { kind: 'claimed', line: limitKnown ? t.newLimit(claimedLimit) : t.claiming, rest: null };
   return { kind: 'none' };
};

/**
 * The limit to show after a claim: the limit the server answered, cut to the usable limit when the pace
 * engine holds it lower (capUsableLimit, the rule every other screen uses). No pace answer = the claim's own
 * number. Null = nothing was claimed.
 */
export const usableClaimedLimit = (claimedLimit: number | null, paceLimit: number | null | undefined): number | null =>
   claimedLimit === null ? null : capUsableLimit(claimedLimit, paceLimit);

/** The card's memory after the server answered a tap (pure). An answer that can't be read changes nothing. */
export const afterClaimAnswer = (
   before: { claimedLimit: number | null; wait: LimitClaimWait | null },
   result: ClaimResult | null
): { claimedLimit: number | null; wait: LimitClaimWait | null } => {
   if (!result) return before;
   return {
      // Nothing claimed (already claimed elsewhere, or refused): no new "new limit" line.
      claimedLimit: result.claimed > 0 && result.newLimit !== null ? result.newLimit : null,
      wait: result.waiting && result.remaining > 0 ? { reason: result.waiting, remaining: result.remaining } : null
   };
};

export default function LimitClaimCard({ enabled = true, className = '' }: { enabled?: boolean; className?: string }) {
   const { locale } = useLocalization();
   const { claims } = useLimitClaims(enabled);
   const claim = useClaimLimitIncrease();
   const [answer, setAnswer] = useState<{ claimedLimit: number | null; wait: LimitClaimWait | null }>({ claimedLimit: null, wait: null });

   // The usable limit is only asked for once there is a new limit to show (public.my_pace saves their state
   // when it is read, so it is not asked on every card). It is read fresh: the claim just changed the limit.
   const claimed = answer.claimedLimit !== null;
   const { pace, known: paceKnown } = usePace(enabled && claimed);

   const view = getLimitClaimCardView({
      total: claims.total,
      claimedLimit: usableClaimedLimit(answer.claimedLimit, pace?.limit),
      limitKnown: !claimed || paceKnown,
      wait: answer.wait,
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
            {view.rest ? (
               <p className="text-[14px] font-semibold leading-5 text-[#40344F] dark:text-[#D9CFEA]" data-testid="limit-claim-rest">
                  {view.rest}
               </p>
            ) : null}
         </section>
      );
   }

   if (view.kind === 'waiting') {
      return (
         <section className={shell} aria-label="Limit" data-testid="limit-claim-waiting">
            <p className="text-[19px] font-extrabold leading-6 text-[#040033] dark:text-[#F0EAFF]">{view.title}</p>
            <p className="text-[14px] font-semibold leading-5 text-[#40344F] dark:text-[#D9CFEA]">{view.line}</p>
         </section>
      );
   }

   const onClaim = () => {
      if (claim.isPending) return;
      claim.mutate(undefined, {
         onSuccess: (result) => setAnswer((before) => afterClaimAnswer(before, result))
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
