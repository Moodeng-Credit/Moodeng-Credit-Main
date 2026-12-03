import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { alertFor, buildPayoutAlert, payoutOutcome, STUCK_AFTER_MS } from './payoutWatch.ts';

Deno.test('payoutOutcome reads the payout, not the payment status', () => {
   assertEquals(payoutOutcome({ status: 'accepted', offrampStatus: 'failed', operationalState: 'requires_intervention' }), 'failed');
   assertEquals(payoutOutcome({ status: 'succeeded', offrampStatus: 'refunded', refundSummary: { status: 'refunded' } }), 'refunded');
   assertEquals(payoutOutcome({ status: 'succeeded', offrampStatus: 'succeeded' }), 'succeeded');
   assertEquals(payoutOutcome({ status: 'expired', offrampStatus: 'not_started' }), 'expired');
   assertEquals(payoutOutcome({ status: 'requires_action', offrampStatus: 'not_started' }), 'pending');
   assertEquals(payoutOutcome(null), 'pending');
});

Deno.test('alertFor posts each change once', () => {
   assertEquals(alertFor('failed', null, true, 60_000), 'failed');
   assertEquals(alertFor('failed', 'failed', true, 60_000), null);
   assertEquals(alertFor('failed', 'stuck', true, 60_000), 'failed');
   assertEquals(alertFor('refunded', 'failed', true, 60_000), 'refunded');
   assertEquals(alertFor('refunded', 'refunded', true, 60_000), null);
   assertEquals(alertFor('succeeded', null, true, 60_000), null);
});

Deno.test('alertFor: stuck only once sent and 30 minutes old', () => {
   assertEquals(alertFor('pending', null, true, STUCK_AFTER_MS - 1), null);
   assertEquals(alertFor('pending', null, true, STUCK_AFTER_MS), 'stuck');
   assertEquals(alertFor('pending', null, false, STUCK_AFTER_MS * 3), null);
   assertEquals(alertFor('pending', 'stuck', true, STUCK_AFTER_MS * 3), null);
});

Deno.test('buildPayoutAlert says what to do', () => {
   const row = {
      user_id: 'u1',
      payment_id: 'payment_abc',
      fiat_amount: 1250,
      fiat_currency: 'PHP',
      merchant_name: 'Bank payout: TEST BANK ••1234',
      created_at: '2026-12-03T15:57:06Z'
   };
   const failed = buildPayoutAlert('failed', row, 'Tester (PH)', false);
   assertStringIncludes(failed, '🚨 Cash-out FAILED: ₱1,250 → TEST BANK ••1234');
   assertStringIncludes(failed, 'payment_abc');
   assertStringIncludes(failed, 'moodeng.app/admin/user/u1');
   assertStringIncludes(buildPayoutAlert('refunded', row, 'Tester', true), '↩️ Refunded');
   assertStringIncludes(buildPayoutAlert('refunded', row, 'Tester', false), 'failed, already refunded');
});
