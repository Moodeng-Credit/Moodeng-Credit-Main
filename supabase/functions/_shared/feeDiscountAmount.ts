// Fee discount (spec 6k; migration 20261130090000_fee_discount.sql): what each side is told.
//
// A loan with an attached discount stays at its full total in every record. Only the borrower's side
// is smaller: they owe total − discount, the reserve pays the rest.
//   borrower texts (reminders, bot replies, the funded message)  → feeDiscountView(): the total is what THEY pay
//   borrower "you repaid" texts                                  → feeDiscountBorrowerPaidView(): what they paid
//   lender texts                                                 → the full amount (feeDiscountLenderView() only
//                                                                  changes it while our top-up has not landed)
//   team texts                                                   → both sides: feeDiscountTeamNote()
//
// Pure (no Deno.*, no npm: imports) so vitest and deno both run it. With the switch off no loan has a
// fee_discount_state, so every function here returns exactly what it was given (or '').

export type FeeDiscountLoan = {
   total_repayment_amount?: unknown;
   repaid_amount?: unknown;
   repayment_status?: unknown;
   repayment_schedule?: unknown;
   fee_discount_amount?: unknown;
   fee_discount_state?: unknown;
};

const num = (value: unknown): number => {
   const n = Number(value ?? 0);
   return Number.isFinite(n) ? n : 0;
};
const cents = (n: number) => Math.round(n * 100) / 100;
const dollars = (n: number) => `$${n.toFixed(2)}`;

/** The discount still to come off what the borrower pays: only while attached and the loan is open. */
export const feeDiscountLeft = (loan: FeeDiscountLoan | null | undefined): number => {
   if (!loan || loan.fee_discount_state !== 'attached' || loan.repayment_status === 'Paid') return 0;
   const amount = num(loan.fee_discount_amount);
   if (!(amount > 0)) return 0;
   // Never more than what is left on the loan.
   return Math.min(amount, Math.max(0, num(loan.total_repayment_amount) - num(loan.repaid_amount)));
};

/** What the borrower still has to pay on the whole loan: total − repaid, less an attached discount. Not rounded. */
export const borrowerOwes = (loan: FeeDiscountLoan): number => {
   const left = Math.max(0, num(loan.total_repayment_amount) - num(loan.repaid_amount));
   const off = feeDiscountLeft(loan);
   return off > 0 ? Math.max(0, cents(left - off)) : left;
};

/**
 * The loan as the borrower should be told about it: total_repayment_amount is what THEY pay in all.
 * (A loan with a payment plan never has an attached discount: adding a plan gives the discount back.)
 * For message text only: never write it back. `fee_discount_viewed` marks the copy, so team texts can tell.
 */
export const feeDiscountView = <T extends FeeDiscountLoan>(loan: T): T => {
   const off = feeDiscountLeft(loan);
   if (off <= 0) return loan;
   return { ...loan, total_repayment_amount: cents(num(loan.total_repayment_amount) - off), fee_discount_viewed: true } as T;
};

const USED_STATES = ['top_up_pending', 'sent', 'absorbed'];

/**
 * A loan the borrower closed with a discount: what they paid and what the reserve covers (loans.fee_discount_amount
 * holds the reserve's part once the discount is used). null for every other loan.
 */
export const feeDiscountSides = (
   loan: FeeDiscountLoan | null | undefined
): { borrowerPaid: number; topUp: number; state: string } | null => {
   if (!loan || typeof loan.fee_discount_state !== 'string' || !USED_STATES.includes(loan.fee_discount_state)) return null;
   const topUp = num(loan.fee_discount_amount);
   const total = num(loan.total_repayment_amount);
   if (!(topUp > 0) || topUp > total) return null;
   return { borrowerPaid: cents(total - topUp), topUp: cents(topUp), state: loan.fee_discount_state };
};

/** The closed loan as its BORROWER should read it: repaid = what they paid. Same object when there was no discount. */
export const feeDiscountBorrowerPaidView = <T extends FeeDiscountLoan>(loan: T): T => {
   const sides = feeDiscountSides(loan);
   if (!sides) return loan;
   return { ...loan, repaid_amount: sides.borrowerPaid, fee_discount_note: `Fee discount for paying early: −${dollars(sides.topUp)}` } as T;
};

/**
 * The closed loan as its LENDER should be told. Top-up landed: the full amount, untouched. Still on its way:
 * what has arrived, and that the rest is coming. Absorbed (the lender IS the reserve): what arrived, and why.
 */
export const feeDiscountLenderView = <T extends FeeDiscountLoan>(loan: T): T => {
   const sides = feeDiscountSides(loan);
   if (!sides || sides.state === 'sent') return loan;
   const note =
      sides.state === 'absorbed'
         ? `${dollars(sides.borrowerPaid)} received. The other ${dollars(sides.topUp)} is the fee discount from your own reserve.`
         : `${dollars(sides.borrowerPaid)} received, ${dollars(sides.topUp)} on its way from Moodeng (a fee discount we cover).`;
   return { ...loan, repaid_amount: sides.borrowerPaid, fee_discount_note: note } as T;
};

/**
 * For TEAM texts: both sides of a discounted loan, to append after the amount. '' for every other loan.
 *   on a borrower-side copy (feeDiscountView):  " + $1.00 fee-discount top-up"
 *   on the stored loan:                          " ($21.00 from borrower + $1.00 top-up)" (+ where the top-up stands)
 */
export const feeDiscountTeamNote = (loan: (FeeDiscountLoan & { fee_discount_viewed?: unknown }) | null | undefined): string => {
   if (!loan) return '';
   if (loan.fee_discount_viewed === true) {
      const off = num(loan.fee_discount_amount);
      return off > 0 ? ` + ${dollars(off)} fee-discount top-up` : '';
   }
   const open = feeDiscountLeft(loan);
   if (open > 0) return ` (${dollars(cents(num(loan.total_repayment_amount) - open))} from borrower + ${dollars(open)} top-up)`;
   const sides = feeDiscountSides(loan);
   if (!sides) return '';
   const where = sides.state === 'sent' ? ', sent' : sides.state === 'absorbed' ? ', absorbed by the reserve' : ', not sent yet';
   return ` (${dollars(sides.borrowerPaid)} from borrower + ${dollars(sides.topUp)} top-up${where})`;
};

/** The fee line for a request: full fee, the fee they pay, and the discount. */
export const discountedFee = (loanAmount: number, total: number, discount: number) => {
   const fee = cents(total - loanAmount);
   const off = discount > 0 && fee >= 2 * discount ? discount : 0;
   return { fee, off, feeToPay: cents(fee - off), totalToPay: cents(total - off) };
};
