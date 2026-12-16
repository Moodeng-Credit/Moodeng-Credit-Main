// What the pay landing check found (public.pay_landings: the payslip's own take-home pay, looked for in their histories),
// worded for the places that would else say "not seen" about the same pay (George 2026-12-16). The pay card asks how much
// arrives each payday and some type their pay for a whole month, so its check looks for an amount that never comes in.
// Team only. Pure: no I/O, no clock.
const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

/** The payslip's pay that was found in a history; null when it was not. Pure. */
export const payLandedOf = (row: unknown): { net: number; on: string; text: string } | null => {
   const r = obj(row);
   const net = typeof r.payslip_net === 'number' && r.payslip_net > 0 ? r.payslip_net : null;
   const on = typeof r.landed_on === 'string' ? r.landed_on.slice(0, 10) : '';
   if (r.status !== 'landed' || net == null || !DAY.test(on)) return null;
   const where = typeof r.landed_in === 'string' && r.landed_in.trim() ? ` in ${r.landed_in.trim().slice(0, 60)}` : '';
   return { net, on, text: `${peso(net)}, landed on ${Number(on.slice(8))} ${MONTHS[Number(on.slice(5, 7)) - 1]}${where}` };
};

/** Two amounts of one payday this far apart are not the same pay: the pay card's own margin (payRoute.ts). */
const isFar = (typed: number, net: number) => Math.abs(typed - net) > Math.max(500, net * 0.25);
/** Pay can come this many days before payday. */
const EARLY_DAYS = 4;

/**
 * The pay card's check found no such pay, but the payslip's pay is in the history on that payday: what to say instead.
 * `far` = the amount they typed is not what the payslip says. Null = leave the check's own words: it found something, the
 * pay that landed is older than the payday it looked at, or the amount is no single payday's. Pure.
 */
export const landedInstead = (route: unknown, check: unknown, landing: unknown): { text: string; far: boolean } | null => {
   const r = obj(route);
   const c = obj(check);
   const found = payLandedOf(landing);
   if (!found || c.status !== 'not_found' || r.who !== 'employer' || r.when === 'changes' || typeof r.amount !== 'number') return null;
   const payday = typeof c.payday === 'string' ? Date.parse(`${c.payday.slice(0, 10)}T00:00:00Z`) : NaN;
   if (Number.isFinite(payday) && Date.parse(`${found.on}T00:00:00Z`) < payday - EARLY_DAYS * 86_400_000) return null;
   const far = isFar(r.amount, found.net);
   return { text: `${far ? `Not ${peso(r.amount)}: the` : 'The'} payslip’s pay, ${found.text}.`, far };
};
