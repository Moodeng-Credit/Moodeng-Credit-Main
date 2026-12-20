// SIGN-UP PAYROLL PATH (switch signup_payroll_path, migration 20261220120000): the history they sent on the sign-up
// against their own "How do you get paid?" answer, with the same compare the loan form's card uses
// (payRoute.ts payRouteCheck). Only on a pre-screening stamped with rules.payroll, for someone with a job, and only
// when their pay card answer is whole. Pure: the reader (intakeRead.ts) gives it the rows it already has in memory.
import type { Extracted } from './incomeDocs.ts';
import type { IntakeAnswers, IntakeReads, PayrollCheck } from './intakeCards.ts';
import { familyRouteKey, famnameOk, isAbroad, onMoneyIn, onPayroll, payrollRouteKey } from './intakeCards.ts';
import { type PayRoute, validPayRoute } from './intakePayroll.ts';
import { historiesOf } from './payLanding.ts';
import { payRouteCheck, senderMatches, underOwnName } from './payRoute.ts';
import { senderOf } from './scanFacts.ts';

/** Their answers and rules, when this pre-screening is on the payroll path with a whole pay card answer; else null. Pure. */
export const payrollRouteOf = (answers: unknown, reads: unknown): PayRoute | null => {
   const a = (answers && typeof answers === 'object' ? answers : {}) as IntakeAnswers;
   const r = (reads && typeof reads === 'object' ? reads : {}) as IntakeReads;
   // A client abroad: never "How do you get paid?" (intakeAbroadCheck.ts looks at their history instead).
   if (!onPayroll(a, r) || isAbroad(a)) return null;
   const route = a.payroute;
   return route && validPayRoute(route) && route.who === 'employer' ? route : null;
};

// The words payRouteCheck writes when the money came from the borrower themselves (ownMoneyNote).
const OWN_MONEY = /\b(under their own name|from their own number)\b/;
const DAY_MS = 86_400_000;
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const daysApart = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
/**
 * The other payday of the same pay month (less than 28 days before the newest one the history covers). payRouteCheck
 * stops at the newest payday a history covers: "₱20,000 on the 7th and 22nd", a history past the 22nd with nothing
 * near it, and the pay on the 6th came out not_found ("Last seen 6 Dec"). On the path a pay line on either payday of
 * that month counts. Paid once a month, the payday before is a month back: the newest one must show it (not_found).
 */
const SAME_PAY_MONTH_DAYS = 28;

/**
 * The check for one history read (all its pages merged). today = Manila's day; sentAt = when it was sent (now); idName
 * = their own name when known (else the name on the history). Pure.
 */
export const intakePayrollCheck = (route: PayRoute, doc: Extracted, o: { today: string; sentAt: string; idName?: string | null }): PayrollCheck => {
   const histories = historiesOf([{ source: 'intake', group: 'gcash', extracted: doc, created_at: o.sentAt }]);
   // A history sent with the sign-up is the answer to the card: there is no earlier card time.
   const asked = { ...route, was: route.was ?? null };
   const newest = payRouteCheck(asked, histories, o.today, null, o.idName ?? null);
   // Not on the newest payday the history covers: the same check, as on a day before that payday could be looked at
   // (5 days before it: payRouteCheck looks up to 4 days ahead for pay that comes early). The same day window, amount
   // band and sender rules; only a full match (on its day, not their own money) counts, and only in the same pay month.
   let c = newest;
   if (newest.status === 'not_found' && newest.payday && (route.when === 'twice' || route.when === 'once')) {
      const before = payRouteCheck(asked, histories, shiftDay(newest.payday, -5), null, o.idName ?? null);
      if (
         before.status === 'matched' &&
         before.day_ok === true &&
         before.payday &&
         before.payday < newest.payday &&
         daysApart(before.payday, newest.payday) < SAME_PAY_MONTH_DAYS &&
         !OWN_MONEY.test(before.detail ?? '')
      )
         c = before;
   }
   const fromSelf = OWN_MONEY.test(c.detail ?? '');
   const seen = c.seen_on && c.seen_amount != null && (c.seen_currency ?? 'PHP') === 'PHP' ? [{ date: c.seen_on, amount: c.seen_amount, sender: c.seen_sender }] : [];
   // Matched: one more pay like it on another day, when the history shows one (at most 2 lines, as the card says).
   if (seen.length && !fromSelf && c.status === 'matched') {
      const own = o.idName ?? doc.holder_name ?? null;
      const tol = Math.max(500, route.amount * (route.when === 'once' ? 0.15 : 0.25));
      const other = (doc.transactions ?? []).find(
         (t) =>
            t.amount > 0 &&
            String(t.date).slice(0, 10) !== seen[0].date &&
            Math.abs(t.amount - route.amount) <= tol &&
            !underOwnName(t, own) &&
            (c.sender_ok === true ? senderMatches(route.from, t) === true : senderMatches(route.from, t) !== false)
      );
      if (other) seen.push({ date: String(other.date).slice(0, 10), amount: other.amount, sender: senderOf(other) });
   }
   return {
      // Their own money is never their pay.
      status: fromSelf && c.status === 'matched' ? 'mismatch' : c.status,
      rows: seen.slice(0, 2),
      from_self: fromSelf,
      route: payrollRouteKey(route),
      payday: c.payday,
      day_ok: c.day_ok,
      amount_ok: c.amount_ok,
      sender_ok: c.sender_ok
   };
};

/** FAMILY MONEY: the first name they typed and the account it arrives in, when this row is on the path; else null. Pure. */
export const familySenderOf = (answers: unknown, reads: unknown): { name: string; key: string } | null => {
   const a = (answers && typeof answers === 'object' ? answers : {}) as IntakeAnswers;
   const r = (reads && typeof reads === 'object' ? reads : {}) as IntakeReads;
   if (!onMoneyIn(a, r) || a.work !== 'family' || !famnameOk(a.famname) || !a.lands || a.lands === 'cash') return null;
   return { name: a.famname.trim(), key: familyRouteKey(a.famname, a.lands) };
};

/**
 * FAMILY MONEY: is there money in from the name they typed? matched (at least one line in from that name, never under
 * their own name), not_found (money came in, none from that name) or no_history (nothing came in, or not pesos). The
 * name matching is the pay card's (payRoute.ts senderMatches, a person: one shared first name with another surname is
 * not enough). A flag for the team only, never a hold. Pure.
 */
export const intakeFamilyCheck = (who: { name: string; key: string }, doc: Extracted, o: { idName?: string | null } = {}): PayrollCheck => {
   const base = { rows: [] as PayrollCheck['rows'], from_self: false, route: who.key };
   if ((doc.currency ?? 'PHP').toUpperCase() !== 'PHP') return { status: 'no_history', ...base };
   const own = o.idName ?? doc.holder_name ?? null;
   const ins = (doc.transactions ?? []).filter((t) => t.amount > 0 && !underOwnName(t, own));
   if (!ins.length) return { status: 'no_history', ...base };
   const from = ins.filter((t) => senderMatches(who.name, t, true) === true);
   const rows = from.slice(0, 2).map((t) => ({ date: String(t.date).slice(0, 10), amount: t.amount, sender: senderOf(t) }));
   return { status: from.length ? 'matched' : 'not_found', ...base, rows, sender_ok: from.length > 0 };
};

/**
 * The sign-up path's check of one history read: the pay card for a job, the sender's name for family money; null for
 * anyone else (sellers have no check: the proof's own mismatch cards stay their check). Pure.
 */
export const signupPayCheck = (answers: unknown, reads: unknown, doc: Extracted, o: { today: string; sentAt: string; idName?: string | null }): PayrollCheck | null => {
   const route = payrollRouteOf(answers, reads);
   if (route) return intakePayrollCheck(route, doc, o);
   const fam = familySenderOf(answers, reads);
   return fam ? intakeFamilyCheck(fam, doc, o) : null;
};
