import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { alertFor, bankOfPayout, buildPayoutAlert, STUCK_AFTER_MS } from './payoutWatch.ts';

Deno.test('alertFor posts each change once', () => {
   assertEquals(alertFor('failed', null, true, 60_000), 'failed');
   assertEquals(alertFor('failed', 'failed', true, 60_000), null);
   assertEquals(alertFor('failed', 'stuck', true, 60_000), 'failed');
   assertEquals(alertFor('on_hold', null, true, 60_000), 'on_hold');
   assertEquals(alertFor('on_hold', 'on_hold', true, 60_000), null);
   assertEquals(alertFor('refunded', 'failed', true, 60_000), 'refunded');
   assertEquals(alertFor('refunded', 'refunded', true, 60_000), null);
   assertEquals(alertFor('succeeded', null, true, STUCK_AFTER_MS * 3), null);
});

Deno.test('alertFor: stuck only once sent and 30 minutes old, also when the price ran out first', () => {
   for (const outcome of ['pending', 'expired'] as const) {
      assertEquals(alertFor(outcome, null, true, STUCK_AFTER_MS - 1), null);
      assertEquals(alertFor(outcome, null, true, STUCK_AFTER_MS), 'stuck');
      assertEquals(alertFor(outcome, null, false, STUCK_AFTER_MS * 3), null);
      assertEquals(alertFor(outcome, 'stuck', true, STUCK_AFTER_MS * 3), null);
   }
});

const row = {
   user_id: 'u1',
   payment_id: 'payment_abc',
   fiat_amount: 1250,
   fiat_currency: 'PHP',
   merchant_name: 'Bank payout: TEST BANK ••1234',
   created_at: '2026-12-03T15:57:06Z'
};

Deno.test('buildPayoutAlert says what to do, and why it failed', () => {
   const failed = buildPayoutAlert('failed', row, 'Tester (PH)', false, 'Beneficiary account not found');
   assertStringIncludes(failed, '🚨 Cash-out FAILED: ₱1,250 → TEST BANK ••1234');
   assertStringIncludes(failed, 'Why: Beneficiary account not found');
   assertStringIncludes(failed, 'How: Straight to your bank (Stableyard)');
   assertStringIncludes(failed, 'payment_abc');
   assertStringIncludes(failed, 'moodeng.app/admin/user/u1');
   assertEquals(buildPayoutAlert('failed', row, 'Tester', false).includes('Why:'), false);
   assertStringIncludes(buildPayoutAlert('refunded', row, 'Tester', true), '↩️ Cash-out refunded');
   assertStringIncludes(buildPayoutAlert('refunded', row, 'Tester', false), 'failed, already refunded');
});

Deno.test('on hold: nobody sends it again, and the team knows the borrower waits for a message', () => {
   const held = buildPayoutAlert('on_hold', row, 'Tester', false, 'Manual review');
   assertStringIncludes(held, '🚨 Cash-out ON HOLD: ₱1,250');
   assertStringIncludes(held, 'Do not send it again.');
   assertStringIncludes(held, 'Why: Manual review');
});

Deno.test('bankOfPayout reads the bank and the last four back', () => {
   assertEquals(bankOfPayout('Bank payout: LANDBANK /OFBANK ••0001'), { bank: 'LANDBANK /OFBANK', last4: '0001' });
   assertEquals(bankOfPayout('QR cash-out'), null);
   assertEquals(bankOfPayout(null), null);
});
