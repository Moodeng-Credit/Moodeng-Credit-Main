import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ functions: { invoke }, rpc })
}));

import { earnedJustNow } from '@/components/feeDiscount/EarlyPayerMedal';
import { calculateDefaultedBorrowerSupport } from '@/lib/defaultedBorrowerSupport';
import {
   borrowerPaidTotal,
   borrowerRemaining,
   borrowerRepaidSoFar,
   borrowerTotal,
   discountedFee,
   feeDiscountLeft,
   quotedDiscount,
   returnableInterest,
   shortDollars,
   shownFeeDiscount,
   usedFeeDiscount
} from '@/lib/feeDiscount';
import {
   fetchFeeDiscountQuote,
   fetchMyFeeDiscount,
   forgetShownFeeDiscount,
   recheckFeeDiscountBeforeSubmit,
   rememberShownFeeDiscount
} from '@/lib/feeDiscountApi';
import { currentMilestone } from '@/lib/repaymentSchedule';
import { evaluateCreditProgression } from '@/lib/creditLeveling';
import { toNumber } from '@/utils/decimalHelpers';

import { borrowerOwes as serverBorrowerOwes, feeDiscountView } from '../../supabase/functions/_shared/feeDiscountAmount';

// A $20 loan at 10%: $22 is owed to the lender in every record. With a discount the borrower pays $21.
type L = {
   totalRepaymentAmount: number;
   repaidAmount: number;
   repaymentStatus: string;
   feeDiscountAmount?: number;
   feeDiscountState?: string;
};
const plain: L = { totalRepaymentAmount: 22, repaidAmount: 0, repaymentStatus: 'Unpaid' };
const discounted: L = { ...plain, feeDiscountAmount: 1, feeDiscountState: 'attached' };

// Every loan shape the app holds while the switch is off: no discount columns, or columns that are not live.
const SWITCH_OFF_LOANS: L[] = [
   plain,
   { ...plain, repaidAmount: 5.5, repaymentStatus: 'Partial' },
   { ...plain, repaidAmount: 22, repaymentStatus: 'Paid' },
   { ...plain, totalRepaymentAmount: 16.5, repaidAmount: 16.49, repaymentStatus: 'Partial' },
   { ...plain, totalRepaymentAmount: 88, repaidAmount: 44, repaymentStatus: 'Partial' },
   { ...plain, totalRepaymentAmount: 21.999999, repaidAmount: 0.000001, repaymentStatus: 'Partial' },
   { ...plain, repaidAmount: 25, repaymentStatus: 'Paid' }, // overpaid
   { ...plain, feeDiscountAmount: undefined, feeDiscountState: undefined },
   { ...plain, feeDiscountAmount: 1, feeDiscountState: 'void' },
   { ...plain, feeDiscountAmount: 1, feeDiscountState: 'released' }
];

describe('switch off: every touched amount is exactly today\'s value', () => {
   it.each(SWITCH_OFF_LOANS.map((loan, i) => [i, loan] as const))('loan shape %i', (_i, loan) => {
      // Today's formulas, as they are on staging at each call site.
      const todayRemaining = Math.max(0, toNumber(loan.totalRepaymentAmount) - toNumber(loan.repaidAmount)); // Repay.getRemainingAmount, DirectRepay.remainingOf, useDashboardV2Model, dashboardV2Model, UserPay
      const todayTotal = toNumber(loan.totalRepaymentAmount); // Repay isFullyRepaid / paidAmount / progression, UserPay totalOwed

      expect(borrowerRemaining(loan)).toBe(todayRemaining);
      expect(borrowerTotal(loan)).toBe(todayTotal);
      expect(borrowerPaidTotal(loan)).toBe(todayTotal);
      expect(feeDiscountLeft(loan)).toBe(0);
      // Repay's "fully repaid?" for any amount typed
      for (const pay of [0.01, 5, 20.99, 21, 21.995, 22]) {
         const newRepaid = toNumber(loan.repaidAmount) + pay;
         expect(newRepaid >= borrowerTotal(loan) - 0.005).toBe(newRepaid >= todayTotal - 0.005);
         expect(Math.max(0, borrowerTotal(loan) - newRepaid)).toBe(Math.max(0, todayTotal - newRepaid));
      }
      // The server twin, on the same loan in snake case
      const row = {
         total_repayment_amount: loan.totalRepaymentAmount,
         repaid_amount: loan.repaidAmount,
         repayment_status: loan.repaymentStatus,
         fee_discount_amount: loan.feeDiscountAmount,
         fee_discount_state: loan.feeDiscountState
      };
      expect(serverBorrowerOwes(row)).toBe(todayRemaining);
      expect(feeDiscountView(row)).toBe(row);
   });

   it('the request form: no quote = no discount, the fee and total as today', () => {
      expect(quotedDiscount(null)).toBe(0);
      expect(quotedDiscount({ ok: false, reason: 'off' })).toBe(0);
      expect(quotedDiscount({ ok: false, amount: 1 })).toBe(0);
      expect(discountedFee(20, 22, 0)).toEqual({ fee: 2, off: 0, feeToPay: 2, totalToPay: 22 });
   });

   it('the dashboard due row: a two-payment loan still shows its next part', () => {
      const loan = { ...plain, totalRepaymentAmount: 88, repaymentSchedule: [{ due: '2026-12-05', amount: 44 }, { due: '2026-12-20', amount: 44 }] };
      const next = currentMilestone(loan as never);
      expect(next ? Math.min(next.amountLeft, borrowerRemaining(loan)) : borrowerRemaining(loan)).toBe(44);
   });

   it('the level-up preview is fed the same total', () => {
      const args = {
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 22,
         loanAmount: 20,
         dueDate: '2026-12-20T00:00:00.000Z',
         dueTimezone: 'Asia/Manila',
         paidAt: '2026-12-10T00:00:00.000Z',
         fundedAt: '2026-11-20T00:00:00.000Z',
         joinedAt: '2026-11-01T00:00:00.000Z'
      };
      expect(evaluateCreditProgression({ ...args, totalRepaymentAmount: borrowerTotal(plain) })).toEqual(
         evaluateCreditProgression({ ...args, totalRepaymentAmount: toNumber(plain.totalRepaymentAmount) })
      );
   });

   it('the medal never shows without a fresh earned discount', () => {
      expect(earnedJustNow(null)).toBe(0);
      expect(earnedJustNow({ enabled: false, available: false })).toBe(0);
      expect(earnedJustNow({ enabled: true, available: false })).toBe(0);
   });
});

describe('with an attached discount: what the borrower pays', () => {
   it('owes total − discount; the stored total never changes', () => {
      expect(borrowerRemaining(discounted)).toBe(21);
      expect(borrowerTotal(discounted)).toBe(21);
      expect(discounted.totalRepaymentAmount).toBe(22);
      expect(borrowerRemaining({ ...discounted, repaidAmount: 6, repaymentStatus: 'Partial' })).toBe(15);
      expect(borrowerRemaining({ ...discounted, repaidAmount: 21, repaymentStatus: 'Partial' })).toBe(0);
      expect(borrowerRemaining({ ...discounted, repaidAmount: 21.6, repaymentStatus: 'Partial' })).toBe(0);
   });

   it('paying $21 is a full repayment for the Repay screen; $20.98 is not', () => {
      expect(0 + 21 >= borrowerTotal(discounted) - 0.005).toBe(true);
      expect(0 + 20.98 >= borrowerTotal(discounted) - 0.005).toBe(false);
      // The amount actually sent is capped at what they owe: never the lender's full $22.
      expect(Math.round(Math.min(22, borrowerRemaining(discounted)) * 1e6) / 1e6).toBe(21);
   });

   it('"You\'re paid $X" says what THEY paid, before and after the server closed the loan', () => {
      expect(borrowerPaidTotal(discounted)).toBe(21);
      for (const state of ['top_up_pending', 'sent', 'absorbed']) {
         expect(borrowerPaidTotal({ ...discounted, repaidAmount: 22, repaymentStatus: 'Paid', feeDiscountState: state })).toBe(21);
      }
      // released = they paid the whole total themselves
      expect(borrowerPaidTotal({ ...discounted, repaidAmount: 22, repaymentStatus: 'Paid', feeDiscountState: 'released' })).toBe(22);
   });

   it('once the loan is Paid (top-up pending, sent or absorbed) nothing is owed and nothing is discounted again', () => {
      for (const state of ['top_up_pending', 'sent', 'absorbed', 'released']) {
         const closed = { ...discounted, repaidAmount: 22, repaymentStatus: 'Paid', feeDiscountState: state };
         expect(borrowerRemaining(closed)).toBe(0);
         expect(feeDiscountLeft(closed)).toBe(0);
      }
   });

   it('a top-up that is pending never makes the borrower owe: the loan is not in the "to pay" list', () => {
      const pending = { ...discounted, repaidAmount: 22, repaymentStatus: 'Paid', feeDiscountState: 'top_up_pending' };
      // Repay's activeLoans filter
      expect(pending.repaymentStatus !== 'Paid' && borrowerRemaining(pending) > 0).toBe(false);
   });

   it('the level-up preview: paying their side counts as fully repaid', () => {
      const progression = evaluateCreditProgression({
         currentLimit: 20,
         isVerified: true,
         repaidAmount: 21,
         totalRepaymentAmount: borrowerTotal(discounted),
         loanAmount: 20,
         dueDate: '2026-12-20T00:00:00.000Z',
         dueTimezone: 'Asia/Manila',
         paidAt: '2026-12-10T00:00:00.000Z',
         fundedAt: '2026-11-20T00:00:00.000Z',
         joinedAt: '2026-11-01T00:00:00.000Z'
      });
      expect(progression.isFullyRepaid).toBe(true);
   });

   it('a payment plan added later: the part shown never exceeds what they owe in all', () => {
      const loan = { ...discounted, totalRepaymentAmount: 88, repaidAmount: 44, repaymentStatus: 'Partial', repaymentSchedule: [{ due: '2026-12-05', amount: 44 }, { due: '2026-12-20', amount: 44 }] };
      const next = currentMilestone(loan as never);
      expect(next?.amountLeft).toBe(44);
      expect(Math.min(next!.amountLeft, borrowerRemaining(loan))).toBe(43);
   });

   it('client and server say the same number', () => {
      for (const repaid of [0, 0.01, 6, 20.5, 21, 21.6]) {
         const loan = { ...discounted, repaidAmount: repaid, repaymentStatus: repaid > 0 ? 'Partial' : 'Unpaid' };
         expect(
            serverBorrowerOwes({ total_repayment_amount: 22, repaid_amount: repaid, repayment_status: loan.repaymentStatus, fee_discount_amount: 1, fee_discount_state: 'attached' })
         ).toBe(borrowerRemaining(loan));
      }
   });
});

describe('the other borrower screens (history, detail, profile card, delete request, account restricted, progress)', () => {
   const closedWith = (state: string, amount = 1) => ({ ...discounted, loanAmount: 20, repaidAmount: 22, repaymentStatus: 'Paid', feeDiscountAmount: amount, feeDiscountState: state });

   it.each(SWITCH_OFF_LOANS.map((loan, i) => [i, loan] as const))('switch off, loan shape %i: every screen shows today\'s numbers', (_i, loan) => {
      const withPrincipal = { ...loan, loanAmount: 20 };
      // TransactionDetail / TransactionHistory / profile Card / DeleteLoanRequestModal: "Payback", "out of", "repaying"
      expect(borrowerPaidTotal(loan)).toBe(toNumber(loan.totalRepaymentAmount));
      // TransactionDetail "Repaid" and "Outstanding"
      expect(borrowerRepaidSoFar(loan)).toBe(toNumber(loan.repaidAmount));
      expect(borrowerRemaining(loan)).toBe(Math.max(0, loan.totalRepaymentAmount - loan.repaidAmount));
      expect(shownFeeDiscount(loan)).toBe(0);
      expect(usedFeeDiscount(loan)).toBe(0);
      // "Return interest": the amount a lender sends back
      expect(returnableInterest(withPrincipal)).toBe(Math.round((loan.totalRepaymentAmount - 20) * 100) / 100);
      // Repay progress bar
      const total = borrowerTotal(loan);
      expect(total <= 0 ? 0 : Math.min(100, Math.round((toNumber(loan.repaidAmount) / total) * 100))).toBe(
         Math.min(100, Math.round((toNumber(loan.repaidAmount) / toNumber(loan.totalRepaymentAmount)) * 100))
      );
      // Account restricted: "Repay $X to continue"
      const row = { due_date: '2020-01-01T00:00:00.000Z', loan_status: 'Lent', repayment_status: loan.repaymentStatus, repaid_amount: loan.repaidAmount, total_repayment_amount: loan.totalRepaymentAmount };
      const before = Math.max(0, loan.totalRepaymentAmount - loan.repaidAmount);
      const support = calculateDefaultedBorrowerSupport([row]);
      expect(support.openAmount ?? support.overdueAmount).toBe(loan.repaymentStatus === 'Paid' ? 0 : before);
   });

   it('an open discounted loan: they are shown $21 everywhere, with the −$1 line', () => {
      expect(borrowerPaidTotal(discounted)).toBe(21);
      expect(shownFeeDiscount(discounted)).toBe(1);
      expect(borrowerRepaidSoFar({ ...discounted, repaidAmount: 6, repaymentStatus: 'Partial' })).toBe(6);
      // progress: $10.50 of their $21 is half way, not 48%
      expect(Math.round((10.5 / borrowerTotal({ ...discounted, repaidAmount: 10.5, repaymentStatus: 'Partial' })) * 100)).toBe(50);
      const support = calculateDefaultedBorrowerSupport([
         { due_date: '2020-01-01T00:00:00.000Z', loan_status: 'Lent', repayment_status: 'Unpaid', repaid_amount: 0, total_repayment_amount: 22, fee_discount_amount: 1, fee_discount_state: 'attached' }
      ]);
      expect(support.overdueAmount).toBe(21);
   });

   it('after it closed: history says they paid $21, with "−$1 discount"; the lender still sees $22', () => {
      for (const state of ['top_up_pending', 'sent', 'absorbed']) {
         const closed = closedWith(state);
         expect(borrowerPaidTotal(closed)).toBe(21);
         expect(borrowerRepaidSoFar(closed)).toBe(21);
         expect(shownFeeDiscount(closed)).toBe(1);
         expect(borrowerRemaining(closed)).toBe(0);
         expect(closed.totalRepaymentAmount).toBe(22); // what a lender screen reads
         expect(closed.repaidAmount).toBe(22);
      }
      // a $0.50 gap top-up
      expect(borrowerPaidTotal(closedWith('sent', 0.5))).toBe(21.5);
      expect(borrowerRepaidSoFar(closedWith('sent', 0.5))).toBe(21.5);
      // released: they paid it all themselves
      expect(borrowerRepaidSoFar(closedWith('released'))).toBe(22);
      expect(shownFeeDiscount(closedWith('released'))).toBe(0);
   });

   it('"return interest": only the fee the borrower paid goes back to them', () => {
      expect(returnableInterest(closedWith('sent'))).toBe(1);
      expect(returnableInterest(closedWith('top_up_pending'))).toBe(1);
      expect(returnableInterest(closedWith('absorbed'))).toBe(1);
      expect(returnableInterest(closedWith('sent', 0.5))).toBe(1.5);
      expect(returnableInterest(closedWith('released'))).toBe(2);
      expect(returnableInterest({ ...plain, loanAmount: 20, repaidAmount: 22, repaymentStatus: 'Paid' })).toBe(2);
   });
});

describe('the request form fee line', () => {
   it('$20 loan: fee $2 → $1, pay back $21', () => {
      expect(discountedFee(20, 22, 1)).toEqual({ fee: 2, off: 1, feeToPay: 1, totalToPay: 21 });
      expect(shortDollars(2)).toBe('$2');
      expect(shortDollars(1)).toBe('$1');
      expect(shortDollars(1.5)).toBe('$1.50');
   });

   it('never more than half the fee, whatever the server said', () => {
      expect(discountedFee(10, 11, 1).off).toBe(0);
      expect(discountedFee(15, 16.5, 1).off).toBe(0);
      expect(discountedFee(80, 88, 1)).toEqual({ fee: 8, off: 1, feeToPay: 7, totalToPay: 87 });
   });

   it('only a server yes counts', () => {
      expect(quotedDiscount({ ok: true, amount: 1 })).toBe(1);
      expect(quotedDiscount({ ok: true })).toBe(0);
      expect(quotedDiscount({ ok: true, amount: -1 })).toBe(0);
      expect(quotedDiscount({ ok: false, reason: 'reserve' })).toBe(0);
   });
});

describe('before the request is sent', () => {
   const args = { loanAmount: 20, total: 22, split: false };
   beforeEach(() => {
      invoke.mockReset();
      rpc.mockReset();
      forgetShownFeeDiscount();
   });

   it('nothing on screen: the server is not asked at all', async () => {
      expect(await recheckFeeDiscountBeforeSubmit(args)).toBe('none');
      rememberShownFeeDiscount(args, { ok: false, reason: 'none' });
      expect(await recheckFeeDiscountBeforeSubmit(args)).toBe('none');
      expect(invoke).not.toHaveBeenCalled();
   });

   it('shown and still held: ok', async () => {
      rememberShownFeeDiscount(args, { ok: true, amount: 1 });
      invoke.mockResolvedValue({ data: { ok: true, amount: 1 }, error: null });
      expect(await recheckFeeDiscountBeforeSubmit(args)).toBe('ok');
      expect(invoke).toHaveBeenCalledWith('confirm-loan-payment', { body: { action: 'fee_discount_quote', ...args } });
   });

   it('shown but the reserve ran out meanwhile: gone, and the form is told to refresh', async () => {
      rememberShownFeeDiscount(args, { ok: true, amount: 1 });
      invoke.mockResolvedValue({ data: { ok: false, reason: 'reserve' }, error: null });
      const heard = vi.fn();
      window.addEventListener('moodeng:fee-discount-changed', heard);
      expect(await recheckFeeDiscountBeforeSubmit(args)).toBe('gone');
      expect(heard).toHaveBeenCalledTimes(1);
      window.removeEventListener('moodeng:fee-discount-changed', heard);
      // The second tap goes through at the normal fee without asking again.
      expect(await recheckFeeDiscountBeforeSubmit(args)).toBe('none');
   });

   it('shown for another amount: not this request\'s business', async () => {
      rememberShownFeeDiscount({ ...args, loanAmount: 30, total: 33 }, { ok: true, amount: 1 });
      expect(await recheckFeeDiscountBeforeSubmit(args)).toBe('none');
      expect(invoke).not.toHaveBeenCalled();
   });

   it('any error from the server reads as "no discount"', async () => {
      invoke.mockResolvedValue({ data: null, error: { message: 'boom' } });
      expect(await fetchFeeDiscountQuote(args)).toEqual({ ok: false, reason: 'error' });
      invoke.mockRejectedValue(new Error('network'));
      expect(await fetchFeeDiscountQuote(args)).toEqual({ ok: false, reason: 'error' });
      rpc.mockResolvedValue({ data: null, error: { message: 'function public.my_fee_discount() does not exist' } });
      expect(await fetchMyFeeDiscount()).toEqual({ enabled: false, available: false });
   });
});

describe('the Early Payer medal', () => {
   const now = Date.parse('2026-12-10T10:00:00Z');
   const mine = { enabled: true, available: true, earned_amount: 1, earned_at: '2026-12-10T09:59:30Z' };
   it('shows for a discount earned just now', () => {
      expect(earnedJustNow(mine, now)).toBe(1);
   });
   it('not for one earned earlier (an older loan), a bad date, or a zero amount', () => {
      expect(earnedJustNow({ ...mine, earned_at: '2026-12-10T09:40:00Z' }, now)).toBe(0);
      expect(earnedJustNow({ ...mine, earned_at: 'nope' }, now)).toBe(0);
      expect(earnedJustNow({ ...mine, earned_amount: 0 }, now)).toBe(0);
      expect(earnedJustNow({ ...mine, earned_at: null }, now)).toBe(0);
   });
});

describe('cash-out "you repay" figure (Withdraw.tsx repayUsdc)', () => {
   const old = (total: number | string) => Math.round(Number(total) * 100) / 100;
   it('no discount on the loan (switch off): exactly the old figure, the total rounded to cents', async () => {
      const { cashOutRepayFigure } = await import('@/lib/feeDiscount');
      for (const total of [22, 16.5, 11, 27.499, 33.005, '45.10', 0]) {
         expect(cashOutRepayFigure({ totalRepaymentAmount: total, repaidAmount: 0 })).toBe(old(total));
         // states that take nothing off what they pay now
         for (const feeDiscountState of ['released', 'void', undefined]) {
            expect(cashOutRepayFigure({ totalRepaymentAmount: total, repaidAmount: 0, feeDiscountAmount: 1, feeDiscountState })).toBe(old(total));
         }
      }
   });
   it('an attached discount: their side of the total ($22 loan, $1 off = $21)', async () => {
      const { cashOutRepayFigure } = await import('@/lib/feeDiscount');
      expect(cashOutRepayFigure({ totalRepaymentAmount: 22, repaidAmount: 0, feeDiscountAmount: 1, feeDiscountState: 'attached' })).toBe(21);
   });
   it('the cash-out screen uses it', async () => {
      const { readFileSync } = await import('node:fs');
      const src = readFileSync('src/views/withdraw/Withdraw.tsx', 'utf8');
      expect(src).toContain('repayUsdc: isPreview ? 55 : primaryLoan ? cashOutRepayFigure(primaryLoan) : null');
   });
});
