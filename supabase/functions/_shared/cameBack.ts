// A payment that came back. No imports: the admin page uses scanFacts.ts, which uses this.
const CAME_BACK = /\b(reversal|reversed|refund(ed)?|chargeback|returned)\b/i;
/**
 * Money in that is only their own payment coming back ("Reversal of …", "Refund for card payment"): never money they got
 * (2026-12-27: a transfer that failed and came back was counted as money coming in). The one rule for it: income
 * (incomeDocs.notIncomeRows), a history's money in (intakeHistory.historyFacts), pay on a payday (intakeRead.payInput) and
 * what we ask about (scanFacts). The payment that went out stays as it is. Pure.
 */
export const cameBack = (row: { amount?: unknown; description?: unknown }): boolean =>
   typeof row.amount === 'number' && row.amount > 0 && typeof row.description === 'string' && CAME_BACK.test(row.description);
