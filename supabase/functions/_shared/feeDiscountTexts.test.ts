import { assert, assertEquals } from 'jsr:@std/assert@1';

import { feeDiscountBorrowerPaidView, feeDiscountLenderView, feeDiscountView } from './feeDiscountAmount.ts';
import { pendingAlertText } from './feeDiscountChain.ts';
import { dailyOpenText, vaultAbsorbedAlertText } from './feeDiscountHandler.ts';
import { describeOwed } from './loanDueTeamFeed.ts';
import {
   buildLenderRepaymentEmail,
   buildLenderRepaymentTelegram,
   buildLoanNotificationEmail,
   buildRepaymentTeamFeedMessage
} from './loanNotifications.ts';
import { buildTeamLoansDue } from './teamLoansDue.ts';

// What each side reads about a $20 → $22 loan closed with a $1 fee discount (the borrower paid $21).
// Everyone here is made up.
const base = {
   tracking_id: 'TEST-22',
   loan_amount: 20,
   total_repayment_amount: 22,
   repaid_amount: 22,
   due_date: '2026-12-20T00:00:00.000Z',
   funded_at: '2026-11-20T00:00:00.000Z',
   borrower_user_id: 'b',
   lender_user_id: 'l',
   repayment_status: 'Paid',
   updated_at: '2026-12-10T00:00:00.000Z'
};
const borrower = { id: 'b', username: 'testborrower', email: 'borrower@example.com' };
const lender = { id: 'l', username: 'testlender', email: 'lender@example.com' };
const closed = (state: string) => ({ ...base, fee_discount_amount: 1, fee_discount_state: state });
// deno-lint-ignore no-explicit-any
const anyOf = (v: unknown) => v as any;

Deno.test('no discount on the loan: every "repaid" text is exactly what it is today', () => {
   const viaViews = {
      borrower: buildLoanNotificationEmail('repayment_received', anyOf(feeDiscountBorrowerPaidView(base)), anyOf(borrower)),
      lenderTelegram: buildLenderRepaymentTelegram(anyOf(feeDiscountLenderView(base)), anyOf(lender), anyOf(borrower)),
      lenderEmail: buildLenderRepaymentEmail(anyOf(feeDiscountLenderView(base)), anyOf(lender), anyOf(borrower)),
      team: buildRepaymentTeamFeedMessage(anyOf(base), anyOf(borrower), anyOf(lender))
   };
   assert(viaViews.borrower.text.includes('Amount repaid: $22.00 USDC'));
   assert(!viaViews.borrower.text.includes('discount'));
   assert(!viaViews.lenderTelegram.text.includes('on its way'));
   assert(!viaViews.lenderEmail.text.includes('on its way'));
   assert(!viaViews.team.text.includes('top-up'));
   // no blank line where the discount line would go
   assert(!viaViews.borrower.text.includes('\n\n'));
   assert(!viaViews.lenderEmail.text.includes('\n\n'));
});

Deno.test('the borrower\'s "repayment received" email says what THEY paid ($21) with the discount line', () => {
   for (const state of ['top_up_pending', 'sent', 'absorbed']) {
      const { text, html } = buildLoanNotificationEmail(
         'repayment_received',
         anyOf(feeDiscountBorrowerPaidView(closed(state))),
         anyOf(borrower)
      );
      assert(text.includes('Amount repaid: $21.00 USDC'), text);
      assert(!text.includes('Amount repaid: $22.00 USDC'));
      assert(text.includes('Fee discount for paying early: −$1.00'));
      assert(html.includes('Fee discount for paying early'));
      assert(!/wallet/i.test(text));
   }
});

Deno.test('the lender: the full $22 once our part landed; "$21 received, $1 on its way" while it has not', () => {
   const sent = buildLenderRepaymentEmail(anyOf(feeDiscountLenderView(closed('sent'))), anyOf(lender), anyOf(borrower));
   assert(sent.text.includes('repaid $22.00 USDC'), sent.text);
   assert(!sent.text.includes('on its way'));
   const waiting = buildLenderRepaymentEmail(anyOf(feeDiscountLenderView(closed('top_up_pending'))), anyOf(lender), anyOf(borrower));
   assert(waiting.text.includes('repaid $21.00 USDC'), waiting.text);
   assert(waiting.text.includes('$21.00 received, $1.00 on its way from Moodeng'));
   const telegram = buildLenderRepaymentTelegram(anyOf(feeDiscountLenderView(closed('top_up_pending'))), anyOf(lender), anyOf(borrower));
   assert(telegram.text.includes('$21.00 received, $1.00 on its way from Moodeng'), telegram.text);
   const absorbed = buildLenderRepaymentTelegram(anyOf(feeDiscountLenderView(closed('absorbed'))), anyOf(lender), anyOf(borrower));
   assert(absorbed.text.includes('from your own reserve'), absorbed.text);
});

Deno.test('team texts show both sides', () => {
   const team = buildRepaymentTeamFeedMessage(anyOf(closed('top_up_pending')), anyOf(borrower), anyOf(lender));
   assert(team.text.includes('($21.00 from borrower + $1.00 top-up, not sent yet)'), team.text);
   const open = { ...base, repaid_amount: 0, repayment_status: 'Unpaid', fee_discount_amount: 1, fee_discount_state: 'attached' };
   // the stored loan (upcoming digest) and the borrower-side copy (due / overdue feeds)
   assertEquals(describeOwed(open), '$22.00 (borrowed $20.00) ($21.00 from borrower + $1.00 top-up)');
   assertEquals(describeOwed(feeDiscountView(open)), '$21.00 (borrowed $20.00) + $1.00 fee-discount top-up');
   assertEquals(describeOwed(anyOf({ ...open, fee_discount_state: null })), '$22.00 (borrowed $20.00)');
   assertEquals(
      describeOwed({ loan_amount: 15, total_repayment_amount: 20, repaid_amount: 15 }),
      '$5.00 left of $20.00 (borrowed $15.00, $15.00 paid so far)'
   );
});

Deno.test('the daily "loans due" card shows the top-up next to what the borrower owes', () => {
   const now = new Date('2026-12-01T03:00:00Z');
   const row = {
      dueDate: '2026-12-02T00:00:00.000Z',
      owedUsd: 21,
      name: 'Test Borrower',
      username: null,
      facebookName: null,
      messengerContactId: null,
      onHold: false
   };
   const withNote = buildTeamLoansDue([{ ...row, note: ' + $1.00 fee-discount top-up' }], now);
   const without = buildTeamLoansDue([row], now);
   assert(JSON.stringify(withNote).includes('$21.00 left + $1.00 fee-discount top-up'), JSON.stringify(withNote));
   assert(!JSON.stringify(without).includes('top-up'));
});

Deno.test('team alerts: pending, needs a person (with the Basescan link), vault prompts, the daily list', () => {
   const pending = pendingAlertText({
      trackingId: 'TEST-22',
      amount: 1,
      destination: '0x00000000000000000000000000000000000000aa',
      why: 'allowance_low'
   });
   assert(
      pending.includes('they owe nothing more') &&
         pending.includes('the approved amount has run out') &&
         pending.includes('retried every hour')
   );
   const person = pendingAlertText({
      trackingId: 'TEST-22',
      amount: 1,
      destination: '0x00000000000000000000000000000000000000aa',
      why: 'needs a person: nonce 5 is used but not by another known transaction',
      txHash: `0x${'ab'.repeat(32)}`
   });
   assert(
      person.includes('needs a person') &&
         person.includes(`https://basescan.org/tx/0x${'ab'.repeat(32)}`) &&
         person.includes('Mark resolved by hand')
   );
   assert(vaultAbsorbedAlertText({ trackingId: 'TEST-22', amount: 1 }).includes('Pay vault'));
   assertEquals(dailyOpenText({ waiting: [], needsPerson: [], vault: [] }), null);
   const daily = dailyOpenText({ waiting: ['TEST-1 ($1)'], needsPerson: ['TEST-2 ($1)'], vault: ['TEST-3 ($1)'] }) ?? '';
   assert(daily.includes('TEST-1') && daily.includes('Mark resolved by hand') && daily.includes('Pay vault') && daily.includes('TEST-3'));
});
