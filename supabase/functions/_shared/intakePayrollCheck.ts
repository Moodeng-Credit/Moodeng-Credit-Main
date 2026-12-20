// SIGN-UP PAYROLL PATH (switch signup_payroll_path, migration 20261220120000): the history they sent on the sign-up
// against their own "How do you get paid?" answer, with the same compare the loan form's card uses
// (payRoute.ts payRouteCheck). Only on a pre-screening stamped with rules.payroll, for someone with a job, and only
// when their pay card answer is whole. Pure: the reader (intakeRead.ts) gives it the rows it already has in memory.
import type { Extracted } from './incomeDocs.ts';
import type { IntakeAnswers, IntakeReads, PayrollCheck } from './intakeCards.ts';
import { familyRouteKey, famnameOk, onMoneyIn, onPayroll, payrollRouteKey } from './intakeCards.ts';
import { type PayRoute, validPayRoute } from './intakePayroll.ts';
import { historiesOf } from './payLanding.ts';
import { paydaysBack, payRouteCheck, senderMatches, underOwnName } from './payRoute.ts';
import type { PayRouteCheck } from './payRouteLine.ts';
import { senderOf } from './scanFacts.ts';

/** Their answers and rules, when this pre-screening is on the payroll path with a whole pay card answer; else null. Pure. */
export const payrollRouteOf = (answers: unknown, reads: unknown): PayRoute | null => {
   const a = (answers && typeof answers === 'object' ? answers : {}) as IntakeAnswers;
   const r = (reads && typeof reads === 'object' ? reads : {}) as IntakeReads;
   if (!onPayroll(a, r)) return null;
   const route = a.payroute;
   return route && validPayRoute(route) && route.who === 'employer' ? route : null;
};

// The words payRouteCheck writes when the money came from the borrower themselves (ownMoneyNote).
const OWN_MONEY = /\b(under their own name|from their own number)\b/;
const DAY_MS = 86_400_000;
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;
/** Pay comes up to 4 days early and 5 days late (payRoute.ts EARLY / LATE). */
const EARLY = 4;
const LATE = 5;
/** A payday in the last 3 days of a history is not yet covered: pay can land late around a weekend. */
const NOT_YET = 3;

/** The days a history shows: from its first printed day or money line to its last (the printed period when wider). Pure. */
export const historySpan = (doc: Pick<Extracted, 'transactions' | 'period_start' | 'period_end'>): { from: string; to: string } | null => {
   const days = [
      ...(doc.transactions ?? []).map((t) => String(t.date ?? '')),
      String(doc.period_start ?? ''),
      String(doc.period_end ?? '')
   ]
      .filter((d) => ISO_DAY.test(d))
      .map((d) => d.slice(0, 10))
      .sort();
   return days.length ? { from: days[0], to: days[days.length - 1] } : null;
};
/**
 * SIGN-UP PAYROLL PATH (review P1): the paydays a history covers, newest first. Covered = the payday's window (4 days
 * early) starts inside the history and the payday is not in its last 3 days. Once or twice a month only. Pure.
 */
export const coveredPaydays = (route: Pick<PayRoute, 'when' | 'days'>, span: { from: string; to: string } | null): string[] => {
   if (!span || (route.when !== 'once' && route.when !== 'twice')) return [];
   return paydaysBack(route.days, span.to, 400).filter((d) => shiftDay(d, -EARLY) >= span.from && d <= shiftDay(span.to, -NOT_YET));
};

/**
 * The check for one history read (all its pages merged). today = Manila's day; sentAt = when it was sent (now); idName
 * = their own name when known (else the name on the history). Pure.
 *
 * EVERY payday the history covers must show the pay (review P1; no "as if it were an earlier day" re-run: a person whose
 * pay stopped is never matched on the payday before). The newest covered payday without the pay: not_found, naming the
 * day, with the last pay seen before it. An older covered payday without it while the newest has it: matched stays, the
 * day is kept in missed (the paymatch hold, "nothing seen on {day}" for the team). The loan form's payRouteCheck is
 * unchanged; this only re-decides its answer for the sign-up.
 */
export const intakePayrollCheck = (route: PayRoute, doc: Extracted, o: { today: string; sentAt: string; idName?: string | null }): PayrollCheck => {
   const histories = historiesOf([{ source: 'intake', group: 'gcash', extracted: doc, created_at: o.sentAt }]);
   // A history sent with the sign-up is the answer to the card: there is no earlier card time.
   const asked = { ...route, was: route.was ?? null };
   const first = payRouteCheck(asked, histories, o.today, null, o.idName ?? null);
   const own = o.idName ?? doc.holder_name ?? null;
   const tol = Math.max(500, route.amount * (route.when === 'once' ? 0.15 : 0.25));
   const ins = (doc.transactions ?? []).filter((t) => t.amount > 0 && ISO_DAY.test(String(t.date ?? '')) && (doc.currency ?? 'PHP').toUpperCase() === 'PHP');
   /** A line that can be this payday's pay: in its window, about the amount, not their own money, not another sender. */
   const payOn = (d: string) =>
      ins
         .filter((t) => {
            const day = String(t.date).slice(0, 10);
            return day >= shiftDay(d, -EARLY) && day <= shiftDay(d, LATE) && Math.abs(t.amount - route.amount) <= tol && !underOwnName(t, own) && senderMatches(route.from, t) !== false;
         })
         .sort((a, b) => (senderMatches(route.from, b) === true ? 1 : 0) - (senderMatches(route.from, a) === true ? 1 : 0) || Math.abs(a.amount - route.amount) - Math.abs(b.amount - route.amount))[0] ?? null;
   const span = historySpan(doc);
   const covered = coveredPaydays(route, span);
   // payRouteCheck's own "some paydays show no pay" (only that, the pay itself as they said): matched, with the days
   // missed worked out below (every covered payday, the paymatch hold).
   const onlyMissing = first.status === 'mismatch' && first.day_ok === true && first.amount_ok !== false && first.sender_ok !== false && /^Not as they said: the pay shows on \d+ of \d+ paydays\.$/.test(first.detail ?? '');
   let c: Pick<PayRouteCheck, 'status' | 'payday' | 'day_ok' | 'amount_ok' | 'sender_ok' | 'seen_on' | 'seen_amount' | 'seen_currency' | 'seen_sender' | 'detail'> = onlyMissing ? { ...first, status: 'matched' } : first;
   const newest = covered[0];
   // A payday after the history's last day is not looked at again here: payRouteCheck's answer stands (a history that
   // stops weeks before it was sent says nothing new). One in the history's last 3 days is not yet covered.
   const pastEnd = Boolean(c.payday && span && c.payday > span.to);
   if (newest && !pastEnd && c.status !== 'cash' && c.status !== 'mismatch' && c.payday !== newest && !(c.status === 'no_history' && !c.payday)) {
      // payRouteCheck looked at another payday than the newest one the history covers: decide that one. Pay found on a
      // newer payday (in the history's last 3 days) stands, as long as the newest covered payday shows the pay too.
      const t = payOn(newest);
      const newer = c.status === 'matched' && Boolean(c.payday && c.payday > newest);
      if (newer && !t) c = { status: 'not_found', payday: newest, day_ok: null, amount_ok: null, sender_ok: null, seen_on: null, seen_amount: null, seen_currency: null, seen_sender: null, detail: '' };
      else if (!newer) c = t
         ? { status: 'matched', payday: newest, day_ok: true, amount_ok: true, sender_ok: senderMatches(route.from, t), seen_on: String(t.date).slice(0, 10), seen_amount: t.amount, seen_currency: 'PHP', seen_sender: senderOf(t), detail: '' }
         : { status: 'not_found', payday: newest, day_ok: null, amount_ok: null, sender_ok: null, seen_on: null, seen_amount: null, seen_currency: null, seen_sender: null, detail: '' };
   }
   const fromSelf = OWN_MONEY.test(c.detail ?? '');
   const seen = c.seen_on && c.seen_amount != null && (c.seen_currency ?? 'PHP') === 'PHP' ? [{ date: c.seen_on, amount: c.seen_amount, sender: c.seen_sender }] : [];
   // Matched: one more pay like it on another day, when the history shows one (at most 2 lines, as the card says).
   if (seen.length && !fromSelf && c.status === 'matched') {
      const other = ins.find(
         (t) =>
            String(t.date).slice(0, 10) !== seen[0].date &&
            Math.abs(t.amount - route.amount) <= tol &&
            !underOwnName(t, own) &&
            (c.sender_ok === true ? senderMatches(route.from, t) === true : senderMatches(route.from, t) !== false)
      );
      if (other) seen.push({ date: String(other.date).slice(0, 10), amount: other.amount, sender: senderOf(other) });
   }
   // Every older covered payday must show the pay too.
   const older = c.payday ? covered.filter((d) => d < (c.payday as string)) : [];
   const missed = c.status === 'matched' && !fromSelf ? older.filter((d) => !payOn(d)) : [];
   // Not found: the last pay seen on a covered payday before it ("Last seen").
   const lastDay = c.status === 'not_found' ? older.find((d) => payOn(d)) : undefined;
   const lastLine = lastDay ? payOn(lastDay) : null;
   return {
      // Their own money is never their pay.
      status: fromSelf && c.status === 'matched' ? 'mismatch' : c.status,
      rows: seen.slice(0, 2),
      from_self: fromSelf,
      route: payrollRouteKey(route),
      payday: c.payday,
      day_ok: c.day_ok,
      amount_ok: c.amount_ok,
      sender_ok: c.sender_ok,
      ...(missed.length ? { missed } : {}),
      ...(lastLine ? { last_seen: { date: String(lastLine.date).slice(0, 10), amount: lastLine.amount } } : {})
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
