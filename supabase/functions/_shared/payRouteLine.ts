// "How do you get paid?": the saved answer, and the team's line about it on a loan request. Kept apart from payRoute.ts
// (which reads the histories) so the loan-request function only carries this much.

import { currencyOf, PER_USD, typedMoney } from './foreignPay.ts';
import { landedInstead } from './payLanded.ts';

export type PayRoute = {
   where: 'gcash' | 'maya' | 'bank' | 'cash';
   /** The bank or app by name when where = bank. */
   account: string | null;
   when: 'once' | 'twice' | 'weekly' | 'changes';
   /** Days of the month; 31 = the last day. Empty for weekly and changes. */
   days: number[];
   /** Pesos each time they are paid; for "changes", in a normal month. Always pesos, whatever they typed it in. */
   amount: number;
   /** What they typed, when it was in another currency (JPY); both missing = pesos. */
   currency?: string;
   typed?: number;
   who: 'employer' | 'customers' | 'family';
   from: string | null;
   /** The account they named first, when they changed it on the form (change_pay_account). */
   was?: string | null;
};
export type PayRouteCheck = {
   status: 'matched' | 'mismatch' | 'not_found' | 'no_history' | 'cash';
   /** The payday that was looked at. */
   payday: string | null;
   /** no_history: the first day the history must show. */
   ask_from: string | null;
   /** The pay that was seen, as printed. */
   seen_amount: number | null;
   seen_currency: string | null;
   seen_on: string | null;
   seen_sender: string | null;
   seen_in: string | null;
   /** The pay seen, in pesos a month (for what is left after bills). */
   monthly: number | null;
   day_ok: boolean | null;
   amount_ok: boolean | null;
   /** null = the history does not say who sent it. */
   sender_ok: boolean | null;
   detail: string;
};

export const num = (n: number) => Math.round(n).toLocaleString('en-US');
export const where = (r: PayRoute) => (r.where === 'gcash' ? 'GCash' : r.where === 'maya' ? 'Maya' : r.where === 'bank' ? (r.account ?? 'their bank') : 'cash');

/** What they said, in one line for the team. Pure. */
export const payRouteSaid = (r: PayRoute): string => {
   const ord = (d: number) => (d === 31 ? 'the last day' : `the ${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`);
   const when = r.when === 'weekly' ? 'every week' : r.when === 'changes' ? 'a month, days change' : `on ${r.days.map(ord).join(' and ')}`;
   const who = r.who === 'customers' ? 'from customers' : `from ${r.from}${r.who === 'family' ? ' (family)' : ''}`;
   return `${typedMoney(r)} ${when}, ${who}, into ${where(r)}${r.was ? ` (first said ${r.was})` : ''}`;
};

/** A saved answer, or null when it is missing or not one. Pure. */
export const payRouteFrom = (v: unknown): PayRoute | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<PayRoute>) : null;
   if (!o || !['gcash', 'maya', 'bank', 'cash'].includes(o.where as string) || !['once', 'twice', 'weekly', 'changes'].includes(o.when as string)) return null;
   if (!['employer', 'customers', 'family'].includes(o.who as string) || !Number.isFinite(o.amount) || (o.amount as number) <= 0 || !Array.isArray(o.days)) return null;
   const days = o.days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 31);
   if ((o.when === 'once' && days.length !== 1) || (o.when === 'twice' && days.length !== 2)) return null;
   // One line each, as short as the card allows: these go into a team message.
   const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '') || null;
   const code = currencyOf(o.currency);
   const own = code !== 'PHP' && PER_USD[code] && Number.isFinite(o.typed) && (o.typed as number) > 0 ? { currency: code, typed: o.typed } : {};
   return { where: o.where!, account: line(o.account, 40), when: o.when!, days, amount: o.amount!, ...own, who: o.who!, from: line(o.from, 60), ...(line(o.was, 40) ? { was: line(o.was, 40) } : {}) };
};

// The website's type check reads this file too (theirBank.ts), so no import from the web here.
// deno-lint-ignore no-explicit-any
type Svc = { from: (table: string) => any };
const ICON: Record<PayRouteCheck['status'], string> = { matched: '✅', mismatch: '⚠️', not_found: '⚠️', no_history: '❔', cash: '💵' };
/**
 * The team's line on a loan request: what they said, and what their history shows. `landing` = their pay_landings row: pay
 * that check found is never called missing here because they typed another amount. Pure.
 */
export const payRouteLine = (
   route: PayRoute,
   check: (Pick<PayRouteCheck, 'status' | 'detail'> & { payday?: string | null }) | null,
   landing: unknown = null
): string => {
   const instead = landedInstead(route, check, landing);
   const seen = instead ? `${instead.far ? '⚠️' : '❔'} ${instead.text}` : check ? `${ICON[check.status]} ${check.detail}` : '❔ Not checked against a history yet.';
   return `💰 Pay: ${payRouteSaid(route)}\n${seen}`;
};

/** The same, loaded for one person. Nothing when they never answered, or on any failure. */
export const loadPayRouteLines = async (svc: Svc, userId: string | null | undefined): Promise<string[]> => {
   if (!userId) return [];
   try {
      const [u, c, l] = await Promise.all([
         svc.from('users').select('pay_route, pay_route_at').eq('id', userId).maybeSingle(),
         svc.from('pay_route_checks').select('status, detail, payday, route_at').eq('user_id', userId).maybeSingle(),
         svc.from('pay_landings').select('status, payslip_net, currency, landed_on, landed_in').eq('user_id', userId).maybeSingle()
      ]);
      const user = u.error ? null : (u.data as { pay_route?: unknown; pay_route_at?: string | null } | null);
      const route = payRouteFrom(user?.pay_route);
      const check = c.error ? null : (c.data as (Pick<PayRouteCheck, 'status' | 'detail' | 'payday'> & { route_at: string | null }) | null);
      // A check of an older answer says nothing about this one.
      const fresh = check && Date.parse(check.route_at ?? '') === Date.parse(user?.pay_route_at ?? '') ? check : null;
      if (!route) return [];
      // Loaded only when needed: this file stays light for its other readers.
      const landing = l.error || !l.data ? null : await (await import('./notAddingUpLoad.ts')).withSender(svc, userId, l.data);
      return [payRouteLine(route, fresh, landing)];
   } catch {
      return [];
   }
};
