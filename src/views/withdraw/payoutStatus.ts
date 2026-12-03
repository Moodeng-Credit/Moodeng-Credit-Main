export type PayoutRead = {
   status?: string | null;
   offrampStatus?: string | null;
   operationalState?: string | null;
   refundSummary?: { status?: string | null } | null;
};
/**
 * The payout as the borrower should see it. Stableyard's `status` alone isn't the answer for a bank payout
 * (2026-12-03): a payment can stay `accepted` while its pesos failed (offrampStatus `failed`, operationalState
 * `requires_intervention`: the USDC waits in escrow for their team), or say `succeeded` after the pesos were
 * refunded (offrampStatus `refunded`). A real payout can also say `succeeded` with offrampStatus still
 * `not_started` (first payout, 2026-10-30), so only a failed / refunded offramp overrides it. Pure.
 */
export const payoutStatus = (p: PayoutRead | null | undefined): string => {
   if (!p) return '';
   const off = p.offrampStatus ?? '';
   const refund = p.refundSummary?.status ?? '';
   if (off === 'refunded' || refund === 'refunded') return 'refunded';
   if (off === 'failed' || p.operationalState === 'requires_intervention') return 'requires_intervention';
   return p.status ?? '';
};
