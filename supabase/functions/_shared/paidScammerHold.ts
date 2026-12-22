/**
 * loans.on_hold_reason of a funded loan whose borrower already paid someone who pretended to be us (the MAHJID case,
 * 2026-12-22). They are not asked to pay again: no reminder, no auto-pay (autoRepayRun skips every held loan), no pay
 * button. The loan stays Unpaid, because the lender has not got the money back; every count still has it as owed.
 * Same value in src/lib/paidScammerHold.ts and in the SQL functions. Set by hand:
 *   update loans set on_hold_since = now(), on_hold_reason = 'paid_scammer' where id = …
 */
export const PAID_SCAMMER_HOLD = 'paid_scammer';

/** False for a loan we don't ask the borrower to pay. */
export const askToPay = (loan: { on_hold_reason?: string | null } | null | undefined): boolean => loan?.on_hold_reason !== PAID_SCAMMER_HOLD;
