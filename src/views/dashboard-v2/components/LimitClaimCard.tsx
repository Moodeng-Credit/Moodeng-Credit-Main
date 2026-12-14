import { useState } from 'react';

import { useCardsV2Enabled } from '@/components/cards2/flag';

import { useClaimLimitIncrease, useLimitClaims } from '@/hooks/useLimitClaims';

import { useLocalization } from '@/i18n';
import LimitClaimCardV2 from '@/views/dashboard-v2/components/LimitClaimCardV2';
import { type ClaimProofState, type ClaimResult, type ClaimWaitReason, LIMIT_CLAIM_COPY } from '@/views/dashboard-v2/limitSpinDisplay';
// Pandesal bakery hook: the quiet "Want +$1? Trade Pandesal" link (renders nothing unless the bakery is on).
import { TradePandesalLink } from '@/views/pandesal/entry';
import ShareWinButton, { ShareWinCard } from '@/views/shareWins/ShareWinButton';

// "You earned +$X" with ONE purple button, "Claim +$X" (spec 6p, 2026-11-30). A raise is earned on the
// server and waits; the limit only moves on this tap. X is the server's total of everything waiting. After
// the tap the card turns into "New limit: $N" (the limit the server answered). Nothing waiting, a failed
// read, or claims switched off on the server: renders nothing, and every screen shows what it showed before.
// The server may answer "not now" (public.claim_limit_increase "waiting"): the raise stays on the card with
// one calm line instead of the button. Never an error, and nothing is lost.
// "New limit: $N" is the USABLE limit, the same number the rest of the dashboard shows: when the pace engine
// holds their usable limit lower (public.my_pace), that lower number, never the stored one (review S10).
// The tap itself reads it, after the claim (useClaimLimitIncrease), so the card never works it out from an
// older answer.
// Minimal on purpose: the look gets its own design pass.

/** The server's "not now" for what still waits, kept by the card (the fresh read only brings back the total). */
export type LimitClaimWait = { reason: ClaimWaitReason; remaining: number };

/** What the card shows, as plain data (pure, so it can be tested without a browser). */
export type LimitClaimCardView =
   | { kind: 'none' }
   | { kind: 'claim'; title: string; button: string; busy: boolean; error: string | null }
   /** Refused for now: the raise and one line, no button (a second tap would get the same answer). */
   | { kind: 'waiting'; title: string; line: string }
   /** No income proof on file (raise_needs_proof): the raise, one line, ONE button to /documents. Never a claim button. */
   | { kind: 'proof'; title: string; line: string; button: string; href: string }
   /** `rest`: only part fitted today; what still waits. */
   | { kind: 'claimed'; line: string; rest: string | null };

export const getLimitClaimCardView = ({
   total,
   claimedLimit,
   wait = null,
   proof = null,
   busy,
   failed,
   locale
}: {
   /** The server's total waiting (useLimitClaims); 0 = nothing. */
   total: number;
   /** The new limit to show after a claim in this card (the usable one: useLimitClaims withUsableLimit), or null. */
   claimedLimit: number | null;
   /** The server's last "not now" in this card, or null. */
   wait?: LimitClaimWait | null;
   /** What the server says about their income proof while something waits (useLimitClaims), or null. */
   proof?: ClaimProofState | null;
   busy: boolean;
   failed: boolean;
   locale?: string;
}): LimitClaimCardView => {
   const t = LIMIT_CLAIM_COPY[locale === 'fil' ? 'fil' : 'en'];
   const hasClaimed = claimedLimit !== null && Number.isFinite(claimedLimit) && claimedLimit > 0;
   if (Number.isFinite(total) && total > 0) {
      // Their income proof comes first: the server would refuse the claim, so the card never offers it.
      if (proof === 'send') return { kind: 'proof', title: t.earned(total), line: t.proofSend, button: t.proofButton, href: '/documents' };
      if (proof === 'checking') return { kind: 'waiting', title: t.earned(total), line: t.proofChecking };
      // The "not now" still stands while exactly what it left is what waits. Anything else (something new was
      // earned, or part of it is gone): the button comes back.
      if (wait && wait.remaining === total && !busy) {
         if (hasClaimed) return { kind: 'claimed', line: t.newLimit(claimedLimit), rest: t.waitRest(total) };
         if (wait.reason === 'proof') return { kind: 'proof', title: t.earned(total), line: t.proofSend, button: t.proofButton, href: '/documents' };
         return { kind: 'waiting', title: t.earned(total), line: wait.reason === 'overdue' ? t.waitOverdue : t.waitNeutral };
      }
      // Something new was earned after a claim: the button comes back for it.
      return { kind: 'claim', title: t.earned(total), button: busy ? t.claiming : t.claim(total), busy, error: failed ? t.failed : null };
   }
   if (hasClaimed) return { kind: 'claimed', line: t.newLimit(claimedLimit), rest: null };
   return { kind: 'none' };
};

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

/** The raise waits (overdue, paused, not approved, the ceiling…): what the server said, in plain words. Both looks use it. */
export function LimitClaimWaiting({ title, line, className = '' }: { title: string; line: string; className?: string }) {
   return (
      <section
         className={`flex flex-col gap-3 rounded-[20px] bg-white px-4 py-4 text-left shadow-[var(--dv2-shadow)] dark:bg-dv2-card ${className}`}
         aria-label="Limit"
         data-testid="limit-claim-waiting"
      >
         <p className="text-[19px] font-extrabold leading-6 text-[#040033] dark:text-[#F0EAFF]">{title}</p>
         <p className="text-[14px] font-semibold leading-5 text-[#40344F] dark:text-[#D9CFEA]">{line}</p>
      </section>
   );
}

/** The raise waits for their income proof: the raise, one line and ONE gold button to /documents. Both looks use it. */
export function LimitClaimProof({
   view,
   className = ''
}: {
   view: Extract<LimitClaimCardView, { kind: 'proof' }>;
   className?: string;
}) {
   return (
      <section
         className={`flex flex-col gap-3 rounded-[20px] bg-white px-4 py-4 text-left shadow-[var(--dv2-shadow)] dark:bg-dv2-card ${className}`}
         aria-label="Limit"
         data-testid="limit-claim-proof"
      >
         <p className="text-[19px] font-extrabold leading-6 text-[#040033] dark:text-[#F0EAFF]">{view.title}</p>
         <p className="text-[14px] font-semibold leading-5 text-[#40344F] dark:text-[#D9CFEA]">{view.line}</p>
         <a
            href={view.href}
            className="flex h-[52px] w-full items-center justify-center rounded-2xl bg-[linear-gradient(180deg,#ffd84a,#f5b400)] text-[17px] font-extrabold text-[#3a2a00] shadow-[0_5px_0_#b98500,0_10px_20px_rgba(245,180,0,0.3)] transition-transform active:translate-y-[3px] active:shadow-[0_2px_0_#b98500]"
            data-testid="limit-claim-proof-button"
         >
            {view.button}
         </a>
      </section>
   );
}

/** Sample screens only: what the button finds waiting, and the limit a tap "claims" (no server). */
export type LimitClaimPreview = { total: number; newLimit: number };

/**
 * The claim flow every claim card shares (spec design-plus-one §2.1: one flow, two looks): the server's total
 * waiting, ONE tap, the limit the server answered. `preview` = a sample screen (no reads, no writes).
 */
export function useLimitClaimFlow(enabled: boolean, preview?: LimitClaimPreview | null) {
   const { locale } = useLocalization();
   const { claims } = useLimitClaims(enabled && !preview);
   const claim = useClaimLimitIncrease();
   const [answer, setAnswer] = useState<{ claimedLimit: number | null; wait: LimitClaimWait | null }>({ claimedLimit: null, wait: null });

   const view = getLimitClaimCardView({
      total: preview ? (answer.claimedLimit !== null ? 0 : preview.total) : claims.total,
      claimedLimit: answer.claimedLimit,
      wait: answer.wait,
      proof: preview ? null : (claims.proof ?? null),
      busy: claim.isPending,
      failed: claim.isError,
      locale
   });
   const onClaim = () => {
      if (preview) {
         setAnswer({ claimedLimit: preview.newLimit, wait: null });
         return;
      }
      if (claim.isPending) return;
      claim.mutate(undefined, {
         onSuccess: (result) => setAnswer((before) => afterClaimAnswer(before, result))
      });
   };
   return { view, onClaim };
}

/** The purple "Claim +$X" button (and its error line): the part of the claim card both looks share. */
export function LimitClaimBody({ view, onClaim }: { view: Extract<LimitClaimCardView, { kind: 'claim' }>; onClaim: () => void }) {
   return (
      <>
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
      </>
   );
}

export type LimitClaimCardProps = {
   enabled?: boolean;
   className?: string;
   /**
    * +$1 rule (spec design-plus-one §4, the host's useLimitGrowth is on): once claimed, the share block (picture +
    * one button) instead of the quiet link. False / unset = the quiet link, as before.
    */
   shareCard?: boolean;
};

function LimitClaimCardV1({ enabled = true, className = '', shareCard = false }: LimitClaimCardProps) {
   const { view, onClaim } = useLimitClaimFlow(enabled);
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
            <TradePandesalLink />
            {/* share_wins: "Share my win" (Moodeng grew); nothing when the switch is off. */}
            {shareCard ? <ShareWinCard enabled={enabled} /> : <ShareWinButton moment={{ kind: 'grew' }} enabled={enabled} />}
         </section>
      );
   }

   if (view.kind === 'waiting') return <LimitClaimWaiting className={className} line={view.line} title={view.title} />;
   if (view.kind === 'proof') return <LimitClaimProof className={className} view={view} />;

   return (
      <section className={shell} aria-label="Limit" data-testid="limit-claim-card">
         <p className="text-[19px] font-extrabold leading-6 text-[#040033] dark:text-[#F0EAFF]">{view.title}</p>
         <LimitClaimBody view={view} onClaim={onClaim} />
      </section>
   );
}

// cards v2 hook (switch cards_v2): the same data, drawn as card A1. Off = the card above, unchanged.
export default function LimitClaimCard(props: LimitClaimCardProps) {
   const cardsV2 = useCardsV2Enabled();
   return cardsV2 ? <LimitClaimCardV2 {...props} /> : <LimitClaimCardV1 {...props} />;
}
