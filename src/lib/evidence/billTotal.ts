// The whole amount a bill asks for (George 2026-12-29: "left says 3000 but bill says 14k").
//
// Some bills print the total on page 1 only. When just page 2 is sent, the reader finds this month's charge and the older
// unpaid months, and gives this month's charge as the amount. Then the two together are what is really asked.
// Pure: no I/O, no clock. Team pages only.

/** This month and the older months must make the total, give or take this: else one of the three was misread. */
export const BILL_PARTS_OFF_PHP = 5;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** A bill read (bills:bill) → the whole amount to pay; null = no amount was read. */
export function billTotalOf(v: Record<string, unknown>): number | null {
   const [due, month, before, late] = [num(v.amount_due), num(v.this_month), num(v.unpaid_before), num(v.months_late)];
   if (due == null || month == null || before == null) return due;
   const onlyThisMonth = Math.abs(due - month) <= BILL_PARTS_OFF_PHP && before > BILL_PARTS_OFF_PHP;
   // "0 months late" next to an older amount: the older amount may be paid already, so nothing is added.
   return onlyThisMonth && late !== 0 ? Math.round((month + before) * 100) / 100 : due;
}
