/**
 * Fee discount (spec 6k; supabase/migrations/20261130090000_fee_discount.sql): what the BORROWER pays.
 *
 * A loan with an attached discount keeps its full total in every record (the lender is owed all of it).
 * The borrower's side is total − discount; the reserve pays the rest to the lender. Every borrower screen
 * that shows or sends an amount goes through these helpers. Lender and admin screens do not.
 *
 * With the switch off no loan has feeDiscountState 'attached', and each helper returns today's value.
 * Server twin: supabase/functions/_shared/feeDiscountAmount.ts.
 */
import { currentMilestone, type RepaymentMilestone } from '@/lib/repaymentSchedule';

export type FeeDiscountLoanLike = {
   totalRepaymentAmount?: number | string | null;
   repaidAmount?: number | string | null;
   repaymentStatus?: string | null;
   feeDiscountAmount?: number | string | null;
   feeDiscountState?: string | null;
};

const num = (value: unknown): number => {
   const n = Number(value ?? 0);
   return Number.isFinite(n) ? n : 0;
};
const cents = (n: number) => Math.round(n * 100) / 100;

/** The discount still to come off what the borrower pays: only while attached and the loan is open. */
export const feeDiscountLeft = (loan: FeeDiscountLoanLike | null | undefined): number => {
   if (!loan || loan.feeDiscountState !== 'attached' || loan.repaymentStatus === 'Paid') return 0;
   const amount = num(loan.feeDiscountAmount);
   if (!(amount > 0)) return 0;
   return Math.min(amount, Math.max(0, num(loan.totalRepaymentAmount) - num(loan.repaidAmount)));
};

/** What the borrower still has to pay: total − repaid, less an attached discount. */
export const borrowerRemaining = (loan: FeeDiscountLoanLike): number => {
   const left = Math.max(0, num(loan.totalRepaymentAmount) - num(loan.repaidAmount));
   const off = feeDiscountLeft(loan);
   return off > 0 ? Math.max(0, cents(left - off)) : left;
};

/**
 * What the borrower has to pay now: on a two-payment loan what is left of the payment due next, else what is left in all
 * (less an attached discount). The repay screen's "next payment" figure; the team's "Call today" page shows the same.
 */
export const borrowerDueNow = (loan: FeeDiscountLoanLike & { repaymentSchedule?: RepaymentMilestone[] | null }): number =>
   currentMilestone(loan)?.amountLeft ?? borrowerRemaining(loan);

/** What the borrower pays in all on this loan (the amount that closes it for them). */
export const borrowerTotal = (loan: FeeDiscountLoanLike): number => {
   const total = num(loan.totalRepaymentAmount);
   const off = feeDiscountLeft(loan);
   return off > 0 ? cents(total - off) : total;
};

/**
 * The cash-out screen's "you repay" figure: what THEY pay in all on the funded loan, to the cent. A loan
 * with no attached discount gives exactly the old figure (the total, rounded).
 */
export const cashOutRepayFigure = (loan: FeeDiscountLoanLike): number => cents(borrowerTotal(loan));

/**
 * What the borrower paid in all on a loan that is closed: the total, less a discount the reserve covered
 * (or is covering). For the "You're paid $X" screen.
 */
export const borrowerPaidTotal = (loan: FeeDiscountLoanLike): number => {
   const total = num(loan.totalRepaymentAmount);
   const state = loan.feeDiscountState;
   const amount = num(loan.feeDiscountAmount);
   if (amount > 0 && (state === 'attached' || state === 'top_up_pending' || state === 'sent' || state === 'absorbed')) {
      return cents(total - Math.min(amount, total));
   }
   return total;
};

const USED_STATES = ['top_up_pending', 'sent', 'absorbed'];

/** On a loan closed with a discount: the part of the total the reserve covered (0 for every other loan). */
export const usedFeeDiscount = (loan: FeeDiscountLoanLike | null | undefined): number => {
   if (!loan || !loan.feeDiscountState || !USED_STATES.includes(loan.feeDiscountState)) return 0;
   const amount = num(loan.feeDiscountAmount);
   return amount > 0 ? Math.min(amount, num(loan.totalRepaymentAmount)) : 0;
};

/** What the borrower has paid so far themselves (the reserve's part is not theirs). */
export const borrowerRepaidSoFar = (loan: FeeDiscountLoanLike): number => {
   const used = usedFeeDiscount(loan);
   return used > 0 ? Math.max(0, cents(num(loan.repaidAmount) - used)) : num(loan.repaidAmount);
};

/**
 * The discount to show on the borrower's own loan screens: what comes off (while attached) or came off (once
 * used). 0 = show nothing.
 */
export const shownFeeDiscount = (loan: FeeDiscountLoanLike | null | undefined): number => {
   if (!loan) return 0;
   if (loan.feeDiscountState === 'attached') return num(loan.feeDiscountAmount) > 0 ? num(loan.feeDiscountAmount) : 0;
   return usedFeeDiscount(loan);
};

/**
 * Interest a lender can hand back to the borrower ("return interest"): the fee the BORROWER paid. On a loan
 * closed with a discount the reserve paid part of the fee, and that part does not go to the borrower.
 */
export const returnableInterest = (loan: FeeDiscountLoanLike & { loanAmount?: number | string | null }): number =>
   Math.round((num(loan.totalRepaymentAmount) - num(loan.loanAmount) - usedFeeDiscount(loan)) * 100) / 100;

/** The request form's fee line: the full fee, the discount (never more than half the fee), what they pay. */
export const discountedFee = (loanAmount: number, total: number, discount: number) => {
   const fee = cents(total - loanAmount);
   const off = discount > 0 && fee >= 2 * discount ? discount : 0;
   return { fee, off, feeToPay: cents(fee - off), totalToPay: cents(total - off) };
};

export type FeeDiscountQuote = { ok: boolean; amount?: number; reason?: string; expires_at?: string };

/** The discount to show for this quote: 0 unless the server said yes. */
export const quotedDiscount = (quote: FeeDiscountQuote | null | undefined): number =>
   quote && quote.ok === true && num(quote.amount) > 0 ? num(quote.amount) : 0;

/** "$1" / "$1.50": dollars without trailing zeros. */
export const shortDollars = (n: number): string => `$${cents(n).toFixed(2).replace(/\.00$/, '')}`;
