import { useEffect, useState } from 'react';

import { useLimitClaims } from '@/hooks/useLimitClaims';

// A raise that waits is claimed BEFORE the loan form opens (George, 2026-12-26): the claim card was only on the
// dashboard and the paid screen, so a borrower who went straight to the form asked for a loan at their old limit.
// Decided once each time the form opens: after that the form is never taken away from someone filling it in.

/** How long the form waits for the answer. Slower than this: the form opens as it always did. */
export const CLAIM_WAIT_MS = 3000;
/** The card has nothing (more) to show, e.g. the raise was claimed in another tab: on to the form. */
export const CLAIM_EMPTY_MS = 1500;

/** wait = the answer is on its way; claim = the card is on screen; form = the form, as before. */
export type ClaimFirstStep = 'wait' | 'claim' | 'form';

export function useClaimFirst({
   on,
   opened,
   ready
}: {
   /** A borrower's own form. Off (tours, Indonesia, a request that sends itself) = the form, always. */
   on: boolean;
   /** The form was asked for, and nothing else comes before it. */
   opened: boolean;
   /** Their loans are in (a loan that uses the whole limit has its own screen). */
   ready: boolean;
}): { step: ClaimFirstStep; claimed: boolean; onClaimed: () => void; done: () => void } {
   const { claims, settled } = useLimitClaims(on);
   const [step, setStep] = useState<ClaimFirstStep>('wait');
   const [claimed, setClaimed] = useState(false);
   // Missing papers are asked by their own card, not here.
   const claimable = claims.total > 0 && !claims.proof;

   // Settled while rendering, so neither the form nor the card shows for a moment before the other.
   let now = step;
   if (!opened) now = 'wait';
   else if (step === 'wait') {
      if (!on) now = 'form';
      else if (settled && ready) now = claimable ? 'claim' : 'form';
   }
   if (now !== step) setStep(now);
   if (!opened && claimed) setClaimed(false);

   const waiting = opened && now === 'wait';
   const empty = now === 'claim' && !claimed && !claimable;
   useEffect(() => {
      if (!waiting && !empty) return undefined;
      const timer = window.setTimeout(() => setStep('form'), waiting ? CLAIM_WAIT_MS : CLAIM_EMPTY_MS);
      return () => window.clearTimeout(timer);
   }, [empty, waiting]);

   return { step: now, claimed, onClaimed: () => setClaimed(true), done: () => setStep('form') };
}

/**
 * The amount in the form after a claim. Nothing typed yet, or all they could borrow before: all they can borrow now
 * (the form starts at the full limit). They chose less themselves: null, it stays.
 */
export const amountAfterClaim = (amount: string, availableBefore: number, availableNow: number): string | null => {
   const typed = Number(amount);
   const choseLess = amount !== '' && Number.isFinite(typed) && typed > 0 && typed < availableBefore;
   return choseLess || !(availableNow > 0) ? null : String(availableNow);
};
