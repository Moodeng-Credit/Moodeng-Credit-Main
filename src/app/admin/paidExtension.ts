// "Paid month" in admin (migration 20261221220000_paid_extension.sql): the team pushes a loan's due date one month for a
// fee (admin_extend_loan_paid). The fee is prefilled from the rule (admin_paid_extension_quote) and can be changed.
// Pure helpers; the calls live in adminSupabase.ts.

/** What admin_paid_extension_quote returns. Dates are 'YYYY-MM-DD'. */
export type PaidExtensionQuote = {
   loan_id: string;
   days: number;
   fee_pct: number;
   fee: number;
   due_on: string;
   new_due_on: string;
   total_before: number;
   total_after: number;
};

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
