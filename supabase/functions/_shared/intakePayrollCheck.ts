// SIGN-UP PAYROLL PATH (switch signup_payroll_path, migration 20261220120000): the history they sent on the sign-up
// against their own "How do you get paid?" answer, with the same compare the loan form's card uses
// (payRoute.ts payRouteCheck). Only on a pre-screening stamped with rules.payroll, for someone with a job, and only
// when their pay card answer is whole. Pure: the reader (intakeRead.ts) gives it the rows it already has in memory.
import type { Extracted } from './incomeDocs.ts';
import type { IntakeAnswers, IntakeReads, PayrollCheck } from './intakeCards.ts';
import { onPayroll, payrollRouteKey } from './intakeCards.ts';
import { type PayRoute, validPayRoute } from './intakePayroll.ts';
import { historiesOf } from './payLanding.ts';
import { payRouteCheck } from './payRoute.ts';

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

/**
 * The check for one history read (all its pages merged). today = Manila's day; sentAt = when it was sent (now); idName
 * = their own name when known (else the name on the history). Pure.
 */
export const intakePayrollCheck = (route: PayRoute, doc: Extracted, o: { today: string; sentAt: string; idName?: string | null }): PayrollCheck => {
   const histories = historiesOf([{ source: 'intake', group: 'gcash', extracted: doc, created_at: o.sentAt }]);
   // A history sent with the sign-up is the answer to the card: there is no earlier card time.
   const c = payRouteCheck({ ...route, was: route.was ?? null }, histories, o.today, null, o.idName ?? null);
   const fromSelf = OWN_MONEY.test(c.detail ?? '');
   const seen = c.seen_on && c.seen_amount != null && (c.seen_currency ?? 'PHP') === 'PHP' ? [{ date: c.seen_on, amount: c.seen_amount, sender: c.seen_sender }] : [];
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
