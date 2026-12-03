import { describe, expect, it } from 'vitest';

import { payoutStatus } from '@/views/withdraw/payoutStatus';

// Shapes from Stableyard's GET /v2/payments for real PH bank payouts (ids and amounts left out).
describe('payoutStatus: what the borrower sees for a bank payout', () => {
   it('pesos failed while the payment still says accepted → failed (USDC waits for Stableyard)', () => {
      expect(payoutStatus({ status: 'accepted', offrampStatus: 'failed', operationalState: 'requires_intervention' })).toBe('requires_intervention');
      expect(payoutStatus({ status: 'processing', offrampStatus: 'failed' })).toBe('requires_intervention');
   });

   it('says succeeded but the pesos were refunded → refunded, never the green "sent"', () => {
      expect(payoutStatus({ status: 'succeeded', offrampStatus: 'refunded', refundSummary: { status: 'refunded' } })).toBe('refunded');
      expect(payoutStatus({ status: 'succeeded', offrampStatus: 'succeeded', refundSummary: { status: 'refunded' } })).toBe('refunded');
   });

   it('a real payout: succeeded, even when the offramp still says not_started', () => {
      expect(payoutStatus({ status: 'succeeded', offrampStatus: 'succeeded', operationalState: 'normal', refundSummary: { status: 'none' } })).toBe('succeeded');
      expect(payoutStatus({ status: 'succeeded', offrampStatus: 'not_started' })).toBe('succeeded');
   });

   it('still on its way, or nothing read yet', () => {
      expect(payoutStatus({ status: 'accepted', offrampStatus: 'processing', operationalState: 'normal' })).toBe('accepted');
      expect(payoutStatus({ status: 'requires_action' })).toBe('requires_action');
      expect(payoutStatus(null)).toBe('');
   });
});
