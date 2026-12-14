import { assertEquals, assertStrictEquals } from 'jsr:@std/assert@1';

import { buildCashoutMessengerText, pickNextRepay } from './cashoutRepayReminder.ts';
import {
   borrowerOwes,
   discountedFee,
   feeDiscountBorrowerPaidView,
   feeDiscountLeft,
   feeDiscountLenderView,
   feeDiscountSides,
   feeDiscountTeamNote,
   feeDiscountView
} from './feeDiscountAmount.ts';
import { buildPartialRepaymentCopy } from './partialRepaymentNotice.ts';
import { reminderView } from './repaymentSchedule.ts';

// A $20 loan at 10%: $22 owed to the lender in every record. With a discount the borrower pays $21.
const plain = { total_repayment_amount: 22, repaid_amount: 0, repayment_status: 'Unpaid', due_date: '2026-12-20T00:00:00.000Z' };
const discounted = { ...plain, fee_discount_amount: 1, fee_discount_state: 'attached' };

Deno.test('switch off (no loan has a discount): every helper returns exactly what it was given', () => {
   const rows = [
      plain,
      { ...plain, repaid_amount: 5.5, repayment_status: 'Partial' },
      { ...plain, total_repayment_amount: '16.5', repaid_amount: '5' },
      { ...plain, fee_discount_amount: null, fee_discount_state: null },
      {
         ...plain,
         repayment_schedule: [
            { due: '2026-12-05', amount: 11 },
            { due: '2026-12-20', amount: 11 }
         ]
      },
      { ...plain, total_repayment_amount: 21.999999, repaid_amount: 0.000001 }
   ];
   for (const row of rows) {
      assertStrictEquals(feeDiscountView(row), row); // the very same object, untouched
      assertEquals(feeDiscountLeft(row), 0);
      assertEquals(borrowerOwes(row), Math.max(0, Number(row.total_repayment_amount) - Number(row.repaid_amount))); // today's formula
   }
});

Deno.test('a discount that is not live changes nothing: sent, absorbed, released, void, top_up_pending, Paid', () => {
   for (const state of ['top_up_pending', 'sent', 'absorbed', 'released', 'void', 'held', 'claimed', '']) {
      const row = { ...plain, fee_discount_amount: 1, fee_discount_state: state };
      assertStrictEquals(feeDiscountView(row), row);
      assertEquals(borrowerOwes(row), 22);
   }
   const paid = { ...discounted, repaid_amount: 22, repayment_status: 'Paid' };
   assertStrictEquals(feeDiscountView(paid), paid);
   assertEquals(borrowerOwes(paid), 0);
   // garbage amounts
   assertEquals(borrowerOwes({ ...discounted, fee_discount_amount: 'x' }), 22);
   assertEquals(borrowerOwes({ ...discounted, fee_discount_amount: -1 }), 22);
   assertEquals(feeDiscountLeft(null), 0);
});

Deno.test('attached: the borrower owes total − discount; the stored total is never touched', () => {
   assertEquals(borrowerOwes(discounted), 21);
   assertEquals(feeDiscountView(discounted).total_repayment_amount, 21);
   assertEquals(discounted.total_repayment_amount, 22);
   assertEquals(borrowerOwes({ ...discounted, repaid_amount: 6, repayment_status: 'Partial' }), 15);
   assertEquals(borrowerOwes({ ...discounted, repaid_amount: 21, repayment_status: 'Partial' }), 0);
   // never below zero, never more discount than is left
   assertEquals(borrowerOwes({ ...discounted, repaid_amount: 21.6, repayment_status: 'Partial' }), 0);
   assertEquals(Math.round(feeDiscountLeft({ ...discounted, repaid_amount: 21.6 }) * 100), 40);
   assertEquals(borrowerOwes({ ...discounted, total_repayment_amount: '22', repaid_amount: '0', fee_discount_amount: '1' }), 21);
});

Deno.test('a loan with a payment plan has no attached discount (adding a plan releases it): the plan is asked for in full', () => {
   const split = {
      ...plain,
      total_repayment_amount: 88,
      fee_discount_amount: 1,
      fee_discount_state: 'released',
      repayment_schedule: [
         { due: '2026-12-05', amount: 44 },
         { due: '2026-12-20', amount: 44 }
      ]
   };
   assertStrictEquals(feeDiscountView(split), split);
   assertEquals(reminderView(feeDiscountView(split)).total_repayment_amount, 44);
   assertEquals(reminderView(feeDiscountView({ ...split, repaid_amount: 44, repayment_status: 'Partial' })).total_repayment_amount, 88);
});

Deno.test('closed with a discount: the borrower is told what THEY paid, with the discount line', () => {
   for (const state of ['top_up_pending', 'sent', 'absorbed']) {
      const closed = { ...plain, repaid_amount: 22, repayment_status: 'Paid', fee_discount_amount: 1, fee_discount_state: state };
      assertEquals(feeDiscountSides(closed), { borrowerPaid: 21, topUp: 1, state });
      const view = feeDiscountBorrowerPaidView(closed) as typeof closed & { fee_discount_note?: string };
      assertEquals(view.repaid_amount, 21);
      assertEquals(view.fee_discount_note, 'Fee discount for paying early: −$1.00');
      assertEquals(closed.repaid_amount, 22); // the stored loan is untouched
   }
   // a $0.50 gap top-up
   assertEquals(
      feeDiscountSides({ ...plain, repaid_amount: 22, repayment_status: 'Paid', fee_discount_amount: 0.5, fee_discount_state: 'sent' })
         ?.borrowerPaid,
      21.5
   );
   // no discount, released, void, attached: the same object back
   const others = [
      plain,
      { ...plain, fee_discount_amount: 1, fee_discount_state: 'released' },
      { ...plain, fee_discount_amount: 1, fee_discount_state: 'void' },
      discounted
   ];
   for (const row of others) {
      assertStrictEquals(feeDiscountBorrowerPaidView(row), row);
      assertStrictEquals(feeDiscountLenderView(row), row);
      assertEquals(feeDiscountSides(row), null);
   }
});

Deno.test('the lender: full amount once the top-up landed; "$21 received, $1 on its way" before; "your own reserve" when absorbed', () => {
   const closed = { ...plain, repaid_amount: 22, repayment_status: 'Paid', fee_discount_amount: 1 };
   const sent = { ...closed, fee_discount_state: 'sent' };
   assertStrictEquals(feeDiscountLenderView(sent), sent);
   const pending = feeDiscountLenderView({ ...closed, fee_discount_state: 'top_up_pending' }) as typeof closed & {
      fee_discount_note?: string;
   };
   assertEquals(pending.repaid_amount, 21);
   assertEquals(pending.fee_discount_note, '$21.00 received, $1.00 on its way from Moodeng (a fee discount we cover).');
   const absorbed = feeDiscountLenderView({ ...closed, fee_discount_state: 'absorbed' }) as typeof closed & { fee_discount_note?: string };
   assertEquals(absorbed.repaid_amount, 21);
   assertEquals(absorbed.fee_discount_note, '$21.00 received. The other $1.00 is the fee discount from your own reserve.');
});

Deno.test('team texts show both sides of a discounted loan, and nothing for any other loan', () => {
   assertEquals(feeDiscountTeamNote(plain), '');
   assertEquals(feeDiscountTeamNote(null), '');
   assertEquals(feeDiscountTeamNote({ ...plain, fee_discount_amount: 1, fee_discount_state: 'released' }), '');
   assertEquals(feeDiscountTeamNote(discounted), ' ($21.00 from borrower + $1.00 top-up)');
   assertEquals(feeDiscountTeamNote(feeDiscountView(discounted)), ' + $1.00 fee-discount top-up');
   const closed = { ...plain, repaid_amount: 22, repayment_status: 'Paid', fee_discount_amount: 1 };
   assertEquals(
      feeDiscountTeamNote({ ...closed, fee_discount_state: 'top_up_pending' }),
      ' ($21.00 from borrower + $1.00 top-up, not sent yet)'
   );
   assertEquals(feeDiscountTeamNote({ ...closed, fee_discount_state: 'sent' }), ' ($21.00 from borrower + $1.00 top-up, sent)');
   assertEquals(
      feeDiscountTeamNote({ ...closed, fee_discount_state: 'absorbed' }),
      ' ($21.00 from borrower + $1.00 top-up, absorbed by the reserve)'
   );
});

Deno.test('reminders (reminderView ∘ feeDiscountView): single-payment loan asks for $21, plain loan for $22', () => {
   assertEquals(reminderView(feeDiscountView(discounted)).total_repayment_amount, 21);
   assertStrictEquals(reminderView(feeDiscountView(plain)), plain);
});

Deno.test('cash-out reminder: plain loan unchanged, discounted loan says 21', () => {
   const now = new Date('2026-11-21T14:00:00Z');
   assertEquals(pickNextRepay([plain]), { amount: 22, dueIso: plain.due_date });
   assertEquals(pickNextRepay([discounted]), { amount: 21, dueIso: plain.due_date });
   assertEquals(buildCashoutMessengerText(20, 'GCash', pickNextRepay([discounted]), now).includes('repay 21 USDC'), true);
   assertEquals(buildCashoutMessengerText(20, 'GCash', pickNextRepay([plain]), now).includes('repay 22 USDC'), true);
});

Deno.test('"we got $X, $Y left": counts against what the borrower pays', () => {
   const total = Number(feeDiscountView({ ...discounted, repaid_amount: 10, repayment_status: 'Partial' }).total_repayment_amount);
   const copy = buildPartialRepaymentCopy({ name: 'Test', paid: 10, repaid: 10, total, dueDate: plain.due_date });
   assertEquals(copy.text.includes("You've now paid $10.00 of $21.00. $11.00 is left") || copy.text.includes('10 of 21'), true, copy.text);
   const before = buildPartialRepaymentCopy({ name: 'Test', paid: 10, repaid: 10, total: 22, dueDate: plain.due_date });
   const same = buildPartialRepaymentCopy({
      name: 'Test',
      paid: 10,
      repaid: 10,
      total: Number(feeDiscountView({ ...plain, repaid_amount: 10, repayment_status: 'Partial' }).total_repayment_amount),
      dueDate: plain.due_date
   });
   assertEquals(same, before);
});

Deno.test('the fee line for a request', () => {
   assertEquals(discountedFee(20, 22, 1), { fee: 2, off: 1, feeToPay: 1, totalToPay: 21 });
   assertEquals(discountedFee(20, 22, 0), { fee: 2, off: 0, feeToPay: 2, totalToPay: 22 });
   // never more than half the fee
   assertEquals(discountedFee(10, 11, 1), { fee: 1, off: 0, feeToPay: 1, totalToPay: 11 });
   assertEquals(discountedFee(15, 16.5, 1), { fee: 1.5, off: 0, feeToPay: 1.5, totalToPay: 16.5 });
});
