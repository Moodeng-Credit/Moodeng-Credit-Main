// What the pay landing check found (public.pay_landings: the payslip's own take-home pay, looked for in their histories),
// worded for the places that would else say "not seen" about the same pay (George 2026-12-16). The pay card asks how much
// arrives each payday and some type their pay for a whole month, so its check looks for an amount that never comes in.
// Team only. Pure: no I/O, no clock.
import { currencyOf, moneyWithPhp, toPhp, typedMoney } from './foreignPay.ts';

const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** An amount; a database can send it as text. */
const amount = (v: unknown): number | null => {
   const n = typeof v === 'string' && v.trim() ? Number(v) : v;
   return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
};
const dayText = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/**
 * The look itself compares the amount and the day, never the sender: whoever says the pay landed says this too, or the other
 * one when the line it came in on names the borrower (`from_self` on the row: landedFromSelf in notAddingUp.ts).
 */
const SENDER_NOT_CHECKED = 'Who sent it is not checked.';
const CAME_FROM_SELF = 'It came in under their own name.';

/**
 * The payslip's pay that was found in a history, and what is known of the sender; null when it was not. `net` is in the
 * payslip's own `currency`: compare it with that history's rows. `php` is what to hold against anything they typed (null = no
 * rate for that currency: not compared). Pure.
 */
export const payLandedOf = (row: unknown): { net: number; currency: string; php: number | null; on: string; text: string; sender: string } | null => {
   const r = obj(row);
   const net = amount(r.payslip_net);
   const on = typeof r.landed_on === 'string' ? r.landed_on.slice(0, 10) : '';
   if (r.status !== 'landed' || net == null || !DAY.test(on)) return null;
   const where = typeof r.landed_in === 'string' && r.landed_in.trim() ? ` in ${r.landed_in.trim().slice(0, 60)}` : '';
   const sender = r.from_self === true ? CAME_FROM_SELF : SENDER_NOT_CHECKED;
   const currency = currencyOf(r.currency);
   return { net, currency, php: toPhp(net, currency), on, text: `${moneyWithPhp(net, currency)}, landed on ${dayText(on)}${where}`, sender };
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
   const far = found.php != null && isFar(r.amount, found.php);
   // Close to what they typed, and still not found: the day or the sender they gave is what did not fit. Never an all-clear.
   return {
      text: far
         ? `Not ${typedMoney({ amount: r.amount, typed: r.typed, currency: r.currency })}: the payslip’s pay, ${found.text}. ${found.sender}`
         : `The payslip’s pay, ${found.text}. ${found.sender}`,
      far
   };
};

/** An AI's own words for pay that does not arrive. Pure. */
export const saysNotLanded = (text: string): boolean =>
   /\b(?:pay|payslip|salary|income|wages?|sahod)\b.*\b(?:not|never|no|isn['’]t|doesn['’]t)\b.*\bland(?:s|ed|ing)?\b/i.test(text);

/**
 * The line under a saved read that says the pay is not seen landing, when our own look over all their papers did find the
 * amount. Beside the AI's words, never instead of them: the AI may have meant the sender. Null when there is none. Pure.
 */
export const ownLook = (texts: readonly (string | null | undefined)[], landing: unknown): string | null => {
   const found = payLandedOf(landing);
   return found && texts.some((t) => t && saysNotLanded(t))
      ? `Our own look: the payslip’s pay, ${found.text}. ${found.sender}`
      : null;
};

/** Payslips older than this say nothing about their pay today. */
const MONTH_FRESH_DAYS = 120;
/**
 * One month of pay from their payslips added up (pre_screenings.payslip_month, sent on `at`): null when they cover less
 * than a month, or are old. The saved figures are totals over `months`, which is not always one. Pure.
 */
export const monthOfPayslips = (month: unknown, at: unknown, now: number): { gross: number; net: number } | null => {
   const m = obj(month);
   const sent = typeof at === 'string' ? Date.parse(at) : NaN;
   const gross = amount(m.gross);
   const net = amount(m.net);
   if (m.status !== 'full' || gross == null || net == null || net > gross) return null;
   if (!Number.isFinite(sent) || now - sent > MONTH_FRESH_DAYS * 86_400_000) return null;
   // Two 14-day payslips are a month of pay; only a longer stretch is brought back to one.
   const months = amount(m.months) ?? 1;
   const by = months > 1.2 ? months : 1;
   return { gross: gross / by, net: net / by };
};
