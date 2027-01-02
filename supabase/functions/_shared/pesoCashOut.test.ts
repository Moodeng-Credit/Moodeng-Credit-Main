// The rules of the cash-out to a bank. Every number and name here is made up.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   accountFromQr,
   accountNumberProblem,
   asksForAnotherId,
   banksIn,
   cleanAccountNumber,
   cleanReason,
   correctedAll,
   costOfPrice,
   estimateCost,
   failureReason,
   guessAll,
   idRefusalFrom,
   inFours,
   isOwnPhone,
   largestThatFits,
   looksLikeMobile,
   MAX_PHP,
   payoutIsOver,
   payoutOutcome,
   PESO_CASHOUT_COST_SHARE
} from './pesoCashOut.ts';

const PHONE = '639000000000';
const BANKS = [
   { code: 'B1', name: 'EXAMPLE BANK' },
   { code: 'B2', name: 'SAMPLE SAVINGS, INC.' },
   { code: 'W1', name: 'GCASH' }
];

Deno.test('account number: spaces and dashes go, 6 to 20 digits stay', () => {
   assertEquals(cleanAccountNumber(' 0012-3456 7890 '), '001234567890');
   assertEquals(accountNumberProblem('0012-3456 7890'), null);
   assertEquals(accountNumberProblem('123456'), null);
   assertEquals(accountNumberProblem('12345'), 'length');
   assertEquals(accountNumberProblem('1'.repeat(20)), null);
   assertEquals(accountNumberProblem('1'.repeat(21)), 'length');
   assertEquals(accountNumberProblem('12345A789'), 'not_digits');
   assertEquals(accountNumberProblem(''), 'not_digits');
});

Deno.test('account number: a card number is stopped', () => {
   assertEquals(accountNumberProblem('4111 1111 1111 1111'), 'card_number');
   assertEquals(accountNumberProblem('4111111111111112'), null);
});

Deno.test('account number: what looks like a mobile number', () => {
   for (const typed of ['09000000001', '639000000001', '+639000000001', '+63 900 000 0001', '0900-000-0001'])
      assertEquals([typed, looksLikeMobile(typed), accountNumberProblem(typed)], [typed, true, 'looks_like_mobile']);
   // 10 or 13 digits starting with 9 or 09, and 12 digits starting with something else, are ordinary account numbers.
   for (const typed of ['9000000001', '0900000000123', '123900000001', '08000000001'])
      assertEquals([typed, looksLikeMobile(typed)], [typed, false]);
});

Deno.test('account number: their own phone is a hard stop, however it is written', () => {
   for (const typed of ['09000000000', '9000000000', '639000000000', '+63 900 000 0000'])
      for (const own of ['639000000000', '+639000000000', '09000000000', '9000000000'])
         assertEquals([typed, own, accountNumberProblem(typed, [own])], [typed, own, 'own_phone']);
   assertEquals(isOwnPhone('09000000001', [PHONE]), false);
   assertEquals(isOwnPhone('001234567890', [PHONE, null, undefined, '', '12']), false);
   // A number from another country counts as it is.
   assertEquals(isOwnPhone('6281200000000', ['+62 812 0000 0000']), true);
});

Deno.test('the number in fours', () => {
   assertEquals(inFours('1234567890123'), '1234 5678 9012 3');
   assertEquals(inFours('12345678'), '1234 5678');
});

Deno.test('the largest amount that fits: rounded down, one peso less, never under the least', () => {
   // ₱1,000 needs 17.60 USDC, the wallet has 17.21: 977.8 → 977 → 976.
   assertEquals(largestThatFits(1000, 17.21, 17.6), 976);
   assertEquals((976 * 17.6) / 1000 <= 17.21, true);
   assertEquals(largestThatFits(100, 0.9, 1.76), 50);
   assertEquals(largestThatFits(100, 0.88, 1.76), null);
   assertEquals(largestThatFits(100, 1_000_000, 1.76), MAX_PHP);
   for (const bad of [0, -1, NaN, Infinity]) {
      assertEquals(largestThatFits(bad, 10, 10), null);
      assertEquals(largestThatFits(100, bad, 10), null);
      assertEquals(largestThatFits(100, 10, bad), null);
   }
});

Deno.test('"All of it": a guess, then one correction at most', () => {
   assertEquals(guessAll(20, 58), 1126); // 20 × 58 × 0.972 = 1127.52
   assertEquals(guessAll(0.5, 58), null);
   assertEquals(correctedAll(1133, 20, 20.3), 1115);
   assertEquals(correctedAll(1133, 20, 19.95), null); // a cent or two left behind is fine
   assertEquals(correctedAll(1133, 20, 18), 1257);
});

Deno.test('about what it costs: 2.8%, whole pesos and cents', () => {
   assertEquals(PESO_CASHOUT_COST_SHARE, 0.028);
   assertEquals(estimateCost(20, 58), { pesos: 32, usd: 0.56 });
   assertEquals(estimateCost(100, 60), { pesos: 168, usd: 2.8 });
});

Deno.test('what this price costs: against the market rate, never below zero, never a guess', () => {
   // 17.60 USDC at 58.5 is ₱1,029.60; they get ₱1,000.
   assertEquals(costOfPrice(17.6, 1000, 58.5), { pesos: 30, usd: 0.51 });
   assertEquals(costOfPrice(17, 1000, 58.5), { pesos: 0, usd: 0 });
   for (const none of [null, undefined, 0, NaN]) assertEquals(costOfPrice(17.6, 1000, none), null);
   assertEquals(costOfPrice(NaN, 1000, 58.5), null);
});

Deno.test('what became of a payout', () => {
   const cases: [Parameters<typeof payoutOutcome>[0], string][] = [
      [{ status: 'succeeded', offrampStatus: 'succeeded', operationalState: 'normal', refundSummary: { status: 'none' } }, 'succeeded'],
      // A real first payout read like this.
      [{ status: 'succeeded', offrampStatus: 'not_started' }, 'succeeded'],
      // "succeeded", but the pesos came back.
      [{ status: 'succeeded', offrampStatus: 'refunded' }, 'refunded'],
      [{ status: 'succeeded', offrampStatus: 'succeeded', refundSummary: { status: 'refunded' } }, 'refunded'],
      [{ status: 'processing', offrampStatus: 'failed' }, 'failed'],
      [{ status: 'accepted', offrampStatus: 'refunding' }, 'failed'],
      // On hold: never to be retried, also when the pesos failed.
      [{ status: 'accepted', offrampStatus: 'failed', operationalState: 'requires_intervention' }, 'on_hold'],
      [{ status: 'accepted', offrampStatus: 'processing', operationalState: 'requires_intervention' }, 'on_hold'],
      // Arrived stays arrived, whatever they still have to sort out about their fee.
      [{ status: 'succeeded', offrampStatus: 'succeeded', operationalState: 'requires_intervention' }, 'succeeded'],
      [{ status: 'expired', offrampStatus: 'not_started' }, 'expired'],
      [{ status: 'requires_action', offrampStatus: 'not_started' }, 'pending'],
      [{ status: 'accepted', offrampStatus: 'processing', operationalState: 'normal' }, 'pending'],
      [null, 'pending']
   ];
   for (const [payment, outcome] of cases) assertEquals([payment, payoutOutcome(payment)], [payment, outcome]);
   assertEquals((['succeeded', 'refunded', 'failed'] as const).every(payoutIsOver), true);
   assertEquals((['pending', 'on_hold', 'expired'] as const).some(payoutIsOver), false);
});

Deno.test('why it failed: their words, without a link or a whole account number', () => {
   assertEquals(
      failureReason({ failure: { code: 'payout_failed', message: 'Beneficiary account not found' } }),
      'Beneficiary account not found'
   );
   assertEquals(failureReason({ failure: { code: 'account_closed', message: null } }), 'account closed');
   assertEquals(failureReason({ failure: null }), null);
   assertEquals(failureReason({ status: 'accepted' }), null);
   assertEquals(cleanReason('Account 1234-5678 9012 rejected, see https://example.test/x?id=1'), 'Account ••9012 rejected, see');
   assertEquals(cleanReason('x'.repeat(500))?.length, 200);
   assertEquals(cleanReason('Rejected by Stableyard'), 'Rejected by the bank partner');
});

Deno.test('another ID: asked for, and why', () => {
   const payment = { payment: { id: 'payment_x' }, nextAction: { type: 'reverify_identity' } };
   assertEquals(asksForAnotherId(payment), true);
   assertEquals(asksForAnotherId({ error: { code: 'conflict', details: { nextAction: { type: 'reverify_identity' } } } }), true);
   assertEquals(asksForAnotherId({ nextAction: { type: 'transaction' } }), false);
   assertEquals(asksForAnotherId(null), false);
   const why = {
      reverification: { reason: 'unsupported_document_type', acceptedDocumentTypes: ['passport', 'national_id', 'driving_license'] }
   };
   const accepted = { reason: 'unsupported_document_type' as const, accepted: ['passport', 'national ID', "driver's license"] };
   assertEquals(idRefusalFrom({ ...payment, ...why }), accepted);
   // Their payment answer may only carry the type; the reason is then in the readiness answer.
   assertEquals(idRefusalFrom(payment, { capabilities: [{ name: 'bank_payout', ...why }] }), accepted);
   assertEquals(idRefusalFrom({ reverification: { reason: 'identity_data_missing', missingFields: ['document_number'] } }), {
      reason: 'identity_data_missing'
   });
   assertEquals(idRefusalFrom(payment), { reason: 'identity_data_missing' });
});

Deno.test('the bank list has no e-wallets', () => {
   assertEquals(
      banksIn({ banks: BANKS }).map((b) => b.code),
      ['B1', 'B2']
   );
   assertEquals(banksIn({ banks: [{ name: 'NO CODE' }, null] }), []);
   assertEquals(banksIn(null), []);
});

const qr = (over: Record<string, unknown> = {}) => ({
   payable: false,
   merchant: { displayName: 'TEST PERSON' },
   accountNumber: null,
   qrInfo: { beneficiaryName: null, bank: null },
   manualBankTransfer: { bankCode: 'B1', accountNumber: '001234567890', accountHolderName: 'TEST PERSON' },
   ...over
});

Deno.test('a bank QR: the first fields', () => {
   assertEquals(accountFromQr(qr(), BANKS), {
      bankCode: 'B1',
      bankName: 'EXAMPLE BANK',
      accountNumber: '001234567890',
      accountName: 'TEST PERSON',
      inBankList: true
   });
});

Deno.test('a bank QR: the fields behind them', () => {
   const answer = qr({
      manualBankTransfer: undefined,
      accountNumber: '000000000001',
      qrInfo: { beneficiaryName: 'OTHER TEST', bank: { code: 'B2', name: 'Sample Savings Inc' } }
   });
   assertEquals(accountFromQr(answer, BANKS)?.accountNumber, '000000000001');
   assertEquals(accountFromQr(answer, BANKS)?.bankCode, 'B2');
   assertEquals(accountFromQr(answer, BANKS)?.accountName, 'OTHER TEST');
   // Another code for the very same bank name.
   const byName = qr({
      manualBankTransfer: { accountNumber: '001234567890' },
      qrInfo: { bank: { code: 'X9', name: 'Sample Savings, Inc.' } }
   });
   assertEquals(accountFromQr(byName, BANKS)?.bankCode, 'B2');
   assertEquals(accountFromQr(byName, BANKS)?.accountName, null);
   // A hidden name is no name.
   assertEquals(
      accountFromQr(qr({ manualBankTransfer: { bankCode: 'B1', accountNumber: '123456', accountHolderName: 'T*** P***' } }), BANKS)
         ?.accountName,
      null
   );
});

Deno.test('a bank QR we can not use: no number, no bank, not in the list, an e-wallet', () => {
   assertEquals(accountFromQr(qr({ manualBankTransfer: { bankCode: 'B1' } }), BANKS), null);
   assertEquals(accountFromQr(qr({ manualBankTransfer: { bankCode: 'B1', accountNumber: '00ab' } }), BANKS), null);
   assertEquals(accountFromQr(qr({ manualBankTransfer: { accountNumber: '001234567890' } }), BANKS), null);
   assertEquals(accountFromQr(qr({ manualBankTransfer: { bankCode: 'NOPE', accountNumber: '001234567890' } }), BANKS), null);
   assertEquals(accountFromQr(qr({ manualBankTransfer: { bankCode: 'W1', accountNumber: '09000000001' } }), BANKS), null);
   assertEquals(accountFromQr(qr({ qrInfo: { bank: { code: 'B1', name: 'GCASH' } } }), BANKS), null);
   assertEquals(accountFromQr(null, BANKS), null);
});
