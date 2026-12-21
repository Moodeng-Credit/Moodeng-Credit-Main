// "Paid week" / "Paid month" in admin (migration 20261221220000_paid_extension.sql): the team pushes a loan's due date a
// week or a month for a fee (admin_extend_loan_paid). The fee is prefilled from the rule (admin_paid_extension_quote)
// and can be changed. The team may go past the borrower's 30 days from the first due day; the form warns.
// Pure helpers; the calls live in adminSupabase.ts.

export type PaidExtensionKind = 'week' | 'month';
/** One kind in admin_paid_extension_quote. past_days = new due day - the loan's first due day. */
export type PaidExtensionQuoteKind = {
   days: number;
   fee_pct: number;
   min_fee: number;
   fee: number;
   new_due_on: string;
   total_after: number;
   past_days: number;
};
/** What admin_paid_extension_quote returns. Dates are 'YYYY-MM-DD'. */
export type PaidExtensionQuote = {
   loan_id: string;
   due_on: string;
   first_due_on: string;
   /** paid_extension_max_total_days (default 30): the borrower's cap. */
   max_total: number;
   total_before: number;
   week: PaidExtensionQuoteKind;
   month: PaidExtensionQuoteKind;
};

/** The warning line when the new date would be past the borrower's cap from the first due day, else null. Pure. */
export const paidCapWarning = (q: Pick<PaidExtensionQuote, 'max_total'>, k: Pick<PaidExtensionQuoteKind, 'past_days'>): string | null =>
   Number(k.past_days) > Number(q.max_total)
      ? `Warning: the new date is ${Number(k.past_days)} days past the first due day (borrowers can go ${Number(q.max_total)} at most; the credit line writes off 30 days after the first due day).`
      : null;

/** '$3' / '$2.50'. Pure. */
export const paidUsd = (v: number): string => `$${Number.isInteger(v) ? v : v.toFixed(2)}`;

/** The fee field as typed: dollars and cents from 0 up to the amount borrowed, else null. Pure. */
export const parsePaidFee = (text: string, loanAmount: number | null | undefined): number | null => {
   const t = text.trim();
   if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
   const v = Number(t);
   return Number.isFinite(v) && v >= 0 && v <= Number(loanAmount ?? 0) ? v : null;
};

/**
 * The line added to the borrower's extension message (email / Telegram), after the team's own reason:
 * "Extension fee $3 added. You now pay $25." Pure.
 */
export const paidExtensionNotice = (reason: string | null, fee: number, totalAfter: number, repaid = 0): string => {
   const owed = Math.max(0, Math.round((totalAfter - repaid) * 100) / 100);
   const line = `Extension fee ${paidUsd(fee)} added. You now pay ${paidUsd(owed)}.`;
   return reason?.trim() ? `${reason.trim()} · ${line}` : line;
};
