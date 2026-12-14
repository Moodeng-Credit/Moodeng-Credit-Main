import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { recordRepayPaymentFact, repaySenderKind } from './repayPaymentFacts.ts';

// Made-up ids and addresses only.
const W = '0x' + 'ab'.repeat(20);
const base = { loanId: 'loan-1', userId: 'user-1', method: 'wallet', from: W, senderIsKnown: true, viaVault: false, closedLoan: true };

Deno.test('sender kind: instant wallet > own wallet > unknown', () => {
   assertEquals(repaySenderKind(true, true), 'instant_wallet');
   assertEquals(repaySenderKind(true, false), 'own_wallet');
   assertEquals(repaySenderKind(false, false), 'unknown');
});

Deno.test('instant wallet repayment: one row, kind only, no address stored', async () => {
   const svc = fakeSvc({ embedded_wallet_grants: [{ user_id: 'user-1', wallet_address: W.toUpperCase().replace('0X', '0x') }] });
   assertEquals(await recordRepayPaymentFact(svc, base), true);
   assertEquals(svc.writes.length, 1);
   assertEquals(svc.writes[0].table, 'repay_payment_facts');
   assertEquals(svc.writes[0].values, {
      loan_id: 'loan-1',
      method: 'wallet',
      sender: 'instant_wallet',
      via_vault: false,
      closed_loan: true
   });
   assertEquals(JSON.stringify(svc.writes).includes(W), false);
});

Deno.test('unknown sender (exchange) via Base Pay', async () => {
   const svc = fakeSvc({ embedded_wallet_grants: [] });
   await recordRepayPaymentFact(svc, { ...base, method: 'base', senderIsKnown: false, closedLoan: false });
   assertEquals((svc.writes[0].values as { sender: string; method: string }).sender, 'unknown');
});

Deno.test('a failing database never throws (the payment is already recorded)', async () => {
   const svc = {
      from: () => {
         throw new Error('down');
      }
   };
   assertEquals(await recordRepayPaymentFact(svc, base), false);
});

Deno.test('odd method: nothing written', async () => {
   const svc = fakeSvc({});
   assertEquals(await recordRepayPaymentFact(svc, { ...base, method: 'cash' }), false);
   assertEquals(svc.writes, []);
});
