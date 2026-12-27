// 13th-month pay and one-time bonuses are not a normal month (George, 2026-12-27): a half-month payslip with the 13th month
// in it was doubled, so the person page showed more than twice what they really take home in a month.
//
// The payslip keeps its gross and take-home pay AS PRINTED: the sum check, the look for the pay landing in a history and
// the marks on the photo all need the printed numbers. The reader copies the one-time lines next to them (one_time_pay),
// and normalPay takes them out in the one place where a payslip becomes a month of pay (payslipMonth.ts, computeMetrics in
// incomeDocs.ts, and the admin's household line).
// The reader's list is not taken blindly: a line whose NAME is ordinary pay (overtime, an allowance, an attendance bonus) stays
// in. Any other name on the list is out, also one we never saw: real payslips print "13 Mnth Pay Non Txble" and "13thMo Sal
// NT", and a list of known names would miss the next spelling without a word. The team sees every line that was left out.
// A little low, never too high. Pure, no imports.

export type PayLine = { label: string; amount: number };

/** One-time whatever other words are in the name ("13thMo Sal NT", "Year-End Performance Bonus", "SIL Conversion"). */
const ONCE = [
   /\b(1[34]|xiii|xiv)\s*-?\s*(th)?[\s.-]*(months?|mnths?|mths?|mons?|mos?)(?=pay|[^a-z]|$)/i,
   /\b(thirteenth|fourteenth|year[- ]?end|mid[- ]?year|christmas|xmas|anniversary|signing|sign[- ]on|loyalty)\b/i,
   /\b(performance[- ]based|productivity enhancement|hari raya|gaji ke[- ]?1[34])\b/i,
   /\b(annual|yearly|holiday)\b.*\b(bonus|gift|incentive)\b/i,
   /\b(leaves?|sil|vl|sl)\b.{0,20}\b(conver|encash|moneti[sz]|cash)/i
];
/** Ordinary pay, also when the reader listed it. */
const NORMAL =
   /\b(basic|regular|salary|wages?|gaji|overtime|ot|night|nd|holiday|shift|differential|hazard|allowances?|tunjangan|subsidy|de ?minimis|commissions?|sales|quota|output|production|productivity|incentives?|kpi|attendance|perfect|perform\w*|monthly|weekly|daily|leaves?|paid time off|pto|retro\w*|back ?pay|adjustments?|refunds?|total|gross|net|earnings)\b/i;

/** Is this line of the reader's list really one that does not come every payday? Pure. */
export const isOneTimePay = (label: string): boolean => ONCE.some((re) => re.test(label)) || (Boolean(label.trim()) && !NORMAL.test(label));

/** The one-time lines of a payslip, from whatever the reader sent. Pure. */
export const oneTimeLines = (lines: ReadonlyArray<PayLine> | null | undefined): PayLine[] =>
   (Array.isArray(lines) ? lines : []).filter((l) => Number.isFinite(l?.amount) && l.amount > 0 && isOneTimePay(String(l.label ?? '')));

const round2 = (n: number) => Math.round(n * 100) / 100;

type PaySlipLike = { gross_pay: number | null; net_pay: number | null; total_deductions?: number | null; one_time_pay?: ReadonlyArray<PayLine> | null };

/**
 * A payslip's pay without the one-time lines; `one_time` = what was taken out (0 = none, and both numbers are the printed
 * ones). Most payslips have the 13th month inside the gross; some print it apart, and then only the take-home pay has it.
 * Lines that come to more than the pay itself are a misread: nothing is taken out. Nothing left at all (a payslip for
 * the 13th month alone) = no normal pay on it, both null. Pure.
 */
export const normalPay = (p: PaySlipLike): { gross: number | null; net: number | null; one_time: number } => {
   const printed = { gross: p.gross_pay, net: p.net_pay, one_time: 0 };
   const extra = round2(oneTimeLines(p.one_time_pay).reduce((sum, l) => sum + l.amount, 0));
   if (!(extra > 0)) return printed;
   const { gross_pay: gross, net_pay: net } = p;
   const taken = p.total_deductions ?? null;
   const apart = gross != null && net != null && (net > gross + 1 || (taken != null && Math.abs(gross + extra - taken - net) <= 1));
   if (apart ? extra > (net as number) + 1 : extra > (gross ?? net ?? 0) + 1) return printed;
   const normalGross = gross == null ? null : apart ? gross : Math.max(0, round2(gross - extra));
   const left = net == null ? null : Math.max(0, round2(net - extra));
   if (!((normalGross ?? 0) > 1) && !((left ?? 0) > 1)) return { gross: null, net: null, one_time: extra };
   // The loans took all of the normal pay: 1 peso, because a take-home pay of 0 means "not printed" everywhere, and the
   // whole gross would then count (countedPay, and counted_pay in the database).
   return { gross: normalGross, net: left == null ? null : Math.max(1, left), one_time: extra };
};
